import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAdministrationUI,administrationErrors,administrationDate} from '../dist/administration.js';

const student={account_id:'student-a',role:'student',display_name:'陈同学',username:'student-a'};
const staff={account_id:'staff-a',role:'staff',display_name:'周老师',username:'staff-a'};
const fields={material:'在读证明',language:'中文',purpose:'实习申请'};
const record={id:'AP-example',...fields,status:'review',version:1,applicant_name:'陈同学',created_at:'2026-10-10T23:20:00Z',updated_at:'2026-10-10T23:20:00Z',history:[{to_status:'review',version:1,...fields,note:'学生确认申请',actor_name:'陈同学',occurred_at:'2026-10-10T23:20:00Z'}]};
const failure=status=>Object.assign(new Error('secret internal failure'),{status});
function fixture(override=()=>undefined) {
  const handlers={},calls=[],notices=[],nodes=new Map();let dialog='',sequence=0,navigation='';
  const request=async(path,options={})=>{
    calls.push({path,...options});const custom=await override(path,options);if(custom!==undefined)return custom;
    if(path==='/api/administration/precheck')return {valid:true,checks:[]};
    if(path==='/api/administration/matches')return {service:'enrollment',candidates:[],purpose:'实习申请',language:'中文',missing_fields:[],uncertain_fields:[],status:'ready',request_version:options.body.request_version,origin:'online_ai'};
    if(path==='/api/administration/applications')return options.body?record:[];
    if(path.endsWith('/resubmissions'))return {...record,version:3,updated_at:'2026-10-11T03:30:00Z'};
    if(path.endsWith('/reviews'))return {...record,status:options.body.status,version:2};
    return record;
  };
  const root={addEventListener:(name,fn)=>handlers[name]=fn,getElementById:id=>nodes.get(id),querySelector:()=>null};
  const ui=createAdministrationUI({root,request,notify:(...args)=>notices.push(args),openDialog:html=>dialog=html,closeDialog:()=>dialog='',navigate:r=>navigation=r,makeRequestId:()=>`request-${++sequence}`});
  const click=async(action,data={})=>handlers.click({target:{closest:()=>({dataset:{action,...data},disabled:false})}});
  const input=(id,value,catalog=false)=>{nodes.set(id,{value});handlers.input({target:{id,value,closest:()=>catalog?{id:'admin-query'}:null}});};
  const choose=()=>{ui.setIdentity(student);ui.choose('enrollment',{purpose:'实习申请'});};
  return {ui,calls,notices,nodes,root,click,input,choose,get dialog(){return dialog?ui.detailHTML():'';},get navigation(){return navigation;}};
}
const waitUntil=async predicate=>{for(let i=0;i<40&&!predicate();i++)await Promise.resolve();assert.ok(predicate());};
const writes=f=>f.calls.filter(c=>c.body&&c.path!=='/api/administration/precheck'&&c.path!=='/api/administration/matches');

test('deterministic form rules and Beijing display do not fabricate applicant metadata',()=>{
  assert.deepEqual(administrationErrors(fields),{material:'',language:'',purpose:''});
  assert.ok(administrationErrors({...fields,purpose:' 一 '}).purpose);
  assert.ok(administrationErrors({...fields,purpose:'x'.repeat(101)}).purpose);
  assert.ok(administrationErrors({...fields,language:'法文'}).language);
  assert.equal(administrationDate(record.created_at),'10/11 07:20');
  const f=fixture();f.choose();assert.match(f.ui.formHTML(),/陈同学.*student-a/);
  assert.doesNotMatch(f.ui.formHTML(),/学号|专业|request_id|AP-example/);
  assert.match(f.ui.formHTML(),/确认申请/);
  assert.equal((f.ui.workspaceHTML().match(/id="adm-workspace"/g)||[]).length,1);
});

