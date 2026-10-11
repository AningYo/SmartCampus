import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {createRepairPilot} from '../dist/repair-pilot.js';
import {createAdministrationUI} from '../dist/administration.js';

const nativeFormData=globalThis.FormData;
globalThis.FormData=class{constructor(form){return Object.entries(form.data)[Symbol.iterator]();}};
after(()=>{globalThis.FormData=nativeFormData;});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const actor={id:'student-one',account_id:'student-one',role:'student',display_name:'合成学生'};
const repairFields={device:'空调',location:'南区4栋203',description:'空调震动噪声大',phone:'13800138000'};
const materialFields={material:'成绩单',language:'英文',purpose:'交换申请'};
function fixture(kind,override=()=>undefined){
  const events={},calls=[],nodes=new Map();let rendered=0,changed=0,dialog='',navigation='',currentActor=actor;
  const root={addEventListener:(type,fn)=>events[type]=fn,getElementById:id=>nodes.get(id),querySelector:()=>null};
  const request=async(path,options={})=>{
    calls.push({path,...options});const custom=await override(path,options);if(custom!==undefined)return custom;
    if(path==='/api/auth/session')return currentActor;
    if(path==='/api/repair-parses')return {...repairFields,status:'ready',origin:'online_ai',missing_fields:[],uncertain_fields:[],request_version:options.body.request_version};
    if(path==='/api/repairs')return options.body?{id:'RP-home',student_id:currentActor.id,...repairFields,status:'pending',created_at:'2026-10-11T03:00:00Z',history:[]}:[];
    if(path==='/api/administration/matches')return {service:'transcript',...materialFields,status:'ready',missing_fields:[],uncertain_fields:[],request_version:options.body.request_version};
    if(path==='/api/administration/precheck')return {valid:true};
    if(path==='/api/administration/applications')return options.body?{id:'AP-home',...materialFields,status:'review',version:1,updated_at:'2026-10-11T03:00:00Z',history:[]}:[];
    return {id:'AP-returned',...materialFields,status:'returned',version:2,updated_at:'2026-10-11T03:00:00Z',history:[{to_status:'returned',actor_name:'合成Staff',note:'请补充用途',occurred_at:'2026-10-11T03:00:00Z',...materialFields}]};
  };
  const ui=kind==='repair'?createRepairPilot({root,request,student:{phone:repairFields.phone},currentView:()=> '#home',render:()=>rendered++,onHomeUpdate:()=>rendered++,onHomeChange:()=>changed++,notify:()=>{},openDialog:html=>dialog=html,closeDialog:()=>dialog='',makeRequestId:()=> 'repair-stable'}):createAdministrationUI({root,request,onHomeUpdate:()=>rendered++,onHomeChange:()=>changed++,openDialog:html=>dialog=html,closeDialog:()=>dialog='',navigate:r=>navigation=r,makeRequestId:()=> 'material-stable'});
  if(kind==='material')ui.setIdentity(actor);
  const click=(action,data={})=>events.click({target:{closest:()=>({disabled:false,dataset:{action,...data}})}});
  const input=(id,value,name='description')=>{nodes.set(id,{value});events.input({target:{id,value,name,closest:()=>id==='repair-detail'?{}:null}});};
  const submit=(id,data={})=>events.submit({target:{id,data,querySelector:()=>null},preventDefault(){}});
  return {ui,calls,nodes,click,input,submit,get dialog(){return dialog;},get navigation(){return navigation;},get rendered(){return rendered;},get changed(){return changed;},setActor(next){currentActor=next;}};
}
const tickUntil=async predicate=>{for(let n=0;n<50&&!predicate();n++)await Promise.resolve();assert.ok(predicate());};
const writes=f=>f.calls.filter(c=>c.body&&['/api/repairs','/api/administration/applications'].includes(c.path)||c.path.endsWith('/resubmissions'));

