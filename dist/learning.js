import { pilotRequest } from './repair-api.js';
import { escapeHTML as esc, icon, button as baseButton, emptyState as baseEmptyState } from './components.js';
import {t,getLanguage,copy,copyAttrs,copyBinding,hasCopy,bindCopy,dateCopy,formatDate,formatTime,formatDateTime,formatNumber,entityCopy,entityName} from './i18n.js';
import { learningIllustration } from './learning-illustration.js';
import { weekdayColors, weekdayIcon as sharedWeekdayIcon } from './weekday.js';
const emptyState=(symbol,title,detail)=>baseEmptyState(symbol,copy(title),copy(detail));
const button=(id,action,classes='secondary',attrs='')=>baseButton(copy(id),action,classes,attrs);
const filterTabs=(items,selected,action,label)=>`<div class="tabs" ${copyAttrs('aria-label',label)}>${items.map(([value,id])=>`<button class="tab ${selected===value?'active':''}" data-action="${action}" data-value="${value}" aria-pressed="${selected===value}">${copy(id)}</button>`).join('')}</div>`;
const weekdayIcon=index=>sharedWeekdayIcon(index,'learn-weekday-icon');

const dateFormatters={zh:new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'}),en:new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'})};
const timeFormatter = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const learningDate = value => formatDate(value,'shortdate').replace('周日','周天');
export const learningTime = value => formatTime(value);
const moment = value => `${learningDate(value)} ${learningTime(value)}`;
const dayKeyFormatter = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
export function learningDayKey(value) {
  const parts=Object.fromEntries(dayKeyFormatter.formatToParts(new Date(value)).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
const dayMillis=value=>Date.parse(`${value}T00:00:00Z`);
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(dayMillis(value))&&new Date(dayMillis(value)).toISOString().slice(0,10)===value;
const shiftDay=(value,offset)=>new Date(dayMillis(value)+offset*86400000).toISOString().slice(0,10);
const weekdayIndex=value=>(new Date(dayMillis(value)).getUTCDay()+6)%7;
const weekdayNames=['周一','周二','周三','周四','周五','周六','周天'];
// The day list is supplied explicitly. Full-page week ranges come from the
// schedule response; a scoped home result can never gain out-of-range days.
export function groupLearningDays(sessions,days) {
  const buckets=new Map(days.map(value=>[value,[]]));
  for(const session of sessions||[]){
    if(!Number.isFinite(Date.parse(session.start_at)))continue;
    buckets.get(learningDayKey(session.start_at))?.push(session);
  }
  return days.map(date=>({date,sessions:buckets.get(date).sort((a,b)=>Date.parse(a.start_at)-Date.parse(b.start_at))}));
}
const currentLearningDay=schedule=>validDay(schedule?.today)?schedule.today:schedule?.now?learningDayKey(schedule.now):null;
function scheduleDays(schedule,period) {
  const today=currentLearningDay(schedule);
  if(!today)return [];
  if(period==='today')return [today];
  const first=validDay(schedule?.week_start)?schedule.week_start:shiftDay(today,-weekdayIndex(today));
  return Array.from({length:7},(_,index)=>shiftDay(first,index));
}
function queryDays(result) {
  if(validDay(result.start_date)&&validDay(result.end_date)&&dayMillis(result.end_date)>=dayMillis(result.start_date)){
    return Array.from({length:Math.min(367,Math.round((dayMillis(result.end_date)-dayMillis(result.start_date))/86400000)+1)},(_,index)=>shiftDay(result.start_date,index));
  }
  return [...new Set((result.sessions||[]).filter(row=>Number.isFinite(Date.parse(row.start_at))).map(row=>learningDayKey(row.start_at)))].sort();
}
function groupedSessionRows(values,days,{emptyText='learning.no_classes',today=null}={}) {
  return `<div class="learn-week-days">${groupLearningDays(values,days).map(group=>{
    const index=weekdayIndex(group.date),[,month,date]=group.date.split('-');
    return `<section class="learn-day-group${group.date===today?' is-today':''}" data-learning-date="${group.date}"><div class="learn-day-heading"><div class="learn-day-signature" style="--learn-day-color:${weekdayColors[index]}">${weekdayIcon(index)}<span class="learn-day-date">${Number(month)}/${Number(date)}</span><strong>${copy('common.weekday.'+index)}</strong>${group.date===today?`<span class="learn-day-today">${copy('learning.today_2')}</span>`:''}</div><span class="learn-day-count">${copy('common.count.classes',{count:group.sessions.length})}</span></div>${group.sessions.length?group.sessions.map(session=>`<div class="learn-session learn-day-session"><span class="learn-session-time" ${copyAttrs('aria-label','common.time.range',{start:{date:session.start_at,kind:'time'},end:{date:session.end_at,kind:'time'}})}><strong>${esc(learningTime(session.start_at))}</strong><small>– ${esc(learningTime(session.end_at))}</small></span><span class="learn-row-copy"><strong>${entity(session.course_name)}</strong><small>${learningLocation(session)}</small></span></div>`).join(''):`<p class="learn-day-empty">${copy(emptyText)}</p>`}</section>`;
  }).join('')}</div>`;
}
export function assignmentWriteBlock(row) {
  if(row?.publication_status==='closed'||row?.closed)return 'learning.this_assignment_is_closed_new_submissions_are_unavailable';
  if(row?.not_open)return 'learning.this_assignment_is_not_open_yet';
  if(row?.overdue)return 'learning.this_assignment_is_past_its_deadline_and_cannot_be_submitted';
  if(row?.can_submit===false)return 'learning.submission_is_unavailable_check_the_latest_assignment_status';
  return '';
}
const badge = row => `<span class="badge ${row.status==='submitted'?'green':assignmentWriteBlock(row)||row.urgent?'amber':''}">${copy(row.status==='submitted'?'learning.submitted':row.publication_status==='closed'||row.closed?'learning.closed':row.not_open?'learning.not_open_yet':row.overdue?'learning.past_deadline':row.can_submit===false?'learning.submission_unavailable':row.urgent?'learning.due_soon':'learning.not_submitted')}</span>`;
const raw=value=>`<span data-i18n-preserve>${esc(value)}</span>`;
export const learningLocation=row=>row?.location_display_id&&hasCopy(row.location_display_id)?copy(row.location_display_id):row?.location?raw(row.location):copy('learning.location_not_provided');
const entity=(value,id,field='name')=>entityCopy(id,field,value);


// Only the learning page/dialog are patched: requests do not replay page entry,
// replace the focused control, or move user text into browser Mock storage.
function patch(current,next) {
  if(current.nodeType!==next.nodeType||current.nodeName!==next.nodeName){current.replaceWith(next.cloneNode(true));return;}
  if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
  if(current.nodeType!==1)return;
  for(const a of [...current.attributes])if(!next.hasAttribute(a.name)&&!(current.tagName==='DETAILS'&&a.name==='open'))current.removeAttribute(a.name);
  for(const a of [...next.attributes])if(current.getAttribute(a.name)!==a.value)current.setAttribute(a.name,a.value);
  if(current.tagName==='TEXTAREA')return; // The controlled draft is changed only by input or a new detail.
  const before=[...current.childNodes],after=[...next.childNodes];
  for(let i=0;i<Math.max(before.length,after.length);i++){
    if(!after[i])before[i].remove();else if(!before[i])current.append(after[i].cloneNode(true));else patch(before[i],after[i]);
  }
}

export function createLearningUI({root=globalThis.document,request=pilotRequest,notify,openDialog,
  onHomeChange=()=>{},
  onUnauthorized=()=>{},makeRequestId=()=>globalThis.crypto.randomUUID(),view=globalThis.window,
  setTimer=globalThis.setTimeout,clearTimer=globalThis.clearTimeout,
  setReadTimer=globalThis.setTimeout,clearReadTimer=globalThis.clearTimeout,
  isPageVisible=()=>!root.hidden&&(!view?.location||view.location.hash==='#learning')&&!!root.querySelector('.learning-live-shell')}) {
  let actor=null,owner=null,epoch=0,loadVersion=0,detailVersion=0,loading=false,loaded=false,busy=false;
  let autoTimer=null,autoVersion=0,suspended=false,readController=null;
  let courses=[],assignments=[],schedule=null,pageError='',filter='pending',period='today',active=null,detail=null,detailError='';
  let home=false,homeMode='overview',homeVersion=0;
  let homePlan=null,homeQuery=null,fieldRevision=0,answerEdits=new Map();
  const drafts=new Map(),pending=new Map(),receipts=new Map();
  const ownerId=value=>value?.account_id||null;
  const merged=row=>receipts.has(row.id)?{...row,status:'submitted',urgent:false,overdue:false,submission:receipts.get(row.id)}:row;
  const visible=()=>home?!root.hidden&&!!root.querySelector('#home-card-body .learning-live-shell'):isPageVisible();
  function cancelRead() {readController?.abort();readController=null;}
  // A bounded read group is cancelled together. A failed sibling cannot leave
  // fetches running across the next automatic cycle, and writes are never aborted.
  function read(path,signal) {
    return new Promise((resolve,reject)=>{
      const abort=()=>{signal.removeEventListener('abort',abort);reject(new Error('Learning read cancelled'));};
      if(signal.aborted){abort();return;}
      signal.addEventListener('abort',abort,{once:true});
      try {Promise.resolve(request(path,{signal})).then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});}
      catch(error){signal.removeEventListener('abort',abort);reject(error);}
    });
  }
  function stopAuto() {
    autoVersion++;if(autoTimer!==null)clearTimer(autoTimer);autoTimer=null;
  }
  function queueAuto() {
    stopAuto();if(suspended||actor?.role!=='student'||!visible())return;
    const version=autoVersion;
    autoTimer=setTimer(()=>{if(version!==autoVersion)return;autoTimer=null;return autoRefresh();},30000);
  }
  function autoRefresh() {
    if(suspended||actor?.role!=='student'||!visible()){stopAuto();return;}
    if(loading||busy){queueAuto();return;}
    return start();
  }
  function update() {
    const current=root.querySelector(home?'#home-card-body .learning-live-shell':'.learning-live-shell');
    if(!current||!root.createElement)return;
    const template=root.createElement('template');template.innerHTML=home?homeHTML():pageHTML();patch(current,template.content.firstElementChild);
  }
  function display(html,initial=false) {
    // Writes retain their result in shared state even after leaving the host, but
    // may never reopen a detail in an unrelated route or a newer home card.
    if(root.createElement&&!root.querySelector(home?'#home-card-body .learning-live-shell':'.learning-live-shell'))return;
    const current=root.querySelector(home?'#home-card-detail .learning-dialog':'.learning-dialog');
    if(!initial&&current&&root.createElement){const template=root.createElement('template');template.innerHTML=html;patch(current,template.content.firstElementChild);}
    else openDialog(html);
  }
  function invalidateDetail() {
    detailVersion++;active=null;detail=null;detailError='';
    // The host may close via Escape/programmatic close rather than a click.
    // Account-owned drafts and immutable unknown writes intentionally survive.
  }
  function setIdentity(next,forget=false) {
    const nextId=ownerId(next);
    if(!forget&&ownerId(actor)===nextId&&actor?.role===next?.role)return;
    stopAuto();cancelRead();
    epoch++;loadVersion++;detailVersion++;active=null;detail=null;detailError='';
    if(forget||(nextId&&owner!==nextId)){drafts.clear();pending.clear();receipts.clear();owner=nextId;}
    if(nextId)owner=nextId;
    actor=next;courses=[];assignments=[];schedule=null;loading=false;loaded=false;busy=false;pageError='';filter='pending';period='today';
    home=false;homeMode='overview';homeVersion++;
    homePlan=null;homeQuery=null;answerEdits.clear();fieldRevision=0;
  }
  function unauthorized(error,token) {
    if(token===epoch&&error.status===401){onUnauthorized();notify(t('learning.your_session_expired_sign_in_again_to_continue'),true);}
  }
  function homeSchedulePath(plan) {
    const result=plan?.query_result;
    if(plan?.action!=='query'||!['schedule','next'].includes(result?.kind))return null;
    const range=typeof plan.scope==='object'?plan.scope:{};
    const scope=result.kind==='next'?'next':['today','week'].includes(range.kind)?range.kind:'date';
    const params=new URLSearchParams({scope});
    if(scope==='date'){
      if(range.start_date||result.start_date)params.set('start_date',range.start_date||result.start_date);
      if(range.end_date||result.end_date)params.set('end_date',range.end_date||result.end_date);
    }
    if(range.day_part||result.day_part)params.set('day_part',range.day_part||result.day_part);
    if(plan.fields?.course_id)params.set('course_id',plan.fields.course_id);
    if(result.minute_of_day!=null)params.set('minute_of_day',result.minute_of_day);
    return '/api/learning/schedule?'+params;
  }
  async function start() {
    if(actor?.role!=='student'||busy)return;
    stopAuto();cancelRead();const token=epoch,version=++loadVersion,openedVersion=detailVersion;
    const plan=home?homePlan:null,queryPath=homeSchedulePath(plan);
    const controller=new AbortController();readController=controller;
    const timeout=setReadTimer(()=>controller.abort(),12000);
    loading=true;update();
    try {
      const [c,a,s,q]=await Promise.all(['/api/learning/courses','/api/learning/assignments','/api/learning/schedule',...(queryPath?[queryPath]:[])].map(path=>read(path,controller.signal)));
      if(token!==epoch||version!==loadVersion)return;
      courses=c;assignments=a.map(merged);schedule=s;loaded=true;pageError='';
      if(q&&home&&homePlan===plan)homeQuery=q;
      const fresh=assignments.find(row=>row.id===active);
      if(fresh&&detail&&openedVersion===detailVersion){detail=fresh;display(detailHTML());}
    } catch(error){
      controller.abort();
      if(token===epoch&&version===loadVersion){
        pageError=loaded?'learning.learning_information_could_not_update_and_may_be_outdated_it_will_retry_when_the_connection_returns':'learning.learning_information_is_unavailable_it_will_retry_when_the_connection_returns';
        if(detail&&openedVersion===detailVersion)display(detailHTML());
        unauthorized(error,token);
      }
    }
    finally{clearReadTimer(timeout);if(readController===controller)readController=null;if(token===epoch&&version===loadVersion){loading=false;update();queueAuto();}}
  }
  const assignmentRow=row=>`<button class="learn-assignment" data-action="learn-assignment" data-id="${esc(row.id)}"><span class="learn-symbol">${icon(row.status==='submitted'?'check':'file')}</span><span class="learn-row-copy"><strong>${entity(row.title,row.display_id||row.id,'title')}</strong><small>${entity(row.course_name)} · ${copy('learning.assignment.due',{date:{date:row.due_at,kind:'shortdatetime'}})}</small></span><span class="learn-row-status">${badge(row)}${icon('chevron')}</span></button>`;
  function sessionRows(values) {
    return values.length?values.map(s=>`<div class="learn-session"><span class="learn-session-time"><strong>${esc(learningTime(s.start_at))}</strong><small>${esc(learningTime(s.end_at))}</small></span><span class="learn-row-copy"><strong>${entity(s.course_name)}</strong><small>${esc(learningDate(s.start_at))} · ${learningLocation(s)}</small></span></div>`).join(''):emptyState('book',period==='today'?'learning.no_classes_today':'learning.no_classes_this_week','learning.leave_yourself_a_little_breathing_room');
  }
  function pageHTML() {
    if(actor?.role!=='student')return `<section class="learning-shell learning-live-shell surface"><p>${copy('learning.use_a_student_account_to_view_learning_information')}</p></section>`;
    const shown=assignments.map(merged).filter(a=>filter==='all'||(filter==='submitted'?a.status==='submitted':a.status!=='submitted'));
    const upcoming=(schedule?.upcoming_assignments||[]).map(merged).filter(a=>a.status!=='submitted');
    const next=schedule?.next_session;
    const sidebar=period==='week'?'':`<aside class="learn-next"><h3>${copy('learning.next_class')}</h3>${next?`<strong>${entity(next.course_name)}</strong><p>${dateCopy(next.start_at)}–${esc(learningTime(next.end_at))}</p><p>${next.location?raw(next.location):t('learning.demo_classroom')}</p>`:`<p>${copy(loaded?'learning.no_upcoming_classes':(pageError?'learning.not_loaded_yet':(pageError?'learning.not_loaded_yet':'learning.checking')))}</p>`}<div class="learn-due"><h3>${copy('learning.due_soon_2')}</h3><p class="small">${copy('learning.future_hours',{hours:48})}</p>${upcoming.length?upcoming.map(assignmentRow).join(''):`<p>${copy(loaded?'learning.no_assignments_due_soon':(pageError?'learning.not_loaded_yet':'learning.checking'))}</p>`}</div></aside>`;
    return `<div class="learning-shell learning-live-shell"><div class="page-heading"><div class="learn-intro"><div class="learn-intro-copy"><h1>${copy('learning.learn_at_your_own_pace')}</h1><p>${copy('learning.organise_your_courses_assignments_and_schedule_here')}</p></div></div><a class="text-link" href="#assessment">${copy('assessment.classroom_quizzes')} ${icon('chevron')}</a></div><p class="learn-page-error" role="alert">${pageError?copy(pageError):''}</p><section class="surface panel-pad learn-schedule" aria-busy="${loading}"><div class="panel-head"><div><h2>${copy('learning.my_timetable')}</h2><p>${schedule?dateCopy(schedule.now,'shortdate'):''}</p></div><div class="learn-schedule-controls"><div class="learn-illustration" aria-hidden="true">${learningIllustration()}</div>${filterTabs([['today','learning.today'],['week','learning.this_week']],period,'learn-period','learning.timetable_range')}</div></div><div class="learn-schedule-grid${period==='week'?' learn-schedule-week':''}"><div class="learn-sessions">${!loaded?`<p class="learn-loading" role="status">${copy(pageError?'learning.not_loaded_it_will_retry_when_the_connection_returns':'learning.loading_class_schedule')}</p>`:groupedSessionRows(period==='today'?schedule.today_sessions:schedule.week_sessions,scheduleDays(schedule,period),{today:currentLearningDay(schedule)})}</div>${sidebar}</div></section><div class="learn-content-grid"><section class="surface panel-pad learn-assignments"><div class="panel-head"><div><h2>${copy('learning.my_assignments')}</h2><p>${copy('learning.review_your_work_before_confirming_submission_and_check_its_status_any_time')}</p></div></div>${filterTabs([['pending','learning.not_submitted'],['all','learning.all'],['submitted','learning.submitted']],filter,'learn-filter','learning.assignment_status')}<div class="learn-assignment-list">${!loaded?`<p class="learn-loading" role="status">${copy(pageError?'learning.not_loaded_it_will_retry_when_the_connection_returns':'learning.loading_assignments')}</p>`:shown.length?shown.map(assignmentRow).join(''):emptyState('check',filter==='submitted'?'learning.no_submissions_yet':'learning.no_assignments_here','learning.try_another_status_or_course')}</div></section><section class="surface panel-pad learn-courses"><div class="panel-head"><div><h2>${copy('learning.my_courses')}</h2><p>${copy('learning.view_course_schedules_and_assignments')}</p></div></div>${!loaded?`<p class="learn-loading" role="status">${copy(pageError?'learning.not_loaded_it_will_retry_when_the_connection_returns':'learning.loading_course')}</p>`:courses.length?courses.map(c=>`<button class="learn-course" data-action="learn-course" data-id="${esc(c.id)}"><span class="learn-symbol">${icon('book')}</span><span class="learn-row-copy"><strong>${entity(c.name)}</strong><small>${esc(c.code)}</small></span>${icon('chevron')}</button>`).join(''):emptyState('book','learning.no_courses_yet','learning.this_account_has_no_demo_enrolments')}</section></div><p class="learn-caption">${copy('learning.demo_courses_and_text_submissions_not_connected_to_school_academic_or_grading_systems')}</p></div>`;
  }
  function homeHTML() {
    if(actor?.role!=='student')return `<div class="learning-shell learning-live-shell learning-home"><p>${copy('learning.use_a_student_account_to_view_learning_information')}</p></div>`;
    if(homeMode==='assignment'&&homePlan?.fields?.assignment_id===active&&detail)return `<div class="learning-shell learning-live-shell learning-home" aria-busy="${loading}"><p class="learn-page-error" role="alert">${pageError?copy(pageError):''}</p></div>`;
    if(homeQuery&&homePlan?.action==='query'){
      const result=homeQuery;
      let html='';
      if(result.kind==='schedule')html=`<h3>${copy('learning.query.range',{start:result.start_date,end:result.end_date,part:result.day_part?{copy:{morning:'learning.morning',afternoon:'learning.afternoon',evening:'learning.evening'}[result.day_part]}:''})}</h3>${queryDays(result).length?groupedSessionRows(result.sessions||[],queryDays(result),{emptyText:'learning.no_classes_in_this_range',today:currentLearningDay(result)||currentLearningDay(schedule)}):emptyState('book','learning.no_classes_in_this_range','learning.these_results_are_for_your_own_class_and_group')}`;
      else if(result.kind==='next'){const next=result.session;html=`<h3>${copy('learning.next_class')}</h3>${next?`<strong>${entity(next.course_name)}</strong><p>${dateCopy(next.start_at)}–${esc(learningTime(next.end_at))} · ${next.location?raw(next.location):t('learning.demo_classroom')}</p>`:`<p>${copy('learning.no_upcoming_classes')}</p>`}`;}
      else if(result.kind==='assignments'){
        const scope=typeof homePlan.scope==='object'?homePlan.scope.kind:homePlan.scope;
        const shown=(loaded?assignments:result.assignments||[]).map(merged).filter(a=>
          (!homePlan.fields?.course_id||a.course_id===homePlan.fields.course_id)&&
          (scope==='pending'?a.status!=='submitted':scope==='upcoming'?a.status!=='submitted'&&a.urgent:true));
        html=`<h3>${copy('learning.assignments_and_deadlines')}</h3>${shown.length?shown.map(assignmentRow).join(''):emptyState('check','learning.no_assignments_in_this_range','learning.no_extra_assignments_or_grades_were_generated')}`;
      }
      else if(result.kind==='courses'){const shown=(loaded?courses:result.courses||[]).filter(c=>!homePlan.fields?.course_id||c.id===homePlan.fields.course_id);html=`<h3>${copy('learning.my_courses_2')}</h3>${shown.map(c=>`<button class="learn-course" data-action="learn-course" data-id="${esc(c.id)}">${entity(c.name)} ${icon('chevron')}</button>`).join('')||emptyState('book','learning.no_matching_course','learning.check_the_name_of_your_course')}`;}
      if(html)return `<div class="learning-shell learning-live-shell learning-home" aria-busy="${loading}"><p class="learn-page-error" role="alert">${pageError?copy(pageError):''}</p>${html}</div>`;
    }
    const next=schedule?.next_session;
    const shown=assignments.map(merged).filter(a=>homeMode==='assignment'||homeMode==='pending'?a.status!=='submitted':true);
    const waiting=!loaded?`<p class="learn-loading" role="status">${esc(pageError?'learning.not_loaded_wait_for_the_connection_to_return':'learning.checking_learning_information')}</p>`:'';
    const nextHTML=`<section class="learn-home-section"><h3>${copy('learning.next_class')}</h3>${next?`<strong>${entity(next.course_name)}</strong><p>${dateCopy(next.start_at)}–${esc(learningTime(next.end_at))} · ${next.location?raw(next.location):t('learning.demo_classroom')}</p>`:`<p>${copy(loaded?'learning.no_upcoming_classes':'learning.checking')}</p>`}</section>`;
    const lessons=`<section class="learn-home-section"><div class="panel-head"><h3>${copy(period==='week'?'learning.this_weeks_timetable':'learning.todays_timetable')}</h3>${filterTabs([['today','learning.today'],['week','learning.this_week']],period,'learn-period','learning.timetable_range')}</div>${loaded?groupedSessionRows(period==='today'?schedule?.today_sessions||[]:schedule?.week_sessions||[],scheduleDays(schedule,period),{today:currentLearningDay(schedule)}):waiting}</section>`;
    const work=`<section class="learn-home-section"><h3>${copy(homeMode==='assignment'?'learning.choose_an_assignment_to_submit':'learning.pending_assignments_and_deadlines')}</h3>${loaded?(shown.length?shown.map(assignmentRow).join(''):emptyState('check','learning.no_pending_assignments','learning.view_submitted_work_on_the_full_learning_page')):waiting}</section>`;
    const content=homeMode==='next'?nextHTML:homeMode==='today'||homeMode==='week'?lessons:homeMode==='pending'||homeMode==='assignment'?work:`${lessons}${nextHTML}${work}`;
    return `<div class="learning-shell learning-live-shell learning-home" aria-busy="${loading}"><p class="learn-page-error" role="alert">${pageError?copy(pageError):''}</p>${content}</div>`;
  }
  function leaveHome() {
    home=false;homeVersion++;stopAuto();cancelRead();loadVersion++;detailVersion++;loading=false;
    // Drafts, acknowledged receipts and unknown immutable writes belong to the
    // account/controller, not to whichever page happens to display them.
  }
  async function openHome({text='',mode='',id=null,plan,editVersion=fieldRevision}={}) {
    home=true;const version=++homeVersion;detailVersion++;
    homePlan=plan||null;homeQuery=plan?.query_result||null;
    const requested=mode==='assignment'||plan?.action==='submit'?'assignment':plan?.query_result?.kind==='next'?'next':/未交|未提交|待交|截止|作业/.test(text)?'pending':/下一节|下节/.test(text)?'next':/本周|这周|一周/.test(text)?'week':/今天|今日/.test(text)?'today':'overview';
    homeMode=requested;period=requested==='week'?'week':'today';
    if(requested!=='assignment'&&!pending.size){active=null;detail=null;detailError='';}
    const token=epoch;await start();if(token!==epoch||!home||version!==homeVersion)return;
    if(requested==='assignment') {
      // Resume an unresolved write before considering a new demand. A title or
      // course name is only matched against the authenticated server's list.
      const held=[...pending.keys()][0]||(active&&drafts.get(active)?.trim()?active:null);
      const matching=assignments.filter(a=>text.includes(a.title)||text.includes(a.course_name));
      const target=[...pending.keys()][0]||plan?.fields?.assignment_id||id||(matching.length===1?matching[0].id:null)||held;
      if(target){if(plan?.fields?.answer&&!pending.has(target)&&!(answerEdits.get(target)>editVersion))drafts.set(target,plan.fields.answer);await openAssignment(target);}
    } else if(id)await openAssignment(id);
  }
  function heading(title,caption='learning.assignment_details',original=false,id='') {
    return `<div class="dialog-heading"><div><span class="eyebrow">${original?entity(caption):copy(caption)}</span><h2 id="dialog-title">${original?entity(title,id,'title'):copy(title)}</h2></div><button class="icon-button" data-action="close-dialog" ${copyAttrs('aria-label','learning.dialog.close')}>${icon('close')}</button></div>`;
  }
  function receiptHTML(row,receipt) {
    return `<div class="learning-dialog">${heading(row.title,row.course_name,true,row.display_id||row.id)}<div class="dialog-content"><h3 id="learning-receipt-title" tabindex="-1">${icon('check')} ${copy('learning.assignment_submitted')}</h3><dl class="detail-meta"><div><dt>${copy('learning.submitted_at')}</dt><dd>${dateCopy(receipt.submitted_at)}</dd></div></dl><p class="learn-read-notice" role="status">${copy(pageError?'learning.previously_loaded_information_is_shown_and_may_be_outdated':'')}</p><h3>${copy('learning.submitted_text')}</h3><pre class="learn-submission-text" data-i18n-preserve>${esc(receipt.text)}</pre><p class="learn-caption">${copy('learning.submission_saved_editing_and_withdrawal_are_unavailable')}</p><details class="learn-course-sessions"><summary>${copy('learning.view_assignment_requirements')}</summary><p class="learn-caption">${copy('learning.receipt.deadline',{date:{date:row.due_at,kind:'shortdatetime'}})}</p><p class="detail-description">${entityCopy(row.display_id||row.id,'description',row.description)}</p></details></div><div class="dialog-actions">${button('learning.receipt.done','close-dialog','primary')}</div></div>`;
  }
  function detailHTML() {
    const row=detail&&merged(detail);
    if(!row)return `<div class="learning-dialog">${heading('learning.assignment_details')}<div class="dialog-content"><p role="${detailError?'alert':'status'}">${copy(detailError||'learning.assignment.loading')}</p>${detailError?button('learning.retry_loading','learn-assignment','secondary',`data-id="${esc(active)}"`):''}</div></div>`;
    const receipt=receipts.get(row.id)||row.submission;if(receipt)return receiptHTML(row,receipt);
    const held=pending.get(row.id);
    const publication=row.publication_status?`<div><dt>${copy('learning.publication_status')}</dt><dd>${t(row.publication_status==='closed'?'learning.closed':row.not_open?'learning.not_open_yet':'learning.published')}</dd></div>${row.open_at?`<div><dt>${copy('learning.opens_at')}</dt><dd>${dateCopy(row.open_at)}</dd></div>`:''}`:'';
    return `<div class="learning-dialog">${heading(row.title,row.course_name,true,row.display_id||row.id)}<div class="dialog-content"><dl class="detail-meta">${publication}<div><dt>${copy('learning.closes_at')}</dt><dd>${dateCopy(row.due_at)}</dd></div><div><dt>${copy('learning.assignment_status')}</dt><dd>${badge(row)}</dd></div></dl><p class="learn-read-notice" role="status">${copy(pageError?'learning.previously_loaded_information_is_shown_and_may_be_outdated':'')}</p><p class="detail-description">${entityCopy(row.display_id||row.id,'description',row.description)}</p><form id="learning-submit" data-assignment="${esc(row.id)}" aria-busy="${busy}"><div class="field"><label for="learning-text">${copy('learning.assignment_text')}</label><textarea id="learning-text" name="text" class="input" rows="7" maxlength="5000" required aria-describedby="learning-submit-rule learning-submit-error" ${busy||held?'readonly':''}>${esc(held?.text??drafts.get(row.id)??'')}</textarea></div><p id="learning-submit-rule" class="learn-caption">${copy('learning.up_to_5_000_characters_submit_each_assignment_once_confirmed_text_becomes_read_only')}</p><p class="field-message" id="learning-submit-error" role="alert">${detailError?copy(detailError):''}</p><div class="learn-submit-actions"><span>${copy(held?'learning.assignment.unknown':row.overdue?'learning.the_deadline_has_passed_submission_is_unavailable':assignmentWriteBlock(row)||'learning.review_your_work_before_submitting')}</span><button type="submit" class="btn primary" ${busy||!!assignmentWriteBlock(row)&&!held?'disabled':''}>${copy(busy?'learning.submitting':held?'learning.retry_original_submission':'learning.confirm_submission')}</button></div></form></div></div>`;
  }
  async function openAssignment(id) {
    if(actor?.role!=='student'||busy)return;
    const token=epoch,version=++detailVersion;active=id;detail=null;detailError='';display(detailHTML(),true);
    try {
      const value=await request('/api/learning/assignments/'+encodeURIComponent(id));
      if(token!==epoch||version!==detailVersion||active!==id)return;
      detail=merged(value);display(detailHTML());update();
    } catch(error){if(token===epoch&&version===detailVersion&&active===id){detailError=error.status===404?'learning.assignment_not_found_or_unavailable_to_this_account':'learning.assignment_unavailable_try_again';display(detailHTML());unauthorized(error,token);}}
  }
  async function openCourse(id) {
    if(actor?.role!=='student'||busy)return;
    const token=epoch,version=++detailVersion;active=null;detail=null;
    display(`<div class="learning-dialog">${heading('learning.course_details')}<div class="dialog-content"><p role="status">${copy('learning.loading_course')}</p></div></div>`,true);
    try {
      const course=await request('/api/learning/courses/'+encodeURIComponent(id));if(token!==epoch||version!==detailVersion)return;
      display(`<div class="learning-dialog">${heading(course.name,course.code,true)}<div class="dialog-content"><p class="detail-description" data-i18n-preserve>${esc(course.description)}</p><dl class="detail-meta"><div><dt>${copy('learning.teacher')}</dt><dd>${course.teacher?raw(course.teacher):copy('learning.demo_teacher')}</dd></div><div><dt>${copy('learning.class_location')}</dt><dd>${learningLocation(course)}</dd></div></dl><h3>${copy('learning.course_assignments')}</h3>${course.assignments.length?course.assignments.map(merged).map(assignmentRow).join(''):emptyState('file','learning.no_assignments','learning.future_assignments_will_appear_here')}<details class="learn-course-sessions"><summary>${copy('learning.course_schedule')}</summary>${sessionRows(course.sessions||[])}</details></div></div>`);
    } catch(error){if(token===epoch&&version===detailVersion){display(`<div class="learning-dialog">${heading('learning.course_details')}<div class="dialog-content"><p role="alert">${copy('learning.course_unavailable_try_again')}</p>${button('learning.retry_loading','learn-course','secondary',`data-id="${esc(id)}"`)}</div></div>`);unauthorized(error,token);}}
  }
  async function confirm(text) {
    if(busy||actor?.role!=='student'||!detail||detail.id!==active||receipts.has(active)||detail.submission)return;
    const id=active,token=epoch;let snapshot=pending.get(id);
    if(!snapshot){
      const cleaned=String(text).trim();drafts.set(id,String(text));
      if(!cleaned||[...cleaned].length>5000){detailError='learning.enter_1_5_000_characters_of_assignment_text';display(detailHTML());return;}
      if(assignmentWriteBlock(detail)){detailError=assignmentWriteBlock(detail);display(detailHTML());return;}
      snapshot=Object.freeze({request_id:makeRequestId(),text:cleaned});pending.set(id,snapshot);
    }
    busy=true;detailError='';loadVersion++;cancelRead();loading=false;display(detailHTML());update();
    try {
      const receipt=await request('/api/learning/assignments/'+encodeURIComponent(id)+'/submissions',{body:snapshot});
      if(token!==epoch)return;
      receipts.set(id,receipt);pending.delete(id);drafts.delete(id);
      onHomeChange();
      if(active===id){display(receiptHTML(detail,receipt));root.querySelector('#learning-receipt-title')?.focus({preventScroll:true});}
      notify(t('learning.assignment_submitted'));
    } catch(error){
      if(token!==epoch)return;
      if(error.status===409){
        try {const receipt=await request('/api/learning/assignments/'+encodeURIComponent(id)+'/submission');if(token!==epoch)return;
          if(receipt){receipts.set(id,receipt);pending.delete(id);drafts.delete(id);onHomeChange();if(active===id)display(receiptHTML(detail,receipt));notify(t('learning.this_assignment_was_already_submitted_the_saved_text_is_shown'));}
          else {
            const latest=await request('/api/learning/assignments/'+encodeURIComponent(id));if(token!==epoch)return;
            if(assignmentWriteBlock(latest)){pending.delete(id);if(active===id)detail=latest;detailError=assignmentWriteBlock(latest);}
            else detailError='learning.request_details_conflict_refresh_to_verify_the_original_submission_it_will_not_submit_again_automatically';
          }
        } catch {if(token!==epoch)return;detailError='learning.submission_cannot_yet_be_verified_keep_the_original_text_and_retry';}
      } else if(error.status===422){pending.delete(id);detailError='learning.the_text_is_invalid_or_the_deadline_passed_review_before_trying_again';}
      else {detailError='learning.submission_result_is_unknown_text_remains_restore_the_connection_and_retry_the_original_submission';unauthorized(error,token);}
      if(active===id&&!receipts.has(id))display(detailHTML());
    } finally {
      if(token===epoch){busy=false;if(active===id&&!receipts.has(id))display(detailHTML());update();}
    }
    if(token===epoch&&receipts.has(id)){await start();if(token===epoch&&pageError)notify(t('learning.submission_succeeded_the_learning_list_will_update_later'),true);}
    else if(token===epoch)queueAuto();
  }
  root.addEventListener('click',event=>{
    const el=event.target.closest('[data-action]');if(!el||el.disabled)return;
    const {action,id,value}=el.dataset;
    if(action==='learn-assignment')return openAssignment(id);
    if(action==='learn-course')return openCourse(id);
    if(action==='learn-filter'){filter=value;update();}
    if(action==='learn-period'){period=value;if(home&&(homeMode==='today'||homeMode==='week'))homeMode=value;update();}
    if(action==='close-dialog')invalidateDetail();
  });
  root.addEventListener('input',event=>{if(event.target.id==='learning-text'&&active&&!pending.has(active)){drafts.set(active,event.target.value);answerEdits.set(active,++fieldRevision);detailError='';}});
  root.addEventListener('submit',event=>{if(event.target.id!=='learning-submit')return;event.preventDefault();return confirm(event.target.querySelector('textarea').value);});
  root.getElementById?.('dialog')?.addEventListener('close',invalidateDetail);
  root.addEventListener('visibilitychange',()=>{if(root.hidden)stopAuto();else return autoRefresh();});
  view?.addEventListener('focus',autoRefresh);
  view?.addEventListener('online',autoRefresh);
  view?.addEventListener('hashchange',()=>{if(!visible())stopAuto();});
  view?.addEventListener('pagehide',()=>{suspended=true;stopAuto();});
  view?.addEventListener('pageshow',()=>{suspended=false;return autoRefresh();});
  return {pageHTML,homeHTML,openHome,homeActive:()=>home,leaveHome,invalidateDetail,start,setIdentity,hasPending:()=>pending.size>0,isBusy:()=>busy,openAssignment,openRecord:openAssignment,confirm,
    homeStatus:()=>homeMode==='assignment'&&active?(receipts.has(active)||detail?.submission?'learning.submitted_your_read_only_work':assignmentWriteBlock(detail)?assignmentWriteBlock(detail):drafts.get(active)?.trim()?'learning.review_the_assignment_requirements_and_current_text_before_confirming_submission':''):'',
    hasDraft:()=>!!active&&!!drafts.get(active)&&!receipts.has(active),editVersion:()=>fieldRevision,
    semanticContext:()=>({intent:'learning',action:'submit',fields:{assignment_id:active,answer:drafts.get(active)||''},request_version:fieldRevision}),
    resetForNew(){if(!busy&&!pending.size){active=null;detail=null;homePlan=null;homeQuery=null;}},
    applyPlan(plan,since=fieldRevision){if(!busy&&!pending.size&&active&&plan.fields?.answer&&!(answerEdits.get(active)>since)){drafts.set(active,plan.fields.answer);const input=root.getElementById('learning-text');if(input)input.value=plan.fields.answer;return true;}return false;}
  };
}
