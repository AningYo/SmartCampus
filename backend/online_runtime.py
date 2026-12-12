"""Explicit online runtime and persistent supplier accounting.

This ledger is separate from business data. It never stores prompts, replies,
contacts, account identifiers or credentials. Prices are conservative ceilings,
not a supplier invoice: 2026-10-26 DeepSeek peak USD rates times 10 CNY/USD.
"""
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import os
from pathlib import Path
import re
import sqlite3

from fastapi import HTTPException

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_ROOT = Path.home() / '.smartcampus' / 'home-intelligence-01'
PRICE_SOURCE = 'https://api-docs.deepseek.com/quick_start/pricing/'
PRICES = {
    'deepseek-flash': ('3', '12'),
    'deepseek-v4-flash': ('3', '12'),
    'deepseek-v4-flash-vision-exp': ('3', '12'),
    'deepseek-v4-pro': ('13.2', '39.6'),
}


def private_ai_config_path(environ=None):
    env = os.environ if environ is None else environ
    return Path(env['SMARTCAMPUS_AI_CONFIG']).expanduser() if env.get('SMARTCAMPUS_AI_CONFIG') else PRIVATE_ROOT / 'ai.local.yml'


@dataclass(frozen=True)
class BudgetPolicy:
    max_requests: int = 100
    budget_cny: str = '2'

    def __post_init__(self):
        try:
            amount = Decimal(str(self.budget_cny))
            valid = type(self.max_requests) is int and 1 <= self.max_requests <= 100 and amount.is_finite() and 0 < amount <= 2
        except (InvalidOperation, ValueError):
            valid = False
        if not valid:
            raise ValueError('Online limits must stay within the PO-approved 100 calls and conservative 2 CNY ceiling')

    @classmethod
    def from_env(cls, environ=None):
        env = os.environ if environ is None else environ
        try:
            return cls(int(env.get('SMARTCAMPUS_AI_REQUEST_LIMIT', '100')), env.get('SMARTCAMPUS_AI_BUDGET_CNY', '2'))
        except (TypeError, ValueError, InvalidOperation):
            raise ValueError('Invalid bounded online limits; no supplier request was made') from None