test('initial loading, true empty, read failure retention and recovery are distinct',async()=>{
  let mode='slow',resolveRead;
  const f=fixture(path=>{if(path==='/api/administration/applications'){if(mode==='slow')return new Promise(r=>resolveRead=r);if(mode==='offline')throw failure(503);return mode==='empty'?[]:[record];}});
  f.ui.setIdentity(student);assert.match(f.ui.listHTML(),/正在读取申请记录/);assert.doesNotMatch(f.ui.listHTML(),/还没有材料申请/);
  assert.equal((f.ui.listHTML().match(/正在读取申请记录/g)||[]).length,1);
  const initial=f.ui.start();await waitUntil(()=>resolveRead);
  assert.match(f.ui.listHTML(),/aria-busy="true"/);assert.equal((f.ui.listHTML().match(/正在读取申请记录/g)||[]).length,1);resolveRead([]);await initial;assert.match(f.ui.listHTML(),/还没有材料申请/);
  mode='ready';await f.ui.start();assert.match(f.ui.listHTML(),/实习申请/);
  mode='offline';await f.ui.start();assert.match(f.ui.listHTML(),/显示上次读取的信息/);assert.match(f.ui.listHTML(),/实习申请/);assert.doesNotMatch(f.ui.listHTML(),/secret internal/);
  mode='empty';await f.ui.start();assert.match(f.ui.listHTML(),/还没有材料申请/);assert.doesNotMatch(f.ui.listHTML(),/显示上次读取的信息/);
  assert.equal(writes(f).length,0);
});

test('create requires valid editable fields and successful server precheck before the single write',async()=>{
  const f=fixture();f.ui.setIdentity(student);f.ui.choose('enrollment');await f.ui.submit();assert.equal(f.calls.length,0);
  assert.match(f.ui.formHTML(),/请填写 2–100 字/);f.input('adm-purpose','  实习申请  ');await f.ui.submit();
  assert.equal(writes(f).length,1);assert.equal(writes(f)[0].body.purpose,'实习申请');
  assert.equal(f.calls[0].path,'/api/administration/precheck');assert.match(f.ui.formHTML(),/申请已提交/);
  assert.doesNotMatch(f.ui.formHTML(),/request-|AP-example.*北京时间/);
  const blocked=fixture(path=>path==='/api/administration/precheck'?{valid:false}:undefined);blocked.choose();await blocked.ui.submit();assert.equal(writes(blocked).length,0);
});

test('focused draft textarea is retained without assigning its value or resetting selection while typing',()=>{
  const f=fixture();f.choose();let assignments=0;
  const textarea={nodeType:1,nodeName:'TEXTAREA',tagName:'TEXTAREA',attributes:[],selectionStart:3,selectionEnd:3,
    get value(){return '我的用途';},set value(_){assignments++;},getAttribute:()=>null,
    replaceWith:()=>assert.fail('typing must not replace the draft input')};
  f.root.activeElement=textarea;
  f.root.querySelector=selector=>selector==='#adm-workspace'?textarea:null;
  f.root.createElement=()=>{let html='';return {set innerHTML(value){html=value;},querySelector:selector=>selector==='#adm-workspace'?{
    nodeType:1,nodeName:'TEXTAREA',tagName:'TEXTAREA',attributes:[],value:html.match(/id="adm-purpose"[^>]*>([^<]*)/)[1],getAttribute:()=>null
  }:null};};
  f.input('adm-purpose','我的用途');
  assert.equal(f.root.activeElement,textarea);assert.equal(assignments,0);
  assert.equal(textarea.selectionStart,3);assert.equal(textarea.selectionEnd,3);
});

test('double click locks the precheck and write snapshot; failed reads cannot negate known creation success',async()=>{
  let release;
  const f=fixture((path,options)=>{if(path==='/api/administration/precheck')return new Promise(r=>release=r);if(path==='/api/administration/applications'&&!options.body)throw failure(503);});
  f.choose();const submit=f.ui.submit();await waitUntil(()=>release);assert.equal(f.ui.isBusy(),true);
  await f.ui.submit();release({valid:true});await submit;
  assert.equal(writes(f).length,1);assert.match(f.ui.formHTML(),/申请已提交/);
  assert.ok(f.notices.some(n=>n[0].includes('申请已提交，列表更新失败')));
});

