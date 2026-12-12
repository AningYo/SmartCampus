import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfileUI,profileWriteMessage} from '../dist/profile.js';
const visibleCopy=html=>html.replace(/<span data-copy-id="[^"]*" data-copy-params="[^"]*">([^<]*)<\/span>/g,'$1');
const initial={account_id:'one',username:'student',name:'旧姓名',role:'student',student_number:'DEMO-001',gender:'male',class_id:'class-one',class_name:'演示班',avatar:{type:'preset',preset_id:'student-villager',url:'/assets/avatars/student-villager.png'},version:1};
test('legacy unspecified sex stays unassigned until the person chooses; no silent default or write',async()=>{
  let writes=0;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(options){writes++;return {...initial,...options.body};}return {...initial,gender:'undisclosed'};});
  await f.ui.load();assert.match(f.ui.html(),/待完善/);assert.doesNotMatch(f.ui.html(),/不愿透露|value="undisclosed"/);
  assert.doesNotMatch(f.ui.html(),/>重新读取资料<\/button>/);await f.submit();assert.equal(writes,0);assert.match(f.alert.textContent,/请选择男或女/);
  f.input('gender','female');await f.submit();assert.equal(writes,1);assert.equal(f.updated.at(-1).gender,'female');
});
function fixture(request){const handlers={},updated=[],messages=[];const fieldset={},button={focus(options){this.focused=options;}},alert={},reload={disabled:false};const form={id:'profile-edit',setAttribute(){},querySelector:s=>s==='fieldset'?fieldset:s==='[type="submit"]'?button:s==='[data-action="profile-reload"]'?reload:alert};const root={addEventListener:(name,fn)=>handlers[name]=fn,querySelector:s=>s==='#profile-edit'?form:s==='#profile-edit [type="submit"]'?button:null,querySelectorAll:()=>[]};const ui=createProfileUI({root,request,onUpdated:next=>updated.push(next),notify:message=>messages.push(message)});ui.setIdentity({account_id:'one',role:'student'});return {ui,handlers,form,updated,alert,reload,button,input:(name,value)=>handlers.input({target:{name,value,closest:()=>form,dataset:{}}}),submit:()=>handlers.submit({target:form,submitter:button,preventDefault(){}})};}
test('profile preserves draft on validation/conflict and never publishes raw errors',async()=>{
  let sent;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(!options)return initial;sent=options.body;throw Object.assign(new Error('secret database path'),{status:409});});await f.ui.load();f.input('name','新姓名');await f.submit();assert.equal(sent.expected_version,1);assert.equal(sent.name,'新姓名');assert.match(f.ui.html(),/value="新姓名"/);assert.match(f.alert.textContent,/其他地方更新/);assert.doesNotMatch(f.alert.textContent,/secret/);assert.equal(f.ui.hasPending(),false);
});
test('unknown profile save checks current server state before another write',async()=>{
  let reads=0,writes=0;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(!options){reads++;return reads>1?{...initial,name:'新姓名',version:2}:initial;}writes++;throw new Error('offline');});await f.ui.load();f.input('name','新姓名');await f.submit();assert.equal(f.ui.hasPending(),true);await f.submit();assert.equal(writes,1);assert.equal(f.updated.at(-1).version,2);assert.equal(f.ui.hasPending(),false);assert.match(f.ui.html(),/DEMO-001/);
});
test('account switch invalidates in-flight profile response and clears previous account',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);const f=fixture(path=>path==='/api/avatars'?Promise.resolve({personal:[],classes:[]}):pending);const first=f.ui.load();f.ui.setIdentity({account_id:'two',role:'student'});release(initial);await first;assert.doesNotMatch(f.ui.html(),/旧姓名|DEMO-001/);assert.equal(f.ui.hasPending(),false);
});
test('profile reports upload rejection without leaking server detail',()=>{assert.match(profileWriteMessage({status:413}),/2 MiB/);assert.doesNotMatch(profileWriteMessage({message:'sk-private'}),/sk-private/);});
test('save restores reload availability and owned keyboard focus, but never steals newer focus',async()=>{
  let release;const wait=new Promise(resolve=>release=resolve);let delay=false;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(!options)return initial;if(delay)await wait;return {...initial,version:2};});await f.ui.load();await f.submit();assert.equal(f.reload.disabled,false);assert.deepEqual(f.button.focused,{preventScroll:true});delete f.button.focused;delay=true;const save=f.submit();assert.equal(f.reload.disabled,true);f.handlers.focusin({target:{id:'elsewhere'}});release();await save;assert.equal(f.reload.disabled,false);assert.equal(f.button.focused,undefined);
});
test('staff profile labels its real role without an empty student DEMO row',async()=>{
  const f=fixture(async path=>path==='/api/avatars'?{personal:[],classes:[]}:{...initial,role:'staff',student_number:null,class_id:null});await f.ui.load();assert.match(f.ui.html(),/工作人员/);assert.doesNotMatch(f.ui.html(),/演示学号|>DEMO<|>班级</);assert.match(f.ui.html(),/profile-gender-value/);
});
test('student class avatar and gender use existing profile presentation',async()=>{
  const f=fixture(async path=>path==='/api/avatars'?{personal:[],classes:[]}:{...initial,gender:'female',class_avatar:{type:'preset',url:'/assets/avatars/class-book.png'}});await f.ui.load();assert.match(f.ui.html(),/class-book\.png/);assert.match(visibleCopy(f.ui.html()),/<dt>性别<\/dt><dd><span class="profile-gender-value">.*女<\/span><\/dd>/);
});
for(const status of [500,502,503,504,408])test(`profile committed before ${status} retains recovery snapshot and verifies instead of another write`,async()=>{
  let current={...initial},writes=0;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(!options)return current;writes++;current={...current,name:options.body.name,version:current.version+1};throw Object.assign(new Error('private upstream'),{status});});await f.ui.load();f.input('name','服务端已经保存');await f.submit();assert.equal(f.ui.hasPending(),true);assert.match(f.alert.textContent,/尚未确认/);f.input('name','不得覆盖');assert.match(f.ui.html(),/value="服务端已经保存"/);await f.submit();assert.equal(writes,1);assert.equal(f.updated.at(-1).name,'服务端已经保存');assert.equal(f.ui.hasPending(),false);
});

