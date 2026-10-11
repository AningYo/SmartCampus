import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {createRegistrationUI,registrationMessage} from '../dist/registration.js';
const original=globalThis.FormData;
globalThis.FormData=class{constructor(form){return Object.entries(form.values)[Symbol.iterator]();}};
after(()=>{globalThis.FormData=original;});
function fixture(request){const handlers={},routes=[],notices=[];const set={disabled:false},button={disabled:false},message={textContent:''};const form={id:'student-registration',values:{username:'studentdemo',password:'synthetic-only-password',password_confirm:'synthetic-only-password',name:'张同学',gender:'undisclosed',class_id:'class-one'},setAttribute(){},reset(){this.cleared=true;},querySelector(selector){return selector==='fieldset'?set:selector==='[type="submit"]'?button:selector==='[role="alert"]'?message:selector==='[data-action="registration-load"]'?null:{focus(){}};}};const root={addEventListener:(name,fn)=>handlers[name]=fn,querySelector:selector=>selector==='#student-registration'?form:null};const ui=createRegistrationUI({root,request,navigate:path=>routes.push(path),notify:message=>notices.push(message),makeRequestId:()=> 'same-request'});return {ui,handlers,form,routes,notices,message,submit:()=>handlers.submit({target:form,preventDefault(){}})};}
test('registration unknown result retries immutable original data and blocks double submit',async()=>{
  const calls=[];let fail=true,release;const pending=new Promise(resolve=>release=resolve);const f=fixture(async(path,options)=>{if(path.includes('classes'))return [{id:'class-one',name:'演示班'}];calls.push(options.body);if(fail){fail=false;await pending;throw new Error('offline');}return {username:'studentdemo'};});await f.ui.load();const first=f.submit();await f.submit();assert.equal(calls.length,1);release();await first;assert.ok(f.ui.hasPending());assert.match(f.message.textContent,/原请求/);f.form.values.name='changed';await f.submit();assert.deepEqual(calls[1],calls[0]);assert.equal(f.routes.at(-1),'login');assert.ok(f.form.cleared);assert.equal(f.ui.hasPending(),false);assert.doesNotMatch(f.ui.html(),/synthetic-only-password/);
});
test('password mismatch prevents server write; confirmed validation permits corrected new request',async()=>{
  let writes=0;const f=fixture(async(path)=>{if(path.includes('classes'))return [{id:'class-one',name:'演示班'}];writes++;throw Object.assign(new Error('secret details'),{status:422});});await f.ui.load();f.form.values.password_confirm='mismatch';await f.submit();assert.equal(writes,0);f.form.values.password_confirm=f.form.values.password;await f.submit();assert.equal(writes,1);assert.equal(f.ui.hasPending(),false);assert.doesNotMatch(f.message.textContent,/secret/);assert.match(f.ui.html(),/账号/);
});
test('late class response after identity changes does not expose anonymous registration fields',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);const f=fixture(()=>pending);const load=f.ui.load();f.ui.setIdentity({account_id:'signed-in',role:'student'});release([{id:'old-class',name:'旧读取'}]);await load;assert.match(f.ui.html(),/你已登录/);assert.doesNotMatch(f.ui.html(),/old-class/);
});
test('registration errors never echo server internals or credentials',()=>{
  assert.match(registrationMessage({status:409,message:'secret'}),/账号/);assert.doesNotMatch(registrationMessage(new Error('private key')),/private/);
});
for(const status of [500,502,503,504,408])test(`registration committed before ${status} keeps its original key and blocks changed inputs`,async()=>{
  const writes=[];let account=null;const f=fixture(async(path,options)=>{if(path.includes('classes'))return [{id:'class-one',name:'演示班'}];writes.push(options.body);if(!account){account={username:options.body.username};throw Object.assign(new Error('private upstream failure'),{status});}return account;});await f.ui.load();await f.submit();assert.equal(f.ui.hasPending(),true);assert.match(f.message.textContent,/原请求/);f.form.values.username='different';f.form.values.name='not original';await f.submit();assert.deepEqual(writes[1],writes[0]);assert.equal(writes[1].request_id,'same-request');assert.equal(writes.length,2);assert.equal(f.routes.at(-1),'login');assert.equal(f.ui.hasPending(),false);
});

test('optional contact registration retries exact snapshot and keeps contacts out of errors',async()=>{
  const calls=[];let first=true;const f=fixture(async(path,options)=>{if(path.includes('classes'))return [{id:'class-one',name:'演示班'}];calls.push(options.body);if(first){first=false;throw new Error('private upstream body');}return {};});
  await f.ui.load();Object.assign(f.form.values,{phone:'13800138000',email:'one@example.test',dorm:'南4-203'});
  assert.match(f.ui.html(),/id="reg-phone"/);assert.match(f.ui.html(),/id="reg-email"/);assert.match(f.ui.html(),/id="reg-dorm"/);
  assert.doesNotMatch(f.ui.html(),/name="phone"[^>]*required|name="email"[^>]*required|name="dorm"[^>]*required/);
  await f.submit();assert.ok(f.ui.hasPending());assert.doesNotMatch(f.message.textContent,/private upstream/);
  Object.assign(f.form.values,{phone:'13900139000',email:'changed@example.test',dorm:'北2栋301'});await f.submit();
  assert.deepEqual(calls[1],calls[0]);assert.equal(calls[1].phone,'13800138000');assert.equal(calls[1].email,'one@example.test');assert.equal(calls[1].dorm,'南4-203');
});

test('registration contact drafts survive field input and disappear on account change',async()=>{
  const f=fixture(async()=>[{id:'class-one',name:'演示班'}]);await f.ui.load();
  for(const [name,value] of Object.entries({phone:'13800138000',email:'draft@example.test',dorm:'南4-203'}))f.handlers.input({target:{name,value,closest:()=>f.form}});
  assert.match(f.ui.html(),/value="13800138000"/);assert.match(f.ui.html(),/value="draft@example.test"/);
  f.ui.setIdentity({account_id:'someone'});f.ui.setIdentity(null);assert.doesNotMatch(f.ui.html(),/13800138000|draft@example.test|南4-203/);
});
