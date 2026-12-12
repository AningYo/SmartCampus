"""Actual authenticated SQLite journeys, with clearly synthetic replay and fault injection.

These fixtures never load private YAML, send supplier requests or substitute store
results. The ignored browser harness imports the same helpers; no test controls
are present in the actual frontend or production application.
"""
import asyncio
import json
import re
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth import AUTH_COOKIE
from backend.auth_config import AuthSettings
from backend.booking import BEIJING
from backend.repair_ai import ProviderResult, RepairParser, explicit_location

NOW = datetime(2026, 10, 11, 7, tzinfo=BEIJING)
TEST_PASSWORD = 'Home-fault-only-2026!'
WRITE_DOMAINS = {'booking': '/api/bookings', 'repair': '/api/repairs',
                 'material': '/api/administration/applications'}
BUSINESS_TABLES = ('bookings', 'repairs', 'repair_history', 'administration_applications',
                   'administration_history', 'administration_requests', 'learning_submissions')


def synthetic_auth_settings():
    return AuthSettings.model_validate({'environment': 'local', 'bootstrap_development_accounts': True,
        'accounts': [{'username': username, 'display_name': label, 'role': role, 'password': TEST_PASSWORD}
                     for username, label, role in [('hf-fault', '故障验证学生（合成）', 'student'),
                                                  ('hf-other', '隔离验证学生（合成）', 'student'),
                                                  ('hf-staff', '验证工作人员（合成）', 'staff')]]})


def semantic_raw(intent, fields=None, *, action='create', scope='detail', evidence=None):
    fields = fields or {}
    return {'plans': [{'intent': intent, 'action': action, 'scope': scope, 'fields': fields,
                      'evidence': evidence or dict(fields), 'uncertain_fields': []}], 'status': 'ready'}


