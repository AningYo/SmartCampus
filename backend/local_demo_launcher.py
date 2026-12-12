"""Explicit localhost demo with bounded, opt-in configured online understanding.

Synthetic passwords may appear only in an interactive local console, never in
HTTP responses or redirected logs. Existing accounts are never reset on startup.
"""
import argparse
from contextlib import contextmanager
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import secrets
import socket
import sqlite3
import subprocess
import sys
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, build_opener
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
READY_PATH = '/_smartcampus/local-demo/ready'
PROJECT = 'smartcampus-local-demo-v1'
# Readiness is always direct loopback, independent of proxy environment settings.
urlopen = build_opener(ProxyHandler({})).open


def dependency_issues(root=ROOT):
    issues=[]
    for line in (root/'backend/requirements.txt').read_text(encoding='utf-8').splitlines():
        line=line.strip()
        if not line or line.startswith('#'): continue
        name, required=line.split('==',1)
        try: current=importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError: current='missing'
        if current!=required: issues.append(f'{name}: {current} (required {required})')
    return issues


def build_identity(root=ROOT):
    """A content digest distinguishes dirty checkouts and stale processes."""
    try:
        revision=subprocess.run(['git','rev-parse','HEAD'],cwd=root,capture_output=True,text=True,timeout=5,check=True).stdout.strip()
        if not re.fullmatch(r'[0-9a-f]{40}',revision): raise ValueError()
    except (OSError,subprocess.SubprocessError,ValueError):
        revision=(root/'VERSION').read_text(encoding='utf-8').strip()
    digest=hashlib.sha256(revision.encode())
    files=[root/'Start-SmartCampus.cmd',root/'VERSION',root/'backend/requirements.txt']
    for folder,pattern in [('backend','*.py'),('dist','*'),('scripts','*.ps1')]:
        files.extend(path for path in (root/folder).rglob(pattern) if path.is_file()
                     and '.runtime' not in path.parts and '__pycache__' not in path.parts and 'tests' not in path.parts)
    for path in sorted(set(files)):
        digest.update(path.relative_to(root).as_posix().encode());digest.update(path.read_bytes())
    return {'project':PROJECT,'version':revision,'build':digest.hexdigest()}


def private_directory(path):
    path.mkdir(parents=True,exist_ok=True)
    if os.name=='nt':
        who=subprocess.run(['whoami','/user','/fo','csv','/nh'],capture_output=True,text=True,check=True)
        sid=re.search(r'S-1-5-[0-9-]+',who.stdout)
        if not sid: raise RuntimeError('Cannot determine the Windows user for private demo files.')
        result=subprocess.run(['icacls',str(path),'/inheritance:r','/grant:r',
            '*'+sid[0]+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],capture_output=True)
        if result.returncode: raise RuntimeError('Cannot protect the private demo folder. No passwords will be displayed.')
    else: path.chmod(0o700)


