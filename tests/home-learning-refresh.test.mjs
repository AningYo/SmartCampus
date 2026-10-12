import test from 'node:test';
import assert from 'node:assert/strict';
import {createLearningUI} from '../dist/learning.js';

const actor={account_id:'student-a',role:'student'};
const assignment={id:'work-a',course_id:'course-a',title:'合成演示作业',course_name:'本人课程',description:'原要求',due_at:'2026-10-12T05:00:00Z',status:'pending',urgent:true,overdue:false,submission:null};
const session=(name='本人下午课程')=>({course_name:name,start_at:'2026-10-11T06:00:00Z',end_at:'2026-10-11T07:00:00Z',location:'合成教室'});
function fixture(){
  const handlers={},events={},calls=[],timers=new Map();let seq=0,dialog='',failure=false,hold=null;
  const state={assignments:[assignment],scoped:{kind:'schedule',start_date:'2026-10-11',end_date:'2026-10-11',day_part:'afternoon',sessions:[session()]}};
  const root={hidden:false,querySelector:()=>null,addEventListener:(name,fn)=>handlers[name]=fn,getElementById:()=>null};
  const request=async(path,options={})=>{
    calls.push({path,...options});
    if(path.includes('/schedule?')){if(hold)return hold;if(failure)throw new Error('offline');return state.scoped;}
    if(path==='/api/learning/courses')return [{id:'course-a',name:'本人课程'}];
    if(path==='/api/learning/assignments')return state.assignments;
    if(path==='/api/learning/schedule')return {now:'2026-10-11T08:00:00Z',today_sessions:[],week_sessions:[],next_session:null};
    if(path.endsWith('/submissions'))throw Object.assign(new Error('response lost'),{status:0});
    return state.assignments.find(a=>path.endsWith('/'+a.id));
  };
  const ui=createLearningUI({root,request,notify:()=>{},openDialog:html=>dialog=html,
    view:{addEventListener:(name,fn)=>events[name]=fn},
    setTimer:(fn,delay)=>{assert.equal(delay,30000);timers.set(++seq,fn);return seq;},clearTimer:id=>timers.delete(id)});
  ui.setIdentity(actor);
  return {ui,root,state,calls,handlers,events,timers,get dialog(){return dialog;},setFailure:v=>failure=v,setHold:p=>hold=p};
}
const plan={action:'query',scope:{kind:'today',start_date:'2026-10-11',end_date:'2026-10-11',day_part:'afternoon'},fields:{course_id:'course-a'},query_result:{kind:'schedule',start_date:'2026-10-11',end_date:'2026-10-11',day_part:'afternoon',sessions:[session('识别时的旧课程')]}};

test('a new explicit assignment is opened instead of the parked old draft; schedule queries and return preserve both answers',async()=>{
  const f=fixture();f.state.assignments.push({...assignment,id:'work-b',title:'另一项合成作业'});
  await f.ui.openHome({plan:{action:'submit',fields:{assignment_id:'work-a',answer:'A的原草稿'}}});
  await f.ui.openHome({plan:{action:'submit',fields:{assignment_id:'work-b',answer:'B的独立答案'}}});
  assert.match(f.dialog,/另一项合成作业/);assert.match(f.dialog,/B的独立答案/);assert.doesNotMatch(f.dialog,/A的原草稿/);
  await f.ui.openHome({plan});assert.equal(f.ui.hasDraft(),false);assert.match(f.ui.homeHTML(),/本人下午课程/);
  await f.ui.openHome({plan:{action:'submit',fields:{assignment_id:'work-a'}}});assert.match(f.dialog,/A的原草稿/);
  assert.ok(f.calls.every(c=>!c.body));
});

test('home scoped course queries refresh actual rows and relative range without another AI call or write',async()=>{
  const f=fixture();await f.ui.openHome({plan});
  const query=f.calls.find(c=>c.path.includes('/schedule?'));assert.match(query.path,/scope=today/);assert.match(query.path,/day_part=afternoon/);assert.match(query.path,/course_id=course-a/);assert.doesNotMatch(query.path,/start_date=/);
  assert.match(f.ui.homeHTML(),/本人下午课程/);assert.doesNotMatch(f.ui.homeHTML(),/识别时的旧课程/);
  f.state.scoped={...f.state.scoped,start_date:'2026-10-12',end_date:'2026-10-12',sessions:[{...session('管理员更新后的课程'),start_at:'2026-10-12T06:00:00Z',end_at:'2026-10-12T07:00:00Z'}]};
  await f.ui.start();assert.match(f.ui.homeHTML(),/管理员更新后的课程/);assert.match(f.ui.homeHTML(),/2026-10-12/);
  assert.ok(f.calls.every(c=>c.path.startsWith('/api/learning/')&&!c.body));
});

