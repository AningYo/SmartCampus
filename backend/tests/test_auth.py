"""Real Auth Lite, temporary SQLite and generated synthetic passwords only."""
import secrets
import shutil
import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth import AUTH_COOKIE, AuthStore, password_hash, password_matches
from backend.auth_config import AuthSettings, load_auth_settings
from backend.repair_ai import ProviderResult, RepairParser
from backend.repair_ai_config import LocalConfigError, load_ai_settings
from backend.schemas import RepairCreate
from backend.store import RepairStore

PAYLOAD = dict(request_id="auth-request-001", device="空调", location="南区4栋211", description="空调不制冷了", phone="13800138000")


class GeneratedPasswords(dict):
    def __repr__(self):
        return "<generated synthetic passwords redacted>"


@pytest.fixture(scope="module")
def seed(tmp_path_factory):
    path = tmp_path_factory.mktemp("auth-seed") / "seed.sqlite3"
    passwords = GeneratedPasswords({name: secrets.token_urlsafe(24) for name in ("studentone", "studenttwo", "staff")})
    accounts = [{"username": name, "display_name": name, "role": "staff" if name == "staff" else "student", "password": password,
                 "permissions": ["repair_staff", "material_staff"] if name == "staff" else []}
                for name, password in passwords.items()]
    settings = AuthSettings.model_validate({"bootstrap_development_accounts": True, "accounts": accounts})
    create_app(path, testing=True, auth_settings=settings)
    return path, passwords, settings


@pytest.fixture
def environment(tmp_path, seed):
    path = tmp_path / "auth.sqlite3"
    shutil.copy2(seed[0], path)
    client = TestClient(create_app(path, testing=True, auth_settings=AuthSettings()))
    with client:
        yield client, path, seed[1]


def login(client, passwords, username="studentone"):
    response = client.post("/api/auth/login", json={"username": username, "password": passwords[username]}, headers={"X-SmartCampus-Client":"web"})
    assert response.status_code == 200, response.status_code
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return response


def test_login_logout_cookie_and_restart_persistence(environment):
    client, path, passwords = environment
    assert client.get("/api/auth/session").status_code == 401
    assert client.post("/api/auth/login", json={"username":"studentone","password":secrets.token_urlsafe(20)}, headers={"X-SmartCampus-Client":"web"}).status_code == 401
    result = login(client, passwords)
    cookie = result.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie and "Path=/" in cookie
    token = client.cookies.get(AUTH_COOKIE)
    assert client.get("/api/auth/session").json()["role"] == "student"
    restarted = TestClient(create_app(path, testing=True, auth_settings=AuthSettings()))
    restarted.cookies.set(AUTH_COOKIE, token)
    assert restarted.get("/api/auth/session").json()["id"] == result.json()["id"]
    assert client.post("/api/auth/logout", json={}).status_code == 200
    assert client.get("/api/auth/session").status_code == 401
    assert restarted.get("/api/auth/session").status_code == 401


def test_role_is_server_owned_isolation_and_full_m04(environment):
    client, path, passwords = environment
    assert client.post("/api/repairs", json=PAYLOAD).status_code == 401
    a = login(client, passwords).json()
    created = client.post("/api/repairs", json=PAYLOAD)
    assert created.status_code == 201
    rid = created.json()["id"]
    assert created.json()["student_id"] == a["id"]
    assert client.post("/api/repairs", json=PAYLOAD).status_code == 200
    assert client.post("/api/repairs", json={**PAYLOAD,"phone":"13800138001"}).status_code == 409
    transition = dict(expected_status="pending", status="working", note="已受理")
    assert client.post(f"/api/repairs/{rid}/transitions", json=transition).status_code == 403
    login(client, passwords, "studenttwo")
    assert client.get("/api/repairs").json() == []
    assert client.get(f"/api/repairs/{rid}").status_code == 404
    assert client.post("/api/repairs", json=PAYLOAD).status_code == 201  # same key, distinct owner
    login(client, passwords, "staff")
    assert client.post("/api/repairs", json=PAYLOAD).status_code == 403
    assert len(client.get("/api/repairs").json()) == 2
    assert client.post(f"/api/repairs/{rid}/transitions", json={**transition,"note":""}).status_code == 422
    assert client.post(f"/api/repairs/{rid}/transitions", json={**transition,"status":"done"}).status_code == 409
    assert client.post(f"/api/repairs/{rid}/transitions", json=transition).json()["status"] == "working"
    assert client.post(f"/api/repairs/{rid}/transitions", json=transition).status_code == 409
    assert client.post(f"/api/repairs/{rid}/transitions", json={**transition,"expected_status":"working","status":"done"}).json()["status"] == "done"
    login(client, passwords)
    final = client.get(f"/api/repairs/{rid}").json()
    assert final["status"] == "done" and len(final["history"]) == 3