class ReplayJSONProvider:
    """Finite synthetic UI replay adapter, not an online quality evaluation model."""
    origin = 'replay'
    name = 'synthetic-replay'

    def __init__(self):
        self.calls = 0

    @staticmethod
    def home_raw(prompt, text):
        correction = re.search(r'"active_intent":"(learning|booking|repair|material|progress)"', prompt)
        if correction and re.search(r'^(?:改成|改为|改到|换成|要英文|要中文)', text):
            fields = {'language': '英文' if '英文' in text else '中文'} if re.search(r'英文|中文', text) else {}
            return semantic_raw(correction[1], fields, action='correct',
                                evidence={'language': fields['language']} if fields else None)
        if re.search(r'取消|进度|状态|处理到哪|我的预约|我的事务|我的申请|我的报修', text):
            fields, evidence = {}, {}
            for kind, word in [('repair', '报修'), ('booking', '预约'), ('material', '申请')]:
                if word in text:
                    fields['record_kind'], evidence['record_kind'] = kind, word
                    break
            ref = re.search(r'(?:RP|BK|AP)-[a-f0-9]{32}', text)
            if ref:
                fields['record_reference'] = evidence['record_reference'] = ref[0]
            return semantic_raw('progress', fields, action='cancel' if '取消' in text else 'query',
                                scope='all', evidence=evidence)
        if re.search(r'提交|交.*作业', text):
            fields = {}
            for title in ('程序步骤说明', '数据表设计说明', '需求场景说明'):
                if title in text:
                    fields['assignment_name'] = title
            answer = re.search(r'答案[:：]\s*(.+)', text)
            if answer:
                fields['answer'] = answer[1]
            return semantic_raw('learning', fields, action='submit')
        if re.search(r'课|作业|日程', text):
            scope = 'pending' if '未交' in text else 'next' if '下一节' in text else 'week' if '本周' in text else 'today'
            return semantic_raw('learning', action='query', scope=scope)
        if re.search(r'预约|羽毛球|讨论室|会议室', text):
            fields = {'resource_name': '会议室' if '会议室' in text else '讨论室' if '讨论室' in text else '羽毛球场'}
            return semantic_raw('booking', fields)
        if re.search(r'报修|空调|灯|水管|寝室.*故障', text):
            device = '空调' if '空调' in text else '照明' if '灯' in text else '水电' if '水管' in text else None
            fields, evidence = {}, {}
            if device:
                word = '空调' if device == '空调' else '灯' if device == '照明' else '水管'
                fields['device'], evidence['device'] = device, word
                description = re.search(re.escape(word) + r'[^，。；,;]*', text)
                if description:
                    fields['description'] = evidence['description'] = description[0]
            location = re.search(r'(?:[南北东西](?:区)?)?\d+(?:栋|-)(?:\d{3,4})', text)
            if location:
                fields['location'] = evidence['location'] = location[0]
            return semantic_raw('repair', fields, evidence=evidence)
        if re.search(r'证明|成绩单', text):
            fields, evidence = {}, {}
            for identifier, word in [('enrollment', '在读证明'), ('transcript', '成绩单'), ('status', '学籍证明')]:
                if word in text:
                    fields['service'], evidence['service'] = identifier, word
                    break
            for language in ('中文', '英文'):
                if language in text:
                    fields['language'] = evidence['language'] = language
            purpose = re.search(r'用于([^，。；,;]+)', text)
            if purpose:
                fields['purpose'] = evidence['purpose'] = purpose[1]
            elif '实习' in text:
                fields['purpose'] = evidence['purpose'] = '实习'
            return semantic_raw('material', fields, evidence=evidence)
        return {'plans': [], 'status': 'invalid_input'}

    async def complete(self, prompt, text):
        self.calls += 1
        raw = self.home_raw(prompt, text)
        if '受控只读context=' not in prompt:
            plan = raw['plans'][0] if raw['plans'] else {'fields': {}, 'uncertain_fields': []}
            fields = plan['fields']
            raw = {'service': fields.get('service'), 'purpose': fields.get('purpose'),
                   'language': fields.get('language'), 'candidates': [], 'uncertain_fields': [],
                   'missing_fields': [key for key in ('service', 'purpose', 'language') if not fields.get(key)],
                   'status': 'needs_review'}
        return ProviderResult(raw, 'synthetic-home-replay', 'synthetic-local-only', None, 1)

    async def extract(self, text):
        self.calls += 1
        device = '空调' if '空调' in text else '照明' if '灯' in text else None
        description = re.search(r'(?:空调|灯)[^，。；,;]*', text)
        fields = {'device': device, 'description': description[0] if description else None,
                  'location': explicit_location(text)}
        raw = {**fields, 'missing_fields': [key for key, value in fields.items() if value is None],
               'uncertain_fields': [], 'status': 'needs_review'}
        return ProviderResult(raw, 'synthetic-repair-replay', 'synthetic-local-only', None, 1)


class FaultControls:
    """Ignored JSON controls: durable one-shot post-commit response loss."""
    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.Lock()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            self.write({})

    def read(self):
        try:
            value = json.loads(self.path.read_text(encoding='utf-8-sig'))
            return value if isinstance(value, dict) else {}
        except (OSError, ValueError):
            return {}

    def write(self, value):
        temporary = self.path.with_suffix('.tmp')
        temporary.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
        temporary.replace(self.path)

    def consume(self, domain):
        with self.lock:
            latest = self.read()
            items = latest.get('drop_after_commit', [])
            if not isinstance(items, list) or domain not in items:
                return False
            latest['drop_after_commit'] = [item for item in items if item != domain]
            self.write(latest)
            return True


def install_fault_middleware(app, controls):
    @app.middleware('http')
    async def controlled_fault(request, call_next):
        mode, path = controls.read(), request.url.path
        if path in mode.get('slow_paths', []):
            delay = mode.get('slow_ms', 1000)
            if isinstance(delay, (int, float)) and not isinstance(delay, bool):
                await asyncio.sleep(max(0, min(delay, 5000)) / 1000)
        response = await call_next(request)
        if 200 <= response.status_code < 300 and (
                (request.method == 'GET' and path in mode.get('fail_reads', [])) or
                (request.method == 'POST' and path in mode.get('fail_parses', []))):
            async for _ in response.body_iterator:
                pass
            return JSONResponse({'detail': '合成故障注入：读取或整理暂不可用；已有内容及原文应保留。'},
                                status_code=503 if request.method == 'GET' else 502)
        domain = next((kind for kind, target in WRITE_DOMAINS.items() if path == target), None)
        if re.fullmatch(r'/api/learning/assignments/[^/]+/submissions', path):
            domain = 'assignment'
        if request.method == 'POST' and domain and 200 <= response.status_code < 300 and controls.consume(domain):
            # Consume only after the real endpoint has committed and completed its
            # JSON response. No record/receipt is manufactured or modified here.
            async for _ in response.body_iterator:
                pass
            return JSONResponse({'detail': '合成故障注入：服务端已处理但响应丢失；请核实或重试原请求。'}, status_code=502)
        response.headers['X-SmartCampus-Verification'] = 'synthetic-replay'
        return response