test('unknown write response preserves the original request key and payload, rejects edits and new choices',async()=>{
  let attempt=0;
  const f=fixture((path,options)=>{if(path==='/api/administration/applications'&&options.body&&++attempt===1)throw failure(503);});
  f.choose();await f.ui.submit();assert.match(f.ui.formHTML(),/尚未确认提交结果/);assert.equal(f.ui.isBusy(),true);
  const first=writes(f)[0].body;f.input('adm-purpose','不同用途');assert.equal(f.ui.choose('transcript'),false);
  await f.ui.submit();assert.deepEqual(writes(f)[1].body,first);assert.equal(f.calls.filter(c=>c.path.endsWith('precheck')).length,1);
  assert.equal(f.ui.isBusy(),false);assert.match(f.ui.formHTML(),/申请已提交/);
});

test('known field/duplicate conflict unlocks draft and preserves original input without Mock writes',async()=>{
  const f=fixture((path,options)=>{if(path==='/api/administration/applications'&&options.body)throw failure(409);});
  f.choose();await f.ui.submit();assert.equal(f.ui.isBusy(),false);assert.match(f.ui.formHTML(),/已有未结束申请/);assert.match(f.ui.formHTML(),/实习申请/);
  assert.equal(f.ui.choose('transcript'),true);
});

test('AI parsing only reads, retains incomplete fields and distinguishes unsupported/invalid/failure',async()=>{
  const f=fixture((path,options)=>path.endsWith('matches')?{service:'enrollment',candidates:[],purpose:null,language:null,missing_fields:['purpose','language'],uncertain_fields:[],status:'needs_review',request_version:options.body.request_version}:undefined);
  f.ui.setIdentity(student);await f.ui.match('实习需要在读证明');assert.equal(writes(f).length,0);
  assert.match(f.ui.workspaceHTML(),/原始描述/);assert.match(f.ui.formHTML(),/请补充此项/);assert.doesNotMatch(f.ui.formHTML(),/<option value="中文" selected/);
  for(const status of ['out_of_scope','invalid_input']) {
    const g=fixture(path=>path.endsWith('matches')?{service:null,candidates:[],status}:undefined);g.ui.setIdentity(student);await g.ui.match('帮我办理');
    assert.match(g.ui.workspaceHTML(),status==='out_of_scope'?/目前仅支持/:/请描述需要/);assert.doesNotMatch(g.ui.formHTML(),/确认申请/);
  }
  const h=fixture(path=>{if(path.endsWith('matches'))throw failure(503);});h.ui.setIdentity(student);await h.ui.match('申请成绩单');
  assert.match(h.ui.workspaceHTML(),/原文已保留/);assert.match(h.ui.workspaceHTML(),/申请成绩单/);assert.equal(h.ui.choose('transcript'),true);
});

test('ambiguous match requires explicit material choice and retains extracted reliable fields',async()=>{
  const f=fixture(path=>path.endsWith('matches')?{service:null,candidates:['enrollment','status'],language:'英文',purpose:'签证申请',status:'needs_review'}:undefined);
  f.ui.setIdentity(student);await f.ui.match('在读和学籍证明用于签证');assert.match(f.ui.workspaceHTML(),/请确认本次需要/);assert.doesNotMatch(f.ui.formHTML(),/确认申请/);
  await f.click('adm-choose',{service:'status'});assert.match(f.ui.formHTML(),/学籍证明.*selected|selected.*学籍证明/);assert.match(f.ui.formHTML(),/签证申请/);
  assert.equal(writes(f).length,0);
});

test('unknown AI language stays blank after candidate selection; direct material choice defaults to Chinese',async()=>{
  const f=fixture(path=>path.endsWith('matches')?{service:null,candidates:['enrollment','status'],language:null,purpose:'签证申请',status:'needs_review'}:undefined);
  f.ui.setIdentity(student);await f.ui.match('我需要证明');await f.click('adm-choose',{id:'status'});
  assert.match(f.ui.formHTML(),/<option value=""[^>]*>请选择语言<\/option>/);assert.doesNotMatch(f.ui.formHTML(),/<option value="中文" selected/);
  f.ui.choose('enrollment');assert.match(f.ui.formHTML(),/<option value="中文" selected[^>]*>中文<\/option>/);
});

