"""Local launcher boundaries; synthetic temporary data only, no provider calls."""
from io import StringIO
import json
from pathlib import Path
import socket
import sqlite3

from fastapi import FastAPI, Request, Response
from fastapi.testclient import TestClient
import pytest

from backend import local_demo_launcher as launcher


def test_locked_dependency_check_reports_missing_and_wrong_versions(tmp_path,monkeypatch):
    (tmp_path/'backend').mkdir()
    (tmp_path/'backend/requirements.txt').write_text('# locked\none==1\ntwo==2\nthree==3\n')
    def version(name):
        if name=='one': return '1'
        if name=='two': return '9'
        raise launcher.importlib.metadata.PackageNotFoundError(name)
    monkeypatch.setattr(launcher.importlib.metadata,'version',version)
    assert launcher.dependency_issues(tmp_path)==['two: 9 (required 2)','three: missing (required 3)']


def test_source_digest_catches_uncommitted_changes_without_git(tmp_path,monkeypatch):
    for folder in ('backend','dist','scripts'): (tmp_path/folder).mkdir()
    for name in ('VERSION','Start-SmartCampus.cmd','backend/requirements.txt','dist/app.js'):
        (tmp_path/name).write_text('one')
    def no_git(*args,**kwargs): raise FileNotFoundError()
    monkeypatch.setattr(launcher.subprocess,'run',no_git)
    first=launcher.build_identity(tmp_path)
    assert first['version']=='one'
    (tmp_path/'dist/app.js').write_text('two')
    assert launcher.build_identity(tmp_path)['build']!=first['build']
    assert 'path' not in first and 'credentials' not in first


def test_first_empty_demo_only_initializes_once_missing_credentials_do_not_reset(tmp_path,monkeypatch):
    from backend import demo_bootstrap
    calls=[]
    def seed(database,credentials,*,home_intelligence=False):
        calls.append(home_intelligence)
        database.write_bytes(b'preserved database')
        credentials.write_text('{}')
    monkeypatch.setattr(demo_bootstrap,'initialize_demo',seed)
    database,credentials,identity=launcher.prepare_data(tmp_path)
    credentials.unlink()
    again=launcher.prepare_data(tmp_path)
    assert calls==[True]
    assert again==(database,credentials,identity)
    assert database.read_bytes()==b'preserved database'
    assert not credentials.exists()


def test_unidentified_existing_database_and_lost_database_are_preserved(tmp_path):
    database=tmp_path/'smartcampus.sqlite3';database.write_bytes(b'existing')
    with pytest.raises(RuntimeError,match='without a launcher identity'): launcher.prepare_data(tmp_path)
    assert database.read_bytes()==b'existing'
    database.unlink()
    launcher.write_private_json(tmp_path/'local-demo.json',{'schema':launcher.PROJECT,'data_id':'a'*32})
    (tmp_path/'demo-credentials.json').write_text('{"accounts":{}}')
    with pytest.raises(RuntimeError,match='database is missing'): launcher.prepare_data(tmp_path)
    assert not database.exists()


def test_invalid_private_config_is_not_overwritten(tmp_path):
    config=tmp_path/'local-demo.json';config.write_text('{broken')
    with pytest.raises(RuntimeError,match='unreadable'): launcher.prepare_data(tmp_path)
    assert config.read_text()=='{broken'


def test_credentials_validate_current_hash_active_role_permissions(tmp_path,monkeypatch):
    from backend import auth
    monkeypatch.setattr(auth,'password_matches',lambda password,encoded:encoded=='hash:'+password)
    database=tmp_path/'demo.sqlite3'
    with sqlite3.connect(database) as db:
        db.executescript('''CREATE TABLE auth_accounts(id TEXT,username TEXT,role TEXT,password_hash TEXT);
          CREATE TABLE account_control(account_id TEXT,active INTEGER);
          CREATE TABLE account_permissions(account_id TEXT,permission TEXT);
          INSERT INTO auth_accounts VALUES ('a','demo_admin','staff','hash:current-synthetic');
          INSERT INTO auth_accounts VALUES ('b','demo_teaching','staff','hash:new-synthetic');
          INSERT INTO auth_accounts VALUES ('c','demo_resources','staff','hash:same-synthetic');
          INSERT INTO account_control VALUES ('c',0);
          INSERT INTO account_permissions VALUES ('a','account_admin');''')
    credentials=tmp_path/'private.json'
    credentials.write_text(json.dumps({'accounts':{'demo_admin':{'password':'current-synthetic','permissions':['invented']},
        'demo_teaching':{'password':'old-synthetic'},'demo_resources':{'password':'same-synthetic'}}}))
    rows=launcher.verified_accounts(database,credentials)
    assert len(rows)==7 and rows[0]['password']=='current-synthetic' and rows[0]['permissions']==['account_admin']
    assert rows[1]['password'] is None and 'outdated' in rows[1]['status']
    assert rows[2]['password'] is None and 'disabled' in rows[2]['status']
    assert rows[3]['password'] is None and 'missing' in rows[3]['status']
    credentials.unlink()
    assert all(row['password'] is None for row in launcher.verified_accounts(database,credentials))
    with sqlite3.connect(database) as db:
        assert db.execute("SELECT password_hash FROM auth_accounts WHERE id='b'").fetchone()[0]=='hash:new-synthetic'