def test_csrf_login_rotation_expiry_and_no_secret_response(environment):
    client, path, passwords = environment
    body = {"username":"studentone", "password":passwords["studentone"]}
    assert client.post("/api/auth/login", json=body).status_code == 403
    assert client.post("/api/auth/login", json=body, headers={"X-SmartCampus-Client":"web","Origin":"http://evil.test"}).status_code == 403
    assert client.post("/api/auth/login", json={**body,"role":"staff"},headers={"X-SmartCampus-Client":"web"}).status_code == 422
    oversized = client.post("/api/auth/login",json={**body,"password":passwords["studentone"]*10},headers={"X-SmartCampus-Client":"web"})
    assert passwords["studentone"] not in oversized.text
    login(client, passwords); old = client.cookies.get(AUTH_COOKIE)
    csrf = client.headers.pop("X-CSRF-Token")
    assert client.post("/api/repairs",json=PAYLOAD).status_code == 403
    assert client.post("/api/auth/logout",json={}).status_code == 403
    assert client.post("/api/repairs",json=PAYLOAD,headers={"X-CSRF-Token":"wrong"}).status_code == 403
    client.headers["X-CSRF-Token"] = csrf
    assert client.post("/api/repairs",json=PAYLOAD,headers={"Origin":"http://localhost:9999"}).status_code == 403
    new = login(client, passwords).json()
    assert client.cookies.get(AUTH_COOKIE) != old
    with TestClient(create_app(path,testing=True,auth_settings=AuthSettings())) as stale:
        stale.cookies.set(AUTH_COOKIE, old)
        assert stale.get("/api/auth/session").status_code == 401
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT COUNT(*) FROM repairs").fetchone()[0] == 0
        values = repr(db.execute("SELECT * FROM auth_sessions").fetchall())
        assert client.cookies.get(AUTH_COOKIE) not in values and new["csrf_token"] not in values
        db.execute("UPDATE auth_sessions SET expires_at=?",(int(time.time())-1,))
    assert client.get("/api/auth/session").status_code == 401


def test_secure_cookie_and_no_formal_demo_routes(environment):
    _, path, passwords = environment
    with TestClient(create_app(path, testing=True, auth_settings=AuthSettings(environment="production")), base_url="https://testserver") as client:
        result = login(client, passwords)
        assert "Secure" in result.headers["set-cookie"]
        assert client.get("/api/demo/session").status_code == 404
        assert client.post("/api/demo/session",json={"code":"anything"}).status_code != 200
        html = client.get("/").text
        assert 'name="smartcampus-backend" content="auth"' in html
        assert "smartcampus-backend" in client.get("/index.html").text
    with pytest.raises(ValueError): create_app(path, {"test":{"id":"s1","role":"student"}})
    with TestClient(create_app(path, testing=True, auth_settings=AuthSettings(environment="production"))) as insecure:
        assert insecure.get("/api/auth/session").status_code == 403


def test_initialization_is_idempotent_hashes_salted_and_no_data_rewrite(tmp_path, seed):
    path = tmp_path / "legacy.sqlite3"
    store = RepairStore(path)
    old, _ = store.create(RepairCreate(**PAYLOAD), {"id":"legacy-student", "role":"student"})
    password = secrets.token_urlsafe(24)
    account = {"username":"legacyuser","display_name":"同学","role":"student","password":password,"legacy_student_id":"legacy-student"}
    settings = AuthSettings.model_validate({"bootstrap_development_accounts":True,"accounts":[account]})
    auth = AuthStore(store, settings)
    identity, _ = auth.login("legacyuser",password,"")
    assert store.get(old["id"],identity) == old
    before = auth.login("legacyuser",password,"")[0]
    changed = AuthSettings.model_validate({"bootstrap_development_accounts":True,"accounts":[{**account,"password":secrets.token_urlsafe(24),"display_name":"changed"}]})
    AuthStore(store, changed)
    assert auth.login("legacyuser", password, "")[0] == before
    with store.connection() as db:
        stored = db.execute("SELECT password_hash FROM auth_accounts").fetchone()[0]
        assert password not in stored and stored.startswith("scrypt-v1$")
        assert db.execute("SELECT COUNT(*) FROM repairs").fetchone()[0] == 1
        assert db.execute("SELECT COUNT(*) FROM repair_history").fetchone()[0] == 1
    assert password_matches(password,stored)
    assert password_hash(password) != stored
    assert not password_matches(password,"not-a-hash")
    replay, is_new = store.create(RepairCreate(**PAYLOAD),identity)
    assert replay == old and not is_new
    with pytest.raises(LocalConfigError):
        AuthStore(store, AuthSettings.model_validate({"bootstrap_development_accounts":True,"accounts":[{**account,"role":"staff","legacy_student_id":None}]}))


