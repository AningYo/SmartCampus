import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createLearningUI,learningDate,learningTime,learningDayKey,groupLearningDays} from '../dist/learning.js';

const student={account_id:'account-a',id:'legacy-repair-owner',role:'student'};
const assignment={id:'assignment-a',title:'关系模型练习',course_name:'数据库基础',course_id:'course-a',description:'解释一对多关系。',due_at:'2026-10-12T01:00:00Z',status:'pending',overdue:false,urgent:true,submission:null};
const receipt={id:'SUB-saved',assignment_id:assignment.id,student_id:student.account_id,request_id:'request-1',text:'我的答案',submitted_at:'2026-10-11T02:00:00Z'};
const course={id:'course-a',name:'数据库基础',code:'DB101',description:'合成课程',sessions:[],assignments:[assignment]};
const schedule={now:'2026-10-11T00:00:00Z',today_sessions:[],week_sessions:[],next_session:null,upcoming_assignments:[assignment]};
const failure=status=>Object.assign(new Error('private transport detail'),{status});
// Copy bindings add display-only spans; structural assertions inspect their text.
const visibleCopyHTML=html=>html.replace(/<span\b[^>]*\bdata-copy-id="[^"]*"[^>]*>([^<]*)<\/span>/g,'$1');
function fixture(override=()=>undefined,options={}){
  const handlers={},calls=[],notices=[];let dialog='',sequence=0;
  const root={addEventListener:(name,fn)=>handlers[name]=fn,querySelector:()=>null,getElementById:()=>null};
  let ui;
  const request=async(path,options={})=>{
    calls.push({path,...options});const result=await override(path,options);if(result!==undefined)return result;
    if(path.endsWith('/submissions'))return {...receipt,...options.body};
    if(path.endsWith('/submission'))return receipt;
    if(path==='/api/learning/courses')return [course];
    if(path==='/api/learning/assignments')return [assignment];
    if(path==='/api/learning/schedule')return schedule;
    if(path.includes('/courses/'))return course;
    return assignment;
  };
  ui=createLearningUI({root,request,openDialog:html=>dialog=html,notify:(...args)=>notices.push(args),onUnauthorized:()=>ui.setIdentity(null),makeRequestId:()=>`request-${++sequence}`,...options});
  const click=async(action,data={})=>handlers.click({target:{closest:()=>({dataset:{action,...data},disabled:false})}});
  const start=async()=>{ui.setIdentity(student);await ui.start();};
  return {ui,calls,notices,click,start,handlers,get dialog(){return dialog;},writes:()=>calls.filter(c=>c.body)};
}

test('Beijing dates and account-owned course/detail reads never create submissions',async()=>{
  assert.equal(learningTime('2026-10-11T16:15:00Z'),'00:15');assert.match(learningDate('2026-10-11T16:15:00Z'),/12/);
  const f=fixture();await f.start();await f.click('learn-course',{id:course.id});assert.match(f.dialog,/数据库基础/);
  await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/确认提交/);assert.equal(f.writes().length,0);
  assert.doesNotMatch(f.ui.pageHTML(),/CDK|规则模拟|Mock|GPA|当前成绩/);
});

test('only explicit confirmation writes trimmed text and an immutable request, without frontend identity',async()=>{
  const f=fixture();await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('  我的答案  ');
  assert.deepEqual(f.writes()[0].body,{request_id:'request-1',text:'我的答案'});assert.equal(f.writes().length,1);
  assert.doesNotMatch(f.dialog,/SUB-saved|提交回执/);assert.match(f.dialog,/提交时间/);assert.match(f.dialog,/作业已提交/);assert.doesNotMatch(f.dialog,/textarea|确认提交/);
  await f.ui.confirm('第二次答案');assert.equal(f.writes().length,1);
  await f.click('learn-filter',{value:'submitted'});assert.match(f.ui.pageHTML(),/已提交/);
  assert.doesNotMatch(f.ui.pageHTML().split('未来 48 小时')[1].split('我的作业')[0],/关系模型练习/,'acknowledged receipt suppresses even stale reminder reads');
});

test('empty, oversized and already overdue work does not start a write',async()=>{
  const f=fixture();await f.start();await f.ui.openAssignment(assignment.id);
  await f.ui.confirm(' \n ');await f.ui.confirm('字'.repeat(5001));assert.equal(f.writes().length,0);assert.match(f.dialog,/1–5000/);
  const past=fixture(path=>path.includes('/assignments/')?{...assignment,overdue:true}:undefined);
  await past.start();await past.ui.openAssignment(assignment.id);await past.ui.confirm('答案');assert.equal(past.writes().length,0);assert.match(past.dialog,/截止/);
});

