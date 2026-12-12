import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingUI} from '../dist/booking.js';
import {goalAsHomePlan,goalDate} from '../dist/booking-goal.js';
import {setLanguage,t} from '../dist/i18n.js';

const date='2026-10-27',clock=hour=>`${date}T${String(hour-8).padStart(2,'0')}:00:00Z`;
const resources=[1,2].map(n=>({id:`court-${n}`,code:`NH-0${n}`,kind:'badminton',name:`南湖${n}号场（合成演示）`,display_name:`南湖${n}号场`,location:'南湖运动区（合成演示）',display_location:'南湖运动区',active:true,booking_enabled:true,verified:true}));
function scheme(id='court-1',hour=8){return {resource_id:id,kind:'badminton',date,start_at:clock(hour),end_at:clock(hour+1),source:'recommendation',field_sources:{resource_id:'recommendation',start_at:'recommendation',date:'text',resource_kind:'text'}};}
function planning(goal={date,resource_kind:'badminton',day_parts:['morning']},choice=scheme()){
  return {state:'proposed',constraints:goal,primary:choice,alternatives:[scheme('court-1',9),scheme('court-2',8)],time_options:[8,9,10,11].map(h=>scheme('court-1',h)),resource_options:[scheme('court-1'),scheme('court-2')]};
}
function fixture(override=()=>undefined){
  const handlers={},calls=[];let dialog='',sequence=0;
  const root={addEventListener:(name,fn)=>handlers[name]=fn,querySelector:()=>null,getElementById:()=>null};
  const request=async(path,options={})=>{calls.push({path,...options});const custom=await override(path,options);if(custom!==undefined)return custom;
    if(path==='/api/booking-resources')return resources;
    if(path.includes('/slots'))return {today:'2026-10-26',date,slots:Array.from({length:14},(_,i)=>({...scheme('court-1',8+i),available:true,past:false}))};
    if(path==='/api/booking-plans'){const goal=options.body.constraints,row=scheme(goal.resource_id||'court-1',goal.start_at?new Date(goal.start_at).getUTCHours()+8:8);row.field_sources={...row.field_sources,...options.body.field_sources};return {request_version:options.body.request_version,planning:planning(goal,row)};}
    if(path==='/api/bookings'&&!options.body)return [];
    if(path==='/api/bookings')return {id:'BK-goal',status:'confirmed',...options.body,end_at:new Date(Date.parse(options.body.start_at)+3600000).toISOString()};
  };
  const ui=createBookingUI({root,request,notify:()=>{},render:()=>{},openDialog:html=>dialog=html,closeDialog:()=>dialog='',now:()=>Date.parse('2026-10-26T00:00:00Z'),makeRequestId:()=>`goal-key-${++sequence}`});
  ui.setIdentity({id:'student-a',role:'student'});
  const click=(action,data={})=>handlers.click({target:{closest:()=>({dataset:{action,...data},disabled:false,textContent:''})}});
  return {ui,calls,click,get dialog(){return dialog;}};
}
const writes=f=>f.calls.filter(call=>call.path==='/api/bookings'&&call.body);

test('complete suggested plan supports hour change and one explicit write without reopening a form',async()=>{
  const f=fixture();await f.ui.openHome({plan:goalAsHomePlan(planning())});
  assert.match(f.dialog,/换时间/);assert.match(f.dialog,/换场地/);assert.doesNotMatch(f.dialog,/合成演示/);
  assert.equal(writes(f).length,0);assert.equal(f.ui.semanticContext().booking_goal.start_at,undefined);
  await f.click('booking-goal-open-time');assert.match(f.dialog,/10:00–11:00/);assert.match(f.dialog,/aria-label="选择2026-10-27 10:00–11:00的南湖1号场"/);
  await f.click('booking-goal-choice',{mode:'time',index:'2'});
  assert.match(f.dialog,/10:00–11:00/);
  assert.equal(f.calls.filter(call=>call.path==='/api/booking-plans').length,1);
  assert.equal(writes(f).length,0);
  await f.click('booking-confirm');assert.equal(writes(f).length,1);assert.equal(writes(f)[0].body.start_at,clock(10));
});

test('changing venue adopts a full rechecked scheme with date and hour intact',async()=>{
  const f=fixture();await f.ui.openHome({plan:goalAsHomePlan(planning())});
  await f.click('booking-goal-open-resource');await f.click('booking-goal-choice',{mode:'resource',index:'1'});
  assert.equal(f.ui.semanticContext().fields.resource_id,'court-2');assert.equal(f.ui.semanticContext().fields.start_at,clock(8));
  assert.equal(f.ui.semanticContext().booking_goal.day_parts[0],'morning');assert.equal(writes(f).length,0);
});

test('late local planning cannot replace the next account card',async()=>{
  let resolve,entered;const begun=new Promise(done=>entered=done);
  const f=fixture((path,options)=>path==='/api/booking-plans'?new Promise(done=>{entered();resolve=()=>done({request_version:options.body.request_version,planning:planning(options.body.constraints,scheme('court-2',10))});}):undefined);
  await f.ui.openHome({plan:goalAsHomePlan(planning())});
  const pending=f.click('booking-goal-choice',{mode:'time',index:'2'});await begun;
  f.ui.setIdentity({id:'student-b',role:'student'});await f.ui.openHome({plan:goalAsHomePlan(planning())});
  const before=f.dialog;resolve();await pending;assert.equal(f.dialog,before);assert.equal(writes(f).length,0);
});

