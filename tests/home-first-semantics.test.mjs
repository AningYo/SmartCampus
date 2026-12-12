import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeHomeFields,validProfileContact} from '../dist/home-fields.js';
import {createRepairPilot} from '../dist/repair-pilot.js';
import {createAdministrationUI} from '../dist/administration.js';
import {createBookingUI} from '../dist/booking.js';
import {createUnifiedUI} from '../dist/unify.js';

const actor={id:'student-one',account_id:'student-one',role:'student',name:'合成学生',profile:{phone:'13800138000',dorm:'南4-203'}};
const rootFixture=()=>{const events={},nodes=new Map();return {events,nodes,root:{getElementById:id=>nodes.get(id),querySelector:()=>null,addEventListener:(name,fn)=>events[name]=fn}};};
test('named correction changes only named fields and never overwrites a newer manual edit',()=>{
  const initial={purpose:'人工用途',language:'中文',phone:'13800138000'};
  assert.deepEqual(mergeHomeFields(initial,{fields:{language:'英文',purpose:'迟到的用途'}},{purpose:12},10),{...initial,language:'英文'});
  assert.equal(mergeHomeFields(initial,{fields:{phone:'13900139000'},uncertain_fields:['phone']}).phone,initial.phone);
  assert.deepEqual(validProfileContact({phone:'',dorm:'教室A101'}),{phone:'',location:''});
  assert.deepEqual(validProfileContact(actor.profile),{phone:'13800138000',location:'南区4栋203'});
});
test('one grounded repair plan goes straight to review; profile defaults are not Mock and edits survive profile saves',async()=>{
  const f=rootFixture(),calls=[];
  const ui=createRepairPilot({root:f.root,student:{phone:'19999999999'},currentView:()=>'#home',render:()=>{},notify:()=>{},request:async(path,options)=>{calls.push({path,options});if(path==='/api/auth/session')return actor;return [];}});
  await ui.openHome({text:'空调震动很大',plan:{intent:'repair',action:'create',fields:{device:'空调',description:'空调震动很大'},uncertain_fields:[],status:'needs_review'}});
  assert.match(ui.homeHTML(),/核对报修信息/);assert.match(ui.homeHTML(),/13800138000/);assert.match(ui.homeHTML(),/南区4栋203/);
  assert.doesNotMatch(ui.homeHTML(),/19999999999/);assert.ok(calls.every(c=>c.path!=='/api/repair-parses'));
  f.events.input({target:{id:'pilot-location',name:'location',value:'北区2栋411',closest:()=>({})}});
  const before=ui.editVersion();
  f.events.input({target:{id:'pilot-phone',name:'phone',value:'13700137000',closest:()=>({})}});
  ui.applyPlan({fields:{phone:'13600136000',description:'空调持续震动'},uncertain_fields:[],status:'ready'},before);
  ui.updateProfile({phone:'13500135000',dorm:'1栋101'});
  assert.match(ui.homeHTML(),/13700137000/);assert.match(ui.homeHTML(),/北区2栋411/);assert.match(ui.homeHTML(),/空调持续震动/);
  ui.applyPlan({fields:{},uncertain_fields:['location','phone'],status:'needs_review'});
  assert.doesNotMatch(ui.homeHTML(),/value="13700137000"|value="北区2栋411"/);assert.match(ui.homeHTML(),/存在否定、歧义或冲突/);
});
test('complete material plan skips duplicate AI; English correction keeps manual purpose and creates nothing',async()=>{
  const f=rootFixture(),calls=[];
  const ui=createAdministrationUI({root:f.root,notify:()=>{},request:async(path)=>{calls.push(path);return [];}});ui.setIdentity(actor);
  await ui.openHome({text:'中文在读证明用于实习申请',plan:{intent:'material',action:'create',status:'ready',fields:{service:'enrollment',language:'中文',purpose:'实习申请'}}});
  assert.match(ui.homeHTML(),/核对申请信息/);assert.equal(calls.length,0);
  f.events.input({target:{id:'adm-purpose',value:'手工补充实习用途',closest:()=>null}});
  ui.applyPlan({fields:{language:'英文'},uncertain_fields:[],status:'ready'});
  assert.match(ui.homeHTML(),/英文.*selected|selected.*英文/s);assert.match(ui.homeHTML(),/手工补充实习用途/);assert.equal(calls.length,0);
});
test('explicit booking plan checks real slot, shows compact review and changes only named hour',async()=>{
  const f=rootFixture(),calls=[];let dialog='';
  const slot=hour=>({start_at:`2026-10-12T${String(hour-8).padStart(2,'0')}:00:00Z`,end_at:`2026-10-12T${String(hour-7).padStart(2,'0')}:00:00Z`,available:true,past:false});
  const request=async(path,options)=>{calls.push({path,options});if(path==='/api/booking-resources')return [{id:'discussion-1',name:'讨论室',kind:'discussion'}];if(path.includes('/slots'))return {today:'2026-10-11',date:'2026-10-12',slots:[slot(15),slot(16)]};return [];};
  const ui=createBookingUI({root:f.root,request,notify:()=>{},openDialog:html=>dialog=html,closeDialog:()=>{},now:()=>Date.parse('2026-10-11T00:00:00Z')});ui.setIdentity(actor);
  await ui.openHome({plan:{intent:'booking',action:'create',status:'ready',fields:{resource_id:'discussion-1',date:'2026-10-12',day_part:'afternoon',start_at:slot(15).start_at}}});
  assert.match(ui.homeHTML(),/核对本次预约/);assert.match(ui.homeHTML(),/booking-selection" hidden/);assert.match(dialog,/15:00–16:00/);
  await ui.applyPlan({action:'correct',fields:{start_at:slot(16).start_at},status:'ready'});
  assert.match(dialog,/16:00–17:00/);assert.equal(ui.semanticContext().fields.date,'2026-10-12');assert.ok(calls.every(c=>!c.options?.body));
  await ui.applyPlan({fields:{requested_start_at:slot(15).start_at},uncertain_fields:['start_at'],messages:['指定时段已被预约，没有自动更换时间。'],message_codes:[{code:'app.plan.slot_unavailable',params:{}}],status:'needs_review'});
  assert.match(ui.homeHTML(),/没有自动更换时间/);assert.equal(ui.semanticContext().fields.start_at,'');
});
test('home correction keeps mounted controller and new business opens immediately without a discard gate or write',async()=>{
  const f=rootFixture(),output={innerHTML:''},status={textContent:'',innerHTML:''},opened=[],applied=[];
  f.nodes.set('intent-result',output);f.nodes.set('home-card-status',status);
  const c={homeHTML:()=>'<form>draft</form>',openHome:async value=>opened.push(value),leaveHome:()=>{},hasDraft:()=>opened.length>0,hasPending:()=>false,isBusy:()=>false,editVersion:()=>5,semanticContext:()=>({intent:'material',action:'create',fields:{language:'中文'},request_version:5}),applyPlan:async(...v)=>applied.push(v)};
  const ui=createUnifiedUI({root:f.root,controllers:{material:c,booking:c},notify:()=>{},request:async(path,options)=>({intents:[options.body.text.includes('四点')?'booking':'material'],request_version:options.body.request_version,plans:[{intent:options.body.text.includes('四点')?'booking':'material',action:options.body.text==='要英文版'?'correct':'create',fields:{language:'英文'},status:'ready'}]})});ui.setIdentity(actor);
  await ui.runQuery('申请在读证明');const original=output.innerHTML;
  await ui.runQuery('要英文版');assert.equal(applied.length,1);assert.equal(opened.length,1);assert.equal(output.innerHTML,original);
  await ui.runQuery('预约四点讨论室');assert.equal(opened.length,2);assert.equal(ui.detailOwner(),'booking');assert.doesNotMatch(output.innerHTML,/放下当前草稿|unify-replace/);
});
test('two plans for the same business require selecting one and never auto-open or write',async()=>{
  const f=rootFixture(),output={innerHTML:''},opened=[];f.nodes.set('intent-result',output);
  const plans=[15,16].map(hour=>({intent:'booking',action:'create',status:'ready',fields:{date:'2026-10-12',start_at:`2026-10-12T0${hour-8}:00:00Z`}}));
  const ui=createUnifiedUI({root:f.root,notify:()=>{},controllers:{booking:{homeHTML:()=>'',leaveHome:()=>{},openHome:async data=>opened.push(data)}},request:async(_path,options)=>({intents:['booking'],plans,request_version:options.body.request_version})});ui.setIdentity(actor);
  await ui.runQuery('明天三点和四点分别预约讨论室');assert.equal(opened.length,0);assert.match(output.innerHTML,/先办理哪一项/);assert.match(output.innerHTML,/data-index="1"/);
  await f.events.click({target:{closest:()=>({dataset:{action:'unify-plan',index:'1'}})}});
  assert.equal(opened.length,1);assert.equal(opened[0].plan,plans[1]);
});

test('leaving an assignment for a query or another assignment opens the actual new object, never updates the old answer',async()=>{
  const f=rootFixture(),output={innerHTML:''},opened=[],applied=[];f.nodes.set('intent-result',output);
  const c={homeHTML:()=>'<form>old answer</form>',openHome:async data=>opened.push(data),leaveHome(){},hasDraft:()=>true,hasPending:()=>false,isBusy:()=>false,semanticContext:()=>({intent:'learning',action:'submit',fields:{assignment_id:'old',answer:'old draft'}}),applyPlan:plan=>applied.push(plan)};
  let plan={intent:'learning',action:'query',fields:{},query_result:{kind:'schedule',sessions:[]},status:'ready'};
  const ui=createUnifiedUI({root:f.root,controllers:{learning:c},notify(){},request:async(_path,options)=>({intents:['learning'],plans:[plan],request_version:options.body.request_version})});ui.setIdentity(actor);
  await ui.openCard('assignment');await ui.runQuery('查明天课表');assert.equal(applied.length,0);assert.equal(opened.at(-1).plan.action,'query');
  plan={intent:'learning',action:'submit',fields:{assignment_id:'new',answer:'new answer'},status:'ready'};
  await ui.runQuery('交另一份作业');assert.equal(applied.length,0);assert.equal(opened.at(-1).mode,'assignment');assert.equal(opened.at(-1).plan.fields.assignment_id,'new');
});