test('double confirm is guarded while the first transaction is unresolved',async()=>{
  let resolve;const f=fixture(path=>path.endsWith('/submissions')?new Promise(r=>resolve=r):undefined);
  await f.start();await f.ui.openAssignment(assignment.id);const first=f.ui.confirm('原答案');assert.equal(f.ui.isBusy(),true);
  await f.ui.confirm('重复答案');assert.equal(f.writes().length,1);assert.match(f.dialog,/正在提交/);
  resolve(receipt);await first;assert.equal(f.ui.isBusy(),false);assert.doesNotMatch(f.dialog,/SUB-saved|提交回执/);assert.match(f.dialog,/提交时间/);
});

test('unknown network result preserves original text/key, retry cannot silently change the payload',async()=>{
  let attempts=0;const f=fixture(path=>{if(path.endsWith('/submissions')&&++attempts===1)throw failure(0);});
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('原答案');assert.match(f.dialog,/重试原提交/);assert.match(f.dialog,/readonly/);
  await f.ui.confirm('替换答案');assert.deepEqual(f.writes()[0].body,f.writes()[1].body);assert.equal(f.writes()[1].body.text,'原答案');
});

test('successful submission remains success if refreshing lists fails',async()=>{
  let wrote=false;const f=fixture((path,options)=>{if(options.body){wrote=true;return receipt;}if(wrote&&path==='/api/learning/assignments')throw failure(503);});
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('答案');
  assert.match(f.dialog,/作业已提交/);assert.doesNotMatch(f.dialog,/SUB-saved|提交回执/);assert.match(f.dialog,/提交时间/);assert.ok(f.notices.some(n=>n[0].includes('提交已成功')));
  assert.doesNotMatch(f.dialog,/提交结果尚未确认/);assert.equal(f.writes().length,1);
});

test('known validation rejection permits corrected content with a new request ID',async()=>{
  let tries=0;const f=fixture(path=>{if(path.endsWith('/submissions')&&++tries===1)throw failure(422);});
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('不合要求');assert.doesNotMatch(f.dialog,/readonly/);
  await f.ui.confirm('修正后');assert.notEqual(f.writes()[0].body.request_id,f.writes()[1].body.request_id);assert.equal(f.writes()[1].body.text,'修正后');
});

test('conflict fetches durable prior receipt rather than retrying or rewriting',async()=>{
  const f=fixture(path=>{if(path.endsWith('/submissions'))throw failure(409);});
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('第二窗口内容');
  assert.match(f.dialog,/我的答案/);assert.doesNotMatch(f.dialog,/SUB-saved|提交回执/);assert.match(f.dialog,/提交时间/);assert.equal(f.writes().length,1);assert.ok(f.calls.some(c=>c.path.endsWith('/submission')));
});

test('deadline crossing at confirmation is authoritative and does not suggest repeated retry',async()=>{
  let wrote=false;const f=fixture(path=>{
    if(path.endsWith('/submissions')){wrote=true;throw failure(409);}
    if(path.endsWith('/submission'))return null;
    if(wrote&&path.includes('/assignments/'))return {...assignment,overdue:true};
  });
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('跨截止的答案');
  assert.match(f.dialog,/作业已截止/);assert.match(f.dialog,/跨截止的答案/);assert.doesNotMatch(f.dialog,/重试原提交/);
  await f.ui.confirm('仍不可交');assert.equal(f.writes().length,1);
});

test('expired same-owner login can retry the original snapshot, explicit logout forgets it',async()=>{
  let fail=true;const f=fixture(path=>{if(fail&&path.endsWith('/submissions'))throw failure(401);});
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('保留答案');assert.match(f.ui.pageHTML(),/学生账户/);
  f.ui.setIdentity(student);await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/重试原提交/);
  fail=false;await f.ui.confirm('不能替换');assert.deepEqual(f.writes()[0].body,f.writes()[1].body);
  f.ui.setIdentity(null,true);f.ui.setIdentity(student);await f.ui.openAssignment(assignment.id);assert.doesNotMatch(f.dialog,/重试原提交|readonly/);
});

test('different student clears previous drafts and uncertain submissions even if legacy owner matches',async()=>{
  const f=fixture(path=>{if(path.endsWith('/submissions'))throw failure(0);});await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('私有答案');
  f.ui.setIdentity({...student,account_id:'account-b'});await f.ui.openAssignment(assignment.id);assert.doesNotMatch(f.dialog,/私有答案|重试原提交/);
});