def make_home_app(path, *, clock=None, controls=None):
    provider = ReplayJSONProvider()
    app = create_app(Path(path), testing=True, auth_settings=synthetic_auth_settings(),
                     repair_parser=RepairParser(provider, per_minute=100), entry_provider=provider,
                     booking_clock=clock, learning_clock=clock)
    # Fixture-only seed linkage to actual imported classes, never editing real DBs.
    with sqlite3.connect(path) as db:
        db.execute("UPDATE resources SET verified=1,location='合成已核对地点',version=version+1 WHERE id IN ('badminton-1','discussion-1') AND verified=0")
        for name, class_id in [('hf-fault', 'DEMO-2026-CS-1'), ('hf-other', 'DEMO-2026-TE')]:
            db.execute('UPDATE account_profiles SET class_id=? WHERE class_id IS NULL AND account_id=(SELECT id FROM auth_accounts WHERE username=?)', (class_id, name))
        db.execute("UPDATE account_profiles SET phone='13800138000',dorm='南4-203' WHERE version=1 AND phone IS NULL AND dorm IS NULL AND account_id=(SELECT id FROM auth_accounts WHERE username='hf-fault')")
    if controls is not None:
        install_fault_middleware(app, controls)
    return app, provider


def log_in(client, username='hf-fault'):
    response = client.post('/api/auth/login', json={'username': username, 'password': TEST_PASSWORD},
                           headers={'X-SmartCampus-Client': 'web'})
    assert response.status_code == 200
    client.headers['X-CSRF-Token'] = response.json()['csrf_token']
    return response.json()


def counts(path):
    with sqlite3.connect(path) as db:
        return {table: db.execute('SELECT COUNT(*) FROM ' + table).fetchone()[0] for table in BUSINESS_TABLES}


@pytest.fixture
def real_home(tmp_path):
    path = tmp_path / 'home.sqlite3'
    controls = FaultControls(tmp_path / 'fault-control.json')
    app, provider = make_home_app(path, clock=lambda: NOW, controls=controls)
    return path, TestClient(app), provider, controls


def parse(client, text, *, version=1, context=None):
    payload = {'text': text, 'request_version': version}
    if context is not None:
        payload['context'] = context
    response = client.post('/api/unify/matches', json=payload)
    assert response.status_code == 200, response.text
    assert response.json()['origin'] == 'replay'
    return response.json()


def test_six_home_plans_read_actual_own_data_without_business_writes(real_home):
    path, client, provider, _ = real_home
    identity = log_in(client)
    before = counts(path)
    query = parse(client, '今天下午有什么课')['plans'][0]
    assert query['intent'] == 'learning' and query['scope']['day_part'] == 'afternoon'
    assignment = parse(client, '提交程序步骤说明，答案：依次比较相邻数字并交换')['plans'][0]
    assert assignment['fields']['assignment_id'] == 'home-demo-programming-01'
    assert assignment['fields']['answer'] == '依次比较相邻数字并交换'
    assert assignment['query_result']['description'].startswith('合成演示作业')
    booking = parse(client, '明天下午三点预约讨论室 LEGACY-D1')['plans'][0]
    assert booking['fields']['resource_id'] == 'discussion-1'
    assert booking['fields']['start_at'] == '2026-10-12T07:00:00Z'
    repair = parse(client, '寝室空调不制冷')['plans'][0]
    assert repair['fields']['device'] == '空调' and repair['fields']['description'] == '空调不制冷'
    assert identity['profile']['phone'] == '13800138000'  # Profile is not manufactured by the parser.
    material = parse(client, '实习需要英文在读证明')['plans'][0]
    assert material['fields'] == {'service': 'enrollment', 'purpose': '实习', 'language': '英文'}
    progress = parse(client, '我的报修处理到哪了')['plans'][0]
    assert progress['query_result'] == {'kind': 'records', 'records': []} and progress['candidates'] == []
    assert counts(path) == before and provider.calls == 6


