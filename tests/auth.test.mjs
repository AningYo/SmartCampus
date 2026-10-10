import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {createAccountUI} from '../dist/auth.js';
import {pilotRequest,clearSessionToken} from '../dist/repair-api.js';
import {randomUUID} from 'node:crypto';

const native = globalThis.FormData;
globalThis.FormData = class {constructor(form) {return Object.entries(form.data)[Symbol.iterator]();}};
after(()=>{globalThis.FormData=native;clearSessionToken();});
const error = status => Object.assign(new Error('private server details'),{status});
function fixture(request, isBusy = () => false) {
  const handlers={},identities=[],routes=[],notices=[];
  const root={addEventListener:(event,fn)=>{handlers[event]=fn;}};
  const ui=createAccountUI({root,request,onIdentity:(...args)=>identities.push(args),navigate:route=>routes.push(route),notify:(...args)=>notices.push(args),isBusy});
  const button={disabled:false,textContent:''},message={textContent:''},password={focus(){this.focused=true;}};
  const form={id:'account-login',data:{username:'student',password:randomUUID()},querySelector:s=>s.startsWith('button')?button:s==='[role="alert"]'?message:password};
  return {ui,handlers,identities,routes,notices,form,button,message,password,submit:()=>handlers.submit({target:form,preventDefault(){}})};
}
test('login has labelled keyboard fields, role comes from server and no CDK choice',async()=>{
  const f=fixture(async(path)=>{if(path==='/api/auth/session')throw error(401);return {id:'staff-one',role:'staff',name:'工作人员'};});
  await f.ui.refresh();assert.match(f.ui.loginHTML(),/autocomplete="username"/);assert.match(f.ui.loginHTML(),/autocomplete="current-password"/);
  assert.doesNotMatch(f.ui.loginHTML(),/CDK|pilot-code|select|规则模拟/);
  await f.submit();assert.equal(f.routes.at(-1),'staff-repair');assert.equal(f.identities.at(-1)[0].role,'staff');
});
test('wrong password stays on login, retains username and exposes no server detail',async()=>{
  const f=fixture(async()=>{throw error(401);});await f.ui.refresh();await f.submit();
  assert.equal(f.routes.length,0);assert.match(f.message.textContent,/账号或密码/);assert.ok(f.password.focused);
  assert.doesNotMatch(f.message.textContent,/private/);assert.match(f.ui.loginHTML(),/value="student"/);
});
test('double login submits once; failed logout does not pretend successful',async()=>{
  let resolve,calls=0;const wait=new Promise(done=>{resolve=done;});
  const f=fixture(async(path)=>{if(path==='/api/auth/session')throw error(401);if(path==='/api/auth/logout')throw new Error('offline');calls++;return wait;});
  await f.ui.refresh();const a=f.submit(),b=f.submit();assert.equal(calls,1);
  resolve({id:'student-one',role:'student',name:'同学'});await Promise.all([a,b]);
  const before=f.identities.length;
  await f.handlers.click({target:{closest:()=>({disabled:false})}});
  assert.equal(f.identities.length,before);assert.match(f.notices.at(-1)[0],/退出未完成/);
});
test('account switching waits for server logout, clears draft identity and requires a fresh login',async()=>{
  let release, logouts=0; const wait=new Promise(done=>{release=done;});
  const f=fixture(async(path,options)=>{if(path==='/api/auth/logout'){logouts++;return wait;}return options?.body?.username==='staff' ? {id:'staff-one',role:'staff',name:'工作人员'} : {id:'student-one',role:'student',name:'同学'};});
  await f.ui.refresh();await f.submit();f.identities.length=0;f.routes.length=0;
  const control={dataset:{action:'account-switch'},disabled:false};
  const click=()=>f.handlers.click({target:{closest:()=>control}});
  const first=click();await click();assert.equal(logouts,1);assert.equal(f.routes.length,0);assert.equal(f.identities.length,0);
  release({ok:true});await first;
  assert.deepEqual(f.identities.at(-1),[null,true]);assert.equal(f.routes.at(-1),'login');assert.match(f.ui.loginHTML(),/value=""/);
  assert.match(f.notices.at(-1)[0],/请登录其他账号/);assert.equal(control.disabled,false);
  f.form.data.username='staff';await f.submit();assert.equal(f.routes.at(-1),'staff-repair');assert.equal(f.identities.at(-1)[0].role,'staff');
});
test('failed account switching retains identity; business operation blocks switching',async()=>{
  const event={target:{closest:()=>({dataset:{action:'account-switch'},disabled:false})}};
  const f=fixture(async()=>{throw new Error('offline');});await f.handlers.click(event);
  assert.equal(f.identities.length,0);assert.equal(f.routes.length,0);assert.match(f.notices.at(-1)[0],/切换未完成/);
  let calls=0;const blocked=fixture(async()=>{calls++;},()=>true);await blocked.handlers.click(event);
  assert.equal(calls,0);assert.match(blocked.notices.at(-1)[0],/当前操作完成后再切换/);
});
test('CSRF follows session responses, is sent on writes, and clears on logout',async()=>{
  clearSessionToken();const calls=[];
  const fetcher=async(path,options)=>{calls.push({path,options});return {ok:true,json:async()=>path==='/api/auth/session'?{csrf_token:'generated-synthetic-csrf'}:{ok:true}};};
  await pilotRequest('/api/auth/session',{fetcher});await pilotRequest('/api/repairs',{fetcher,body:{request_id:'stable-request'}});
  assert.equal(calls[1].options.headers['X-CSRF-Token'],'generated-synthetic-csrf');assert.equal(calls[1].options.headers['X-SmartCampus-Client'],'web');
  await pilotRequest('/api/auth/logout',{fetcher,body:{}});await pilotRequest('/api/auth/login',{fetcher,body:{username:'student',password:randomUUID()}});
  assert.equal(calls.at(-1).options.headers['X-CSRF-Token'],undefined);
});

for (const oldStatus of [200,401]) test(`late previous-account session ${oldStatus} cannot replace or clear new CSRF`,async()=>{
  clearSessionToken();let release;const pending=new Promise(done=>{release=done;});
  const old=pilotRequest('/api/auth/session',{fetcher:()=>pending});
  const response=data=>({ok:true,json:async()=>data});
  await pilotRequest('/api/auth/logout',{body:{},fetcher:async()=>response({ok:true})});
  const nextToken='b'.repeat(64);
  await pilotRequest('/api/auth/login',{body:{username:'nextstudent',password:randomUUID()},fetcher:async()=>response({csrf_token:nextToken})});
  release({ok:oldStatus===200,status:oldStatus,json:async()=>oldStatus===200?{csrf_token:'a'.repeat(64)}:{detail:'expired'}});
  if(oldStatus===401)await assert.rejects(old);else await old;
  let sent;
  await pilotRequest('/api/repairs',{body:{request_id:'stable'},fetcher:async(path,options)=>{sent=options.headers['X-CSRF-Token'];return response({ok:true});}});
  assert.equal(sent,nextToken);
});