test('late old-account page and detail responses cannot restore private data',async()=>{
  let resolve;const f=fixture(path=>path==='/api/learning/courses'?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity(student);const query=f.ui.start();f.ui.setIdentity({...student,account_id:'account-b'});resolve([course]);await query;
  assert.doesNotMatch(f.ui.pageHTML(),/数据库基础|关系模型练习/);
  let resolveDetail;const g=fixture(path=>path.includes('/assignments/')?new Promise(r=>resolveDetail=r):undefined);
  await g.start();const detail=g.ui.openAssignment(assignment.id);g.ui.setIdentity(null,true);const previous=g.dialog;resolveDetail(assignment);await detail;assert.equal(g.dialog,previous);
});

test('closing a dialog prevents a late detail fetch from reopening it',async()=>{
  let resolve;const f=fixture(path=>path.includes('/assignments/')?new Promise(r=>resolve=r):undefined);
  await f.start();const query=f.ui.openAssignment(assignment.id);await f.click('close-dialog');const previous=f.dialog;
  resolve(assignment);await query;assert.equal(f.dialog,previous);
});

test('late successful writes or conflict lookups cannot expose another account receipt',async()=>{
  for(const conflict of [false,true]){
    let resolve;const f=fixture(path=>{
      if(path.endsWith('/submissions')){if(conflict)throw failure(409);return new Promise(r=>resolve=r);}
      if(conflict&&path.endsWith('/submission'))return new Promise(r=>resolve=r);
    });
    await f.start();await f.ui.openAssignment(assignment.id);const write=f.ui.confirm('私有答案');
    if(conflict)await new Promise(r=>setImmediate(r));
    f.ui.setIdentity({...student,account_id:'account-b'});const previous=f.dialog;resolve(receipt);await write;
    assert.equal(f.dialog,previous);assert.doesNotMatch(f.ui.pageHTML(),/SUB-saved|私有答案/);
  }
});

test('Staff and unauthenticated controllers do not query or write learning business',async()=>{
  const f=fixture();f.ui.setIdentity({account_id:'staff',role:'staff'});await f.ui.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('答案');assert.equal(f.calls.length,0);
  f.ui.setIdentity(null);await f.ui.start();assert.equal(f.calls.length,0);
});

test('assignment and receipt text are escaped, never interpreted as markup',async()=>{
  const unsafe={...assignment,title:'<img src=x onerror=alert(1)>',description:'<script>bad()</script>'};
  const f=fixture((path,options)=>options.body?{...receipt,text:'<script>bad()</script>'}:path.includes('/assignments/')?unsafe:undefined);
  await f.start();await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/&lt;img/);assert.match(f.dialog,/&lt;script/);assert.doesNotMatch(f.dialog,/<script>|<img/);
  await f.ui.confirm('答案');assert.match(f.dialog,/&lt;script/);assert.doesNotMatch(f.dialog,/<script>/);
});

test('failed initial reads report retry instead of an endless loading claim; refresh accepts only latest data',async()=>{
  const failed=fixture(path=>{if(path==='/api/learning/courses')throw failure(503);});await failed.start();
  assert.match(failed.ui.pageHTML(),/暂未载入，连接恢复后会自动重试/);assert.doesNotMatch(failed.ui.pageHTML(),/正在加载|正在查询/);
  const resolves=[];const f=fixture(path=>path==='/api/learning/courses'?new Promise(r=>resolves.push(r)):undefined);
  f.ui.setIdentity(student);const first=f.ui.start(),last=f.ui.start();resolves[1]([{...course,name:'最新课程'}]);await last;
  resolves[0]([{...course,name:'迟到旧课程'}]);await first;assert.match(f.ui.pageHTML(),/最新课程/);assert.doesNotMatch(f.ui.pageHTML(),/迟到旧课程/);
});

test('a failed confirmation supersedes a slow read without permanently locking refresh',async()=>{
  for(const status of [0,422,409]){
    let slow=false,resolve;
    const f=fixture(path=>{
      if(slow&&path==='/api/learning/courses')return new Promise(r=>resolve=r);
      if(path.endsWith('/submissions'))throw failure(status);
      if(path.endsWith('/submission'))return null;
    });
    await f.start();slow=true;const refresh=f.ui.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('保留失败提交');
    assert.equal(f.ui.isBusy(),false);assert.doesNotMatch(f.ui.pageHTML(),/aria-disabled="true"|aria-busy="true"/);
    assert.match(f.dialog,/保留失败提交/);if(status===0)assert.match(f.dialog,/重试原提交/);
    slow=false;resolve([course]);await refresh;
    const before=f.calls.length;await f.ui.start();assert.equal(f.calls.length,before+3,'refresh becomes usable again');
  }
});

test('actual M04 identity refresh also clears learning receipts on another-tab account changes',async()=>{
  const f=fixture();await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('私有答案');
  const source=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  const callback=source.match(/onIdentity:next => \{([\s\S]*?)\}\s*\}\)\s*:\s*null/)[1];
  const identities=[];const actual=new Function('next','bookingUI','learningUI','account',callback);
  actual({...student,account_id:'account-b'},{setIdentity:value=>identities.push(value)},f.ui,student);
  await f.ui.openAssignment(assignment.id);assert.doesNotMatch(f.dialog,/SUB-saved|私有答案/);assert.equal(identities[0].account_id,'account-b');
});