def write_private_json(path,value):
    temporary=path.with_name(path.name+'.'+secrets.token_hex(6)+'.tmp')
    fd=os.open(temporary,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w',encoding='utf-8') as output: json.dump(value,output,ensure_ascii=False,indent=2)
    os.replace(temporary,path)


@contextmanager
def startup_lock(directory,timeout=90):
    """Serialize initialization, including simultaneous double-clicks."""
    handle=open(directory/'launcher.lock','a+b')
    handle.seek(0);handle.write(b'1');handle.flush();handle.seek(0)
    deadline=time.monotonic()+timeout
    while True:
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
            break
        except (OSError,BlockingIOError):
            if time.monotonic()>=deadline:
                handle.close();raise RuntimeError('Another demo is still initializing. Wait for its console, then run again.')
            time.sleep(.2)
    try: yield
    finally:
        handle.seek(0)
        if os.name=='nt':
            import msvcrt
            msvcrt.locking(handle.fileno(),msvcrt.LK_UNLCK,1)
        else:
            import fcntl
            fcntl.flock(handle,fcntl.LOCK_UN)
        handle.close()


def prepare_data(directory):
    if directory.is_relative_to(ROOT): raise RuntimeError('Select a private data folder outside this checkout; no existing files were changed.')
    config_path=directory/'local-demo.json'
    database=directory/'smartcampus.sqlite3'
    if config_path.exists():
        try: config=json.loads(config_path.read_text(encoding='utf-8'))
        except (ValueError,OSError): raise RuntimeError('local-demo.json is unreadable. Restore its private configuration.') from None
        if not isinstance(config,dict) or config.get('schema')!=PROJECT or not isinstance(config.get('data_id'),str) or not re.fullmatch(r'[0-9a-f]{32}',config['data_id']):
            raise RuntimeError('Unknown local configuration; it was not overwritten.')
    else:
        if database.exists() and database.stat().st_size:
            raise RuntimeError('Existing database without a launcher identity. Select a NEW empty folder; no account was reset.')
        config={'schema':PROJECT,'data_id':secrets.token_hex(16)}
        write_private_json(config_path,config)
    credentials=directory/'demo-credentials.json'
    if not database.exists() or database.stat().st_size==0:
        if credentials.exists():
            raise RuntimeError('Credentials exist but their database is missing. Restore the matching backup or select a NEW empty folder; passwords were not replaced.')
        from .demo_bootstrap import initialize_demo
        print('First run: creating synthetic data and seven persistent accounts...',flush=True)
        initialize_demo(database,credentials,home_intelligence=True)
    return database,credentials,config['data_id']


def verified_accounts(database,credentials):
    from .auth import password_matches
    from .demo_bootstrap import DEMO_ACCOUNTS
    try:
        if credentials.stat().st_size>65536: raise ValueError()
        document=json.loads(credentials.read_text(encoding='utf-8'))
        private=document.get('accounts',{}) if isinstance(document,dict) else {}
        if not isinstance(private,dict): private={}
    except (OSError,ValueError): private={}
    with sqlite3.connect(f'{database.as_uri()}?mode=ro',uri=True) as db:
        db.row_factory=sqlite3.Row
        rows=[]
        for username,*_ in DEMO_ACCOUNTS:
            account=db.execute('SELECT a.id,a.role,a.password_hash,COALESCE(c.active,1) active FROM auth_accounts a LEFT JOIN account_control c ON c.account_id=a.id WHERE username=?',(username,)).fetchone()
            saved=private.get(username,{})
            password=saved.get('password') if isinstance(saved,dict) else None
            status='available'
            if account is None: status='account missing; not recreated'
            elif not account['active']: status='disabled; unchanged'
            elif not isinstance(password,str) or not 12<=len(password)<=128: status='private password file missing or invalid; existing password unchanged'
            elif not password_matches(password,account['password_hash']): status='password changed; saved handoff is outdated'
            capabilities=[row[0] for row in db.execute('SELECT permission FROM account_permissions WHERE account_id=? ORDER BY permission',(account['id'],))] if account else []
            rows.append({'username':username,'role':account['role'] if account else 'missing','permissions':capabilities,
                         'status':status,'password':password if status=='available' else None})
        return rows


def display_accounts(rows,credentials,*,enabled=True,output=None):
    output=output or sys.stdout
    if not enabled or not output.isatty():
        print('Passwords hidden outside a local interactive console. Double-click Start-SmartCampus.cmd to view verified demo accounts.',file=output)
        return
    print('\nPRIVATE LOCAL TEST ACCOUNTS — do not share this console or capture it in reports.',file=output)
    for row in rows:
        access=', '.join(row['permissions']) or ('student' if row['role']=='student' else 'no work capabilities')
        password=row['password'] if row['password'] else '['+row['status']+']'
        print(f"{row['username']} | {row['role']} | {access} | {password}",file=output)
    print(f'Private handoff: {credentials}',file=output)
    print('Missing/changed passwords are not reset. Use a working demo_admin to manage accounts, or choose a NEW empty --data-dir for a separate demo.',file=output)


class LocalDemoApp:
    """Local metadata and cookie namespace; business security stays intact."""
    def __init__(self,app,identity):
        self.app,self.identity=app,identity
        self.cookie=b'smartcampus_local_'+identity['data_id'][:12].encode()+b'_session'
    async def __call__(self,scope,receive,send):
        if scope['type']!='http': return await self.app(scope,receive,send)
        headers=dict(scope['headers'])
        if scope['path']==READY_PATH:
            host=headers.get(b'host',b'').split(b':')[0]
            allowed=host in (b'127.0.0.1',b'localhost') and scope['method']=='GET'
            body=json.dumps(self.identity if allowed else {'error':'not found'}).encode()
            await send({'type':'http.response.start','status':200 if allowed else 404,
                'headers':[(b'content-type',b'application/json'),(b'cache-control',b'no-store')]})
            await send({'type':'http.response.body','body':body});return
        scoped=dict(scope);rewritten=[]
        for key,value in scope['headers']:
            if key.lower()==b'cookie':
                cookies=[]
                for item in value.split(b';'):
                    item=item.strip()
                    if item.startswith(b'smartcampus_account_session='): continue
                    if item.startswith(self.cookie+b'='): item=b'smartcampus_account_session='+item.split(b'=',1)[1]
                    cookies.append(item)
                value=b'; '.join(cookies)
            rewritten.append((key,value))
        scoped['headers']=rewritten
        async def scoped_send(message):
            if message['type']=='http.response.start':
                message=dict(message)
                message['headers']=[(key,value.replace(b'smartcampus_account_session=',self.cookie+b'=',1)
                    if key.lower()==b'set-cookie' and value.startswith(b'smartcampus_account_session=') else value)
                    for key,value in message['headers']]
            await send(message)
        await self.app(scoped,receive,scoped_send)


def probe(port,identity):
    url=f'http://127.0.0.1:{port}'
    try:
        with urlopen(url+READY_PATH,timeout=.8) as response: live=json.loads(response.read(4096))
        if live!=identity: return False
        with urlopen(url+'/',timeout=2) as response:
            if b'<meta name="smartcampus-backend" content="auth">' not in response.read(50000): return False
        try: urlopen(url+'/api/auth/session',timeout=2).close()
        except HTTPError as error: return error.code==401
    except (OSError,ValueError,URLError): return False
    return False


def reserve_port(preferred,identity,attempts=12):
    for port in range(preferred,min(preferred+attempts,65536)):
        if probe(port,identity): return port,None
        listener=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
        if os.name=='nt': listener.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        try: listener.bind(('127.0.0.1',port))
        except OSError:
            listener.close();print(f'Port {port} belongs to another service/build; trying the next port.',flush=True);continue
        listener.listen(128);listener.setblocking(False)
        return port,listener
    raise RuntimeError('No free local demo port found. Existing services were not stopped.')


def launch(args):
    import uvicorn
    from .app import create_app
    from .auth_config import AuthSettings
    from .deployment_config import DeploymentSettings
    from .online_runtime import make_online_runtime
    directory=args.data_dir.expanduser().resolve()
    if directory.is_relative_to(ROOT): raise RuntimeError('The demo data folder must be outside this checkout.')
    if directory.exists() and not (directory/'local-demo.json').exists() and any(directory.iterdir()):
        raise RuntimeError('Select a NEW empty private folder. An unrelated existing folder was not modified.')
    private_directory(directory)
    server=thread=listener=None
    try:
        with startup_lock(directory):
            database,credentials,data_id=prepare_data(directory)
            runtime=make_online_runtime()
            identity={**build_identity(),'data_id':data_id,'ai':runtime.public_mode}
            rows=verified_accounts(database,credentials)
            if not any(row['role']!='missing' for row in rows):
                raise RuntimeError('No demo account exists in the existing database. Use explicit demo_bootstrap recovery or a NEW empty data folder; existing data was preserved.')
            port,listener=reserve_port(args.port,identity)
            reused=listener is None
            if not reused:
                business=create_app(database,auth_settings=AuthSettings(),deployment_settings=DeploymentSettings(),
                    repair_parser=runtime.repair_parser,entry_provider=runtime.entry_provider)
                server=uvicorn.Server(uvicorn.Config(LocalDemoApp(business,identity),host='127.0.0.1',port=port,access_log=False,log_level='warning'))
                thread=threading.Thread(target=server.run,kwargs={'sockets':[listener]},daemon=True,name='smartcampus-local-api')
                thread.start()
                deadline=time.monotonic()+30
                while not probe(port,identity):
                    if not thread.is_alive() or time.monotonic()>deadline: raise RuntimeError('API not ready. Check the error above; no browser was opened.')
                    time.sleep(.15)
        url=f'http://127.0.0.1:{port}/#home'
        print(f'\nSmartCampus {identity["version"][:12]} | build {identity["build"][:12]}',flush=True)
        print('REAL API ready — local synthetic demo.',flush=True)
        if runtime.public_mode['mode']=='online_configured':
            print(f'Online understanding: {runtime.public_mode["provider"]} / {runtime.public_mode["model"]}; shared persistent limits {runtime.public_mode["request_limit"]} requests / {runtime.public_mode["cost_limit_cny"]} CNY conservative ceiling. No startup provider probe.',flush=True)
            budget=runtime.ledger.report()
            print(f'Online accounting: {budget["requests"]} requests used; {budget["cost_cny_conservative"]} CNY conservatively reserved/measured; unknown usage {budget["unknown_usage_attempts"]}.',flush=True)
        else:
            print(f'Online understanding unavailable ({runtime.public_mode["reason"]}). Explicit rules/manual mode remains available.',flush=True)
        print(f'Open: {url}',flush=True)
        print(f'Persistent data: {directory}',flush=True)
        display_accounts(rows,credentials,enabled=not args.no_credentials)
        if not args.no_browser:
            try:
                if not webbrowser.open(url): print('Browser did not open. Copy the URL above into your browser.')
            except Exception: print('Browser did not open. Copy the URL above into your browser.')
        if reused:
            print('Reused the matching demo. Closing THIS window does not stop the original service; use Ctrl+C in its original console.')
            return 0
        print('Keep this window open. Ctrl+C stops only this demo. Closing it also closes this process; no detached API child is started.',flush=True)
        while thread.is_alive(): thread.join(.3)
        raise RuntimeError('Local API stopped unexpectedly. Check the server error above; existing data was preserved.')
    except KeyboardInterrupt:
        print('\nStopping this local demo...',flush=True)
        return 0
    finally:
        if server: server.should_exit=True
        if thread: thread.join(timeout=10)
        if listener: listener.close()


def main(argv=None):
    parser=argparse.ArgumentParser(description='Persistent localhost SmartCampus real-API demo')
    default_root=Path(os.environ.get('LOCALAPPDATA',Path.home()/'.local/share'))/'SmartCampus'/'home-intelligence-v1'
    parser.add_argument('--data-dir',type=Path,default=default_root)
    parser.add_argument('--port',type=int,default=4268)
    parser.add_argument('--no-browser',action='store_true')
    parser.add_argument('--no-credentials',action='store_true')
    parser.add_argument('--check-dependencies',action='store_true')
    args=parser.parse_args(argv)
    if sys.version_info[:2]!=(3,12): print('Python 3.12 required. No data was changed.');return 12
    issues=dependency_issues()
    if issues: print('Locked dependencies need installation:\n'+'\n'.join(issues));return 3
    if args.check_dependencies: print('Locked dependencies match.');return 0
    if not 1024<=args.port<=65535: print('Choose a local port between 1024 and 65535.');return 2
    try: return launch(args)
    except Exception as error:
        print(f'START FAILED: {type(error).__name__}. '+(str(error) if isinstance(error,RuntimeError) else 'Check dependencies and private folder permissions. Existing data was preserved.'),file=sys.stderr)
        return 1


if __name__=='__main__': raise SystemExit(main())