test('home repair automatically parses once, shares editable fields and writes only on confirmation',async()=>{
  const f=fixture('repair');await f.ui.openHome({text:'南4-203空调震动噪声大'});
  assert.equal(f.ui.homeActive(),true);assert.match(f.ui.homeHTML(),/核对报修信息/);assert.equal(writes(f).length,0);
  f.ui.leaveHome();assert.equal(f.ui.homeActive(),false);await f.ui.openHome({text:'南4-203空调震动噪声大'});
  assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,1);
  f.input('repair-detail','本人核对后的空调震动噪声', 'description');assert.match(f.ui.formHTML(),/本人核对后的空调震动噪声/);
  await f.submit('pilot-repair-form',{...repairFields,description:'本人核对后的空调震动噪声'});
  assert.equal(writes(f).length,1);assert.match(f.ui.homeHTML(),/报修已提交/);assert.equal(f.navigation,'');
});
test('home repair new text never silently overwrites existing form; explicit replacement parses once',async()=>{
  const f=fixture('repair');await f.ui.openHome({text:'南4-203空调噪声'});f.input('repair-detail','已编辑的旧草稿','description');
  await f.ui.openHome({text:'寝室灯闪烁'});assert.match(f.ui.homeHTML(),/已有报修信息待核对/);assert.match(f.ui.homeHTML(),/已编辑的旧草稿/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,1);
  await f.click('pilot-home-keep');assert.doesNotMatch(f.ui.homeHTML(),/已有报修信息待核对/);
  await f.ui.openHome({text:'新的灯故障'});await f.click('pilot-home-replace');assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,2);assert.equal(writes(f).length,0);
});
test('home repair late parse after leaving does not replace shared draft or start another request',async()=>{
  const pending=deferred();const f=fixture('repair',path=>path==='/api/repair-parses'?pending.promise:undefined);
  const open=f.ui.openHome({text:'空调噪声大'});await tickUntil(()=>f.calls.some(c=>c.path==='/api/repair-parses'));
  f.ui.leaveHome();const parse=f.calls.find(c=>c.path==='/api/repair-parses');pending.resolve({...repairFields,status:'ready',origin:'online_ai',missing_fields:[],uncertain_fields:[],request_version:parse.body.request_version});await open;
  assert.doesNotMatch(f.ui.formHTML(),/pilot-repair-form/);await f.ui.openHome({text:'空调噪声大'});assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,1);
  assert.match(f.ui.homeHTML(),/空调噪声大/);assert.equal(writes(f).length,0);
});
test('home repair unknown write survives leaving and new demand, empty disabled-field retry uses original snapshot',async()=>{
  let offline=true;const f=fixture('repair',(path,options)=>{if(path==='/api/repairs'&&options.body&&offline)throw Error('offline');});
  await f.ui.openHome({text:'南4-203空调噪声大'});await f.submit('pilot-repair-form',repairFields);
  f.ui.leaveHome();await f.ui.openHome({text:'寝室新的灯故障'});assert.match(f.ui.homeHTML(),/上次提交结果尚未确认/);assert.match(f.ui.homeHTML(),/<fieldset[^>]*disabled/);
  await f.click('pilot-home-replace');assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,1);
  offline=false;await f.submit('pilot-repair-form',{});assert.deepEqual(writes(f)[0].body,writes(f)[1].body);assert.match(f.ui.homeHTML(),/报修已提交/);
});
test('home material auto matching uses same fields and submission; duplicate open does not call model again',async()=>{
  const f=fixture('material');await f.ui.openHome({text:'交换申请英文成绩单'});assert.match(f.ui.homeHTML(),/核对申请信息/);assert.equal(writes(f).length,0);
  f.ui.leaveHome();await f.ui.openHome({text:'交换申请英文成绩单'});assert.equal(f.calls.filter(c=>c.path==='/api/administration/matches').length,1);
  await f.ui.submit();assert.equal(writes(f).length,1);assert.match(f.ui.homeHTML(),/申请已提交/);assert.equal(f.navigation,'');
});
test('home material AI failure retains original, offers retry and manual choice without duplicated identifiers',async()=>{
  const f=fixture('material',path=>{if(path==='/api/administration/matches')throw Error('offline');});await f.ui.openHome({text:'需要英文成绩单'});
  const html=f.ui.homeHTML();assert.match(html,/原文已保留/);assert.match(html,/需要英文成绩单/);assert.match(html,/adm-choose/);
  assert.equal((html.match(/id="adm-match-result"/g)||[]).length,1);f.ui.choose('status');assert.match(f.ui.homeHTML(),/学籍证明/);assert.equal(writes(f).length,0);
});
test('home material preserves edits, unknown snapshot and request key across hosts and rejects new-demand replacement',async()=>{
  let offline=true;const f=fixture('material',(path,options)=>{if(path==='/api/administration/applications'&&options.body&&offline)throw Error('offline');});
  await f.ui.openHome({text:'英文成绩单用于交换'});f.input('adm-purpose','用户编辑的用途','purpose');await f.ui.submit();
  f.ui.leaveHome();await f.ui.openHome({text:'改申请在读证明'});assert.match(f.ui.homeHTML(),/用户编辑的用途/);assert.match(f.ui.homeHTML(),/上次提交结果尚未确认/);
  await f.click('adm-home-replace');assert.equal(f.calls.filter(c=>c.path==='/api/administration/matches').length,1);
  offline=false;await f.ui.submit();assert.deepEqual(writes(f)[0].body,writes(f)[1].body);assert.match(f.ui.homeHTML(),/申请已提交/);
});
test('returned material opens inline history and prepares resubmission without navigating from home',async()=>{
  const f=fixture('material');await f.ui.openHome({id:'AP-returned',mode:'detail'});assert.match(f.ui.detailHTML(),/请补充用途/);await f.click('adm-resubmit');
  assert.equal(f.navigation,'');assert.match(f.ui.homeHTML(),/修改并重提/);f.input('adm-purpose','交换项目甲申请','purpose');await f.ui.submit();
  const write=f.calls.find(c=>c.path.endsWith('/resubmissions'));assert.equal(write.path,'/api/administration/applications/AP-returned/resubmissions');assert.equal(write.body.expected_version,2);assert.equal(write.body.expected_status,'returned');
});
test('material late model response and account changes cannot revive previous account fields',async()=>{
  const pending=deferred();const f=fixture('material',path=>path==='/api/administration/matches'?pending.promise:undefined);const open=f.ui.openHome({text:'交换申请英文成绩单'});
  await tickUntil(()=>f.calls.some(c=>c.path==='/api/administration/matches'));f.ui.leaveHome();f.ui.setIdentity({...actor,id:'student-two',account_id:'student-two'});pending.resolve({service:'transcript',language:'英文',purpose:'交换申请',status:'ready'});await open;
  assert.doesNotMatch(f.ui.homeHTML(),/交换申请|核对申请信息/);assert.equal(writes(f).length,0);
});

