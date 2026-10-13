"""Shared local SQLite budget ledger for eval and preview, no secrets or raw text.

One BEGIN IMMEDIATE reservation per attempted provider call, including failures;
unknown usage retains the conservative maximum. Not a business database.
"""
import sqlite3
from decimal import Decimal
from pathlib import Path

from fastapi import HTTPException


class BudgetLedger:
    def __init__(self,path,*,max_requests=200,budget='10'):
        self.path=Path(path)
        self.max_requests=min(200,int(max_requests))
        self.budget=min(Decimal('10'),Decimal(str(budget)))
        if self.max_requests<1 or self.budget<=0: raise ValueError('Invalid batch budget')
        self.path.parent.mkdir(parents=True,exist_ok=True)
        with self.connection() as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS budget_state (
              id INTEGER PRIMARY KEY CHECK(id=1), requests INTEGER NOT NULL,
              cost_cny TEXT NOT NULL);
              INSERT OR IGNORE INTO budget_state VALUES(1,0,'0');
              CREATE TABLE IF NOT EXISTS budget_attempts (
              id INTEGER PRIMARY KEY AUTOINCREMENT, cost_cny TEXT NOT NULL,
              settled INTEGER NOT NULL DEFAULT 0);''')

    def connection(self):
        return sqlite3.connect(self.path,timeout=10)

    def reserve(self,input_tokens,output_tokens,input_rate,output_rate):
        input_rate,output_rate=Decimal(str(input_rate)),Decimal(str(output_rate))
        if min(input_rate,output_rate)<=0 or min(input_tokens,output_tokens)<=0:
            raise ValueError('Verified positive pricing/token bounds required')
        amount=(Decimal(input_tokens)*input_rate+Decimal(output_tokens)*output_rate)/Decimal(1000000)
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            requests,cost=db.execute('SELECT requests,cost_cny FROM budget_state WHERE id=1').fetchone()
            total=Decimal(cost)+amount
            if requests>=self.max_requests or total>self.budget:
                raise HTTPException(429,'本批在线调用预算已达到上限，请使用普通表单。')
            db.execute('UPDATE budget_state SET requests=?,cost_cny=? WHERE id=1',(requests+1,str(total)))
            cursor=db.execute('INSERT INTO budget_attempts(cost_cny) VALUES (?)',(str(amount),))
            return cursor.lastrowid

    def settle(self,attempt,usage,input_rate,output_rate):
        if not usage: return
        prompt,completion=usage.get('input_tokens'),usage.get('output_tokens')
        if not isinstance(prompt,int) or not isinstance(completion,int) or min(prompt,completion)<0: return
        actual=(Decimal(prompt)*Decimal(str(input_rate))+Decimal(completion)*Decimal(str(output_rate)))/Decimal(1000000)
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            old=db.execute('SELECT cost_cny,settled FROM budget_attempts WHERE id=?',(attempt,)).fetchone()
            if not old or old[1]: return
            spent=Decimal(db.execute('SELECT cost_cny FROM budget_state WHERE id=1').fetchone()[0])
            db.execute('UPDATE budget_state SET cost_cny=? WHERE id=1',(str(spent+actual-Decimal(old[0])),))
            db.execute('UPDATE budget_attempts SET cost_cny=?,settled=1 WHERE id=?',(str(actual),attempt))

    def report(self):
        with self.connection() as db:
            requests,cost=db.execute('SELECT requests,cost_cny FROM budget_state WHERE id=1').fetchone()
            unresolved=db.execute('SELECT count(*) FROM budget_attempts WHERE settled=0').fetchone()[0]
        return {'requests':requests,'cost_cny_reserved_or_measured':cost,'unknown_usage_attempts':unresolved,
                'request_limit':self.max_requests,'cost_limit_cny':str(self.budget)}


class BudgetProvider:
    """Wrap extraction OR OnlineJSON with one ledger shared by both adapters.

For ReadAI pass BudgetProvider(OnlineJSON(real),ledger) explicitly. Wrapping the
repair provider alone is not sufficient because OnlineJSON detects its type.
Only DeepSeek flash uses the approved price bound; other models fail closed.
"""
    origin='online_ai'
    def __init__(self,provider,ledger,*,input_rate='3',output_rate='12',max_output_tokens=1024):
        real=getattr(provider,'provider',provider)
        if getattr(real,'name',None)!='deepseek' or getattr(real,'model',None)!='deepseek-flash':
            raise ValueError('Batch budget pricing only approves deepseek-flash')
        if Decimal(str(input_rate))<Decimal('3') or Decimal(str(output_rate))<Decimal('12'):
            raise ValueError('Pricing below the verified conservative batch bound is forbidden')
        if getattr(real,'max_tokens',0)>max_output_tokens or max_output_tokens>1024:
            raise ValueError('Provider output exceeds reservation bound')
        self.provider,self.ledger=provider,ledger
        self.input_rate,self.output_rate=input_rate,output_rate
        self.max_output_tokens=max_output_tokens
        self.name,self.model=real.name,real.model
        self.raw=None

    async def _call(self,method,prompt,text,args):
        attempt=self.ledger.reserve(len((prompt+text).encode('utf-8'))+512,self.max_output_tokens,self.input_rate,self.output_rate)
        self.raw=None
        result=await getattr(self.provider,method)(*args)
        self.raw=result.raw
        self.ledger.settle(attempt,result.usage,self.input_rate,self.output_rate)
        return result

    async def extract(self,text):
        from .repair_ai import INSTRUCTIONS
        return await self._call('extract',INSTRUCTIONS,text,(text,))

    async def complete(self,prompt,text):
        return await self._call('complete',prompt,text,(prompt,text))