function autoClock() {
  let sequence=0,visible=true;const timers=new Map(),events={};
  return {timers,events,setVisible:value=>visible=value,
    options:{view:{addEventListener:(name,fn)=>events[name]=fn},isPageVisible:()=>visible,
      setTimer:(fn,delay)=>{assert.equal(delay,30000);timers.set(++sequence,fn);return sequence;},clearTimer:id=>timers.delete(id)},
    tick:async()=>{assert.equal(timers.size,1);const [id,fn]=timers.entries().next().value;timers.delete(id);await fn();}};
}

test('automatic reads use one timer, pause away/hidden/logout and resume without business writes',async()=>{
  const clock=autoClock(),f=fixture(undefined,clock.options);await f.start();
  assert.doesNotMatch(f.ui.pageHTML(),/刷新学习信息|Learning \/ 01|learn-refresh/);
  await clock.tick();assert.equal(f.calls.length,6);assert.equal(clock.timers.size,1);assert.equal(f.writes().length,0);
  clock.setVisible(false);clock.events.hashchange();assert.equal(clock.timers.size,0);
  await clock.events.focus();assert.equal(f.calls.length,6);
  clock.setVisible(true);await clock.events.focus();assert.equal(f.calls.length,9);
  clock.setVisible(false);await f.handlers.visibilitychange();assert.equal(clock.timers.size,0);
  clock.setVisible(true);await f.handlers.visibilitychange();assert.equal(f.calls.length,12);
  const stale=[...clock.timers.values()][0];f.ui.setIdentity(null,true);await stale();assert.equal(f.calls.length,12);assert.equal(clock.timers.size,0);
  f.ui.setIdentity({role:'staff',account_id:'staff'});await clock.events.online();assert.equal(f.calls.length,12);
});

test('automatic refresh recovers failed reads, preserves editing and skips overlapping query/submission',async()=>{
  const clock=autoClock();let fail=false,holdRead=false,holdWrite=false,resolveRead,resolveWrite;
  const f=fixture((path,options)=>{
    if(path==='/api/learning/courses'){if(holdRead)return new Promise(r=>resolveRead=r);if(fail)throw failure(503);}
    if(options.body&&holdWrite)return new Promise(r=>resolveWrite=r);
  },clock.options);
  await f.start();await f.ui.openAssignment(assignment.id);
  f.handlers.input({target:{id:'learning-text',value:'正在编辑的答案'}});
  fail=true;await clock.tick();assert.match(f.ui.pageHTML(),/自动重试/);assert.match(f.ui.pageHTML(),/数据库基础/);assert.match(f.dialog,/正在编辑的答案/);assert.match(f.dialog,/可能不是最新/);
  fail=false;await clock.events.online();assert.doesNotMatch(f.ui.pageHTML(),/学习信息暂时无法更新/);assert.match(f.dialog,/正在编辑的答案/);assert.doesNotMatch(f.dialog,/可能不是最新/);
  holdRead=true;const read=clock.events.focus(),count=f.calls.length;await clock.events.online();assert.equal(f.calls.length,count);
  holdRead=false;resolveRead([course]);await read;
  await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/正在编辑的答案/);
  holdWrite=true;const write=f.ui.confirm('正在编辑的答案');const during=f.calls.length;
  await clock.tick();assert.equal(f.calls.length,during);assert.equal(f.writes().length,1);
  holdWrite=false;resolveWrite(receipt);await write;assert.match(f.dialog,/作业已提交/);assert.equal(clock.timers.size,1);
});

test('failed sibling reads abort the whole group before the next automatic cycle',async()=>{
  const clock=autoClock();let fail=true;const aborted=[];
  const f=fixture((path,{signal})=>{
    if(!fail)return;
    if(path==='/api/learning/courses')throw failure(503);
    signal.addEventListener('abort',()=>aborted.push(path),{once:true});
    return new Promise(()=>{});
  },clock.options);
  await f.start();assert.equal(aborted.length,2);assert.ok(f.calls.every(c=>c.signal.aborted));
  fail=false;await clock.tick();assert.equal(f.calls.length,6);assert.match(f.ui.pageHTML(),/数据库基础/);assert.equal(clock.timers.size,1);assert.equal(f.writes().length,0);
});

test('a hung read group has a bounded timeout and later connectivity can recover',async()=>{
  const clock=autoClock();const timeouts=new Map();let sequence=0,hang=true;
  const f=fixture(()=>hang?new Promise(()=>{}):undefined,{...clock.options,
    setReadTimer:(fn,delay)=>{assert.equal(delay,12000);timeouts.set(++sequence,fn);return sequence;},clearReadTimer:id=>timeouts.delete(id)});
  f.ui.setIdentity(student);const first=f.ui.start();assert.equal(f.calls.length,3);
  [...timeouts.values()][0]();await first;assert.equal(timeouts.size,0);assert.ok(f.calls.every(c=>c.signal.aborted));
  assert.match(f.ui.pageHTML(),/自动重试/);assert.doesNotMatch(f.ui.pageHTML(),/aria-busy="true"/);
  hang=false;await clock.events.online();assert.match(f.ui.pageHTML(),/数据库基础/);assert.equal(timeouts.size,0);
});

