import test from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionsUI} from '../dist/transactions.js';
import {weekdaySignature} from '../dist/weekday.js';
const visibleText=html=>html.replace(/<[^>]*>/g,'');

const account={account_id:'student-a',role:'student'};
const booking={id:'BK-owned',resource_name:'羽毛球场',start_at:'2026-10-15T05:00:00Z',end_at:'2026-10-15T06:00:00Z',status:'confirmed'};
const repair={id:'RP-owned',device:'空调',location:'南4栋203',description:'一直震动，空气很差',status:'working',updated_at:'2026-10-12T05:00:00Z',history:[{to_status:'working',note:'已安排检查',occurred_at:'2026-10-12T05:00:00Z'}]};
const application={id:'AP-owned',material:'在读证明',language:'英文',purpose:'实习',status:'returned',updated_at:'2026-10-12T05:00:00Z',history:[{to_status:'returned',note:'请补充用途'}]};
const assignment={id:'AS-owned',title:'数据说明',course_name:'数据库',status:'submitted',submission:{submitted_at:'2026-10-12T05:00:00Z'}};
const assessment={id:'QZ-owned',title:'课堂小测',course_name:'数据库',attempt:{status:'submitted',review_status:'pending',effective_deadline:'2026-10-12T06:00:00Z',submitted_at:'2026-10-12T05:00:00Z',result:null}};
const paths=['/api/bookings','/api/repairs','/api/administration/applications','/api/learning/assignments','/api/assessments'];
const lists=()=>Object.fromEntries(paths.map((path,i)=>[path,i===4?{assessments:[assessment],server_now:'2026-10-12T05:00:00Z'}:[[booking],[repair],[application],[assignment]][i]]));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function fixture({request,hosts=[],view}={}){
  const events={},calls=[],opened=[],notices=[];
  const root={querySelectorAll:()=>hosts,addEventListener:(key,fn)=>events[key]=fn,activeElement:null,defaultView:view};
  const data=lists();
  const ui=createTransactionsUI({root,request:async(path,options)=>{calls.push({path,options});return request?request(path,options):data[path];},openRecord:async(kind,id)=>opened.push({kind,id}),notify:message=>notices.push(message),now:()=>Date.parse('2026-10-12T04:00:00Z')});
  ui.setIdentity(account);
  const host={classList:{contains:()=>false},querySelector:()=>null};
  const click=async dataset=>events.click({target:{closest:()=>({dataset,closest:()=>host})}});
  const search=(kind,value)=>events.input({target:{dataset:{transactionsSearch:kind},value,closest:()=>host}});
  const filter=(kind,value)=>events.change({target:{dataset:{transactionsFilter:kind},value,closest:()=>host}});
  return {ui,root,events,calls,opened,notices,click,search,filter,data};
}

test('first responses retain loading semantics; an empty state appears only after a successful empty list',async()=>{
  const wait=deferred(),f=fixture({request:()=>wait.promise});
  const running=f.ui.start();
  assert.match(f.ui.pageHTML(),/student.transactions.loading_domain/);assert.match(visibleText(f.ui.pageHTML()),/正在读取记录/);
  assert.doesNotMatch(f.ui.pageHTML(),/还没有预约记录|还没有学习记录/);
  wait.resolve([]);await running;
  // The assessment endpoint's invalid wrapper is a read failure, not an empty history.
  assert.match(f.ui.pageHTML(),/还没有预约记录/);
  assert.doesNotMatch(f.ui.pageHTML(),/还没有学习记录/);
  assert.match(visibleText(f.ui.pageHTML()),/测验记录暂时无法读取/);
});

test('independent domain failures do not remove successful domain data; each retry reads only its failed source',async()=>{
  const data=lists();let failed=true;
  const f=fixture({request:path=>{if(path==='/api/repairs'&&failed)throw Error('offline');return data[path];}});
  await f.ui.start();
  assert.match(f.ui.pageHTML(),/羽毛球场/);assert.match(f.ui.pageHTML(),/在读证明/);
  assert.match(visibleText(f.ui.pageHTML()),/我的报修暂时无法读取/);
  assert.equal(f.ui.records.filter(row=>row.kind==='repair').length,0);
  const n=f.calls.length;failed=false;await f.click({action:'transactions-refresh',source:'repair'});
  assert.deepEqual(f.calls.slice(n).map(call=>call.path),['/api/repairs']);
  assert.match(f.ui.pageHTML(),/南4栋203/);assert.doesNotMatch(visibleText(f.ui.pageHTML()),/我的报修暂时无法读取/);
});