test('AI double-click is ignored, editing the real catalog input invalidates the old generation',async()=>{
  let release;
  const f=fixture(path=>path.endsWith('matches')?new Promise(r=>release=r):undefined);f.ui.setIdentity(student);
  const first=f.ui.match('需要成绩单');await waitUntil(()=>release);await f.ui.match('需要成绩单');assert.equal(f.calls.length,1);
  // The catalog input has no adm-original ID; it belongs to the existing admin-query form.
  f.input('query','需要学籍证明',true);
  release({service:'transcript',purpose:'迟到字段',language:'英文',status:'ready'});await first;
  assert.doesNotMatch(f.ui.formHTML(),/迟到字段/);
  assert.equal(writes(f).length,0);
});

for(const action of ['original','form','choose','account'])test(`late AI response cannot overwrite after ${action} change`,async()=>{
  let release;
  const f=fixture(path=>path.endsWith('matches')?new Promise(r=>release=r):undefined);f.choose();const match=f.ui.match('需要成绩单');await waitUntil(()=>release);
  if(action==='original')f.input('adm-original','需要在读证明');
  if(action==='form')f.input('adm-purpose','我编辑后的用途');
  if(action==='choose')f.ui.choose('status',{purpose:'其他用途'});
  if(action==='account')f.ui.setIdentity({...student,account_id:'student-b',display_name:'另一同学'});
  release({service:'transcript',language:'英文',purpose:'迟到内容',status:'ready'});await match;
  assert.doesNotMatch(f.ui.formHTML(),/迟到内容/);
  if(action==='form')assert.match(f.ui.formHTML(),/我编辑后的用途/);
});

test('account switch clears private records and ignores old reads and write success',async()=>{
  let releaseRead,releaseWrite;
  const f=fixture((path,options)=>{
    if(path==='/api/administration/applications')return options.body?new Promise(r=>releaseWrite=r):new Promise(r=>releaseRead=r);
  });f.choose();const read=f.ui.start();await waitUntil(()=>releaseRead);const write=f.ui.submit();await waitUntil(()=>releaseWrite);
  f.ui.setIdentity({...student,account_id:'student-b',display_name:'另一同学'});
  releaseRead([record]);releaseWrite(record);await Promise.all([read,write]);
  assert.doesNotMatch(f.ui.listHTML(),/实习申请/);assert.doesNotMatch(f.ui.formHTML(),/申请已提交/);assert.equal(f.ui.isBusy(),false);
});

test('returned application edits and resubmits the original record with version protection',async()=>{
  const returned={...record,status:'returned',version:2,history:[...record.history,{...record.history[0],to_status:'returned',note:'请补充用途',version:2}]};
  const f=fixture(path=>path===`/api/administration/applications/${record.id}`?returned:undefined);f.ui.setIdentity(student);await f.ui.openDetail(record.id);
  assert.match(f.dialog,/退回原因/);assert.match(f.dialog,/修改并重提/);await f.click('adm-resubmit');assert.equal(f.navigation,'materials');assert.match(f.ui.formHTML(),/确认重提/);
  f.input('adm-purpose','补充后用途');await f.ui.submit();const write=writes(f)[0];assert.ok(write.path.endsWith(`${record.id}/resubmissions`));
  assert.equal(write.body.expected_version,2);assert.equal(write.body.expected_status,'returned');assert.equal(write.body.purpose,'补充后用途');
  assert.match(f.ui.formHTML(),/11:30/);assert.doesNotMatch(f.ui.formHTML(),/07:20/,'resubmission feedback uses the new submission time, not the original creation time');
});