test('contacts are editable and explicitly cleared without changing read-only identity',async()=>{
  let body;const current={...initial,phone:'13800138000',email:'learner@example.test',dorm:'南4-203'};
  const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(!options)return current;body=options.body;return {...current,...body,phone:null,email:null,dorm:null,version:2};});
  await f.ui.load();assert.match(f.ui.html(),/id="profile-phone"[^>]*value="13800138000"/);assert.match(f.ui.html(),/邮箱只保存，不发送邮件/);
  f.input('phone','');f.input('email','');f.input('dorm','');await f.submit();
  assert.deepEqual({phone:body.phone,email:body.email,dorm:body.dorm},{phone:'',email:'',dorm:''});
  assert.equal(body.expected_version,1);assert.equal(body.student_number,undefined);assert.equal(body.class_id,undefined);
  assert.match(visibleCopy(f.ui.html()),/<dt>电话<\/dt><dd>未填写<\/dd>/);assert.match(f.ui.html(),/DEMO-001/);assert.equal(f.updated.at(-1).phone,null);
});

test('contact conflict and reload retain edits, escaped values and newer contact drafts',async()=>{
  let reads=0;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(options)throw Object.assign(new Error('private contact detail'),{status:409});reads++;return {...initial,version:reads,phone:'13800138000',email:'server@example.test',dorm:'南4-203'};});
  await f.ui.load();f.input('phone','13900139000');f.input('email','draft@example.test');f.input('dorm','北2栋301');await f.submit();await f.ui.load();
  assert.match(f.ui.html(),/value="13900139000"/);assert.match(f.ui.html(),/value="draft@example.test"/);assert.match(f.ui.html(),/value="北2栋301"/);
  f.input('dorm','<script>unsafe</script>');assert.doesNotMatch(f.ui.html(),/<script>/);assert.match(f.ui.html(),/&lt;script&gt;/);
});

test('contact save unknown result freezes original edit until checked and never writes twice',async()=>{
  let current={...initial,phone:null,email:null,dorm:null},writes=0;const f=fixture(async(path,options)=>{if(path==='/api/avatars')return {personal:[],classes:[]};if(!options)return current;writes++;current={...current,...options.body,version:2};throw new Error('response lost');});
  await f.ui.load();f.input('phone','13800138000');f.input('email','draft@example.test');f.input('dorm','南4-203');await f.submit();
  assert.equal(f.ui.hasPending(),true);f.input('phone','13900139000');assert.doesNotMatch(f.ui.html(),/13900139000/);
  await f.submit();assert.equal(writes,1);assert.equal(f.updated.at(-1).phone,'13800138000');assert.equal(f.ui.hasPending(),false);
  f.ui.setIdentity({account_id:'two',role:'student'});assert.doesNotMatch(f.ui.html(),/13800138000|draft@example.test|南4-203/);
});