test('failed refresh retains previous records and marks them potentially stale until recovery',async()=>{
  const data=lists();let failed=false;
  const f=fixture({request:path=>{if(path==='/api/bookings'&&failed)throw Error('offline');return data[path];}});
  await f.ui.start();failed=true;await f.ui.start();
  assert.match(f.ui.pageHTML(),/保留上次记录，可能不是最新/);
  assert.match(f.ui.pageHTML(),/羽毛球场/);
  failed=false;data['/api/bookings']=[];await f.ui.start();
  assert.match(f.ui.pageHTML(),/还没有预约记录/);assert.doesNotMatch(f.ui.pageHTML(),/可能不是最新/);
});

test('switching accounts clears records, search and category; a late prior-account read cannot repopulate them',async()=>{
  const pending=deferred();let old=true;
  const f=fixture({request:path=>old?pending.promise:path==='/api/assessments'?{assessments:[]}:[]});
  f.search('repair','南4');await f.click({action:'transactions-category',category:'repair'});
  const oldRead=f.ui.start();f.ui.setIdentity({account_id:'student-b',role:'student'});old=false;
  await f.ui.start();pending.resolve(lists()['/api/bookings']);await oldRead;
  assert.deepEqual(f.ui.records,[]);assert.equal(f.ui.viewState.category,'all');
  assert.equal(f.ui.viewState.domains.repair.search,'');assert.doesNotMatch(f.ui.pageHTML(),/羽毛球场/);
});

test('newer reads are authoritative when an older refresh responds last',async()=>{
  const old=deferred();let generation=0;
  const f=fixture({request:path=>path==='/api/bookings'?(generation===0?old.promise:[]):path==='/api/assessments'?{assessments:[]}:[]});
  const first=f.ui.start();generation++;await f.ui.start();old.resolve([booking]);await first;
  assert.equal(f.ui.records.filter(row=>row.kind==='booking').length,0);
  assert.match(f.ui.pageHTML(),/还没有预约记录/);
});

test('learning history excludes unsubmitted text assignments and unstarted quizzes; unpublished reference scores are not presented as grades',async()=>{
  const f=fixture();f.data['/api/learning/assignments']=[assignment,{id:'unsubmitted',title:'不应显示',status:'pending'}];
  f.data['/api/assessments']={assessments:[assessment,{id:'unstarted',title:'未开始不可混入',attempt:null},{...assessment,id:'published',attempt:{...assessment.attempt,review_status:'published',result:{total_score:8,max_score:10}}}]};
  await f.ui.start();
  assert.equal(f.ui.records.filter(row=>['assignment','assessment'].includes(row.kind)).length,3);
  assert.doesNotMatch(f.ui.pageHTML(),/不应显示|未开始不可混入/);
  assert.match(f.ui.pageHTML(),/已提交 · 待评阅/);assert.match(visibleText(f.ui.pageHTML()),/8 \/ 10 分/);
  f.filter('learning','unpublished');assert.doesNotMatch(visibleText(f.ui.pageHTML()),/8 \/ 10 分/);
  f.filter('learning','published');assert.match(visibleText(f.ui.pageHTML()),/8 \/ 10 分/);
  assert.doesNotMatch(f.ui.pageHTML(),/已提交 · 待评阅/);
});

test('domain displays use actual fields and different structures, not summarized titles or common template rows',async()=>{
  const f=fixture();await f.ui.start();const html=f.ui.pageHTML();
  assert.match(html,/transaction-booking-date[^]*13:00[^]*14:00/);
  assert.match(html,/transaction-location[^]*南4栋203/);assert.match(html,/一直震动，空气很差/);
  assert.match(html,/transaction-return-reason[^]*请补充用途/);
  assert.match(html,/transaction-assignment/);assert.match(html,/transaction-assessment/);
  assert.ok(f.calls.every(call=>call.options===undefined));
});

test('search and filters stay scoped, survive route return, and are cleared on account switch',async()=>{
  const view={scrollY:420,requestAnimationFrame:fn=>fn(),scrollTo:value=>view.restored=value.top};
  const f=fixture({view});await f.ui.mount();f.search('repair','不存在');f.filter('booking','history');
  await f.click({action:'transactions-category',category:'repair'});f.ui.leave();view.scrollY=0;
  await f.ui.resume();assert.equal(view.restored,420);assert.equal(f.ui.viewState.category,'repair');
  assert.equal(f.ui.viewState.domains.repair.search,'不存在');assert.equal(f.ui.viewState.domains.booking.filter,'history');
  assert.match(f.ui.pageHTML(),/没有符合条件的记录/);assert.match(f.ui.pageHTML(),/在读证明/);
  f.ui.setIdentity({account_id:'student-b',role:'student'});assert.equal(f.ui.viewState.scroll,0);
});