@pytest.mark.parametrize('domain', ['booking', 'repair', 'material', 'assignment'])
def test_committed_response_lost_original_request_replays_single_record(real_home, domain):
    path, client, _, controls = real_home
    log_in(client)
    endpoint, body, table = {
        'booking': ('/api/bookings', {'request_id': 'home-original-booking', 'resource_id': 'discussion-1', 'start_at': '2026-10-12T07:00:00Z'}, 'bookings'),
        'repair': ('/api/repairs', {'request_id': 'home-original-repair', 'device': '空调', 'location': '南4栋203', 'description': '空调一直震动', 'phone': '13800138000'}, 'repairs'),
        'material': ('/api/administration/applications', {'request_id': 'home-original-material', 'material': '在读证明', 'language': '英文', 'purpose': '实习'}, 'administration_applications'),
        'assignment': ('/api/learning/assignments/home-demo-programming-01/submissions', {'request_id': 'home-original-assignment', 'text': '合成演示答案：比较相邻数字并交换'}, 'learning_submissions')
    }[domain]
    controls.write({'drop_after_commit': [domain]})
    assert client.post(endpoint, json=body).status_code == 502
    assert counts(path)[table] == 1
    assert controls.read()['drop_after_commit'] == []
    replay = client.post(endpoint, json=body)
    assert replay.status_code == 200 and counts(path)[table] == 1
    if domain == 'assignment':
        assert client.get('/api/learning/assignments/home-demo-programming-01').json()['status'] == 'submitted'
    else:
        label = {'booking': '预约', 'repair': '报修', 'material': '申请'}[domain]
        plan = parse(client, '我的' + label + '状态')['plans'][0]
        assert plan['fields']['record_id'] == replay.json()['id']
    change = {'booking': {'start_at': '2026-10-12T08:00:00Z'}, 'repair': {'description': '空调漏水'},
              'material': {'purpose': '其他用途'}, 'assignment': {'text': '不同答案'}}[domain]
    assert client.post(endpoint, json={**body, **change}).status_code == 409
    restarted, _ = make_home_app(path, clock=lambda: NOW, controls=FaultControls(controls.path))
    again = TestClient(restarted)
    log_in(again)
    assert again.post(endpoint, json=body).status_code == 200 and counts(path)[table] == 1


def test_session_switch_cross_role_and_cross_student_boundaries(real_home):
    path, client, _, _ = real_home
    log_in(client)
    old_token = client.cookies.get(AUTH_COOKIE)
    payload = {'request_id': 'home-own-booking', 'resource_id': 'discussion-1', 'start_at': '2026-10-12T07:00:00Z'}
    booking = client.post('/api/bookings', json=payload).json()
    repair = client.post('/api/repairs', json={'request_id': 'home-own-repair', 'device': '空调',
        'location': '南4栋203', 'description': '空调一直震动', 'phone': '13800138000'}).json()
    material = client.post('/api/administration/applications', json={'request_id': 'home-own-material',
        'material': '在读证明', 'language': '英文', 'purpose': '实习'}).json()
    original_count = counts(path)
    other = log_in(client, 'hf-other')
    assert client.get('/api/bookings').json() == []
    assert client.get('/api/bookings/' + booking['id']).status_code == 404
    assert client.post('/api/bookings/' + booking['id'] + '/cancel', json={}).status_code == 404
    assert client.get('/api/learning/assignments').json() == []
    assert parse(client, '查询我的预约')['plans'][0]['query_result'] == {'kind': 'records', 'records': []}
    assert client.get('/api/repairs').json() == [] and client.get('/api/administration/applications').json() == []
    assert client.get('/api/repairs/' + repair['id']).status_code == 404
    assert client.get('/api/administration/applications/' + material['id']).status_code == 404
    assert parse(client, '我的报修 ' + repair['id'])['plans'][0]['query_result'] == {'kind': 'records', 'records': []}
    old = TestClient(client.app)
    old.cookies.set(AUTH_COOKIE, old_token)
    assert old.get('/api/auth/session').status_code == 401
    assert client.post('/api/profile', json={'expected_version': other['profile']['version'], 'role': 'staff'}).status_code == 422
    log_in(client, 'hf-staff')
    for endpoint, body in [('/api/unify/matches', {'text': '今天下午有什么课', 'request_version': 1}), ('/api/bookings', payload),
                           ('/api/learning/assignments/home-demo-programming-01/submissions', {'request_id': 'staff-forged-submit', 'text': '伪造答案'})]:
        assert client.post(endpoint, json=body).status_code == 403
    assert counts(path) == original_count