test('unknown booking only retries its immutable key and never replans',async()=>{
  let attempt=0;
  const g=fixture((path,options)=>{if(path==='/api/bookings'&&options.body&&++attempt===1)throw Object.assign(Error('lost'),{status:0});});
  await g.ui.openHome({plan:goalAsHomePlan(planning())});await g.click('booking-confirm');
  assert.equal(g.ui.hasPending(),true);const first=writes(g)[0].body;
  await g.click('booking-goal-choice',{mode:'time',index:'2'});assert.equal(g.calls.filter(call=>call.path==='/api/booking-plans').length,0);
  await g.click('booking-confirm');assert.deepEqual(writes(g)[1].body,first);assert.equal(g.ui.hasPending(),false);
});

test('availability failure is distinct from no availability and blocks stale confirmation',async()=>{
  const f=fixture(path=>{if(path==='/api/booking-plans')throw Object.assign(Error('offline'),{status:503});});
  await f.ui.openHome({plan:goalAsHomePlan(planning())});await f.click('booking-goal-choice',{mode:'time',index:'2'});
  assert.match(f.dialog,/暂时无法读取可用情况/);assert.doesNotMatch(f.dialog,/暂无可用场次/);
  await f.click('booking-confirm');assert.equal(writes(f).length,0);
  await f.click('booking-goal-close');await f.click('booking-confirm');assert.equal(writes(f).length,1);
});

test('closing while a plan is read invalidates the response and never confirms a stale plan',async()=>{
  let resolve,entered;const begun=new Promise(done=>entered=done);
  const f=fixture((path,options)=>path==='/api/booking-plans'?new Promise(done=>{entered();resolve=()=>done({request_version:options.body.request_version,planning:planning(options.body.constraints,scheme('court-2',10))});}):undefined);
  await f.ui.openHome({plan:goalAsHomePlan(planning())});const before=f.dialog;
  const pending=f.click('booking-goal-choice',{mode:'time',index:'2'});await begun;
  await f.click('booking-confirm');assert.equal(writes(f).length,0);
  f.ui.cancelGoalRead();resolve();await pending;
  assert.equal(f.ui.semanticContext().fields.start_at,clock(8));assert.equal(writes(f).length,0);
});

test('a definite occupancy conflict replans for review but never submits an alternative automatically',async()=>{
  let count=0;
  const f=fixture((path,options)=>{
    if(path==='/api/bookings'&&options.body&&++count===1)throw Object.assign(Error('occupied'),{status:409});
    if(path==='/api/booking-plans')return {request_version:options.body.request_version,planning:planning(options.body.constraints,scheme('court-2',8))};
  });
  await f.ui.openHome({plan:goalAsHomePlan(planning())});await f.click('booking-confirm');
  assert.equal(writes(f).length,1);assert.equal(f.ui.hasPending(),false);assert.match(f.dialog,/刚才的时段已被占用/);
  assert.equal(f.ui.semanticContext().fields.resource_id,'court-2');
  await f.click('booking-confirm');assert.equal(writes(f).length,2);assert.notEqual(writes(f)[0].body.request_id,writes(f)[1].body.request_id);
});

test('date change rebases explicitly chosen clocks instead of silently dropping them',()=>{
  const result=goalDate(planning({date,resource_kind:'badminton',day_parts:['morning'],start_at:clock(10)}),'2026-10-28',value=>`${new Date(value).getUTCHours()+8}:00`);
  assert.equal(result.start_at,'2026-10-28T10:00:00+08:00');assert.deepEqual(result.day_parts,['morning']);
});

test('time-window bindings translate on an existing card without changing the chosen scheme',async()=>{
  setLanguage('zh');const f=fixture();await f.ui.openHome({plan:goalAsHomePlan(planning())});
  const binding=f.dialog.match(/data-copy-id="booking.goal.window" data-copy-params="([^"]+)"/);
  assert.ok(binding);const params=JSON.parse(binding[1].replaceAll('&quot;','"'));
  setLanguage('en');assert.equal(t('booking.goal.window',params),'Time window: Morning');
  assert.equal(f.ui.semanticContext().fields.start_at,clock(8));setLanguage('zh');
});

test('new accepted recommendations release old manual provenance without losing newer edit guards',async()=>{
  const f=fixture();await f.ui.openHome({plan:goalAsHomePlan(planning())});
  await f.click('booking-goal-choice',{mode:'time',index:'2'});
  assert.equal(f.ui.semanticContext().fields.start_at,clock(10));assert.equal(f.ui.semanticContext().field_sources.start_at,'manual');
  const afternoon=planning({date,resource_kind:'badminton',day_parts:['afternoon']},scheme('court-1',14));
  await f.ui.applyPlan(goalAsHomePlan(afternoon),f.ui.editVersion());
  const context=f.ui.semanticContext();assert.equal(context.fields.start_at,clock(14));
  assert.equal(context.field_sources.start_at,'recommendation');assert.equal(context.booking_goal.start_at,undefined);
  const since=f.ui.editVersion();
  await f.click('booking-goal-choice',{mode:'resource',index:'1'});
  const current=f.ui.semanticContext();assert.equal(current.field_sources.resource_id,'manual');
  assert.equal(await f.ui.applyPlan(goalAsHomePlan(afternoon),since),false);
  assert.deepEqual(f.ui.semanticContext(),current);
});
