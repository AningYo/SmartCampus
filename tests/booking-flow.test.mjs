import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingUI,bookingResourceLabel,bookingResourceLocation} from '../dist/booking.js';
import {setLanguage,catalogs} from '../dist/i18n.js';
import {zh,en} from '../dist/locales/booking.js';

const directory=[
  {id:'badminton-1',kind:'badminton',code:'LEGACY-BADMINTON-1',name:'羽毛球场',name_en:'Original badminton court',location:'地点待核对',verified:false},
  {id:'south-1',kind:'badminton',code:'NH-01',name:'南湖1号场（合成演示）',name_en:'Nanhu court 1 (synthetic demo)',location:'南湖运动区',capacity:4,verified:true,active:true,booking_enabled:true},
  {id:'south-2',kind:'badminton',code:'NH-02',name:'南湖2号场（合成演示）',name_en:'Nanhu court 2 (synthetic demo)',location:'南湖运动区',capacity:4,verified:true,active:true,booking_enabled:true},
  {id:'discussion-1',kind:'discussion',code:'LEGACY-DISCUSSION-1',name:'讨论室',location:'地点待核对',verified:false},
  {id:'n101',kind:'classroom',code:'N101',name:'N101教室（合成演示）',name_en:'N101 classroom (synthetic demo)',location:'北楼1层',capacity:30,verified:true,active:true,booking_enabled:true},
  {id:'n102',kind:'classroom',code:'N102',name:'N102教室（合成演示）',location:'北楼1层',verified:true,active:true,booking_enabled:false}
];
const requested='2026-10-11T10:00:00Z';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function fixture(override=()=>undefined,resources=directory){
  const handlers={},calls=[];let dialog='',sequence=0;
  const reviewEdit={disabled:false};
  const root={addEventListener:(name,fn)=>handlers[name]=fn,querySelector:selector=>selector==='#home-card-detail [data-action="booking-edit"]'?reviewEdit:null,getElementById:()=>null};
  const request=async(path,options={})=>{calls.push({path,...options});const result=await override(path,options);if(result!==undefined)return result;
    if(path==='/api/booking-resources')return resources;
    if(path.includes('/slots')){const date=new URL(path,'http://localhost').searchParams.get('date')||'2026-10-10';return {today:'2026-10-10',date,slots:Array.from({length:14},(_,i)=>({start_at:new Date(Date.parse(date+'T00:00:00+08:00')+(8+i)*3600000).toISOString().replace('.000Z','Z'),end_at:new Date(Date.parse(date+'T00:00:00+08:00')+(9+i)*3600000).toISOString().replace('.000Z','Z'),available:true,past:false}))};}
    if(path==='/api/bookings'&&!options.body)return [];
    if(path==='/api/bookings')return {id:'BK-flow',status:'confirmed',...options.body,resource_kind:'badminton',resource_name:'南湖1号场（合成演示）',resource_location:'南湖运动区',end_at:new Date(Date.parse(options.body.start_at)+3600000).toISOString()};
  };
  const ui=createBookingUI({root,request,render:()=>{throw new Error('must not rebuild outer page');},notify:()=>{},openDialog:html=>dialog=html,closeDialog:()=>dialog='',now:()=>Date.parse('2026-10-10T00:00:00Z'),makeRequestId:()=>`flow-${++sequence}`});
  ui.setIdentity({id:'student-flow',role:'student'});
  const click=(action,data={})=>handlers.click({target:{closest:()=>({dataset:{action,...data},disabled:false,textContent:''})}});
  return {ui,calls,click,reviewEdit,get dialog(){return dialog;}};
}
const options=html=>[...html.matchAll(/data-action="booking-resource" data-id="([^"]+)"/g)].map(m=>m[1]);
const writes=f=>f.calls.filter(c=>c.body);
const slotsReads=f=>f.calls.filter(c=>c.path.includes('/slots'));

