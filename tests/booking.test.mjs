import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBookingUI,bookingTime,bookingDate,bookingResourceKind} from '../dist/booking.js';
import {weekdaySignature,weekdayMeta} from '../dist/weekday.js';
const slot={start_at:'2026-10-11T01:00:00Z',end_at:'2026-10-11T02:00:00Z',available:true,past:false};
const resources=[{id:'badminton-1',name:'羽毛球场',kind:'badminton'},{id:'discussion-1',name:'讨论室',kind:'discussion'}];
const record={id:'BK-demo',resource_id:'badminton-1',resource_name:'羽毛球场',...slot,status:'confirmed'};
const failure=status=>Object.assign(new Error('private technical error'),{status});
const displayCopy=html=>html.replace(/<span data-copy-id="[^"]*" data-copy-params="[^"]*">([^<]*)<\/span>/g,'$1').replace(/<time data-copy-date="[^"]*" data-copy-date-kind="[^"]*">([^<]*)<\/time>/g,'$1');
function fixture(override=()=>undefined,timerOptions={}){
  const handlers={},calls=[],notices=[],nodes=new Map();let dialog='',sequence=0,renders=0;
  const request=async(path,options={})=>{calls.push({path,...options});const value=await override(path,options);if(value!==undefined)return value;
    if(path==='/api/booking-resources')return resources;
    if(path.includes('/slots')){const chosen=new URL(path,'http://localhost').searchParams.get('date')||'2026-10-10';return {today:'2026-10-10',last_date:'2026-10-16',date:chosen,timezone:'Asia/Shanghai',slots:[{...slot,start_at:chosen+'T01:00:00Z',end_at:chosen+'T02:00:00Z'}]};}
    if(path==='/api/bookings')return options.body?record:[];
    return {...record,status:'cancelled'};
  };
  const root={addEventListener:(event,fn)=>handlers[event]=fn,getElementById:id=>nodes.get(id),querySelector:()=>null};
  // Legacy domain assertions compare displayed copy, independently of the new
  // localizable span bindings. The booking-flow suite checks those bindings raw.
  const display=displayCopy;
  const rawUI=createBookingUI({root,request,render:()=>renders++,notify:(...args)=>notices.push(args),openDialog:html=>dialog=display(html),closeDialog:()=>dialog='',makeRequestId:()=>`request-${++sequence}`,now:()=>Date.parse('2026-10-10T00:00:00Z'),...timerOptions});
  const ui={...rawUI,pageHTML:()=>display(rawUI.pageHTML()),homeHTML:()=>display(rawUI.homeHTML())};
  const click=async(action,data={})=>{if(action==='booking-resource'){const kind=resources.find(r=>r.id===data.id)?.kind;if(kind&&ui.semanticContext().fields.resource_kind!==kind)await handlers.click({target:{closest:()=>({dataset:{action:'booking-type',kind},disabled:false,textContent:''})}});}return handlers.click({target:{closest:()=>({dataset:{action,...data},disabled:false,textContent:''})}});};
  const start=async()=>{ui.setIdentity({id:'student-1',role:'student'});await ui.start();await click('booking-resource',{id:'badminton-1'});await click('booking-date',{date:'2026-10-11'});};
  const select=async()=>{if(!ui.semanticContext().fields.resource_id)await click('booking-resource',{id:'badminton-1'});if(!ui.semanticContext().fields.date)await click('booking-date',{date:'2026-10-11'});await click('booking-slot',{start:slot.start_at});await click('booking-review');};
  return {ui,root,calls,notices,click,start,select,nodes,get dialog(){return dialog;},get renders(){return renders;}};
}

async function waitForRecordsRequest(f, minimum=1) {
  for(let i=0;i<30&&f.calls.filter(c=>c.path==='/api/bookings'&&!c.body).length<minimum;i++)await Promise.resolve();
  assert.ok(f.calls.filter(c=>c.path==='/api/bookings'&&!c.body).length>=minimum,'the actual records read has started');
}

test('cold transaction detail hydrates the owned record for the original confirmed cancel flow',async()=>{
  const f=fixture(path=>path==='/api/bookings/BK-demo'?record:undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});
  await f.ui.openDetail('BK-demo');assert.match(f.dialog,/预约详情/);
  await f.click('booking-cancel',{id:'BK-demo'});assert.match(f.dialog,/释放这个时段/);
  assert.equal(f.calls.filter(c=>c.body).length,0,'detail and cancel review must remain read-only');
  await f.click('booking-cancel-confirm',{id:'BK-demo'});
  assert.equal(f.calls.filter(c=>c.path==='/api/bookings/BK-demo/cancel'&&c.body).length,1);
  assert.equal(f.dialog,'','the original modal flow closes after confirmed cancellation');
  assert.equal(f.ui.hasPending(),false);
  assert.match(f.notices.flat().join(''),/已取消/);
});

test('transaction cancellation closes its owned modal without a mounted booking page',async()=>{
  const f=fixture(path=>path==='/api/bookings/BK-demo'?record:undefined);
  // The transactions route has no booking-shell. It hosts only the shared modal.
  f.root.createElement=()=>{throw new Error('must not rebuild an unmounted booking page');};
  f.root.querySelector=selector=>selector==='#dialog .booking-dialog'&&f.dialog?{}:null;
  f.ui.setIdentity({id:'student-1',role:'student'});
  await f.ui.openDetail(record.id);await f.click('booking-cancel',{id:record.id});
  assert.match(f.dialog,/释放这个时段/);
  await f.click('booking-cancel-confirm',{id:record.id});
  assert.equal(f.dialog,'');assert.equal(f.ui.hasPending(),false);
  assert.equal(f.calls.filter(c=>c.path.endsWith('/cancel')&&c.body).length,1);
});