class OnlineBudget:
    def __init__(self, path=None, policy=None, *, unlimited=False):
        self.path = Path(path or PRIVATE_ROOT / 'online-budget.sqlite3').expanduser().resolve()
        if self.path.is_relative_to(ROOT):
            raise ValueError('Online metering must use a private path outside the checkout')
        self.policy = policy or BudgetPolicy()
        self.unlimited = unlimited
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if os.name != 'nt':
            self.path.parent.chmod(0o700)
        with self.connection() as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS hi_online_policy (
              id INTEGER PRIMARY KEY CHECK(id=1), max_requests INTEGER NOT NULL, budget_cny TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS hi_online_attempts (
              id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL, finished_at TEXT,
              provider TEXT NOT NULL, requested_model TEXT NOT NULL, returned_model TEXT,
              origin TEXT NOT NULL, response_id TEXT, error_code TEXT,
              reserved_cny TEXT NOT NULL, cost_cny TEXT NOT NULL,
              input_rate TEXT NOT NULL, output_rate TEXT NOT NULL,
              input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER,
              usage_known INTEGER NOT NULL DEFAULT 0);''')
            db.execute('BEGIN IMMEDIATE')
            old = db.execute('SELECT max_requests,budget_cny FROM hi_online_policy WHERE id=1').fetchone()
            if old is None:
                db.execute('INSERT INTO hi_online_policy VALUES(1,?,?)', (self.policy.max_requests, self.policy.budget_cny))
            else:
                # Reopening or choosing a different demo must never renew or
                # enlarge this task's original spending allowance.
                if not 1 <= old[0] <= 100 or not Decimal('0') < Decimal(old[1]) <= 2:
                    raise ValueError('Unrecognized online allowance; existing ledger was preserved')
                db.execute('UPDATE hi_online_policy SET max_requests=?,budget_cny=? WHERE id=1',
                    (min(old[0], self.policy.max_requests), str(min(Decimal(old[1]), Decimal(self.policy.budget_cny)))))
        if os.name != 'nt':
            self.path.chmod(0o600)

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=10)
        try:
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def approve_request_limit(self, maximum, *, expected_limit, approval_reference):
        """Explicit local PO-approved amendment, never called on startup.

        Existing attempts, reservations and the money ceiling are untouched.
        A stale or repeated amendment cannot silently expand another policy.
        """
        if type(maximum) is not int or not 1 <= maximum <= 100 or not isinstance(approval_reference,str) or not 8 <= len(approval_reference) <= 160:
            raise ValueError('An explicit bounded approval reference is required')
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            old=db.execute('SELECT max_requests,budget_cny FROM hi_online_policy WHERE id=1').fetchone()
            if old is None or old[0] != expected_limit or maximum <= old[0]:
                raise ValueError('Online policy changed; existing allowance was preserved')
            db.execute('''CREATE TABLE IF NOT EXISTS hi_online_approvals (
              id INTEGER PRIMARY KEY, approved_at TEXT NOT NULL, previous_limit INTEGER NOT NULL,
              new_limit INTEGER NOT NULL, budget_cny TEXT NOT NULL, reference TEXT NOT NULL)''')
            db.execute('INSERT INTO hi_online_approvals(approved_at,previous_limit,new_limit,budget_cny,reference) VALUES(?,?,?,?,?)',
                (datetime.now(timezone.utc).isoformat(),old[0],maximum,old[1],approval_reference))
            db.execute('UPDATE hi_online_policy SET max_requests=? WHERE id=1',(maximum,))

    def reserve(self, *, provider, model, input_bytes, max_output_tokens):
        if provider != 'deepseek' or model not in PRICES or type(input_bytes) is not int or not 0 <= input_bytes <= 131072 or type(max_output_tokens) is not int or not 128 <= max_output_tokens <= 4096:
            raise ValueError('No verified price or bounded token reservation for this provider')
        input_rate, output_rate = map(Decimal, PRICES[model])
        # A UTF-8 byte is a conservative token upper bound, plus ample message
        # framing overhead. Cache hits are billed here at the higher miss rate.
        amount = ((Decimal(input_bytes + 2048) * input_rate) + Decimal(max_output_tokens) * output_rate) / Decimal(1000000)
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            if not self.unlimited:
                maximum, ceiling = db.execute('SELECT max_requests,budget_cny FROM hi_online_policy WHERE id=1').fetchone()
                count = db.execute('SELECT COUNT(*) FROM hi_online_attempts').fetchone()[0]
                spent = sum((Decimal(row[0]) for row in db.execute('SELECT cost_cny FROM hi_online_attempts')), Decimal(0))
                if count >= maximum or spent + amount > Decimal(ceiling):
                    raise HTTPException(429, '本轮在线调用已达到受控限额，请使用规则模式或直接填写。', headers={'X-AI-Origin':'failure','X-AI-Error':'ai_budget_exhausted'})
            row = db.execute('''INSERT INTO hi_online_attempts
              (started_at,provider,requested_model,origin,reserved_cny,cost_cny,input_rate,output_rate)
              VALUES(?,?,?,?,?,?,?,?)''', (datetime.now(timezone.utc).isoformat(), provider, model, 'pending', str(amount), str(amount), str(input_rate), str(output_rate)))
            return row.lastrowid

    def finish(self, attempt, *, result=None, error=None):
        usage = getattr(result, 'usage', None)
        valid = (isinstance(usage, dict) and all(type(usage.get(key)) is int and usage[key] >= 0 for key in ('input_tokens','output_tokens','total_tokens'))
                 and usage['total_tokens'] == usage['input_tokens'] + usage['output_tokens'])
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT finished_at,cost_cny,input_rate,output_rate FROM hi_online_attempts WHERE id=?', (attempt,)).fetchone()
            if not row or row[0] is not None:
                return
            amount = str((Decimal(usage['input_tokens']) * Decimal(row[2]) + Decimal(usage['output_tokens']) * Decimal(row[3])) / Decimal(1000000)) if valid else row[1]
            # Never retain exception text: HTTP libraries may embed request data.
            code = getattr(error, 'code', type(error).__name__) if error is not None else None
            if isinstance(error, HTTPException):
                code = (error.headers or {}).get('X-AI-Error', code)
            if code is not None and not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', str(code)):
                code = 'provider_failure'
            model = getattr(result, 'model', None)
            response_id = getattr(result, 'response_id', None)
            if model is not None and not re.fullmatch(r'[A-Za-z0-9_.:/-]{1,100}', model):
                model = None
            if response_id is not None and not re.fullmatch(r'[A-Za-z0-9_-]{0,100}', response_id):
                response_id = None
            db.execute('''UPDATE hi_online_attempts SET finished_at=?,origin=?,returned_model=?,response_id=?,error_code=?,
              cost_cny=?,input_tokens=?,output_tokens=?,total_tokens=?,usage_known=? WHERE id=?''',
              (datetime.now(timezone.utc).isoformat(), 'failure' if error is not None else 'online_ai', model, response_id, code, amount,
               usage['input_tokens'] if valid else None, usage['output_tokens'] if valid else None, usage['total_tokens'] if valid else None, int(valid), attempt))

    def report(self):
        with self.connection() as db:
            maximum, ceiling = db.execute('SELECT max_requests,budget_cny FROM hi_online_policy WHERE id=1').fetchone()
            rows = db.execute('SELECT origin,cost_cny,usage_known,input_tokens,output_tokens FROM hi_online_attempts').fetchall()
        return {'scope':'HOME-INTELLIGENCE-01', 'request_limit':None if self.unlimited else maximum,
            'cost_limit_cny':None if self.unlimited else ceiling, 'requests':len(rows),
            'cost_cny_conservative':str(sum((Decimal(row[1]) for row in rows), Decimal(0))),
            'unknown_usage_attempts':sum(not row[2] for row in rows), 'failures':sum(row[0]=='failure' for row in rows),
            'measured_input_tokens':sum(row[3] or 0 for row in rows), 'measured_output_tokens':sum(row[4] or 0 for row in rows),
            'price_basis':'DeepSeek peak USD rates x 10 CNY/USD; conservative estimate, not an invoice', 'price_source':PRICE_SOURCE}


class MeteredProvider:
    origin = 'online_ai'
    configured = True

    def __init__(self, provider, ledger, real):
        self.provider, self.ledger, self.real = provider, ledger, real
        self.name, self.model = real.name, real.model

    async def _call(self, prompt, text, method, args):
        attempt = self.ledger.reserve(provider=self.name, model=self.model,
            input_bytes=len((prompt + text).encode('utf-8')), max_output_tokens=self.real.max_tokens)
        try:
            result = await getattr(self.provider, method)(*args)
        except BaseException as error:
            self.ledger.finish(attempt, error=error)
            raise
        self.ledger.finish(attempt, result=result)
        return result

    async def extract(self, text):
        from .repair_ai import INSTRUCTIONS
        return await self._call(INSTRUCTIONS, text, 'extract', (text,))

    async def complete(self, prompt, text):
        return await self._call(prompt, text, 'complete', (prompt,text))


@dataclass(frozen=True)
class OnlineRuntime:
    repair_parser: object
    entry_provider: object
    public_mode: dict
    ledger: OnlineBudget | None


def make_online_runtime(config_path=None, budget_path=None, *, environ=None, transport=None, allow_unlimited=False):
    """Read configuration only; constructing a runtime sends no supplier probe."""
    from .administration_ai import OnlineJSON
    from .repair_ai import CompatibleProvider, RepairParser, UnavailableProvider
    from .repair_ai_config import LocalConfigError, load_ai_settings
    env = os.environ if environ is None else environ
    config = Path(config_path) if config_path is not None else private_ai_config_path(env)
    try:
        settings = load_ai_settings(config, environ=env)
        if settings.provider != 'deepseek' or settings.model not in PRICES:
            raise ValueError('No verified price ceiling for this configured model')
        unlimited = allow_unlimited and env.get('SMARTCAMPUS_AI_UNLIMITED') == 'true'
        budget = OnlineBudget(budget_path or env.get('SMARTCAMPUS_AI_BUDGET_PATH'),
            BudgetPolicy.from_env(env), unlimited=unlimited)
        real = CompatibleProvider(settings.api_key.get_secret_value(), settings.model, settings.base_url,
            provider=settings.provider, timeout=settings.timeout, max_tokens=settings.max_tokens, transport=transport)
        parser = RepairParser(MeteredProvider(real, budget, real), deadline=settings.timeout + 2)
        entry = MeteredProvider(OnlineJSON(real), budget, real)
        report = budget.report()
        return OnlineRuntime(parser, entry,
            {'mode':'online_configured', 'provider':settings.provider, 'model':settings.model,
             'config_stamp':config.stat().st_mtime_ns if config.exists() else 0, 'request_limit':report['request_limit'],
             'cost_limit_cny':report['cost_limit_cny']}, budget)
    except (LocalConfigError, ValueError, InvalidOperation, OSError, sqlite3.Error) as error:
        code = error.code if isinstance(error, LocalConfigError) else 'ai_runtime_config_invalid'
        unavailable = UnavailableProvider(code, '在线理解尚未配置或受控配置无效，可明确选择规则模式或直接填写。')
        return OnlineRuntime(RepairParser(unavailable), OnlineJSON(unavailable),
            {'mode':'server_rules', 'provider':None, 'model':None, 'reason':code}, None)