test('open assignment deadline follows automatic reads without losing draft; stale failures retain it',async()=>{
  const clock=autoClock();let overdue=false,fail=false;
  const f=fixture(path=>{
    if(path==='/api/learning/assignments'){if(fail)throw failure(503);return [{...assignment,overdue}];}
  },clock.options);
  await f.start();await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'未提交草稿'}});
  overdue=true;await clock.tick();assert.match(f.dialog,/未提交草稿/);assert.match(f.dialog,/截止时间已过/);assert.match(f.dialog,/type="submit"[^>]*disabled/);
  await f.ui.confirm('未提交草稿');assert.equal(f.writes().length,0);
  fail=true;await clock.tick();assert.match(f.dialog,/未提交草稿|可能不是最新/);assert.match(f.ui.pageHTML(),/可能不是最新/);
});

test('unknown prior submission remains retryable with its original key after the refreshed deadline',async()=>{
  const clock=autoClock();let overdue=false,tries=0;
  const f=fixture(path=>{
    if(path==='/api/learning/assignments')return [{...assignment,overdue}];
    if(path.endsWith('/submissions')&&++tries===1)throw failure(0);
  },clock.options);
  await f.start();await f.ui.openAssignment(assignment.id);await f.ui.confirm('原始答案');overdue=true;await clock.tick();
  assert.match(f.dialog,/重试原提交/);assert.doesNotMatch(f.dialog,/type="submit"[^>]*disabled/);
  await f.ui.confirm('不能替换');assert.deepEqual(f.writes()[0].body,f.writes()[1].body);assert.match(f.dialog,/作业已提交/);
});

test('submitted detail retains original requirements and deadline without edit or receipt identifiers',async()=>{
  const f=fixture(path=>path.includes('/assignments/')?{...assignment,description:'<原始要求>',submission:receipt}:undefined);
  await f.start();await f.click('learn-course',{id:course.id});await f.click('learn-assignment',{id:assignment.id});
  assert.match(visibleCopyHTML(f.dialog),/<details[^>]*><summary>查看作业要求<\/summary>/);assert.match(f.dialog,/截止时间/);assert.match(f.dialog,/&lt;原始要求&gt;/);
  assert.match(f.dialog,/我的答案/);assert.doesNotMatch(f.dialog,/SUB-saved|textarea|确认提交|重新提交/);assert.equal(f.writes().length,0);
});

test('automatic calendar refresh crosses Beijing midnight and lesson start while a draft stays open',async()=>{
  const clock=autoClock();let phase=0;
  const dbSession={course_name:'数据库系统',start_at:'2026-10-12T01:00:00Z',end_at:'2026-10-12T02:00:00Z',location:'A201'};
  const later={course_name:'系统分析',start_at:'2026-10-12T06:00:00Z',end_at:'2026-10-12T07:00:00Z',location:'B302'};
  const days=[{now:'2026-10-11T15:59:50Z',today_sessions:[],next_session:dbSession},
    {now:'2026-10-11T16:00:10Z',today_sessions:[dbSession,later],next_session:dbSession},
    {now:'2026-10-12T01:00:01Z',today_sessions:[dbSession,later],next_session:later}];
  const f=fixture(path=>path==='/api/learning/schedule'?{...schedule,...days[phase]}:undefined,clock.options);
  await f.start();await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'跨午夜及课时的草稿'}});
  assert.match(f.ui.pageHTML(),/10\/11周天/);
  phase=1;await clock.tick();assert.match(f.ui.pageHTML(),/10\/12周一/);assert.match(f.ui.pageHTML(),/教学|A201/);assert.match(f.dialog,/跨午夜及课时的草稿/);
  phase=2;await clock.tick();assert.match(visibleCopyHTML(f.ui.pageHTML()),/下一节课<\/h3><strong><span data-i18n-preserve>系统分析/);assert.match(f.dialog,/跨午夜及课时的草稿/);assert.equal(f.writes().length,0);
});

test('failed confirmation overlapping an automatic read re-arms periodic recovery and retains its snapshot',async()=>{
  const clock=autoClock();let hold=false,resolve;
  const f=fixture(path=>{
    if(hold&&path==='/api/learning/courses')return new Promise(r=>resolve=r);
    if(path.endsWith('/submissions'))throw failure(0);
  },clock.options);
  await f.start();hold=true;const read=clock.events.focus();await f.ui.openAssignment(assignment.id);await f.ui.confirm('原提交快照');
  assert.equal(clock.timers.size,1);assert.match(f.dialog,/原提交快照|重试原提交/);
  hold=false;resolve([course]);await read;const count=f.calls.length;await clock.tick();assert.equal(f.calls.length,count+3);
  assert.match(f.dialog,/原提交快照/);assert.equal(f.writes().length,1);
  clock.events.pagehide();assert.equal(clock.timers.size,0);await clock.events.focus();assert.equal(f.calls.length,count+3);
  await clock.events.pageshow();assert.equal(f.calls.length,count+6);
});