def test_ai_parse_with_real_auth_has_no_business_writes(environment):
    _, path, passwords = environment
    class SyntheticProvider:
        name = "synthetic-fault-injection"
        async def extract(self, text):
            return ProviderResult({"device":"空调","location":"南区4栋211","description":"空调不制冷了","missing_fields":[],"uncertain_fields":[],"status":"ready"},"synthetic","test",None,1)
    with TestClient(create_app(path,testing=True,auth_settings=AuthSettings(),repair_parser=RepairParser(SyntheticProvider()))) as client:
        login(client,passwords)
        response = client.post("/api/repair-parses",json={"text":"南区4栋211寝室空调不制冷了","request_version":1})
        assert response.status_code == 200 and response.json()["device"] == "空调"
        with sqlite3.connect(path) as db:
            assert db.execute("SELECT COUNT(*) FROM repairs").fetchone()[0] == 0
            assert db.execute("SELECT COUNT(*) FROM repair_history").fetchone()[0] == 0


def test_configuration_priority_defaults_safe_errors_and_shared_yaml(tmp_path):
    path = tmp_path / "config.yml"
    assert not load_auth_settings(path,{}).bootstrap_development_accounts
    secret = secrets.token_urlsafe(24)
    path.write_text(f'ai: {{api_key: "{secret}"}}\nauth: {{environment: local, session_hours: 4}}',encoding="utf-8")
    assert load_auth_settings(path,{"SMARTCAMPUS_AUTH_SESSION_HOURS":"12"}).session_hours == 12
    assert load_ai_settings(path,{}).api_key.get_secret_value() == secret
    path.write_text(f'auth: {{environment: production, bootstrap_development_accounts: true, accounts: [{{username: student, role: student, display_name: Test, password: "{secret}"}}]}}',encoding="utf-8")
    with pytest.raises(LocalConfigError) as caught: load_auth_settings(path,{})
    assert secret not in caught.value.message + str(caught.value)
    assert not load_auth_settings(path,{"SMARTCAMPUS_AUTH_BOOTSTRAP":"false"}).bootstrap_development_accounts
    path.write_text("auth: [",encoding="utf-8")
    with pytest.raises(LocalConfigError): load_auth_settings(path,{})


def test_login_throttling_and_disabled_bootstrap(environment):
    client, path, passwords = environment
    for _ in range(20):
        assert client.post('/api/auth/login',json={'username':'studentone','password':secrets.token_urlsafe(16)},headers={'X-SmartCampus-Client':'web'}).status_code == 401
    assert client.post('/api/auth/login',json={'username':'studentone','password':passwords['studentone']},headers={'X-SmartCampus-Client':'web'}).status_code == 429
    assert client.get('/api/repairs').status_code == 401
    configured = AuthSettings.model_validate({'accounts':[{'username':'notcreated','display_name':'Test','role':'student','password':secrets.token_urlsafe(16)}]})
    AuthStore(RepairStore(path),configured)
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT COUNT(*) FROM auth_accounts WHERE username=?',('notcreated',)).fetchone()[0] == 0


def test_duplicate_legacy_link_rolls_back_all_account_initialization(tmp_path):
    path = tmp_path / 'duplicate.sqlite3'
    store = RepairStore(path)
    store.create(RepairCreate(**PAYLOAD),{'id':'old-id','role':'student'})
    accounts = [{'username':name,'display_name':name,'role':'student','password':secrets.token_urlsafe(16),'legacy_student_id':'old-id'} for name in ('first','second')]
    with pytest.raises(LocalConfigError): AuthStore(store,AuthSettings.model_validate({'bootstrap_development_accounts':True,'accounts':accounts}))
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT COUNT(*) FROM auth_accounts').fetchone()[0] == 0
        assert db.execute('SELECT COUNT(*) FROM repairs').fetchone()[0] == 1
        assert db.execute('SELECT COUNT(*) FROM repair_history').fetchone()[0] == 1
