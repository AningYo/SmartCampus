"""Real endpoints, cookie permissions and private images against isolated SQLite."""
import base64
from io import BytesIO
import secrets

from fastapi.testclient import TestClient
from PIL import Image

from backend.app import create_app
from backend.auth_config import AuthSettings


def registration(client, username="apistudent", request_id="api-registration-first-001"):
    password=secrets.token_urlsafe(20)
    classes=client.get("/api/registration/classes").json()["classes"]
    body={"username":username,"password":password,"password_confirm":password,"name":"接口学生",
          "gender":"male","class_id":classes[0]["id"],"request_id":request_id}
    return body


def login(client, body):
    response=client.post("/api/auth/login",json={"username":body["username"],"password":body["password"]},headers={"X-SmartCampus-Client":"web"})
    assert response.status_code==200
    client.headers["X-CSRF-Token"]=response.json()["csrf_token"]
    return response.json()


def test_gender_writes_and_exact_legacy_registration_replay(tmp_path):
    import hashlib
    import json
    import sqlite3
    path=tmp_path/'gender.sqlite3'
    client=TestClient(create_app(path,testing=True,auth_settings=AuthSettings()))
    body=registration(client)
    headers={'X-SmartCampus-Client':'web'}
    for value in ('undisclosed','other','',None):
        assert client.post('/api/auth/register',json={**body,'gender':value},headers=headers).status_code==422
    created=client.post('/api/auth/register',json=body,headers=headers).json()
    login(client,body)
    for value in ('undisclosed','other',''):
        assert client.patch('/api/profile',json={'expected_version':1,'gender':value}).status_code==422
    assert client.get('/api/profile').json()['version']==1
    # Simulate a completed request from the previous version, without migrating
    # or assigning the sex of an actual user's legacy profile.
    legacy={**body,'gender':'undisclosed'}
    payload={k:v for k,v in legacy.items() if k not in ('password','password_confirm','request_id')}
    digest=hashlib.sha256(json.dumps(payload,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
    with sqlite3.connect(path) as db:
        db.execute('UPDATE account_profiles SET gender=? WHERE account_id=?',('undisclosed',created['account_id']))
        db.execute('UPDATE registration_requests SET payload_digest=? WHERE request_id=?',(digest,body['request_id']))
    replay=client.post('/api/auth/register',json=legacy,headers=headers)
    assert replay.status_code==200 and replay.json()['account_id']==created['account_id']
    assert client.post('/api/auth/register',json={**legacy,'request_id':'brand-new-legacy-key'},headers=headers).status_code==422
    assert client.post('/api/auth/register',json={**legacy,'name':'changed'},headers=headers).status_code==409
    assert client.get('/api/profile').json()['gender']=='undisclosed'
    assert client.patch('/api/profile',json={'expected_version':1,'name':'旧资料保留'}).json()['gender']=='undisclosed'
    updated=client.patch('/api/profile',json={'expected_version':2,'gender':'female'})
    assert updated.status_code==200 and updated.json()['gender']=='female'
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT COUNT(*) FROM auth_accounts').fetchone()[0]==1


def test_registration_precise_anonymous_boundary_no_secrets(tmp_path):
    client=TestClient(create_app(tmp_path/"api.sqlite3",testing=True,auth_settings=AuthSettings()))
    body=registration(client)
    assert client.post("/api/auth/register",json=body).status_code==403
    headers={"X-SmartCampus-Client":"web"}
    assert client.post("/api/auth/register",json=body,headers={**headers,"Origin":"https://elsewhere.invalid"}).status_code==403
    assert client.post("/api/auth/register",json={**body,"role":"staff"},headers=headers).status_code==422
    bad=client.post("/api/auth/register",json={**body,"password_confirm":secrets.token_urlsafe(20)},headers=headers)
    assert bad.status_code==422 and body["password"] not in bad.text
    created=client.post("/api/auth/register",json=body,headers=headers)
    assert created.status_code==201 and created.json()["role"]=="student"
    assert "password" not in created.text and "csrf_token" not in created.text
    assert client.get("/api/auth/session").status_code==401 # Registration never grants a session.
    assert client.post("/api/auth/register",json=body,headers=headers).status_code==200
    assert client.post("/api/repairs",json={}).status_code==401 # No global anonymous business-write exception.
    session=login(client,body)
    assert session["permissions"]==[]
    assert client.get("/api/academic/admin").status_code==403
    edited=client.patch("/api/profile",json={"expected_version":1,"name":"新名字","gender":"male"})
    assert edited.status_code==200 and edited.json()["name"]=="新名字"
    assert client.get("/api/auth/session").json()["name"]=="新名字"
    assert client.patch("/api/profile",json={"expected_version":2,"role":"staff"}).status_code==422


def test_upload_cookie_csrf_private_access_and_restart(tmp_path):
    db=tmp_path/"private.sqlite3"
    client=TestClient(create_app(db,testing=True,auth_settings=AuthSettings()))
    body=registration(client)
    assert client.post("/api/auth/register",json=body,headers={"X-SmartCampus-Client":"web"}).status_code==201
    login(client,body)
    image=BytesIO()
    Image.new("RGB",(50,30),"green").save(image,"PNG")
    upload={"expected_version":1,"content_base64":base64.b64encode(image.getvalue()).decode(),"crop":{"x":0.2,"y":0.0,"size":1.0}}
    client.headers.pop("X-CSRF-Token")
    assert client.post("/api/profile/avatar",json=upload).status_code==403
    login(client,body)
    assert client.post("/api/profile/avatar",json=upload,headers={"Origin":"https://elsewhere.invalid"}).status_code==403
    result=client.post("/api/profile/avatar",json=upload)
    assert result.status_code==200
    url=result.json()["avatar"]["url"]
    picture=client.get(url)
    assert picture.status_code==200 and picture.headers["content-type"]=="image/png"
    assert picture.headers["cache-control"]=="no-store"
    second=registration(client,"anotherstudent","api-registration-second-002")
    assert client.post("/api/auth/register",json=second,headers={"X-SmartCampus-Client":"web"}).status_code==201
    login(client,second)
    assert client.get(url).status_code==404
    client.post("/api/auth/logout",json={})
    assert client.get(url).status_code==401
    restarted=TestClient(create_app(db,testing=True,auth_settings=AuthSettings()))
    login(restarted,body)
    assert restarted.get("/api/profile").json()["avatar"]["url"]==url
    assert restarted.get(url).status_code==200


def test_contact_api_auth_isolation_explicit_clear_and_restart(tmp_path):
    path = tmp_path / "contacts.sqlite3"
    client = TestClient(create_app(path, testing=True, auth_settings=AuthSettings()))
    body = {**registration(client), "phone": "13800138000", "email": "one@example.test", "dorm": "南4-203"}
    assert client.post('/api/auth/register', json=body, headers={"X-SmartCampus-Client": "web"}).status_code == 201
    login(client, body)
    assert client.get('/api/profile').json()['phone'] == body['phone']
    changed = client.patch('/api/profile', json={"expected_version": 1, "dorm": "北2栋301"})
    assert changed.status_code == 200 and changed.json()['phone'] == body['phone']
    stale = client.patch('/api/profile', json={"expected_version": 1, "phone": None})
    assert stale.status_code == 409 and client.get('/api/profile').json()['phone'] == body['phone']
    cleared = client.patch('/api/profile', json={"expected_version": 2, "phone": "", "email": None, "dorm": None})
    assert cleared.status_code == 200 and all(cleared.json()[key] is None for key in ('phone', 'email', 'dorm'))
    another = registration(client, 'othercontact', 'api-other-contact-request')
    assert client.post('/api/auth/register', json=another, headers={"X-SmartCampus-Client": "web"}).status_code == 201
    login(client, another)
    assert all(client.get('/api/profile').json()[key] is None for key in ('phone', 'email', 'dorm'))
    assert client.patch('/api/profile', json={"expected_version": 1, "account_id": changed.json()['account_id'], "phone": "13800138000"}).status_code == 422
    restarted = TestClient(create_app(path, testing=True, auth_settings=AuthSettings()))
    login(restarted, body)
    assert restarted.get('/api/profile').json() == cleared.json()


def test_contact_validation_errors_do_not_return_input_values(tmp_path):
    client = TestClient(create_app(tmp_path / 'invalid-contact.sqlite3', testing=True, auth_settings=AuthSettings()))
    body = registration(client)
    headers = {"X-SmartCampus-Client": "web"}
    private = 'private-only-contact-without-domain'
    invalid = client.post('/api/auth/register', json={**body, 'email': private}, headers=headers)
    assert invalid.status_code == 422 and private not in invalid.text
    assert client.post('/api/auth/register', json=body, headers=headers).status_code == 201
    login(client, body)
    response = client.patch('/api/profile', json={'expected_version': 1, 'email': private})
    assert response.status_code == 422 and private not in response.text
    assert client.get('/api/profile').json()['email'] is None