test('home next lesson query reads actual data without confirmation or writes',async()=>{
  const f=fixture(path=>path==='/api/learning/schedule'?{...schedule,next_session:{course_name:'数据库基础',start_at:assignment.due_at,end_at:'2026-10-12T02:00:00Z',location:'A201'}}:undefined);
  f.ui.setIdentity(student);await f.ui.openHome({text:'下一节课是什么'});
  assert.equal(f.ui.homeActive(),true);assert.match(f.ui.homeHTML(),/下一节课/);assert.match(f.ui.homeHTML(),/A201/);
  assert.doesNotMatch(f.ui.homeHTML(),/今日课表|选择要提交|确认提交/);assert.equal(f.writes().length,0);
  f.ui.leaveHome();assert.equal(f.ui.homeActive(),false);
});

test('home week and pending questions keep the requested scope and Beijing deadlines',async()=>{
  const f=fixture();f.ui.setIdentity(student);await f.ui.openHome({text:'这周的课表'});
  assert.match(f.ui.homeHTML(),/本周课表/);assert.doesNotMatch(f.ui.homeHTML(),/未交作业与截止/);
  await f.ui.openHome({text:'有哪些未交作业'});assert.match(f.ui.homeHTML(),/关系模型练习/);assert.match(f.ui.homeHTML(),/10\/12周一 09:00 截止/);
  assert.doesNotMatch(f.ui.homeHTML(),/今日课表|下一节课/);assert.equal(f.writes().length,0);
});

test('home assignment resumes module draft and shares the original immutable request',async()=>{
  let fail=true,changes=0;const f=fixture(path=>{if(fail&&path.endsWith('/submissions'))throw failure(0);},{onHomeChange:()=>changes++});
  await f.start();await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'已有模块草稿'}});
  await f.ui.openHome({mode:'assignment',text:'交数据库基础作业'});assert.match(f.dialog,/已有模块草稿/);
  await f.ui.confirm('已有模块草稿');assert.equal(f.ui.hasPending(),true);
  f.ui.leaveHome();await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/重试原提交/);
  fail=false;await f.ui.confirm('不能替换原文');assert.deepEqual(f.writes()[0].body,f.writes()[1].body);
  assert.equal(f.ui.hasPending(),false);assert.equal(changes,1);assert.match(f.dialog,/作业已提交/);
});

test('leaving home detail invalidates a late read without deleting a draft',async()=>{
  let resolve,delay=false;const f=fixture(path=>delay&&path.includes('/assignments/')?new Promise(r=>resolve=r):undefined);
  await f.start();await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'保留草稿'}});
  delay=true;const opening=f.ui.openHome({mode:'assignment',id:assignment.id});
  for(let i=0;i<20&&!resolve;i++)await Promise.resolve();assert.equal(typeof resolve,'function');
  const before=f.dialog;f.ui.leaveHome();resolve({...assignment,title:'迟到不可覆盖'});await opening;
  assert.equal(f.dialog,before);delay=false;await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/保留草稿/);assert.doesNotMatch(f.dialog,/迟到不可覆盖/);
});

test('home submission success remains readonly after read failure and updates summary once',async()=>{
  let wrote=false,changes=0;const f=fixture((path,options)=>{
    if(options.body){wrote=true;return receipt;}
    if(wrote&&path==='/api/learning/courses')throw failure(503);
  },{onHomeChange:()=>changes++});
  f.ui.setIdentity(student);await f.ui.openHome({mode:'assignment',id:assignment.id});await f.ui.confirm('答案');
  assert.match(f.dialog,/作业已提交/);assert.match(f.dialog,/可能不是最新/);assert.doesNotMatch(f.dialog,/textarea|SUB-saved/);
  assert.equal(changes,1);assert.equal(f.writes().length,1);
});

test('an older home activation cannot open its assignment in a newer query card',async()=>{
  let hold=false,resolve;const f=fixture(path=>hold&&path==='/api/learning/courses'?new Promise(r=>resolve=r):undefined);
  await f.start();hold=true;const old=f.ui.openHome({mode:'assignment',id:assignment.id});
  f.ui.leaveHome();hold=false;await f.ui.openHome({text:'下一节课'});resolve([course]);await old;
  assert.match(f.ui.homeHTML(),/下一节课/);assert.equal(f.dialog,'');assert.equal(f.writes().length,0);
});

