import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createRepairPilot } from '../dist/repair-pilot.js';

// Exercise the actual controller's event handlers without a browser or a DOM library.
const originalFormData = globalThis.FormData;
globalThis.FormData = class { constructor(form) { return Object.entries(form.data)[Symbol.iterator](); } };
after(() => { globalThis.FormData = originalFormData; });
const student = {dorm:'南湖 3 栋 512',phone:'13800138000'};
const payload = {device:'空调',location:student.dorm,description:'空调不制冷了',phone:student.phone};
const record = {id:'RP-test',student_id:'s1',...payload,status:'pending',created_at:'2026-10-09T10:00:00Z',updated_at:'2026-10-09T10:00:00Z',history:[{to_status:'pending',note:'学生确认提交',occurred_at:'2026-10-09T10:00:00Z'}]};
const apiError = (status,message,fields = []) => Object.assign(new Error(message),{status,fields});
function fixture(override = () => undefined) {
  const handlers = {}, nodes = new Map(), calls = [], notices = [];
  let dialog = '', actor = {id:'s1',role:'student'};
  const root = {addEventListener(type, handler) {handlers[type] = handler;},getElementById:id=>nodes.get(id),querySelector:()=>null};
  const request = async (path,options = {}) => {
    calls.push({path,...options});
    const overridden = await override(path,options);
    if (overridden !== undefined) return overridden;
    if (path === '/api/auth/session') return actor;
    if (path === '/api/repairs') return options.body ? record : [record];
    return record;
  };
  const ui = createRepairPilot({student,root,request,makeRequestId:()=> 'stable-request-01',render:()=>{},notify:(...args)=>notices.push(args),openDialog:html=>{dialog=html;},closeDialog:()=>{dialog='';}});
  const click = async (action,dataset = {}) => {const control={disabled:false,dataset:{action,...dataset}};await handlers.click({target:{closest:()=>control}});};
  const form = (id,data,dataset = {}) => {
    const submit={disabled:false}, message={textContent:'',id:'test-error'}, field={setAttribute(){},focus(){}};
    return {id,data,dataset,submit,message,querySelector:s=>s.startsWith('button') ? submit : s === '.field-message' ? message : field};
  };
  const input = (id,value,inForm=false) => handlers.input({target:{id,value,name:'description',closest:()=>inForm ? {} : null}});
  return {ui,calls,notices,nodes,click,form,input,get dialog(){return dialog;},setActor:a=>{actor=a;},submit:async f=>handlers.submit({target:f,preventDefault(){}})};
}

test('formal student page has description, form and own tickets; no CDK or role controls remain', async () => {
  const f=fixture();await f.ui.start();
  const html=f.ui.pageHTML();
  assert.match(html,/pilot-describe/);assert.match(html,/直接填写报修单/);assert.match(html,/我的工单/);
  assert.doesNotMatch(html,/Backend Pilot|pilot-code|pilot-login|SQLite/);
  assert.doesNotMatch(html,/pilot-settings|pilot-code|pilot-login|切换身份/);
});