test('cold page exposes three type entrances, no individual resources and no invented slots',async()=>{
  const f=fixture();await f.ui.start();const html=f.ui.pageHTML();
  assert.equal((html.match(/data-action="booking-type"/g)||[]).length,3);
  assert.deepEqual(options(html),[]);assert.equal(slotsReads(f).length,0);
  assert.doesNotMatch(html,/data-action="booking-slot"/);assert.match(html,/booking.prompt.type/);
  assert.match(html,/href="#admin"/);assert.equal(writes(f).length,0);
});

test('type entrances filter compact resources; type changes clear only incompatible fields',async()=>{
  const f=fixture();await f.ui.start();await f.click('booking-type',{kind:'badminton'});
  assert.deepEqual(options(f.ui.pageHTML()),['badminton-1','south-1','south-2']);
  assert.doesNotMatch(f.ui.pageHTML().match(/<div class="booking-resources"[^]*?<\/div>/)?.[0]||'',/data-illustration|LEGACY-/);
  await f.click('booking-resource',{id:'south-1'});await f.click('booking-date',{date:'2026-10-11'});await f.click('booking-slot',{start:requested});
  await f.click('booking-type',{kind:'classroom'});
  assert.deepEqual(options(f.ui.pageHTML()),['n101','n102']);
  assert.deepEqual(f.ui.semanticContext().fields,{resource_kind:'classroom',resource_id:'',date:'2026-10-11',start_at:'',requested_start_at:'',day_part:''});
  assert.doesNotMatch(f.ui.pageHTML(),/data-action="booking-slot"/);assert.equal(writes(f).length,0);
});

test('a generic type is not an entity, even when its directory has exactly one resource',async()=>{
  const only=[directory[3]],f=fixture(()=>undefined,only);
  await f.ui.openHome({plan:{fields:{resource_kind:'discussion'},uncertain_fields:['resource_id'],resource_candidates:only}});
  assert.equal(f.ui.semanticContext().fields.resource_kind,'discussion');assert.equal(f.ui.semanticContext().fields.resource_id,'');
  assert.deepEqual(options(f.ui.homeHTML()),['discussion-1']);assert.equal(slotsReads(f).length,0);assert.equal(f.dialog,'');
});

test('default server today never becomes an explicitly chosen date or a confirmable slot',async()=>{
  const f=fixture();await f.ui.openHome({plan:{fields:{resource_kind:'badminton',resource_id:'south-1'}}});
  assert.equal(f.ui.semanticContext().fields.date,'');assert.doesNotMatch(f.ui.homeHTML(),/data-action="booking-slot"/);
  await f.click('booking-slot',{start:'2026-10-10T10:00:00Z'});await f.click('booking-confirm');
  assert.equal(writes(f).length,0);assert.equal(f.dialog,'');
  await f.click('booking-date',{date:'2026-10-11'});await f.click('booking-slot',{start:requested});
  assert.match(f.dialog,/booking.action.confirm/);assert.equal(writes(f).length,0);
});