test('Escape-equivalent detail invalidation rejects late home assignment reads',async()=>{
  let resolve;const f=fixture(path=>path.includes('/assignments/')?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity(student);await f.ui.openHome({text:'未交作业'});const opening=f.ui.openAssignment(assignment.id);
  assert.equal(typeof resolve,'function');const before=f.dialog;f.ui.invalidateDetail();resolve(assignment);await opening;
  assert.equal(f.dialog,before);assert.equal(f.writes().length,0);
});

test('detail invalidation preserves account draft and original unknown submission snapshot',async()=>{
  let fail=true;const f=fixture(path=>{if(fail&&path.endsWith('/submissions'))throw failure(0);});
  await f.start();await f.ui.openAssignment(assignment.id);f.handlers.input({target:{id:'learning-text',value:'关闭前草稿'}});
  f.ui.invalidateDetail();await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/关闭前草稿/);
  await f.ui.confirm('原提交内容');assert.equal(f.ui.hasPending(),true);f.ui.invalidateDetail();await f.ui.openAssignment(assignment.id);
  assert.match(f.dialog,/原提交内容|重试原提交/);fail=false;await f.ui.confirm('不能替换');assert.deepEqual(f.writes()[0].body,f.writes()[1].body);
});

test('a newer home query invalidates a separately opened old learning detail',async()=>{
  let resolve;const f=fixture(path=>path.includes('/assignments/')?new Promise(r=>resolve=r):undefined);
  f.ui.setIdentity(student);await f.ui.openHome({text:'未交作业'});const detail=f.ui.openAssignment(assignment.id);
  const before=f.dialog;await f.ui.openHome({text:'下一节课'});resolve(assignment);await detail;
  assert.equal(f.dialog,before);assert.match(f.ui.homeHTML(),/下一节课/);assert.equal(f.writes().length,0);
});

test('day groups use Beijing calendar dates, sort actual sessions and never add an unrequested day',()=>{
  const early={id:'early',course_name:'清晨课',start_at:'2026-10-11T16:30:00Z',end_at:'2026-10-11T17:30:00Z'};
  const later={id:'later',course_name:'上午课',start_at:'2026-10-12T01:00:00Z',end_at:'2026-10-12T02:00:00Z'};
  const outside={id:'outside',start_at:'2026-10-12T16:00:00Z',end_at:'2026-10-12T17:00:00Z'};
  const values=[later,outside,early];
  assert.equal(learningDayKey(early.start_at),'2026-10-12');
  const grouped=groupLearningDays(values,['2026-10-12']);
  assert.equal(grouped.length,1);assert.deepEqual(grouped[0].sessions.map(row=>row.id),['early','later']);
  assert.deepEqual(values.map(row=>row.id),['later','outside','early'],'sorting never mutates server data');
});