test('fixed repair illustration belongs only to Student description, never form or Staff', async () => {
  const f=fixture();await f.ui.start();
  assert.equal((f.ui.pageHTML().match(/data-illustration="repair"/g)||[]).length,1);
  await f.click('pilot-form');assert.doesNotMatch(f.ui.pageHTML(),/data-illustration/);
  await f.click('pilot-describe-mode');assert.match(f.ui.formHTML(),/data-illustration="repair"/);
  f.setActor({id:'staff-1',role:'staff'});await f.ui.start();
  assert.doesNotMatch(f.ui.pageHTML(true),/data-illustration/);
  assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('both entries share editable draft; confirmation directly creates and failure retries identical snapshot', async () => {
  let fail=true;
  const f=fixture((path,options)=>{if(path==='/api/repairs'&&options.body&&fail)throw new Error('offline');});
  await f.ui.start();
  await f.submit(f.form('pilot-describe',{description:'南湖 3 栋 512 寝室空调不制冷了'}));
  assert.match(f.ui.formHTML(),/南湖 3 栋 512 寝室空调不制冷了/);
  await f.click('pilot-describe-mode');await f.click('pilot-form');
  assert.match(f.ui.formHTML(),/南湖 3 栋 512 寝室空调不制冷了/);
  await f.submit(f.form('pilot-repair-form',payload));
  assert.equal(f.calls.filter(c=>c.body&&c.path==='/api/repairs').length,1);
  assert.match(f.ui.formHTML(),/暂时无法提交/);assert.match(f.ui.formHTML(),/重试原提交/);
  fail=false;await f.submit(f.form('pilot-repair-form',payload));
  const writes=f.calls.filter(c=>c.path==='/api/repairs'&&c.body);
  assert.equal(writes.length,2);assert.deepEqual(writes[0].body,writes[1].body);
  assert.match(f.ui.formHTML(),/报修已提交/);
});

test('acknowledged create survives list failure and cannot accidentally create again', async () => {
  let listFails=false;
  const f=fixture((path,options)=>{if(path==='/api/repairs'){if(options.body){listFails=true;return record;}if(listFails)throw new Error('read offline');}});
  await f.ui.start();await f.click('pilot-form');await f.submit(f.form('pilot-repair-form',payload));
  assert.match(f.ui.formHTML(),/报修已提交/);assert.doesNotMatch(f.ui.formHTML(),/确认提交/);
  assert.match(f.ui.pageHTML(),/暂时无法加载工单/);assert.match(f.ui.pageHTML(),/上次读取/);
  await f.submit(f.form('pilot-repair-form',payload));assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,1);
});

test('switching entries before parsing preserves typed text and deliberate clearing', async () => {
  const f=fixture();await f.ui.start();
  f.input('pilot-description','寝室空调不制冷，请尽快检查');await f.click('pilot-form');
  assert.match(f.ui.formHTML(),/寝室空调不制冷，请尽快检查/);
  f.input('repair-detail','寝室空调漏水，需要检查',true);await f.click('pilot-describe-mode');
  assert.match(f.ui.formHTML(),/寝室空调漏水，需要检查/);
  f.input('pilot-description','寝室照明不亮，请检查');await f.click('pilot-form');
  assert.match(f.ui.formHTML(),/寝室照明不亮，请检查/);
  await f.click('pilot-form');f.input('repair-detail','',true);await f.click('pilot-describe-mode');
  assert.match(f.ui.formHTML(),/id="pilot-description"[^>]*><\/textarea>/);
  assert.doesNotMatch(f.ui.formHTML(),/寝室空调漏水，需要检查/);
  f.input('pilot-description','寝室网络断线了');f.input('pilot-description','');await f.click('pilot-form');
  assert.match(f.ui.formHTML(),/id="repair-detail"[^>]*><\/textarea>/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
});

test('network failure preserves identity/cache and is never misrepresented as empty or signed out', async () => {
  let offline=false;const f=fixture(()=>{if(offline)throw new Error('offline');});
  await f.ui.start();offline=true;await f.ui.start();
  assert.match(f.ui.pageHTML(),/pilot-describe/);assert.match(f.ui.pageHTML(),/上次读取/);
  assert.doesNotMatch(f.ui.pageHTML(),/还没有报修工单|开始前，确认/);
});

test('Student cannot see Staff records/actions and Staff cannot see student creation', async () => {
  const f=fixture();await f.ui.start();
  assert.doesNotMatch(f.ui.pageHTML(true),/RP-test|pilot-transition|pilot-describe/);
  await f.click('pilot-detail',{id:record.id});assert.doesNotMatch(f.dialog,/pilot-transition/);
  f.setActor({id:'f1',role:'staff'});await f.ui.start();
  assert.doesNotMatch(f.ui.pageHTML(),/pilot-describe|RP-test/);
  assert.doesNotMatch(f.ui.pageHTML(true),/pilot-describe|直接填写报修单/);
  await f.click('pilot-detail',{id:record.id});assert.match(f.dialog,/pilot-transition/);
});

test('Staff conflict preserves note and disables resubmit until an explicit detail refresh', async () => {
  const f=fixture((path)=>{if(path.endsWith('/transitions'))throw apiError(409,'stale');});
  f.setActor({id:'f1',role:'staff'});await f.ui.start();
  const form=f.form('pilot-transition',{note:'我填写的维修备注'},{id:record.id,status:'pending'});
  await f.submit(form);assert.match(form.message.textContent,/备注已保留.*刷新/);assert.equal(form.submit.disabled,true);
  assert.equal(form.data.note,'我填写的维修备注');await f.submit(form);
  assert.equal(f.calls.filter(c=>c.path.endsWith('/transitions')).length,1);
  f.nodes.set('pilot-note',{value:form.data.note});await f.click('pilot-detail-refresh',{id:record.id});
  assert.equal(f.nodes.get('pilot-note').value,form.data.note);
  assert.equal(f.calls.filter(c=>c.path.endsWith('/transitions')).length,1);
});

test('expired session and same-owner login keep failed create snapshot and request id', async () => {
  let expired=false;
  const f=fixture((path,options)=>{if(expired&&path==='/api/auth/session'&&!options.body)throw apiError(401,'expired');if(path==='/api/repairs'&&options.body)throw new Error('offline');});
  await f.ui.start();await f.click('pilot-form');await f.submit(f.form('pilot-repair-form',payload));
  expired=true;await f.ui.start();assert.match(f.ui.pageHTML(),/登录已失效/);
  expired=false;await f.ui.start();
  await f.submit(f.form('pilot-repair-form',payload));
  const writes=f.calls.filter(c=>c.path==='/api/repairs'&&c.body);assert.deepEqual(writes[0].body,writes[1].body);
});

test('server validation returns to editable form with associated invalid field', async () => {
  const f=fixture((path,options)=>{if(path==='/api/repairs'&&options.body)throw apiError(422,'寝室地点格式错误',['location']);});
  await f.ui.start();await f.click('pilot-form');await f.submit(f.form('pilot-repair-form',payload));
  assert.match(f.ui.formHTML(),/name="location"[^>]*aria-describedby="pilot-hint-location"[^>]*aria-invalid="true"/);
  assert.match(f.ui.formHTML(),/请填写寝室楼栋及房间号/);assert.match(f.ui.formHTML(),/空调不制冷了/);
});

test('explicit logout clears previous student draft while session expiry can preserve same-owner retry', async () => {
  const f=fixture();await f.ui.start();f.input('仅第一学生的草稿');await f.click('pilot-form');
  f.ui.signOut(true);f.setActor({id:'s2',role:'student'});await f.ui.start();
  assert.doesNotMatch(f.ui.formHTML(),/仅第一学生的草稿/);assert.match(f.ui.formHTML(),/pilot-describe/);
});
