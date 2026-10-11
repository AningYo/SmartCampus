"""Real API boundaries and one-source academic reads; no network/model calls."""
from datetime import datetime, timezone
from io import BytesIO
import base64
import sqlite3

from fastapi.testclient import TestClient
from PIL import Image
from backend.app import create_app
from backend.auth_config import AuthSettings


def settings():
    return AuthSettings.model_validate({'environment':'local','bootstrap_development_accounts':True,
        'academic_admin_usernames':['manager'], 'accounts':[
            {'username':name,'display_name':name,'role':role,'password':'test-password-2026'}
            for name,role in [('student','student'),('staff','staff'),('manager','staff')]]})


def login(client,name):
    result=client.post('/api/auth/login',json={'username':name,'password':'test-password-2026'},headers={'X-SmartCampus-Client':'web'})
    assert result.status_code==200
    return result.json(), {'X-CSRF-Token':result.json()['csrf_token']}


def test_registration_permissions_profile_and_shared_schedule(tmp_path):
    app=create_app(tmp_path/'test.sqlite3',testing=True,auth_settings=settings(),
                   learning_clock=lambda:datetime(2026,10,12,0,tzinfo=timezone.utc))
    with TestClient(app) as client:
        classes=client.get('/api/registration/classes').json()['classes']
        assert len(classes)==8
        body={'username':'NewLearner','password':'new-test-password-2026','password_confirm':'new-test-password-2026',
              'name':'新学生','gender':'undisclosed','class_id':'DEMO-2026-CS-1','request_id':'register-original-key'}
        assert client.post('/api/auth/register',json=body).status_code==403
        headers={'X-SmartCampus-Client':'web'}
        assert client.post('/api/auth/register',json=body,headers={**headers,'Origin':'https://evil.example'}).status_code==403
        leak=client.post('/api/auth/register',json={**body,'role':'staff'},headers=headers)
        assert leak.status_code==422 and body['password'] not in leak.text
        created=client.post('/api/auth/register',json=body,headers=headers)
        assert created.status_code==201
        assert created.json()['student_number'].startswith('DEMO-')
        assert client.post('/api/auth/register',json=body,headers=headers).status_code==200
        auth=client.post('/api/auth/login',json={'username':'newlearner','password':body['password']},headers=headers).json()
        csrf={'X-CSRF-Token':auth['csrf_token']}
        assert auth['permissions']==[]
        assert client.get('/api/academic/admin').status_code==403
        assert client.post('/api/profile',json={'expected_version':1,'name':'改名'}).status_code==403
        changed=client.post('/api/profile',json={'expected_version':1,'name':'改名'},headers=csrf)
        assert changed.status_code==200
        assert client.get('/api/auth/session').json()['name']=='改名'
        assignments = client.get('/api/learning/assignments').json()
        assert len(assignments) == 3 and all('合成演示' in row['title'] for row in assignments)
        courses=client.get('/api/learning/courses').json()
        assert {c['id'] for c in courses}=={'CSIT881','CSIT882','CSIT883','CSIT985','DEMO-ETHICS-1','DEMO-POLITICS'}
        schedule=client.get('/api/learning/schedule').json()
        home=client.get('/api/unify/summary').json()
        assert home['today_sessions']==schedule['today_sessions']
        assert home['next_session']==schedule['next_session']
        assert client.post('/api/profile',json={'expected_version':2,'class_id':'DEMO-2026-SE'},headers=csrf).status_code==422
        _,staff_csrf=login(client,'staff')
        assert client.get('/api/academic/admin').status_code==403
        manager,manager_csrf=login(client,'manager')
        assert manager['role']=='staff' and manager['permissions']==['academic_admin']
        assert client.get('/api/academic/admin').status_code==200
        assert client.get('/api/learning/courses').status_code==403


def test_upload_boundary_own_access_and_restart(tmp_path):
    path=tmp_path/'test.sqlite3'
    app=create_app(path,testing=True,auth_settings=settings())
    with TestClient(app) as client:
        identity,csrf=login(client,'student')
        image=BytesIO();Image.new('RGB',(60,40),'teal').save(image,'PNG')
        body={'expected_version':1,'content_base64':base64.b64encode(image.getvalue()).decode()}
        assert client.post('/api/profile/avatar',json=body).status_code==403
        assert client.post('/api/profile/avatar',json=body,headers={**csrf,'Origin':'https://evil.example'}).status_code==403
        response=client.post('/api/profile/avatar',json=body,headers=csrf)
        assert response.status_code==200
        url=response.json()['avatar']['url']
        assert client.get(url).status_code==200
        _,other_csrf=login(client,'staff')
        assert client.get(url).status_code==404
        oversized=client.post('/api/profile/avatar',content=b' '* (3*1024*1024+1),headers={**other_csrf,'Content-Type':'application/json'})
        assert oversized.status_code==413
    with TestClient(create_app(path,testing=True,auth_settings=settings())) as client:
        login(client,'student')
        assert client.get('/api/profile').json()['avatar']['url']==url
        assert client.get(url).status_code==200