test('returned form receives focus after animated dialog close, not before shared opener restoration',async()=>{
  const returned={...record,status:'returned',version:2};
  const f=fixture(path=>path===`/api/administration/applications/${record.id}`?returned:undefined);
  const closeListeners=[];let focus='dialog';
  const modal={open:true,addEventListener:(type,listener,options)=>{assert.equal(type,'close');assert.equal(options.once,true);closeListeners.push(listener);}};
  f.nodes.set('dialog',modal);f.nodes.set('adm-purpose',{value:record.purpose,focus:()=>focus='purpose'});
  f.ui.setIdentity(student);await f.ui.openDetail(record.id);await f.click('adm-resubmit');
  assert.equal(focus,'dialog','the exit animation has not closed its modal yet');
  modal.open=false;focus='main'; // Shared close listener runs first and restores the opener.
  closeListeners.forEach(listener=>listener());await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(focus,'purpose');assert.equal(f.navigation,'materials');
});

test('late close event after an account switch does not focus the prior private draft',async()=>{
  const f=fixture(path=>path===`/api/administration/applications/${record.id}`?{...record,status:'returned',version:2}:undefined);
  let listener,focused=false;
  const modal={open:true,addEventListener:(_,fn)=>listener=fn};f.nodes.set('dialog',modal);
  f.nodes.set('adm-purpose',{value:record.purpose,focus:()=>focused=true});f.ui.setIdentity(student);
  await f.ui.openDetail(record.id);await f.click('adm-resubmit');f.ui.setIdentity({...student,account_id:'student-b'});
  modal.open=false;listener();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(focused,false);
});

test('Staff actions require notes, version protection and lock double clicks; conflict requires explicit read',async()=>{
  let release;const f=fixture(path=>{if(path.endsWith('reviews'))return new Promise((_,r)=>release=r);});f.ui.setIdentity(staff);await f.ui.openDetail(record.id);
  assert.doesNotMatch(f.ui.formHTML(),/确认申请/);await f.click('adm-review',{status:'approved'});assert.equal(writes(f).length,0);
  f.input('adm-review-note','请核对用途');const action=f.click('adm-review',{status:'returned'});await waitUntil(()=>release);
  await f.click('adm-review',{status:'approved'});assert.equal(writes(f).length,1);assert.equal(writes(f)[0].body.expected_version,1);
  release(failure(409));await action;assert.match(f.dialog,/请刷新后重新核对/);assert.match(f.dialog,/请核对用途/);
  await f.click('adm-review',{status:'approved'});assert.equal(writes(f).length,1);
  await f.click('adm-detail-refresh');assert.doesNotMatch(f.dialog,/不会自动重试审核/);
});

test('approved result is read-only, no fake download or resubmission; history errors are not empty histories',async()=>{
  let offline=false;
  const f=fixture(path=>{if(path.endsWith(record.id)){if(offline)throw failure(503);return {...record,status:'approved'};}});
  f.ui.setIdentity(student);await f.ui.openDetail(record.id);assert.match(f.dialog,/不签发真实学校证明/);assert.doesNotMatch(f.dialog,/修改并重提|下载|adm-review-note/);
  offline=true;await f.click('adm-detail-refresh');assert.match(f.dialog,/显示上次读取的信息/);assert.match(f.dialog,/学生确认申请/);
});

test('all task-owned dynamic text is escaped and module has no Mock/credential/storage dependency',async()=>{
  const malicious={...record,purpose:'<img src=x onerror=alert(1)>',applicant_name:'<script>bad</script>'};
  const f=fixture(path=>path.endsWith(record.id)?malicious:path==='/api/administration/applications'?[malicious]:undefined);
  f.ui.setIdentity(student);await f.ui.start();await f.ui.openDetail(record.id);
  assert.doesNotMatch(f.dialog,/<img|<script>/);assert.match(f.dialog,/&lt;img/);assert.match(f.ui.listHTML(),/&lt;img/);
  const source=readFileSync(new URL('../dist/administration.js',import.meta.url),'utf8');assert.doesNotMatch(source,/localStorage|config\.local|api_key|from ['"]\.\/model/);
});