test('complete explicit home intent rechecks actual resource and goes directly to one confirmation',async()=>{
  const f=fixture();await f.ui.openHome({plan:{message_codes:[{code:'app.plan.finite_rules',params:{}}],fields:{resource_kind:'badminton',resource_id:'south-2',date:'2026-10-11',start_at:requested}}});
  assert.doesNotMatch(f.ui.homeHTML(),/data-copy-id="app.plan.finite_rules"/);
  assert.equal(f.ui.semanticContext().fields.start_at,requested);
  assert.match(slotsReads(f).at(-1).path,/south-2\/slots\?date=2026-10-11$/);
  assert.match(f.ui.homeHTML(),/booking-home-review/);assert.match(f.ui.homeHTML(),/booking-selection" hidden/);
  assert.equal((f.dialog.match(/data-action="booking-confirm"/g)||[]).length,1);assert.equal(writes(f).length,0);
  await f.click('booking-confirm');assert.equal(writes(f).length,1);assert.equal(writes(f)[0].body.resource_id,'south-2');
  assert.match(f.ui.homeHTML(),/booking.receipt.success/);assert.doesNotMatch(f.ui.homeHTML(),/booking.time.zone/);
  assert.doesNotMatch(f.ui.homeHTML(),/app.plan.finite_rules|未执行写入/);
});

test('candidate choice honors requested hour; occupied hour is explained without a substitute or write',async()=>{
  const f=fixture(path=>path.includes('/slots')?{today:'2026-10-10',date:'2026-10-11',slots:[{start_at:requested,end_at:'2026-10-11T11:00:00Z',available:false,past:false},{start_at:'2026-10-11T11:00:00Z',end_at:'2026-10-11T12:00:00Z',available:true,past:false}]}:undefined);
  await f.ui.openHome({plan:{fields:{resource_kind:'badminton',date:'2026-10-11',requested_start_at:requested},uncertain_fields:['resource_id'],resource_candidates:directory.slice(0,3)}});
  await f.click('booking-resource',{id:'south-1'});
  assert.equal(f.ui.semanticContext().fields.start_at,'');assert.equal(f.dialog,'');assert.equal(writes(f).length,0);
  assert.match(f.ui.homeHTML(),/booking.prompt.requested_unavailable/);
});

test('manual hour replaces the original parsed hint before switching resources and fresh review',async()=>{
  const f=fixture(),manual='2026-10-11T11:00:00Z';
  await f.ui.openHome({plan:{fields:{resource_kind:'badminton',date:'2026-10-11',requested_start_at:requested},uncertain_fields:['resource_id'],resource_candidates:directory.slice(0,3)}});
  await f.click('booking-resource',{id:'south-1'});
  assert.equal(f.ui.semanticContext().fields.start_at,requested);
  await f.click('booking-edit');await f.click('booking-slot',{start:manual});
  assert.equal(f.ui.semanticContext().fields.requested_start_at,manual);
  await f.click('booking-edit');await f.click('booking-change-resource');await f.click('booking-resource',{id:'south-2'});
  assert.match(slotsReads(f).at(-1).path,/south-2\/slots\?date=2026-10-11$/);
  assert.equal(f.ui.semanticContext().fields.start_at,manual);
  assert.equal(f.ui.semanticContext().fields.requested_start_at,manual);
  assert.match(f.dialog,/19:00–20:00/);assert.doesNotMatch(f.dialog,/18:00–19:00/);
  assert.equal(writes(f).length,0);
});

test('unavailable latest manual hour on a different resource does not fall back to the old parsed hour',async()=>{
  const manual='2026-10-11T11:00:00Z';
  const f=fixture(path=>path.includes('/south-2/slots')?{today:'2026-10-10',date:'2026-10-11',slots:[
    {start_at:requested,end_at:manual,available:true,past:false},
    {start_at:manual,end_at:'2026-10-11T12:00:00Z',available:false,past:false}]}:undefined);
  await f.ui.openHome({plan:{fields:{resource_kind:'badminton',date:'2026-10-11',requested_start_at:requested},uncertain_fields:['resource_id'],resource_candidates:directory.slice(0,3)}});
  await f.click('booking-resource',{id:'south-1'});await f.click('booking-edit');await f.click('booking-slot',{start:manual});
  await f.click('booking-resource',{id:'south-2'});
  assert.equal(f.ui.semanticContext().fields.start_at,'');
  assert.equal(f.ui.semanticContext().fields.requested_start_at,manual);
  assert.equal(f.dialog,'');assert.match(f.ui.homeHTML(),/booking.prompt.requested_unavailable/);
  assert.equal(writes(f).length,0);
});

test('a late semantic read cannot restore the old requested hour after a manual edit',async()=>{
  const f=fixture(),manual='2026-10-11T11:00:00Z';
  await f.ui.openHome({plan:{fields:{resource_kind:'badminton',date:'2026-10-11',requested_start_at:requested},uncertain_fields:['resource_id'],resource_candidates:directory.slice(0,3)}});
  await f.click('booking-resource',{id:'south-1'});const since=f.ui.editVersion();
  await f.click('booking-edit');await f.click('booking-slot',{start:manual});
  await f.ui.applyPlan({fields:{requested_start_at:requested,start_at:requested}},since);
  assert.equal(f.ui.semanticContext().fields.start_at,manual);
  assert.equal(f.ui.semanticContext().fields.requested_start_at,manual);
  await f.click('booking-resource',{id:'south-2'});
  assert.equal(f.ui.semanticContext().fields.start_at,manual);assert.equal(writes(f).length,0);
});

test('resource changes retain manual hour only after the latest fresh response and reset drops its hint',async()=>{
  const pending=deferred(),manual='2026-10-11T11:00:00Z';let held=false;
  const f=fixture(path=>held&&path.includes('/south-2/slots')?pending.promise:undefined);
  await f.ui.openHome({plan:{fields:{resource_kind:'badminton',date:'2026-10-11',requested_start_at:requested},uncertain_fields:['resource_id'],resource_candidates:directory.slice(0,3)}});
  await f.click('booking-resource',{id:'south-1'});await f.click('booking-edit');await f.click('booking-slot',{start:manual});held=true;
  const switching=f.click('booking-resource',{id:'south-2'});
  assert.equal(f.ui.semanticContext().fields.start_at,'');assert.equal(f.dialog,'');
  assert.equal(f.ui.semanticContext().fields.requested_start_at,manual);
  held=false;await f.click('booking-date',{date:'2026-10-12'});
  pending.resolve({today:'2026-10-10',date:'2026-10-11',slots:[{start_at:manual,end_at:'2026-10-11T12:00:00Z',available:true,past:false}]});
  await switching;
  assert.equal(f.ui.semanticContext().fields.start_at,'');assert.equal(f.dialog,'');
  assert.equal(f.ui.semanticContext().fields.date,'2026-10-12');assert.equal(f.ui.semanticContext().fields.requested_start_at,'');
  f.ui.resetForNew();assert.equal(f.ui.semanticContext().fields.requested_start_at,'');
  assert.equal(writes(f).length,0);
});

test('late resource availability cannot cross a newer type/resource/date selection',async()=>{
  const slow=deferred();let hold=false;
  const f=fixture(path=>hold&&path.includes('/south-1/slots')?slow.promise:undefined);
  await f.ui.start();await f.click('booking-type',{kind:'badminton'});await f.click('booking-date',{date:'2026-10-11'});hold=true;
  const pending=f.click('booking-resource',{id:'south-1'});
  await f.click('booking-type',{kind:'classroom'});await f.click('booking-resource',{id:'n101'});await f.click('booking-date',{date:'2026-10-12'});
  const before=f.ui.pageHTML();slow.resolve({today:'2026-10-10',date:'2026-10-11',slots:[]});await pending;
  assert.equal(f.ui.pageHTML(),before);assert.equal(f.ui.semanticContext().fields.resource_id,'n101');assert.equal(f.ui.semanticContext().fields.date,'2026-10-12');
  assert.equal(writes(f).length,0);
});

test('unverified and paused resources remain explicit choices but cannot reach a new write',async()=>{
  const f=fixture();await f.ui.start();await f.click('booking-type',{kind:'badminton'});await f.click('booking-resource',{id:'badminton-1'});await f.click('booking-date',{date:'2026-10-11'});
  await f.click('booking-slot',{start:requested});await f.click('booking-confirm');assert.equal(f.dialog,'');assert.match(f.ui.pageHTML(),/booking.status.unverified/);
  await f.click('booking-type',{kind:'classroom'});await f.click('booking-resource',{id:'n102'});await f.click('booking-slot',{start:requested});await f.click('booking-confirm');
  assert.equal(writes(f).length,0);assert.match(f.ui.pageHTML(),/booking.status.paused/);
});

test('unknown original request remains immutable through type changes, corrections and language switch',async()=>{
  let fail=true;const f=fixture((path,opts)=>path==='/api/bookings'&&opts.body&&fail?Promise.reject(new Error('offline')):undefined);
  await f.ui.openHome({plan:{message_codes:[{code:'app.plan.finite_rules',params:{}}],fields:{resource_kind:'badminton',resource_id:'south-1',date:'2026-10-11',start_at:requested}}});
  await f.click('booking-confirm');const original=writes(f)[0].body;assert.ok(Object.isFrozen(original));assert.equal(f.ui.hasPending(),true);
  assert.equal(f.reviewEdit.disabled,true);
  assert.doesNotMatch(f.ui.homeHTML(),/app.plan.finite_rules|未执行写入/);
  await f.click('booking-type',{kind:'classroom'});assert.equal(await f.ui.applyPlan({fields:{resource_kind:'classroom',resource_id:'n101'}}),false);
  const context=f.ui.semanticContext();setLanguage('en');assert.match(f.ui.homeHTML(),/Review original reservation/);assert.deepEqual(f.ui.semanticContext(),context);
  fail=false;await f.click('booking-confirm');setLanguage('zh');assert.deepEqual(writes(f).map(c=>c.body),[original,original]);assert.equal(f.reviewEdit.disabled,false);
});

test('resource directory refresh failure cannot override a confirmed receipt',async()=>{
  let readFail=false;const f=fixture(path=>readFail&&path==='/api/booking-resources'?Promise.reject(new Error('offline')):undefined);
  await f.ui.openHome({plan:{fields:{resource_kind:'badminton',resource_id:'south-1',date:'2026-10-11',start_at:requested}}});await f.click('booking-confirm');readFail=true;
  await f.click('booking-refresh');assert.match(f.ui.homeHTML(),/booking.receipt.success/);assert.equal(writes(f).length,1);
});

test('a late semantic plan cannot override manual type, entity and date edits',async()=>{
  const f=fixture();await f.ui.openHome({plan:{fields:{resource_kind:'badminton'}}});const since=f.ui.editVersion();
  await f.click('booking-type',{kind:'classroom'});await f.click('booking-resource',{id:'n101'});await f.click('booking-date',{date:'2026-10-12'});
  await f.ui.applyPlan({fields:{resource_kind:'badminton',resource_id:'south-1',date:'2026-10-11',start_at:requested}},since);
  assert.equal(f.ui.semanticContext().fields.resource_kind,'classroom');assert.equal(f.ui.semanticContext().fields.resource_id,'n101');assert.equal(f.ui.semanticContext().fields.date,'2026-10-12');assert.equal(f.ui.semanticContext().fields.start_at,'');
});

test('a delayed initial home plan uses its original edit version, not the version after user edits',async()=>{
  const slow=deferred();let held=false;const f=fixture((path,opts)=>held&&path==='/api/bookings'&&!opts.body?slow.promise:undefined);
  await f.ui.start();held=true;
  const opening=f.ui.openHome({plan:{fields:{resource_kind:'badminton',resource_id:'south-1',date:'2026-10-11',start_at:requested}}});
  for(let i=0;i<30&&!f.calls.some((c,index)=>index>0&&c.path==='/api/bookings'&&!c.body);i++)await Promise.resolve();
  await f.click('booking-type',{kind:'classroom'});await f.click('booking-resource',{id:'n101'});await f.click('booking-date',{date:'2026-10-12'});
  slow.resolve([]);await opening;
  assert.equal(f.ui.semanticContext().fields.resource_kind,'classroom');assert.equal(f.ui.semanticContext().fields.resource_id,'n101');assert.equal(f.ui.semanticContext().fields.date,'2026-10-12');assert.equal(f.dialog,'');
});

test('booking copy uses same locale IDs and placeholders; English is bound without changing domain fields',async()=>{
  assert.deepEqual(Object.keys(zh).sort(),Object.keys(en).sort());
  for(const id of Object.keys(zh))assert.deepEqual([...zh[id].matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(),[...en[id].matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(),id);
  const f=fixture();await f.ui.openHome({plan:{fields:{resource_kind:'badminton',date:'2026-10-11',day_part:'afternoon'},message_codes:[{code:'app.plan.review',params:{}}]}});
  const context=f.ui.semanticContext(),calls=f.calls.length;setLanguage('en');const html=f.ui.homeHTML();
  assert.doesNotMatch(html,/data-copy-id="booking.part.afternoon"/);assert.equal(context.fields.day_part,'afternoon');assert.match(html,/Choose a specific venue/);
  assert.deepEqual(f.ui.semanticContext(),context);assert.equal(f.calls.length,calls);setLanguage('zh');
  for(const id of Object.keys(zh))assert.equal(catalogs.zh[id],zh[id]);
});

test('legacy technical code is not the student-facing venue label and user data is escaped',()=>{
  const legacy=bookingResourceLabel({resource_id:'badminton-1'},directory);assert.doesNotMatch(legacy,/LEGACY-/);assert.match(legacy,/羽毛球场/);
  assert.doesNotMatch(bookingResourceLabel({resource_name:'<script>mine</script>',resource_name_en:'<unsafe>',resource_code:'CODE'}),/<script>|<unsafe>/);
});

test('English page heading stays concise and keeps a stable copy binding',async()=>{
  const f=fixture();await f.ui.start();setLanguage('en');const html=f.ui.pageHTML();setLanguage('zh');
  assert.match(html,/<h1><span data-copy-id="booking.heading.title"[^>]*>Book a venue<\/span><\/h1>/);
  assert.doesNotMatch(html,/For your plans,make room\./);
});

test('a historical name without English snapshot cannot borrow a newly renamed directory label or location',()=>{
  const old={id:'BK-old',resource_id:'changed',resource_name:'原场地名称'},current=[{id:'changed',name:'新场地名称',name_en:'New venue name',code:'NEW-1',location:'新地点'}];
  setLanguage('en');const html=bookingResourceLabel(old,current);setLanguage('zh');
  assert.match(html,/原场地名称/);assert.doesNotMatch(html,/New venue name|新场地名称|NEW-1|data-entity-en/);
  assert.equal(bookingResourceLocation(old,current),'');
  assert.equal(bookingResourceLocation({...old,resource_location:''},current),'');
});

test('explicit historical English and location remain authoritative after directory changes',()=>{
  const old={id:'BK-old',resource_id:'changed',resource_name:'原名称',resource_name_en:'Original venue',resource_code:'OLD-1',resource_location:'原地点'},current=[{id:'changed',name:'新名称',name_en:'New venue',code:'NEW-1',location:'新地点'}];
  setLanguage('en');const html=bookingResourceLabel(old,current);setLanguage('zh');
  assert.match(html,/Original venue/);assert.match(html,/OLD-1/);assert.doesNotMatch(html,/New venue|NEW-1/);assert.match(bookingResourceLocation(old,current),/原地点/);
});

test('matching unchanged name permits explicit current English, but never fills absent old location or code',()=>{
  const old={id:'BK-old',resource_id:'same',resource_name:'同一场地'},current=[{id:'same',name:'同一场地',name_en:'Same venue',code:'CODE-NOW',location:'地点现在'}];
  setLanguage('en');const html=bookingResourceLabel(old,current);setLanguage('zh');
  assert.match(html,/Same venue/);assert.doesNotMatch(html,/CODE-NOW/);assert.equal(bookingResourceLocation(old,current),'');
});

test('legacy record lacking snapshot keeps its original fixed resource label, without invented modern metadata',()=>{
  const old={id:'BK-legacy',resource_id:'badminton-1'},current=[{id:'badminton-1',name:'管理员新名',name_en:'Administrator new name',code:'NEW',location:'新的地点'}];
  setLanguage('en');const html=bookingResourceLabel(old,current);setLanguage('zh');
  assert.match(html,/羽毛球场/);assert.doesNotMatch(html,/Administrator new name|管理员新名|NEW/);assert.equal(bookingResourceLocation(old,current),'');
});