def test_fault_read_and_parse_modes_recover_without_write_or_fake_success(real_home):
    path, client, _, controls = real_home
    log_in(client)
    before = counts(path)
    controls.write({'fail_reads': ['/api/unify/summary'], 'fail_parses': ['/api/unify/matches']})
    assert client.get('/api/unify/summary').status_code == 503
    assert client.post('/api/unify/matches', json={'text': '今天下午有什么课', 'request_version': 1}).status_code == 502
    assert counts(path) == before
    controls.write({})
    assert client.get('/api/unify/summary').status_code == 200
    assert parse(client, '今天下午有什么课')['request_version'] == 1
    assert counts(path) == before


def test_slow_parse_preserves_version_and_auth_boundaries(real_home):
    path, client, _, controls = real_home
    controls.write({'slow_paths': ['/api/unify/matches'], 'slow_ms': 1000,
                    'fail_reads': ['/api/unify/summary'], 'fail_parses': []})
    assert client.get('/api/unify/summary').status_code == 401
    log_in(client)
    before = counts(path)
    started = time.perf_counter()
    assert parse(client, '今天下午有什么课', version=17)['request_version'] == 17
    assert time.perf_counter() - started >= 0.9
    assert counts(path) == before
    controls.write({'fail_parses': ['/api/unify/matches']})
    client.headers.pop('X-CSRF-Token')
    assert client.post('/api/unify/matches', json={'text': '今天下午有什么课', 'request_version': 1}).status_code == 403
    assert counts(path) == before


def test_unknown_home_assignment_original_key_replays_after_deadline(tmp_path):
    path = tmp_path / 'deadline.sqlite3'
    controls = FaultControls(tmp_path / 'control.json')
    current = [NOW]
    app, _ = make_home_app(path, clock=lambda: current[0], controls=controls)
    client = TestClient(app)
    log_in(client)
    endpoint = '/api/learning/assignments/home-demo-programming-01'
    due = datetime.fromisoformat(client.get(endpoint).json()['due_at'].replace('Z', '+00:00'))
    body = {'request_id': 'original-home-deadline', 'text': '合成原答案：依次比较相邻数字并交换'}
    controls.write({'drop_after_commit': ['assignment']})
    assert client.post(endpoint + '/submissions', json=body).status_code == 502
    current[0] = due + timedelta(seconds=1)
    replay = client.post(endpoint + '/submissions', json=body)
    assert replay.status_code == 200 and replay.json()['text'] == body['text']
    assert client.post(endpoint + '/submissions', json={**body, 'request_id': 'new-deadline-request'}).status_code == 409
    assert counts(path)['learning_submissions'] == 1


def test_local_booking_correction_keeps_real_slot_and_query_validation(real_home):
    path, client, _, _ = real_home
    log_in(client)
    first = parse(client, '明天下午三点预约讨论室 LEGACY-D1')['plans'][0]
    corrected = parse(client, '改成四点', version=2, context={
        'intent': 'booking', 'action': 'create',
        'fields': {key: first['fields'][key] for key in ('resource_id', 'date', 'start_at', 'day_part')},
        'request_version': 1})['plans'][0]
    assert corrected['action'] == 'correct' and corrected['fields']['start_at'] == '2026-10-12T08:00:00Z'
    assert corrected['fields'].get('resource_id') in (None, 'discussion-1')
    invalid = client.post('/api/unify/matches', json={'text': '今天下午有什么课', 'request_version': 1,
        'context': {'intent': 'booking', 'fields': {'account_id': 'other'}}})
    assert invalid.status_code == 422 and 'other' not in invalid.text
    assert all(value == 0 for value in counts(path).values())