test('record navigation routes only a currently owned domain ID and never performs domain mutations',async()=>{
  const f=fixture();await f.ui.start();
  for(const [kind,id] of [['booking',booking.id],['repair',repair.id],['material',application.id],['assignment',assignment.id],['assessment',assessment.id]])await f.click({action:'transactions-record',kind,id});
  await f.click({action:'transactions-record',kind:'repair',id:booking.id});
  await f.click({action:'transactions-record',kind:'repair',id:'someone-else'});
  assert.equal(f.opened.length,5);assert.equal(f.calls.length,5);
  assert.equal(f.notices.length,2);
  f.ui.setIdentity({account_id:'staff',role:'staff'});await f.ui.start();
  assert.equal(f.calls.length,5);assert.deepEqual(f.ui.records,[]);assert.equal(f.ui.isBusy(),false);
});

test('home progress shares the same source model and respects server-owned result IDs while retaining full page records',async()=>{
  const f=fixture();await f.ui.openHome({plan:{fields:{record_kind:'repair'},query_result:{kind:'records',records:[{kind:'repair',id:repair.id}]}}});
  assert.match(f.ui.homeHTML(),/一直震动/);assert.doesNotMatch(f.ui.homeHTML(),/transaction-booking-date/);
  assert.match(f.ui.pageHTML(),/羽毛球场/);assert.equal(f.ui.records.length,5);
  f.ui.leaveHome();await f.ui.openHome({text:'我的预约'});assert.match(f.ui.homeHTML(),/羽毛球场/);
});

test('a focused record button remains mounted during refresh; leaving it applies the deferred update',async()=>{
  const list={innerHTML:'',contains:value=>value===focus},notice={innerHTML:'',contains:()=>false},deferredNotice={hidden:true};
  const focus={},section={hidden:false,querySelector:selector=>selector==='[data-transaction-list]'?list:selector==='[data-transaction-notice]'?notice:selector==='[data-transaction-deferred]'?deferredNotice:null};
  const host={classList:{contains:()=>false},innerHTML:'',querySelector:selector=>selector==='[data-transaction-domain="booking"]'?section:null,querySelectorAll:()=>[]};
  const f=fixture({hosts:[host]});await f.ui.mount();const before=list.innerHTML;
  f.root.activeElement=focus;f.data['/api/bookings']=[];await f.ui.start();
  assert.equal(list.innerHTML,before);assert.equal(deferredNotice.hidden,false);
  f.root.activeElement=null;f.events.focusout();await Promise.resolve();
  assert.match(list.innerHTML,/还没有预约记录/);assert.equal(deferredNotice.hidden,true);
});

test('text fields are escaped and early partial learning success is not announced as a confirmed empty history',async()=>{
  const wait=deferred(),f=fixture({request:path=>path==='/api/assessments'?wait.promise:path==='/api/learning/assignments'?[]:path==='/api/repairs'?[{...repair,description:'<img src=x onerror=alert(1)>'}]:[]});
  const running=f.ui.start();await Promise.resolve();await Promise.resolve();
  assert.doesNotMatch(f.ui.pageHTML(),/还没有学习记录/);assert.match(f.ui.pageHTML(),/&lt;img/);
  wait.resolve({assessments:[]});await running;assert.match(f.ui.pageHTML(),/还没有学习记录/);
});

test('booking transaction signatures match the shared day colors and IDs without extra APIs or venue-name inference',async()=>{
  const f=fixture();f.data['/api/bookings']=[{...booking,resource_id:'discussion-1',resource_name:'羽毛球场'}];
  await f.ui.start();const html=f.ui.pageHTML();
  assert.ok(html.includes(weekdaySignature(booking.start_at)));
  assert.match(html,/transaction-booking-icon" data-resource-kind="discussion"/);
  assert.match(html,/transaction-booking-date/);assert.match(visibleText(html),/13:00[^]*至 14:00/);
  assert.equal(f.calls.length,5);assert.ok(f.calls.every(call=>call.options===undefined));
  f.data['/api/bookings']=[{...booking,resource_id:'unknown',resource_name:'讨论室'}];await f.ui.start();
  assert.match(f.ui.pageHTML(),/transaction-booking-icon" data-resource-kind=""/);
  assert.doesNotMatch(f.ui.pageHTML(),/data-resource-kind="discussion"/);
});

test('transactions show Beijing calendar date across UTC midnight, and original owned detail navigation stays read-only',async()=>{
  const f=fixture();const edge={...booking,resource_id:'badminton-1',start_at:'2026-10-11T16:00:00Z',end_at:'2026-10-11T17:00:00Z'};
  f.data['/api/bookings']=[edge];await f.ui.start();assert.ok(f.ui.pageHTML().includes(weekdaySignature(edge.start_at)));
  assert.match(f.ui.pageHTML(),/weekday-date">10\/12<[^]*weekday-name">[^]*周一</);
  await f.click({action:'transactions-record',kind:'booking',id:edge.id});
  assert.deepEqual(f.opened,[{kind:'booking',id:edge.id}]);assert.ok(f.calls.every(call=>call.options===undefined));
});