def test_passwords_only_appear_in_explicit_interactive_console():
    rows=[{'username':'synthetic','role':'student','permissions':[],'password':'synthetic-private','status':'available'}]
    redirected=StringIO()
    launcher.display_accounts(rows,Path('private.json'),output=redirected)
    assert 'synthetic-private' not in redirected.getvalue()
    class Terminal(StringIO):
        def isatty(self): return True
    terminal=Terminal();launcher.display_accounts(rows,Path('private.json'),output=terminal)
    assert 'synthetic-private' in terminal.getvalue()
    suppressed=Terminal();launcher.display_accounts(rows,Path('private.json'),enabled=False,output=suppressed)
    assert 'synthetic-private' not in suppressed.getvalue()


def test_local_health_has_no_secrets_and_cookie_namespace_isolated():
    app=FastAPI()
    @app.get('/cookies')
    def cookies(request:Request,response:Response):
        response.set_cookie('smartcampus_account_session','owned',httponly=True,samesite='strict')
        return request.cookies
    identity={'project':launcher.PROJECT,'version':'synthetic','build':'b'*64,'data_id':'a'*32}
    wrapped=launcher.LocalDemoApp(app,identity)
    with TestClient(wrapped,base_url='http://127.0.0.1') as client:
        ready=client.get(launcher.READY_PATH)
        assert ready.json()==identity and ready.headers['cache-control']=='no-store'
        assert client.get(launcher.READY_PATH,headers={'Host':'evil.example'}).status_code==404
        assert client.post(launcher.READY_PATH).status_code==404
        response=client.get('/cookies',headers={'Cookie':'smartcampus_account_session=other; smartcampus_local_aaaaaaaaaaaa_session=mine; harmless=yes'})
        assert response.json()=={'smartcampus_account_session':'mine','harmless':'yes'}
        assert 'smartcampus_local_aaaaaaaaaaaa_session=owned' in response.headers['set-cookie']
        assert 'HttpOnly' in response.headers['set-cookie'] and 'SameSite=strict' in response.headers['set-cookie']


def test_busy_port_uses_alternative_without_closing_unrelated_listener(monkeypatch):
    monkeypatch.setattr(launcher,'probe',lambda *_:False)
    with socket.socket() as other:
        other.bind(('127.0.0.1',0));other.listen()
        busy=other.getsockname()[1]
        if busy>=65534: pytest.skip('OS selected the upper port boundary')
        port,owned=launcher.reserve_port(busy,{})
        try:
            assert port>busy and other.fileno()!=-1
            assert owned.getsockname()==('127.0.0.1',port)
        finally: owned.close()


def test_matching_ready_service_is_reused_without_new_socket(monkeypatch):
    monkeypatch.setattr(launcher,'probe',lambda *_:True)
    assert launcher.reserve_port(4258,{})==(4258,None)


@pytest.mark.parametrize('health_matches,auth_mode,expected',[
    (False,'unauthorized',False),(True,'html',False),(True,'unauthorized',True),
])
def test_ready_probe_requires_exact_identity_auth_meta_and_anonymous_401(monkeypatch,health_matches,auth_mode,expected):
    identity={'project':launcher.PROJECT,'build':'a','version':'synthetic','data_id':'data'}
    class Reply:
        def __init__(self,body): self.body=body
        def read(self,*_): return self.body
        def __enter__(self): return self
        def __exit__(self,*_): pass
        def close(self): pass
    def request(url,**_):
        if url.endswith(launcher.READY_PATH): return Reply(json.dumps(identity if health_matches else {'project':'another'}).encode())
        if url.endswith('/api/auth/session'):
            if auth_mode=='unauthorized': raise launcher.HTTPError(url,401,'unauthorized',{},None)
            return Reply(b'<html>mock</html>')
        return Reply(b'<meta name="smartcampus-backend" content="auth">')
    monkeypatch.setattr(launcher,'urlopen',request)
    assert launcher.probe(1234,identity) is expected


def test_dependency_failure_returns_before_creating_data(tmp_path,monkeypatch):
    monkeypatch.setattr(launcher,'dependency_issues',lambda:['missing synthetic package'])
    assert launcher.main(['--data-dir',str(tmp_path/'absent'),'--no-browser'])==3
    assert not (tmp_path/'absent').exists()