for(const kind of ['repair','material'])test(`home ${kind} acknowledged success allows a new explicit demand without treating the completed draft as unfinished`,async()=>{
  const f=fixture(kind);await f.ui.openHome({text:kind==='repair'?'南4-203空调噪声':'交换申请英文成绩单'});
  if(kind==='repair')await f.submit('pilot-repair-form',repairFields);else await f.ui.submit();
  await f.ui.openHome({text:kind==='repair'?'南4-204空调震动':'实习需要英文成绩单'});
  assert.doesNotMatch(f.ui.homeHTML(),/已有.*待核对/);assert.equal(f.calls.filter(c=>c.path===(kind==='repair'?'/api/repair-parses':'/api/administration/matches')).length,2);assert.equal(writes(f).length,1);
});

test('leaving and re-entering during repair session read cannot let the older home request begin parsing',async()=>{
  const pending=deferred();let n=0;const f=fixture('repair',path=>path==='/api/auth/session'&&++n===1?pending.promise:undefined);
  const first=f.ui.openHome({text:'旧的寝室空调故障'});await tickUntil(()=>f.calls.some(c=>c.path==='/api/auth/session'));
  f.ui.leaveHome();await f.ui.openHome({text:'新的寝室空调故障'});pending.resolve(actor);await first;
  const parses=f.calls.filter(c=>c.path==='/api/repair-parses');assert.equal(parses.length,1);assert.equal(parses[0].body.text,'新的寝室空调故障');
});