test('first slow records read shows loading, never an unconfirmed empty state',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);
  const f=fixture((path,options)=>path==='/api/bookings'&&!options.body?pending:undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});
  assert.match(f.ui.pageHTML(),/正在加载预约记录/);assert.doesNotMatch(f.ui.pageHTML(),/暂无预约/);
  const starting=f.ui.start();await waitForRecordsRequest(f);
  assert.match(f.ui.pageHTML(),/booking-my-content" aria-busy="true"/);
  assert.match(f.ui.pageHTML(),/正在加载预约记录/);assert.doesNotMatch(f.ui.pageHTML(),/暂无预约/);
  release([record]);await starting;
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.doesNotMatch(f.ui.pageHTML(),/正在加载预约记录|暂无预约/);
  assert.match(f.ui.pageHTML(),/booking-my-content" aria-busy="false"/);
  assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('only a successful empty records response displays the empty state',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);
  const f=fixture((path,options)=>path==='/api/bookings'&&!options.body?pending:undefined);
  const starting=f.start();await waitForRecordsRequest(f);
  assert.doesNotMatch(f.ui.pageHTML(),/暂无预约/);
  release([]);await starting;
  assert.match(f.ui.pageHTML(),/暂无预约/);assert.doesNotMatch(f.ui.pageHTML(),/正在加载预约记录/);
  assert.match(f.ui.pageHTML(),/booking-my-content" aria-busy="false"/);
});

test('first failed records read shows an error without pretending to be empty and retry recovers',async()=>{
  let offline=true;
  const f=fixture((path,options)=>{if(path==='/api/bookings'&&!options.body&&offline)throw failure(503);});
  await f.start();
  assert.match(f.ui.pageHTML(),/记录暂时无法加载/);assert.doesNotMatch(f.ui.pageHTML(),/暂无预约|正在加载预约记录/);
  assert.match(f.ui.pageHTML(),/role="alert"/);assert.doesNotMatch(f.ui.pageHTML(),/private technical error/);
  offline=false;await f.click('booking-refresh');
  assert.match(f.ui.pageHTML(),/暂无预约/);assert.doesNotMatch(f.ui.pageHTML(),/记录暂时无法加载/);
});

test('record refresh preserves known rows during loading and failure, then replaces them on recovery',async()=>{
  let mode='ready',rejectRead;
  const f=fixture((path,options)=>{
    if(path==='/api/bookings'&&!options.body){
      if(mode==='slow')return new Promise((_,reject)=>rejectRead=reject);
      return mode==='recovered'?[{...record,status:'cancelled'}]:[record];
    }
  });
  await f.start();assert.match(f.ui.pageHTML(),/BK-demo/);
  mode='slow';const refresh=f.click('booking-refresh');await waitForRecordsRequest(f,2);
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.match(f.ui.pageHTML(),/正在刷新预约记录/);
  assert.doesNotMatch(f.ui.pageHTML(),/暂无预约/);
  rejectRead(failure(503));await refresh;
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.match(f.ui.pageHTML(),/显示的记录可能不是最新/);
  assert.doesNotMatch(f.ui.pageHTML(),/正在刷新预约记录|暂无预约/);
  const refreshControl=f.ui.pageHTML().match(/<button[^>]*data-action="booking-refresh"[^>]*>/)?.[0];
  assert.ok(refreshControl,'explicit refresh stays available');
  assert.match(refreshControl,/aria-label="刷新预约"/,'icon refresh keeps its accessible purpose');
  assert.doesNotMatch(refreshControl,/\bdisabled\b/,'failed reads can be explicitly retried');
  mode='recovered';await f.click('booking-refresh');
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.match(f.ui.pageHTML(),/已取消/);
  assert.doesNotMatch(f.ui.pageHTML(),/显示的记录可能不是最新|正在刷新预约记录/);
  assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('malformed records response preserves the last successful list and presents a recoverable read error',async()=>{
  let malformed=false;
  const f=fixture((path,options)=>path==='/api/bookings'&&!options.body?(malformed?{}:[record]):undefined);
  await f.start();malformed=true;await f.click('booking-refresh');
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.match(f.ui.pageHTML(),/显示的记录可能不是最新/);
  assert.doesNotMatch(f.ui.pageHTML(),/暂无预约|Invalid booking list/);
});

for(const outcome of ['success','failure'])test(`old-account records ${outcome} cannot alter a new account's in-flight loading state`,async()=>{
  let read=0,resolveOld,rejectOld,resolveNew;
  const f=fixture((path,options)=>{
    if(path==='/api/bookings'&&!options.body){
      read++;
      if(read===1)return new Promise((resolve,reject)=>{resolveOld=resolve;rejectOld=reject;});
      return new Promise(resolve=>resolveNew=resolve);
    }
  });
  const old=f.start();await waitForRecordsRequest(f);
  f.ui.setIdentity({id:'student-2',role:'student'});
  const next=f.ui.start();await waitForRecordsRequest(f,2);
  assert.match(f.ui.pageHTML(),/正在加载预约记录/);assert.doesNotMatch(f.ui.pageHTML(),/BK-demo|暂无预约/);
  if(outcome==='success')resolveOld([record]);else rejectOld(failure(503));
  await old;
  assert.match(f.ui.pageHTML(),/正在加载预约记录/);assert.match(f.ui.pageHTML(),/booking-my-content" aria-busy="true"/);
  assert.doesNotMatch(f.ui.pageHTML(),/BK-demo|暂无预约|记录暂时无法更新|记录暂时无法加载/);
  assert.equal(f.notices.length,0);
  resolveNew([]);await next;
  assert.match(f.ui.pageHTML(),/暂无预约/);assert.doesNotMatch(f.ui.pageHTML(),/BK-demo|正在加载预约记录/);
});

test('account switch clears prior rows and prior freshness error before the next read',async()=>{
  let offline=false;
  const f=fixture((path,options)=>{if(path==='/api/bookings'&&!options.body){if(offline)throw failure(503);return [record];}});
  await f.start();offline=true;await f.click('booking-refresh');
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.match(f.ui.pageHTML(),/显示的记录可能不是最新/);
  f.ui.setIdentity({id:'student-2',role:'student'});
  assert.doesNotMatch(f.ui.pageHTML(),/BK-demo|显示的记录可能不是最新|暂无预约/);
  assert.match(f.ui.pageHTML(),/正在加载预约记录/);
  f.ui.setIdentity(null);assert.match(f.ui.pageHTML(),/学生账户/);assert.doesNotMatch(f.ui.pageHTML(),/BK-demo|正在加载预约记录/);
});

for(const outcome of ['success','failure'])test(`superseded same-account records ${outcome} cannot clear a newer post-create read`,async()=>{
  let read=0,resolveOld,rejectOld,resolveNew;
  const f=fixture((path,options)=>{
    if(path==='/api/bookings'&&!options.body){
      read++;
      if(read===1)return new Promise((resolve,reject)=>{resolveOld=resolve;rejectOld=reject;});
      return new Promise(resolve=>resolveNew=resolve);
    }
  });
  const first=f.start();await waitForRecordsRequest(f);
  for(let i=0;i<10;i++)await Promise.resolve();
  await f.select();assert.match(f.dialog,/确认预约/);
  const creating=f.click('booking-confirm');await waitForRecordsRequest(f,2);
  if(outcome==='success')resolveOld([{...record,id:'BK-old-snapshot'}]);else rejectOld(failure(503));
  await first;
  assert.match(f.ui.pageHTML(),/booking-my-content" aria-busy="true"/);assert.match(f.ui.pageHTML(),/正在加载预约记录/);
  assert.doesNotMatch(f.ui.pageHTML(),/BK-old-snapshot|记录暂时无法更新|记录暂时无法加载/);
  assert.equal(f.notices.filter(([,error])=>error).length,0);
  resolveNew([record]);await creating;
  assert.match(f.ui.pageHTML(),/BK-demo/);assert.doesNotMatch(f.ui.pageHTML(),/BK-old-snapshot|正在加载预约记录/);
  assert.equal(f.calls.filter(c=>c.body).length,1);
});

test('resource discovery failure does not leave independent records perpetually loading',async()=>{
  const f=fixture((path,options)=>{if(path==='/api/booking-resources')throw failure(503);if(path==='/api/bookings'&&!options.body)return [record];});
  await f.start();
  assert.match(f.ui.pageHTML(),/场地暂时无法加载/);assert.match(f.ui.pageHTML(),/BK-demo/);
  assert.doesNotMatch(f.ui.pageHTML(),/正在加载预约记录|暂无预约/);
  assert.equal(f.calls.filter(c=>c.body).length,0);
});
test('Beijing formatting ignores host timezone; selection/review never write',async()=>{
  assert.equal(bookingTime('2026-10-11T13:00:00Z'),'21:00');assert.match(bookingDate('2026-10-10T16:00:00Z'),/11/);
  const f=fixture();await f.start();await f.select();assert.match(f.dialog,/确认预约/);assert.match(f.dialog,/weekday-date">10\/11<[^]*weekday-name">周天</);assert.match(f.dialog,/09:00–10:00/);assert.doesNotMatch(f.dialog,/北京时间/);
  assert.equal(f.calls.filter(c=>c.body).length,0);assert.match(f.ui.pageHTML(),/我的预约/);assert.doesNotMatch(f.ui.pageHTML(),/CDK|API Key|SQLite|规则模拟/);
});

test('type entrances retain artwork while individual resource options stay compact and type filtered',async()=>{
  const f=fixture();await f.start();
  const check=kind=>{
    const html=f.ui.pageHTML();
    for(const name of ['badminton','discussion'])assert.equal((html.match(new RegExp(`data-illustration="${name}"`,'g'))||[]).length,1);
    const cards=html.match(/<button class="booking-type [\s\S]*?<\/button>/g);
    assert.equal(cards.length,3);
    for(const name of ['badminton','discussion']){
      const card=cards.find(value=>value.includes(`data-kind="${name}"`));
      assert.match(card,new RegExp(`booking-type-art" aria-hidden="true"><svg[^>]*data-illustration="${name}"`));
      assert.match(card,new RegExp(`aria-pressed="${name===kind}"`));
    }
    const options=html.match(/<button class="booking-resource [\s\S]*?<\/button>/g);
    assert.equal(options.length,1);assert.match(options[0],new RegExp(`data-id="${kind}-1"`));assert.doesNotMatch(options[0],/data-illustration/);
    assert.doesNotMatch(html,/booking-illustration/);
  };
  check('badminton');await f.click('booking-resource',{id:'discussion-1'});check('discussion');
  await f.click('booking-resource',{id:'badminton-1'});check('badminton');
  assert.equal(f.calls.filter(c=>c.body).length,0);assert.equal(f.renders,0);
});

test('query preserves fourteen slot placeholders and forbids stale selection/review/create',async()=>{
  let resolve,delayed=false;const pending=new Promise(r=>resolve=r);
  const f=fixture(path=>path.includes('/slots')&&delayed?pending:undefined);
  await f.start();await f.select();await f.click('booking-again');await f.click('booking-slot',{start:slot.start_at});
  delayed=true;const query=f.click('booking-date',{date:'2026-10-12'});
  assert.match(f.ui.pageHTML(),/aria-busy="true"/);assert.equal((f.ui.pageHTML().match(/class="booking-slot /g)||[]).length,14);
  await f.click('booking-slot',{start:slot.start_at});await f.click('booking-review');await f.click('booking-confirm');assert.equal(f.calls.filter(c=>c.body).length,0);
  resolve({today:'2026-10-10',date:'2026-10-12',slots:[{...slot,start_at:'2026-10-12T01:00:00Z',end_at:'2026-10-12T02:00:00Z'}]});await query;
  assert.equal(f.renders,0,'availability never rebuilds the outer app');
});

test('fast date/resource queries accept only the latest response and never steal focus',async()=>{
  const pending=[];let delayed=false;
  const f=fixture(path=>path.includes('/slots')&&delayed?new Promise((resolve,reject)=>pending.push({path,resolve,reject})):undefined);
  await f.start();delayed=true;
  const first=f.click('booking-date',{date:'2026-10-11'});await f.click('booking-type',{kind:'discussion'});const second=f.click('booking-resource',{id:'discussion-1'});const last=f.click('booking-date',{date:'2026-10-13'});
  assert.match(pending[1].path,/discussion-1.*date=2026-10-11/,'resource switch keeps selected date');
  pending[2].resolve({today:'2026-10-10',date:'2026-10-13',slots:[{...slot,start_at:'2026-10-13T01:00:00Z',end_at:'2026-10-13T02:00:00Z'}]});await last;
  const final=f.ui.pageHTML();pending[0].reject(failure(503));pending[1].resolve({today:'2026-10-10',date:'2026-10-11',slots:[]});await Promise.all([first,second]);
  assert.equal(f.ui.pageHTML(),final);assert.equal(f.notices.length,0);assert.equal(f.renders,0);
});

test('failed availability keeps grid structure, blocks old slots and supports explicit query retry',async()=>{
  let failed=false;const f=fixture(path=>{if(path.includes('/slots')&&failed)throw failure(503);});await f.start();await f.select();failed=true;
  await f.click('booking-date',{date:'2026-10-12'});assert.match(f.ui.pageHTML(),/重新查询/);assert.equal((f.ui.pageHTML().match(/class="booking-slot /g)||[]).length,14);
  await f.click('booking-slot',{start:slot.start_at});await f.click('booking-confirm');assert.equal(f.calls.filter(c=>c.body).length,0);
  failed=false;await f.click('booking-slots');assert.doesNotMatch(f.ui.pageHTML(),/时段暂时无法加载/);assert.equal(f.renders,0);
});

test('fast queries suppress transient text, slow queries show it without enabling stale slots',async()=>{
  const timers=new Map();let timerId=0,delayed=false,release;
  const options={schedule:(callback,delay)=>{assert.equal(delay,250);timers.set(++timerId,callback);return timerId;},cancelScheduled:id=>timers.delete(id)};
  const f=fixture(path=>path.includes('/slots')&&delayed?new Promise(resolve=>release=resolve):undefined,options);
  await f.start();assert.equal(timers.size,0);assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);
  delayed=true;const query=f.click('booking-date',{date:'2026-10-12'});
  assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);assert.match(f.ui.pageHTML(),/aria-busy="true"/);
  await f.click('booking-slot',{start:slot.start_at});await f.click('booking-confirm');assert.equal(f.calls.filter(c=>c.body).length,0);
  for(const callback of timers.values())callback();timers.clear();assert.match(f.ui.pageHTML(),/正在查询可用时段/);
  release({today:'2026-10-10',date:'2026-10-12',slots:[]});await query;assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);
});

test('superseded or old-account feedback timers cannot restore stale loading text',async()=>{
  const timers=new Map();let timerId=0,delayed=false;const pending=[];
  const options={schedule:callback=>{timers.set(++timerId,callback);return timerId;},cancelScheduled:id=>timers.delete(id)};
  const f=fixture(path=>path.includes('/slots')&&delayed?new Promise(resolve=>pending.push(resolve)):undefined,options);await f.start();delayed=true;
  const first=f.click('booking-date',{date:'2026-10-12'}),oldTimer=[...timers.values()][0];
  const last=f.click('booking-date',{date:'2026-10-13'});oldTimer();assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);assert.equal(timers.size,1);
  const accountTimer=[...timers.values()][0];f.ui.setIdentity({id:'student-2',role:'student'});assert.equal(timers.size,0);accountTimer();
  pending[0]({today:'2026-10-10',date:'2026-10-12',slots:[]});pending[1]({today:'2026-10-10',date:'2026-10-13',slots:[]});await Promise.all([first,last]);
  assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('switching from a visible slow query to a fast query clears old feedback immediately',async()=>{
  const timers=new Map();let timerId=0,delayed=false;const pending=[];
  const options={schedule:callback=>{timers.set(++timerId,callback);return timerId;},cancelScheduled:id=>timers.delete(id)};
  const f=fixture(path=>path.includes('/slots')&&delayed?new Promise(resolve=>pending.push(resolve)):undefined,options);await f.start();delayed=true;
  const slow=f.click('booking-date',{date:'2026-10-12'}),oldTimer=[...timers.values()][0];oldTimer();assert.match(f.ui.pageHTML(),/正在查询可用时段/);
  const fast=f.click('booking-date',{date:'2026-10-13'});assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);
  oldTimer();pending[0]({today:'2026-10-10',date:'2026-10-12',slots:[]});await slow;assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);
  pending[1]({today:'2026-10-10',date:'2026-10-13',slots:[]});await fast;assert.doesNotMatch(f.ui.pageHTML(),/正在查询可用时段/);
});

for(const phase of ['first entry','refresh'])test(`${phase}: latest resource query is usable while old slots and booking list are pending`,async()=>{
  let delayed=phase==='first entry',slotRead=0,releaseSlots,releaseRecords;
  const oldSlots=new Promise(resolve=>releaseSlots=resolve),oldRecords=new Promise(resolve=>releaseRecords=resolve);
  const f=fixture((path,options)=>{
    if(delayed&&path.includes('/slots')&&++slotRead===1)return oldSlots;
    if(delayed&&path==='/api/bookings'&&!options.body)return oldRecords;
  });
  let starting,firstChoice;
  if(phase==='first entry'){f.ui.setIdentity({id:'student-1',role:'student'});starting=f.ui.start();await waitForRecordsRequest(f);firstChoice=f.click('booking-resource',{id:'badminton-1'});}
  else {await f.start();delayed=true;starting=f.click('booking-refresh');}
  for(let i=0;i<12&&!slotRead;i++)await Promise.resolve();
  assert.equal(slotRead,1,'original availability request is pending');
  await f.click('booking-resource',{id:'discussion-1'});
  if(!f.ui.semanticContext().fields.date)await f.click('booking-date',{date:'2026-10-11'});
  const html=f.ui.pageHTML();
  assert.match(html,/aria-busy="false"/);
  assert.match(html,/aria-label="09:00–10:00 可预约"[^>]*><strong>/,'latest slot enabled before old requests finish');
  await f.select();assert.match(f.dialog,/讨论室/);assert.match(f.dialog,/确认预约/);
  assert.equal(f.calls.filter(c=>c.body).length,0,'query and review never write');
  releaseSlots({today:'2026-10-10',date:'2026-10-14',slots:[]});releaseRecords([]);await starting;if(firstChoice)await firstChoice;
  assert.match(f.ui.pageHTML(),/aria-label="09:00–10:00 可预约"/);assert.doesNotMatch(f.ui.pageHTML(),/data-date="2026-10-14" aria-pressed="true"/);
});

test('slow resource refresh preserves the later date and resource selection',async()=>{
  let delayed=false,releaseResources;const pendingResources=new Promise(resolve=>releaseResources=resolve);
  const f=fixture(path=>{
    if(delayed&&path==='/api/booking-resources')return pendingResources;
    if(delayed&&path.includes('/slots')){const chosen=new URL('http://local'+path).searchParams.get('date');return {today:'2026-10-10',date:chosen||'2026-10-10',slots:[{...slot,start_at:(chosen||'2026-10-10')+'T01:00:00Z',end_at:(chosen||'2026-10-10')+'T02:00:00Z'}]};}
  });
  await f.start();delayed=true;const refreshing=f.click('booking-refresh');
  await f.click('booking-date',{date:'2026-10-13'});await f.click('booking-resource',{id:'discussion-1'});
  releaseResources(resources);await refreshing;
  assert.match(f.ui.pageHTML(),/data-date="2026-10-13" aria-pressed="true"/);
  assert.match(f.calls.filter(c=>c.path.includes('/slots')).at(-1).path,/discussion-1\/slots\?date=2026-10-13$/);
});
test('double confirm sends one immutable request; unknown failure retains key and selection lock',async()=>{
  let resolve;const pending=new Promise(r=>resolve=r);let writes=0;
  const f=fixture((path,options)=>{if(options.body&&path==='/api/bookings'){writes++;return writes===1?pending:record;}});await f.start();await f.select();
  const first=f.click('booking-confirm');await f.click('booking-confirm');assert.equal(writes,1);assert.ok(f.ui.isBusy());
  resolve(Promise.reject(new Error('offline')));await first;
  const snapshot=f.calls.find(c=>c.body).body;assert.ok(Object.isFrozen(snapshot));assert.match(f.ui.pageHTML(),/重试原预约/);
  await f.click('booking-resource',{id:'discussion-1'});await f.click('booking-confirm');
  const bodies=f.calls.filter(c=>c.body&&c.path==='/api/bookings').map(c=>c.body);assert.deepEqual(bodies,[snapshot,snapshot]);assert.equal(bodies[1].resource_id,'badminton-1');
  assert.match(f.ui.pageHTML(),/预约成功/);assert.equal(f.ui.isBusy(),false);
});
test('successful create remains success when list reload fails; no extra create',async()=>{
  let created=false;const f=fixture((path,options)=>{if(path==='/api/bookings'){if(options.body){created=true;return record;}if(created)throw new Error('offline');}});
  await f.start();await f.select();await f.click('booking-confirm');assert.match(f.ui.pageHTML(),/预约成功/);assert.match(f.ui.pageHTML(),/记录暂时无法更新/);
  await f.click('booking-confirm');assert.equal(f.calls.filter(c=>c.body).length,1);
});
test('conflict requires a new choice, cannot automatically resend; cancellation is separate confirmed write',async()=>{
  let conflict=true;const f=fixture((path,options)=>{if(path==='/api/bookings') {if(options.body&&conflict)throw failure(409);if(!options.body)return [record];}});
  await f.start();await f.select();await f.click('booking-confirm');assert.match(f.notices.at(-1)[0],/重新查询/);
  await f.click('booking-confirm');assert.equal(f.calls.filter(c=>c.body).length,1);
  await f.click('booking-cancel',{id:record.id});assert.match(f.dialog,/确认取消/);assert.equal(f.calls.filter(c=>c.body).length,1);
  await f.click('booking-cancel-confirm',{id:record.id});assert.deepEqual(f.calls.filter(c=>c.body).at(-1).body,{});
});
test('late data from the old account cannot reappear after switching',async()=>{
  let resolve;const pending=new Promise(r=>resolve=r);let reads=0;
  const f=fixture(path=>{if(path==='/api/booking-resources'&&++reads===1)return pending;});
  f.ui.setIdentity({id:'old',role:'student'});const old=f.ui.start();f.ui.setIdentity({id:'new',role:'student'});await f.ui.start();
  resolve([{id:'private-old',name:'旧账户数据',kind:'discussion'}]);await old;assert.doesNotMatch(f.ui.pageHTML(),/旧账户数据/);assert.match(f.ui.pageHTML(),/会议室/);
  f.ui.setIdentity({id:'staff',role:'staff'});await f.ui.start();assert.doesNotMatch(f.ui.pageHTML(),/booking-confirm/);assert.match(f.ui.pageHTML(),/学生账户/);
});
test('cancelled original create replay displays cancelled result instead of success reservation',async()=>{
  const f=fixture((path,options)=>path==='/api/bookings'&&options.body?{...record,status:'cancelled'}:undefined);await f.start();await f.select();await f.click('booking-confirm');assert.match(f.ui.pageHTML(),/这笔预约已取消/);assert.doesNotMatch(f.ui.pageHTML(),/预约成功，时间已为你留好/);
});
test('actual M04 identity callback clears M03 tickets and unknown request when another tab switches account',async()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  const body=app.match(/onIdentity:next => \{([\s\S]*?)\n\} \}\) : null;/)?.[1];assert.ok(body,'actual M04 integration callback');
  const identityCallback=new Function('bookingUI','account','route','next',body+';return {account,route};');
  let requests=0;const f=fixture((path,options)=>{if(path==='/api/bookings'){if(options.body){requests++;throw new Error('offline');}return [record];}});
  await f.start();await f.select();await f.click('booking-confirm');assert.match(f.ui.pageHTML(),/BK-demo/);assert.match(f.ui.pageHTML(),/重试原预约/);
  const next={id:'student-2',role:'student'};const updated=identityCallback(f.ui,{id:'student-1',role:'student'},'repair',next);
  assert.equal(updated.account,next);assert.doesNotMatch(f.ui.pageHTML(),/BK-demo|重试原预约/);await f.click('booking-confirm');assert.equal(requests,1);
  identityCallback(f.ui,next,'repair',null);assert.match(f.ui.pageHTML(),/学生账户/);
});

test('home slots share the controller and selection opens confirmation without writes',async()=>{
  const f=fixture();f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openHome({booking:{resource_id:'discussion-1',date:'2026-10-11'}});
  assert.equal(f.ui.homeActive(),true);assert.match(f.ui.homeHTML(),/booking-home/);assert.doesNotMatch(f.ui.homeHTML(),/Campus spaces|返回校园服务/);
  assert.match(f.calls.at(-1).path,/discussion-1/);await f.click('booking-slot',{start:slot.start_at});assert.match(f.dialog,/确认预约/);
  assert.match(f.dialog,/讨论室/);assert.equal(f.calls.filter(c=>c.body).length,0);
  f.ui.leaveHome();assert.equal(f.ui.homeActive(),false);assert.match(f.ui.pageHTML(),/返回校园服务/);
});

test('module to home unknown booking preserves original key and rejects new prefill',async()=>{
  let fail=true;const f=fixture((path,options)=>{if(path==='/api/bookings'&&options.body&&fail)throw failure(0);});
  await f.start();await f.select();await f.click('booking-confirm');assert.equal(f.ui.hasPending(),true);
  await f.ui.openHome({booking:{resource_id:'discussion-1',date:'2026-10-15'}});assert.match(f.dialog,/羽毛球场/);
  assert.match(f.dialog,/重试原预约/);assert.doesNotMatch(f.dialog,/确认后将/);
  assert.match(f.ui.homeHTML(),/核对原预约/);assert.match(f.ui.homeHTML(),/booking-selection" hidden/);
  assert.doesNotMatch(f.ui.homeHTML(),/属于推荐/);
  fail=false;await f.click('booking-confirm');const writes=f.calls.filter(c=>c.body);assert.deepEqual(writes[0].body,writes[1].body);
  assert.equal(f.ui.hasPending(),false);assert.match(f.ui.homeHTML(),/预约成功/);
});

test('return to home revalidates the preserved selected slot against current availability',async()=>{
  let available=true;const f=fixture(path=>path.includes('/slots')?{today:'2026-10-10',date:'2026-10-11',slots:[{...slot,available}]}:undefined);
  await f.start();await f.click('booking-slot',{start:slot.start_at});await f.ui.openHome();assert.match(f.dialog,/确认预约/);
  f.ui.leaveHome();available=false;await f.ui.openHome();await f.click('booking-review');assert.match(f.ui.homeHTML(),/已被预约/);
  assert.match(f.ui.homeHTML(),/选择一个可用时段/);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('leaving home invalidates resource reads before a later host can be overwritten',async()=>{
  let release,slow=true;const f=fixture(path=>path==='/api/booking-resources'&&slow?new Promise(r=>release=r):undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});const old=f.ui.openHome();f.ui.leaveHome();slow=false;await f.ui.start();
  release([{id:'badminton-old',name:'迟到场地',kind:'badminton'}]);await old;
  assert.doesNotMatch(f.ui.pageHTML(),/迟到场地/);assert.match(f.ui.pageHTML(),/羽毛球场/);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('unknown home cancellation locks other changes and retries the same record from module',async()=>{
  let fail=true,changes=0;const f=fixture((path,options)=>{
    if(path==='/api/bookings'&&!options.body)return [record];
    if(path.endsWith('/cancel')&&fail)throw failure(0);
  },{onHomeChange:()=>changes++});
  f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openHome({mode:'records'});
  await f.click('booking-cancel',{id:record.id});await f.click('booking-cancel-confirm',{id:record.id});assert.equal(f.ui.hasPending(),true);
  await f.click('booking-resource',{id:'discussion-1'});assert.match(f.ui.homeHTML(),/取消结果尚未确认/);
  f.ui.leaveHome();fail=false;await f.click('booking-cancel-confirm',{id:record.id});
  const writes=f.calls.filter(c=>c.body);assert.equal(writes.length,2);assert.equal(writes[0].path,writes[1].path);assert.deepEqual(writes[0].body,writes[1].body);
  assert.equal(changes,1);assert.equal(f.ui.hasPending(),false);
});

test('fresh cancelled record resolves an uncertain cancellation without another write',async()=>{
  let cancelled=false;const f=fixture((path,options)=>{
    if(path==='/api/bookings'&&!options.body)return [{...record,status:cancelled?'cancelled':'confirmed'}];
    if(path.endsWith('/cancel')){cancelled=true;throw failure(0);}
  });
  await f.start();await f.click('booking-cancel-confirm',{id:record.id});assert.equal(f.ui.hasPending(),true);
  await f.click('booking-refresh');assert.equal(f.ui.hasPending(),false);assert.match(f.ui.pageHTML(),/已取消/);assert.equal(f.calls.filter(c=>c.body).length,1);
});

test('home record detail reads actual status and timestamp history without a write',async()=>{
  const f=fixture(path=>path==='/api/bookings/'+record.id?{...record,status:'cancelled',created_at:'2026-10-10T00:00:00Z',cancelled_at:'2026-10-10T02:00:00Z'}:undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openHome({mode:'detail',id:record.id});
  assert.ok(f.calls.some(c=>c.path==='/api/bookings/'+record.id));assert.match(f.dialog,/预约历史/);assert.match(f.dialog,/取消预约 · 10\/10周六 10:00/);
  assert.doesNotMatch(f.dialog,/data-action="booking-cancel"/);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('late home booking detail cannot reopen after leaving the host',async()=>{
  let resolve;const f=fixture(path=>path==='/api/bookings/'+record.id?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});const opened=f.ui.openHome({id:record.id});
  for(let i=0;i<30&&!resolve;i++)await Promise.resolve();assert.equal(typeof resolve,'function');
  const before=f.dialog;f.ui.leaveHome();resolve(record);await opened;assert.equal(f.dialog,before);
});

test('slow home activation cannot overwrite a newer home prefill',async()=>{
  let slow=true,release;const f=fixture(path=>slow&&path==='/api/booking-resources'?new Promise(r=>release=r):undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});const old=f.ui.openHome({booking:{resource_id:'discussion-1'}});
  f.ui.leaveHome();slow=false;await f.ui.openHome({booking:{resource_id:'badminton-1'}});release(resources);await old;
  const slotsReads=f.calls.filter(c=>c.path.includes('/slots'));assert.doesNotMatch(slotsReads.at(-1).path,/discussion-1/);
  assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('a delayed initial list cannot reapply prefill over a user choice made meanwhile',async()=>{
  let hold=false,release;const f=fixture((path,options)=>hold&&path==='/api/bookings'&&!options.body?new Promise(r=>release=r):undefined);
  await f.start();hold=true;const opening=f.ui.openHome({booking:{resource_id:'discussion-1'}});await waitForRecordsRequest(f,2);
  await f.click('booking-resource',{id:'badminton-1'});await f.click('booking-slot',{start:slot.start_at});release([]);await opening;
  assert.match(f.dialog,/羽毛球场/);assert.doesNotMatch(f.calls.filter(c=>c.path.includes('/slots')).at(-1).path,/discussion-1/);
  assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('ordinary home booking hides records between slots and confirmation; receipt toggles records in place',async()=>{
  const f=fixture((path,options)=>path==='/api/bookings'&&!options.body?[record]:undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openHome();
  assert.match(f.ui.homeHTML(),/booking-home-booking/);assert.match(f.ui.homeHTML(),/<section class="booking-my" id="booking-my" hidden>/);
  assert.match(f.ui.homeHTML(),/<section class="surface booking-selection"\s+aria-label/);
  await f.click('booking-resource',{id:'badminton-1'});await f.click('booking-date',{date:'2026-10-11'});await f.click('booking-slot',{start:slot.start_at});assert.match(f.dialog,/确认预约/);await f.click('booking-confirm');
  const before=f.calls.length;await f.click('booking-mine');assert.equal(f.ui.homeActive(),true);assert.equal(f.calls.length,before);
  assert.match(f.ui.homeHTML(),/booking-home-records/);assert.match(f.ui.homeHTML(),/<section class="surface booking-selection" hidden/);
  assert.doesNotMatch(f.ui.homeHTML(),/<section class="booking-my" id="booking-my" hidden>/);assert.match(f.ui.homeHTML(),/BK-demo/);
  await f.click('booking-again');assert.match(f.ui.homeHTML(),/booking-home-booking/);assert.match(f.ui.homeHTML(),/<section class="booking-my" id="booking-my" hidden>/);
  f.ui.leaveHome();assert.doesNotMatch(f.ui.pageHTML(),/<section class="booking-my" id="booking-my" hidden>/);
});

test('Escape-equivalent detail invalidation rejects late home booking detail reads',async()=>{
  let resolve;const f=fixture(path=>path==='/api/bookings/'+record.id?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});const opening=f.ui.openHome({id:record.id});
  for(let i=0;i<30&&!resolve;i++)await Promise.resolve();assert.equal(typeof resolve,'function');const before=f.dialog;
  f.ui.invalidateDetail();resolve(record);await opening;assert.equal(f.dialog,before);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('new booking confirmation invalidates an older pending detail without clearing its selected slot',async()=>{
  let resolve;const f=fixture(path=>path==='/api/bookings/'+record.id?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openHome();await f.click('booking-resource',{id:'badminton-1'});await f.click('booking-date',{date:'2026-10-11'});const detail=f.click('booking-detail',{id:record.id});
  await f.click('booking-slot',{start:slot.start_at});const confirmation=f.dialog;assert.match(confirmation,/确认预约/);
  resolve(record);await detail;assert.equal(f.dialog,confirmation);assert.match(f.ui.homeHTML(),/已选/);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('detail invalidation retains an unknown booking request for original-key retry',async()=>{
  let fail=true;const f=fixture((path,options)=>{if(path==='/api/bookings'&&options.body&&fail)throw failure(0);});
  await f.start();await f.select();await f.click('booking-confirm');f.ui.invalidateDetail();assert.equal(f.ui.hasPending(),true);
  await f.ui.openHome();assert.match(f.dialog,/确认预约/);fail=false;await f.click('booking-confirm');
  const writes=f.calls.filter(c=>c.body);assert.deepEqual(writes[0].body,writes[1].body);
});

test('a newer home booking query invalidates an older separately opened record detail',async()=>{
  let resolve;const f=fixture(path=>path==='/api/bookings/'+record.id?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openHome();const detail=f.click('booking-detail',{id:record.id});
  const before=f.dialog;await f.ui.openHome({booking:{resource_id:'discussion-1'}});resolve(record);await detail;
  assert.equal(f.dialog,before);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('seven date signatures share the campus palette and preserve date-button read-only selection and fourteen slots',async()=>{
  const f=fixture();await f.start();const html=f.ui.pageHTML();
  for(let i=0;i<7;i++){
    const date=`2026-10-${10+i}`,meta=weekdayMeta(date);
    assert.ok(html.includes(`data-date="${date}"`));assert.ok(html.includes(displayCopy(weekdaySignature(date))));
    assert.ok(html.includes(`--weekday-color:${meta.color}`));
  }
  assert.equal((html.match(/data-action="booking-slot"/g)||[]).length,14);
  await f.click('booking-date',{date:'2026-10-12'});
  assert.match(f.calls.at(-1).path,/\/slots\?date=2026-10-12$/);
  assert.equal(f.calls.filter(call=>call.body).length,0);
});

test('venue signatures use discovered types or actual resource IDs, never an arbitrary display name',async()=>{
  assert.equal(bookingResourceKind({resource_id:'discussion-1',resource_name:'羽毛球场'}),'discussion');
  assert.equal(bookingResourceKind({resource_id:'unknown',resource_name:'羽毛球场'}),'');
  assert.equal(bookingResourceKind({resource_id:'from-server'},[{id:'from-server',kind:'badminton'}]),'badminton');
  assert.equal(bookingResourceKind({resource_id:'from-server'},[{id:'from-server',kind:'other'}]),'');
  const f=fixture(path=>path==='/api/bookings'?[record,{...record,id:'BK-discussion',resource_id:'discussion-1',resource_name:'讨论室'}]:undefined);
  await f.start();const html=f.ui.pageHTML();assert.match(html,/booking-record-main[^]*data-resource-kind="badminton"/);assert.match(html,/data-resource-kind="discussion"/);
  assert.ok(html.includes(displayCopy(weekdaySignature(record.start_at))));assert.match(html,/booking-record-date[^]*09:00[^]*至 10:00/);
  assert.equal(f.calls.filter(call=>call.body).length,0);
});

test('a cold owned detail uses the shared Beijing weekday signature across UTC midnight without creating anything',async()=>{
  const edge={...record,start_at:'2026-10-11T16:00:00Z',end_at:'2026-10-11T17:00:00Z'};
  const f=fixture(path=>path==='/api/bookings/BK-demo'?edge:undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});await f.ui.openDetail(edge.id);
  assert.ok(f.dialog.includes(displayCopy(weekdaySignature(edge.start_at))));assert.match(f.dialog,/weekday-date">10\/12<[^]*weekday-name">周一</);
  assert.match(f.dialog,/00:00–01:00/);assert.match(f.dialog,/data-resource-kind="badminton"/);
  assert.equal(f.calls.filter(call=>call.body).length,0);
});

test('choosing a real ambiguous resource rechecks and retains the explicitly requested time without writing',async()=>{
  const f=fixture();f.ui.setIdentity({id:'student-1',role:'student'});
  await f.ui.openHome({plan:{fields:{date:'2026-10-11',requested_start_at:slot.start_at},uncertain_fields:['resource_id'],resource_candidates:resources}});
  assert.equal(f.ui.semanticContext().fields.resource_id,'');
  assert.equal(f.ui.semanticContext().fields.start_at,'');
  await f.click('booking-resource',{id:'discussion-1'});
  assert.equal(f.ui.semanticContext().fields.resource_id,'discussion-1');
  assert.equal(f.ui.semanticContext().fields.start_at,slot.start_at);
  assert.match(f.calls.find(c=>c.path.includes('discussion-1/slots')).path,/date=2026-10-11/);
  assert.match(f.dialog,/确认预约/);assert.equal(f.calls.filter(c=>c.body).length,0);
});

test('an occupied explicitly requested time is never replaced by another available slot after choosing a candidate',async()=>{
  const f=fixture(path=>path.includes('/slots')?{today:'2026-10-10',date:'2026-10-11',slots:[{...slot,available:false},{...slot,start_at:'2026-10-11T02:00:00Z',end_at:'2026-10-11T03:00:00Z'}]}:undefined);
  f.ui.setIdentity({id:'student-1',role:'student'});
  await f.ui.openHome({plan:{fields:{date:'2026-10-11',requested_start_at:slot.start_at},uncertain_fields:['resource_id'],resource_candidates:resources}});
  await f.click('booking-resource',{id:'discussion-1'});
  assert.equal(f.ui.semanticContext().fields.start_at,'');assert.equal(f.dialog,'');
  assert.equal(f.calls.filter(c=>c.body).length,0);
});