test('full week has Monday through Sunday day regions including genuine empty days, complete titles and explicit times',async()=>{
  const session={course_name:'Strategic Network Design 完整课程名称',location:'演示教学楼 A101',start_at:'2026-10-12T01:00:00Z',end_at:'2026-10-12T02:40:00Z'};
  const f=fixture(path=>path==='/api/learning/schedule'?{...schedule,now:'2026-10-12T03:00:00Z',today:'2026-10-12',week_start:'2026-10-12',week_end:'2026-10-18',today_sessions:[session],week_sessions:[session]}:undefined);
  await f.start();assert.equal((f.ui.pageHTML().match(/data-learning-date=/g)||[]).length,1);
  await f.click('learn-period',{value:'week'});const html=f.ui.pageHTML();
  assert.deepEqual([...html.matchAll(/data-learning-date="([^"]+)"/g)].map(match=>match[1]),Array.from({length:7},(_,i)=>`2026-10-${12+i}`));
  assert.equal((html.match(/class="learn-day-empty"/g)||[]).length,6);
  assert.match(html,/Strategic Network Design 完整课程名称/);assert.match(html,/09:00至10:40/);
  assert.match(html,/A101/);assert.match(html,/>周天</);
  assert.equal(new Set([...html.matchAll(/--learn-day-color:([^\"]+)/g)].map(match=>match[1])).size,7);
  assert.doesNotMatch(html,/北京时间/);assert.equal(f.writes().length,0);
});

test('home scoped day-part query shows only authoritative returned days and sessions, without expanding to the full week',async()=>{
  const result={kind:'schedule',start_date:'2026-10-13',end_date:'2026-10-14',day_part:'afternoon',sessions:[{course_name:'下午课',location:'B302',start_at:'2026-10-14T06:00:00Z',end_at:'2026-10-14T07:00:00Z'}]};
  const f=fixture(path=>path.startsWith('/api/learning/schedule?')?result:undefined);
  f.ui.setIdentity(student);await f.ui.openHome({text:'明后天下午的课',plan:{action:'query',scope:{kind:'date',start_date:result.start_date,end_date:result.end_date,day_part:'afternoon'},query_result:result}});
  const html=f.ui.homeHTML();
  assert.deepEqual([...html.matchAll(/data-learning-date="([^"]+)"/g)].map(match=>match[1]),['2026-10-13','2026-10-14']);
  assert.equal((html.match(/learn-day-empty/g)||[]).length,1);assert.match(html,/下午课/);assert.match(html,/14:00至15:00/);
  assert.doesNotMatch(html,/data-learning-date="2026-10-12"|北京时间/);assert.equal(f.writes().length,0);
});

test('course detail keeps its original session layout while user text containing the timezone name is preserved',async()=>{
  const lesson={course_name:'数据库基础',location:'A201',start_at:'2026-10-12T01:00:00Z',end_at:'2026-10-12T02:00:00Z'};
  const f=fixture(path=>path.includes('/courses/')?{...course,sessions:[lesson]}:path.includes('/assignments/')?{...assignment,submission:{...receipt,text:'用户原文：北京时间九点'}}:undefined);
  await f.start();await f.click('learn-course',{id:course.id});
  assert.match(visibleCopyHTML(f.dialog),/课程安排<\/summary>/);assert.match(f.dialog,/10\/12周一 · <span data-i18n-preserve>A201<\/span>/);assert.doesNotMatch(f.dialog,/learn-day-group/);
  await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/用户原文：北京时间九点/);
  assert.match(visibleCopyHTML(f.dialog),/<dt>提交时间<\/dt>/);assert.doesNotMatch(f.dialog,/提交时间（北京时间）|截止时间（北京时间）/);
});

test('week view removes the upcoming sidebar; toggling back restores it without changing an open assignment draft',async()=>{
  const f=fixture();await f.start();await f.ui.openAssignment(assignment.id);
  f.handlers.input({target:{id:'learning-text',value:'切课表范围时保留的草稿'}});
  assert.match(f.ui.pageHTML(),/<aside class="learn-next">/);
  await f.click('learn-period',{value:'week'});
  assert.match(f.ui.pageHTML(),/learn-schedule-grid learn-schedule-week/);
  assert.doesNotMatch(f.ui.pageHTML(),/<aside|下一节课|即将到期|未来 48 小时/);
  assert.equal((f.ui.pageHTML().match(/data-learning-date=/g)||[]).length,7);
  await f.click('learn-period',{value:'today'});
  assert.match(f.ui.pageHTML(),/<aside class="learn-next">/);assert.match(f.ui.pageHTML(),/未来 48 小时/);
  await f.ui.openAssignment(assignment.id);assert.match(f.dialog,/切课表范围时保留的草稿/);assert.equal(f.writes().length,0);
});

test('a weekly today marker follows server calendar midnight without rebuilding the open answer or adding days',async()=>{
  const clock=autoClock();let phase=0;
  const f=fixture(path=>path==='/api/learning/schedule'?{...schedule,now:phase?'2026-10-12T16:00:10Z':'2026-10-12T15:59:50Z',today:phase?'2026-10-13':'2026-10-12',week_start:'2026-10-12',week_end:'2026-10-18'}:undefined,clock.options);
  await f.start();await f.click('learn-period',{value:'week'});await f.ui.openAssignment(assignment.id);
  f.handlers.input({target:{id:'learning-text',value:'跨午夜答题草稿'}});
  assert.match(f.ui.pageHTML(),/class="learn-day-group is-today" data-learning-date="2026-10-12"/);
  assert.equal((f.ui.pageHTML().match(/class="learn-day-today"/g)||[]).length,1);
  phase=1;await clock.tick();
  assert.match(f.ui.pageHTML(),/class="learn-day-group is-today" data-learning-date="2026-10-13"/);
  assert.doesNotMatch(f.ui.pageHTML(),/class="learn-day-group is-today" data-learning-date="2026-10-12"/);
  assert.equal((f.ui.pageHTML().match(/data-learning-date=/g)||[]).length,7);
  assert.match(f.dialog,/跨午夜答题草稿/);assert.equal(f.writes().length,0);
});

test('a scoped home query marks today only when today is actually inside the returned range',async()=>{
  let result={kind:'schedule',now:'2026-10-13T05:00:00Z',start_date:'2026-10-14',end_date:'2026-10-14',sessions:[]};
  const f=fixture(path=>path.startsWith('/api/learning/schedule?')?result:undefined);
  f.ui.setIdentity(student);await f.ui.openHome({plan:{action:'query',scope:{kind:'date',start_date:'2026-10-14',end_date:'2026-10-14'},query_result:result}});
  assert.doesNotMatch(f.ui.homeHTML(),/is-today|data-learning-date="2026-10-13"/);
  result={...result,now:'2026-10-13T16:00:10Z'};await f.ui.start();
  assert.match(f.ui.homeHTML(),/class="learn-day-group is-today" data-learning-date="2026-10-14"/);
  assert.equal((f.ui.homeHTML().match(/data-learning-date=/g)||[]).length,1);assert.equal(f.writes().length,0);
});