for(const kind of ['repair','material'])test(`home ${kind} change notification fires only on acknowledged creation; pending snapshot is publicly observable`,async()=>{
  let offline=true;const f=fixture(kind,(path,options)=>{if(options.body&&path===(kind==='repair'?'/api/repairs':'/api/administration/applications')&&offline)throw Error('offline');});
  await f.ui.openHome({text:kind==='repair'?'南4-203空调噪声':'交换申请英文成绩单'});assert.equal(f.changed,0);assert.equal(f.ui.hasPending(),false);
  if(kind==='repair')await f.submit('pilot-repair-form',repairFields);else await f.ui.submit();
  assert.equal(f.changed,0);assert.equal(f.ui.hasPending(),true);
  offline=false;if(kind==='repair')await f.submit('pilot-repair-form',{});else await f.ui.submit();
  assert.equal(f.changed,1);assert.equal(f.ui.hasPending(),false);
  if(kind==='repair')await f.ui.start();else await f.ui.start();assert.equal(f.changed,1);
});

for(const kind of ['repair','material'])test(`home ${kind} top-level description edit cancels only pending parse and preserves the original for manual recovery`,async()=>{
  const pending=deferred(),parsePath=kind==='repair'?'/api/repair-parses':'/api/administration/matches';
  const f=fixture(kind,path=>path===parsePath?pending.promise:undefined);const open=f.ui.openHome({text:'用户原来的完整需求'});
  await tickUntil(()=>f.calls.some(c=>c.path===parsePath));f.ui.cancelHomeParsing();
  assert.equal(f.ui.homeActive(),true);assert.match(f.ui.homeHTML(),/整理已取消/);assert.match(f.ui.homeHTML(),/用户原来的完整需求/);
  const parse=f.calls.find(c=>c.path===parsePath);pending.resolve(kind==='repair'?{...repairFields,status:'ready',origin:'online_ai',missing_fields:[],uncertain_fields:[],request_version:parse.body.request_version}:{service:'transcript',...materialFields,status:'ready',request_version:parse.body.request_version});await open;
  assert.doesNotMatch(f.ui.homeHTML(),/核对报修信息|核对申请信息/);assert.equal(writes(f).length,0);assert.equal(f.changed,0);
  if(kind==='repair')await f.click('pilot-form');else f.ui.choose('transcript');assert.match(f.ui.homeHTML(),/核对报修信息|核对申请信息/);
});

for(const kind of ['repair','material'])test(`home ${kind} cancelling a read-only parse does not discard an unknown write snapshot`,async()=>{
  const f=fixture(kind,(path,options)=>{if(options.body&&path===(kind==='repair'?'/api/repairs':'/api/administration/applications'))throw Error('offline');});
  await f.ui.openHome({text:kind==='repair'?'南4-203空调噪声':'交换申请英文成绩单'});
  if(kind==='repair')await f.submit('pilot-repair-form',repairFields);else await f.ui.submit();
  assert.equal(f.ui.hasPending(),true);f.ui.cancelHomeParsing();assert.equal(f.ui.hasPending(),true);assert.match(f.ui.homeHTML(),/重试原提交|重试原申请/);assert.equal(writes(f).length,1);
});