test('fixed date and next queries preserve actual course scope and follow updated next session',async()=>{
  const f=fixture();await f.ui.openHome({plan:{...plan,scope:{kind:'date',start_date:'2026-10-15',end_date:'2026-10-15'}}});
  assert.match(f.calls.find(c=>c.path.includes('/schedule?')).path,/scope=date.*start_date=2026-10-15/);
  f.state.scoped={kind:'next',session:session('下一节本人课程')};
  await f.ui.openHome({plan:{...plan,scope:{kind:'next'},query_result:{kind:'next',session:null}}});
  assert.match(f.ui.homeHTML(),/下一节本人课程/);
  f.state.scoped={kind:'next',session:null};await f.ui.start();assert.match(f.ui.homeHTML(),/暂时没有后续课程/);
});

test('assignment queries use refreshed scope, remove submitted, include new real rows and retain unknown snapshots',async()=>{
  const f=fixture();const workPlan={action:'query',scope:{kind:'pending'},fields:{course_id:'course-a'},query_result:{kind:'assignments',assignments:[assignment]}};
  await f.ui.openHome({plan:workPlan});assert.match(f.ui.homeHTML(),/合成演示作业/);
  await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'本人草稿'}});
  await f.ui.confirm('本人草稿');assert.match(f.dialog,/重试原提交/);
  const snapshot=f.calls.find(c=>c.body).body;
  f.state.assignments=[{...assignment,overdue:true,urgent:false},{...assignment,id:'work-b',title:'刚新增的本人作业'},{...assignment,id:'foreign-course',course_id:'other-course',title:'其他课程'}];
  await f.ui.start();assert.match(f.ui.homeHTML(),/刚新增的本人作业/);assert.doesNotMatch(f.ui.homeHTML(),/其他课程/);assert.match(f.dialog,/本人草稿/);assert.match(f.dialog,/重试原提交/);
  await f.ui.confirm('不得替换快照');assert.deepEqual(f.calls.filter(c=>c.body).at(-1).body,snapshot);
  f.state.assignments=[{...assignment,status:'submitted',submission:{text:'提交成功',submitted_at:'2026-10-11T08:00:00Z'}}];
  await f.ui.start();assert.match(f.ui.homeHTML(),/该范围没有作业/);
});

test('upcoming list crosses urgency/deadline boundaries based on server refreshed flags',async()=>{
  const f=fixture();await f.ui.openHome({plan:{action:'query',scope:{kind:'upcoming'},fields:{},query_result:{kind:'assignments',assignments:[]}}});
  assert.match(f.ui.homeHTML(),/合成演示作业/);
  f.state.assignments=[{...assignment,urgent:false,overdue:true}];await f.ui.start();assert.match(f.ui.homeHTML(),/该范围没有作业/);
});

test('failed scoped refresh retains displayed data, then recovers; closing/account switch invalidates late reads',async()=>{
  const f=fixture();await f.ui.openHome({plan});f.setFailure(true);await f.ui.start();
  assert.match(f.ui.homeHTML(),/本人下午课程/);assert.match(f.ui.homeHTML(),/可能不是最新/);
  f.setFailure(false);f.state.scoped={...f.state.scoped,sessions:[]};await f.ui.start();assert.match(f.ui.homeHTML(),/该范围没有课程/);assert.doesNotMatch(f.ui.homeHTML(),/可能不是最新/);
  let settle;f.setHold(new Promise(resolve=>settle=resolve));const read=f.ui.start();f.ui.leaveHome();f.ui.setIdentity({...actor,account_id:'student-b'});settle({...f.state.scoped,sessions:[session('旧账号私密课程')]});await read;
  assert.doesNotMatch(f.ui.homeHTML(),/旧账号私密课程/);
});

test('home automatic timer refresh is read-only and preserves active draft on focus and connectivity events',async()=>{
  const f=fixture();f.root.querySelector=selector=>selector==='#home-card-body .learning-live-shell'?{}:null;
  await f.ui.openHome({plan});await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'未提交草稿'}});
  assert.equal(f.timers.size,1);const [timer,fn]=f.timers.entries().next().value;f.timers.delete(timer);await fn();
  assert.match(f.dialog,/未提交草稿/);await f.events.online();assert.match(f.dialog,/未提交草稿/);assert.ok(f.calls.every(c=>!c.body));
  f.ui.leaveHome();assert.equal(f.timers.size,0);
});
