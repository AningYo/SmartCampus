import { pilotRequest } from './repair-api.js';
import { escapeHTML as esc, icon, button, filterTabs, emptyState } from './components.js';
import { learningIllustration } from './learning-illustration.js';
import { weekdayColors, weekdayIcon as sharedWeekdayIcon } from './weekday.js';
const weekdayIcon=index=>sharedWeekdayIcon(index,'learn-weekday-icon');

const dateFormatter = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'});
const timeFormatter = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const learningDate = value => dateFormatter.format(new Date(value)).replace('周日','周天');
export const learningTime = value => timeFormatter.format(new Date(value));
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
function groupedSessionRows(values,days,{emptyText='暂无课程',today=null}={}) {
  return `<div class="learn-week-days">${groupLearningDays(values,days).map(group=>{
    const index=weekdayIndex(group.date),[,month,date]=group.date.split('-');
    return `<section class="learn-day-group${group.date===today?' is-today':''}" data-learning-date="${group.date}"><div class="learn-day-heading"><div class="learn-day-signature" style="--learn-day-color:${weekdayColors[index]}">${weekdayIcon(index)}<span class="learn-day-date">${Number(month)}/${Number(date)}</span><strong>${weekdayNames[index]}</strong>${group.date===today?'<span class="learn-day-today">今天</span>':''}</div><span class="learn-day-count">${group.sessions.length} 节课</span></div>${group.sessions.length?group.sessions.map(session=>`<div class="learn-session learn-day-session"><span class="learn-session-time" aria-label="${esc(learningTime(session.start_at)+'至'+learningTime(session.end_at))}"><strong>${esc(learningTime(session.start_at))}</strong><small>– ${esc(learningTime(session.end_at))}</small></span><span class="learn-row-copy"><strong>${esc(session.course_name)}</strong><small>${esc(session.location||'地点未填写')}</small></span></div>`).join(''):`<p class="learn-day-empty">${esc(emptyText)}</p>`}</section>`;
  }).join('')}</div>`;
}
const badge = row => `<span class="badge ${row.status==='submitted'?'green':row.overdue||row.urgent?'amber':''}">${row.status==='submitted'?'已提交':row.overdue?'已截止':row.urgent?'即将截止':'未提交'}</span>`;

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
    if(token===epoch&&error.status===401){onUnauthorized();notify('登录已过期，请重新登录后继续。',true);}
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
        pageError=loaded?'学习信息暂时无法更新，显示的信息可能不是最新；连接恢复后会自动重试。':'学习信息暂时无法更新，连接恢复后会自动重试。';
        if(detail&&openedVersion===detailVersion)display(detailHTML());
        unauthorized(error,token);
      }
    }
    finally{clearReadTimer(timeout);if(readController===controller)readController=null;if(token===epoch&&version===loadVersion){loading=false;update();queueAuto();}}
  }
  const assignmentRow=row=>`<button class="learn-assignment" data-action="learn-assignment" data-id="${esc(row.id)}"><span class="learn-symbol">${icon(row.status==='submitted'?'check':'file')}</span><span class="learn-row-copy"><strong>${esc(row.title)}</strong><small>${esc(row.course_name)} · ${esc(moment(row.due_at))} 截止</small></span><span class="learn-row-status">${badge(row)}${icon('chevron')}</span></button>`;
  function sessionRows(values) {
    return values.length?values.map(s=>`<div class="learn-session"><span class="learn-session-time"><strong>${esc(learningTime(s.start_at))}</strong><small>${esc(learningTime(s.end_at))}</small></span><span class="learn-row-copy"><strong>${esc(s.course_name)}</strong><small>${esc(learningDate(s.start_at))} · ${esc(s.location||'演示教室')}</small></span></div>`).join(''):emptyState('book',period==='today'?'今天没有课程':'本周没有课程','为自己留一点从容的时间。');
  }
  function pageHTML() {
    if(actor?.role!=='student')return '<section class="learning-shell learning-live-shell surface"><p>请使用学生账户查看学习信息。</p></section>';
    const shown=assignments.map(merged).filter(a=>filter==='all'||(filter==='submitted'?a.status==='submitted':a.status!=='submitted'));
    const upcoming=(schedule?.upcoming_assignments||[]).map(merged).filter(a=>a.status!=='submitted');
    const next=schedule?.next_session;
    const sidebar=period==='week'?'':`<aside class="learn-next"><h3>下一节课</h3>${next?`<strong>${esc(next.course_name)}</strong><p>${esc(moment(next.start_at))}–${esc(learningTime(next.end_at))}</p><p>${esc(next.location||'演示教室')}</p>`:`<p>${loaded?'暂时没有后续课程':(pageError?'暂未载入':(pageError?'暂未载入':'正在查询…'))}</p>`}<div class="learn-due"><h3>即将到期</h3><p class="small">未来 48 小时 · 尚未提交</p>${upcoming.length?upcoming.map(assignmentRow).join(''):`<p>${loaded?'暂无临期作业':(pageError?'暂未载入':'正在查询…')}</p>`}</div></aside>`;
    return `<div class="learning-shell learning-live-shell"><div class="page-heading"><div class="learn-intro"><div class="learn-intro-copy"><h1>学习，保持自己的节奏。</h1><p>课程、作业与日程，在这里有条理地安排。</p></div></div><a class="text-link" href="#assessment">课堂测验 ${icon('chevron')}</a></div><p class="learn-page-error" role="alert">${esc(pageError)}</p><section class="surface panel-pad learn-schedule" aria-busy="${loading}"><div class="panel-head"><div><h2>我的课表</h2><p>${schedule?esc(learningDate(schedule.now)):''}</p></div><div class="learn-schedule-controls"><div class="learn-illustration" aria-hidden="true">${learningIllustration()}</div>${filterTabs([['today','今日'],['week','本周']],period,'learn-period','课表范围')}</div></div><div class="learn-schedule-grid${period==='week'?' learn-schedule-week':''}"><div class="learn-sessions">${!loaded?`<p class="learn-loading" role="status">${pageError?'暂未载入，连接恢复后会自动重试。':'正在加载课程日程…'}</p>`:groupedSessionRows(period==='today'?schedule.today_sessions:schedule.week_sessions,scheduleDays(schedule,period),{today:currentLearningDay(schedule)})}</div>${sidebar}</div></section><div class="learn-content-grid"><section class="surface panel-pad learn-assignments"><div class="panel-head"><div><h2>我的作业</h2><p>核对内容后确认提交，随时查看提交状态。</p></div></div>${filterTabs([['pending','未提交'],['all','全部'],['submitted','已提交']],filter,'learn-filter','作业状态')}<div class="learn-assignment-list">${!loaded?`<p class="learn-loading" role="status">${pageError?'暂未载入，连接恢复后会自动重试。':'正在加载作业…'}</p>`:shown.length?shown.map(assignmentRow).join(''):emptyState('check',filter==='submitted'?'还没有提交记录':'这里暂时没有作业','可以查看其他状态或课程。')}</div></section><section class="surface panel-pad learn-courses"><div class="panel-head"><div><h2>我的课程</h2><p>查看课程安排与相关作业。</p></div></div>${!loaded?`<p class="learn-loading" role="status">${pageError?'暂未载入，连接恢复后会自动重试。':'正在加载课程…'}</p>`:courses.length?courses.map(c=>`<button class="learn-course" data-action="learn-course" data-id="${esc(c.id)}"><span class="learn-symbol">${icon('book')}</span><span class="learn-row-copy"><strong>${esc(c.name)}</strong><small>${esc(c.code)}</small></span>${icon('chevron')}</button>`).join(''):emptyState('book','还没有课程','当前账户暂无演示选课数据。')}</section></div><p class="learn-caption">本地演示课程与文本提交 · 不接入学校教务或评分系统</p></div>`;
  }
  function homeHTML() {
    if(actor?.role!=='student')return '<div class="learning-shell learning-live-shell learning-home"><p>请使用学生账户查看学习信息。</p></div>';
    if(homeMode==='assignment'&&homePlan?.fields?.assignment_id===active&&detail)return `<div class="learning-shell learning-live-shell learning-home" aria-busy="${loading}"><p class="learn-page-error" role="alert">${esc(pageError)}</p></div>`;
    if(homeQuery&&homePlan?.action==='query'){
      const result=homeQuery;
      let html='';
      if(result.kind==='schedule')html=`<h3>${esc(result.start_date)}${result.end_date!==result.start_date?' 至 '+esc(result.end_date):''} ${esc({morning:'上午',afternoon:'下午',evening:'晚上'}[result.day_part]||'')}课程</h3>${queryDays(result).length?groupedSessionRows(result.sessions||[],queryDays(result),{emptyText:'该范围没有课程',today:currentLearningDay(result)||currentLearningDay(schedule)}):emptyState('book','该范围没有课程','这是本人班级及分组的查询结果。')}`;
      else if(result.kind==='next'){const next=result.session;html=`<h3>下一节课</h3>${next?`<strong>${esc(next.course_name)}</strong><p>${esc(moment(next.start_at))}–${esc(learningTime(next.end_at))} · ${esc(next.location||'演示教室')}</p>`:'<p>暂时没有后续课程</p>'}`;}
      else if(result.kind==='assignments'){
        const scope=typeof homePlan.scope==='object'?homePlan.scope.kind:homePlan.scope;
        const shown=(loaded?assignments:result.assignments||[]).map(merged).filter(a=>
          (!homePlan.fields?.course_id||a.course_id===homePlan.fields.course_id)&&
          (scope==='pending'?a.status!=='submitted':scope==='upcoming'?a.status!=='submitted'&&a.urgent:true));
        html=`<h3>作业与截止</h3>${shown.length?shown.map(assignmentRow).join(''):emptyState('check','该范围没有作业','没有生成额外作业或成绩。')}`;
      }
      else if(result.kind==='courses'){const shown=(loaded?courses:result.courses||[]).filter(c=>!homePlan.fields?.course_id||c.id===homePlan.fields.course_id);html=`<h3>本人课程</h3>${shown.map(c=>`<button class="learn-course" data-action="learn-course" data-id="${esc(c.id)}">${esc(c.name)} ${icon('chevron')}</button>`).join('')||emptyState('book','未找到匹配课程','请核对本人课程名称。')}`;}
      if(html)return `<div class="learning-shell learning-live-shell learning-home" aria-busy="${loading}"><p class="learn-page-error" role="alert">${esc(pageError)}</p>${html}<p class="learn-caption">本人真实数据</p></div>`;
    }
    const next=schedule?.next_session;
    const shown=assignments.map(merged).filter(a=>homeMode==='assignment'||homeMode==='pending'?a.status!=='submitted':true);
    const waiting=!loaded?`<p class="learn-loading" role="status">${esc(pageError?'暂未载入，请等待连接恢复。':'正在查询学习信息…')}</p>`:'';
    const nextHTML=`<section class="learn-home-section"><h3>下一节课</h3>${next?`<strong>${esc(next.course_name)}</strong><p>${esc(moment(next.start_at))}–${esc(learningTime(next.end_at))} · ${esc(next.location||'演示教室')}</p>`:`<p>${loaded?'暂时没有后续课程':'正在查询…'}</p>`}</section>`;
    const lessons=`<section class="learn-home-section"><div class="panel-head"><h3>${period==='week'?'本周课表':'今日课表'}</h3>${filterTabs([['today','今日'],['week','本周']],period,'learn-period','课表范围')}</div>${loaded?groupedSessionRows(period==='today'?schedule?.today_sessions||[]:schedule?.week_sessions||[],scheduleDays(schedule,period),{today:currentLearningDay(schedule)}):waiting}</section>`;
    const work=`<section class="learn-home-section"><h3>${homeMode==='assignment'?'选择要提交的作业':'未交作业与截止'}</h3>${loaded?(shown.length?shown.map(assignmentRow).join(''):emptyState('check','暂无未交作业','可以到完整学习页面查看已提交内容。')):waiting}</section>`;
    const content=homeMode==='next'?nextHTML:homeMode==='today'||homeMode==='week'?lessons:homeMode==='pending'||homeMode==='assignment'?work:`${lessons}${nextHTML}${work}`;
    return `<div class="learning-shell learning-live-shell learning-home" aria-busy="${loading}"><p class="learn-page-error" role="alert">${esc(pageError)}</p>${content}</div>`;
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
  function heading(title,caption='作业详情') {
    return `<div class="dialog-heading"><div><span class="eyebrow">${esc(caption)}</span><h2 id="dialog-title">${esc(title)}</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭学习详情">${icon('close')}</button></div>`;
  }
  function receiptHTML(row,receipt) {
    return `<div class="learning-dialog">${heading(row.title,row.course_name)}<div class="dialog-content"><h3 id="learning-receipt-title" tabindex="-1">${icon('check')} 作业已提交</h3><dl class="detail-meta"><div><dt>提交时间</dt><dd>${esc(moment(receipt.submitted_at))}</dd></div></dl><p class="learn-read-notice" role="status">${pageError?'显示的是先前载入的信息，可能不是最新。':''}</p><h3>提交内容</h3><pre class="learn-submission-text">${esc(receipt.text)}</pre><p class="learn-caption">提交已保存，本轮不支持修改或撤销。</p><details class="learn-course-sessions"><summary>查看作业要求</summary><p class="learn-caption">截止时间：${esc(moment(row.due_at))}</p><p class="detail-description">${esc(row.description)}</p></details></div><div class="dialog-actions">${button('完成','close-dialog','primary')}</div></div>`;
  }
  function detailHTML() {
    const row=detail&&merged(detail);
    if(!row)return `<div class="learning-dialog">${heading('作业详情')}<div class="dialog-content"><p role="${detailError?'alert':'status'}">${esc(detailError||'正在加载作业…')}</p>${detailError?button('重试加载','learn-assignment','secondary',`data-id="${esc(active)}"`):''}</div></div>`;
    const receipt=receipts.get(row.id)||row.submission;if(receipt)return receiptHTML(row,receipt);
    const held=pending.get(row.id);
    return `<div class="learning-dialog">${heading(row.title,row.course_name)}<div class="dialog-content"><dl class="detail-meta"><div><dt>截止时间</dt><dd>${esc(moment(row.due_at))}</dd></div><div><dt>作业状态</dt><dd>${badge(row)}</dd></div></dl><p class="learn-read-notice" role="status">${pageError?'显示的是先前载入的信息，可能不是最新。':''}</p><p class="detail-description">${esc(row.description)}</p><form id="learning-submit" data-assignment="${esc(row.id)}" aria-busy="${busy}"><div class="field"><label for="learning-text">作业内容</label><textarea id="learning-text" name="text" class="input" rows="7" maxlength="5000" required aria-describedby="learning-submit-rule learning-submit-error" ${busy||held?'readonly':''}>${esc(held?.text??drafts.get(row.id)??'')}</textarea></div><p id="learning-submit-rule" class="learn-caption">最多 5000 字；每份作业仅可提交一次，确认后内容将只读。</p><p class="field-message" id="learning-submit-error" role="alert">${esc(detailError)}</p><div class="learn-submit-actions"><span>${held?'上次结果尚未确认，重试将使用原内容。':row.overdue?'截止时间已过，无法提交。':'请核对内容后提交。'}</span><button type="submit" class="btn primary" ${busy||row.overdue&&!held?'disabled':''}>${busy?'正在提交…':held?'重试原提交':'确认提交'}</button></div></form></div></div>`;
  }
  async function openAssignment(id) {
    if(actor?.role!=='student'||busy)return;
    const token=epoch,version=++detailVersion;active=id;detail=null;detailError='';display(detailHTML(),true);
    try {
      const value=await request('/api/learning/assignments/'+encodeURIComponent(id));
      if(token!==epoch||version!==detailVersion||active!==id)return;
      detail=merged(value);display(detailHTML());update();
    } catch(error){if(token===epoch&&version===detailVersion&&active===id){detailError=error.status===404?'作业不存在或当前账户无法访问。':'作业暂时无法加载，请重试。';display(detailHTML());unauthorized(error,token);}}
  }
  async function openCourse(id) {
    if(actor?.role!=='student'||busy)return;
    const token=epoch,version=++detailVersion;active=null;detail=null;
    display(`<div class="learning-dialog">${heading('课程详情')}<div class="dialog-content"><p role="status">正在加载课程…</p></div></div>`,true);
    try {
      const course=await request('/api/learning/courses/'+encodeURIComponent(id));if(token!==epoch||version!==detailVersion)return;
      display(`<div class="learning-dialog">${heading(course.name,course.code)}<div class="dialog-content"><p class="detail-description">${esc(course.description)}</p><dl class="detail-meta"><div><dt>授课教师</dt><dd>${esc(course.teacher||'演示教师')}</dd></div><div><dt>上课地点</dt><dd>${esc(course.location||'演示教室')}</dd></div></dl><h3>课程作业</h3>${course.assignments.length?course.assignments.map(merged).map(assignmentRow).join(''):emptyState('file','暂无作业','后续安排会在这里显示。')}<details class="learn-course-sessions"><summary>课程安排</summary>${sessionRows(course.sessions||[])}</details></div></div>`);
    } catch(error){if(token===epoch&&version===detailVersion){display(`<div class="learning-dialog">${heading('课程详情')}<div class="dialog-content"><p role="alert">课程暂时无法加载，请重试。</p>${button('重试加载','learn-course','secondary',`data-id="${esc(id)}"`)}</div></div>`);unauthorized(error,token);}}
  }
  async function confirm(text) {
    if(busy||actor?.role!=='student'||!detail||detail.id!==active||receipts.has(active)||detail.submission)return;
    const id=active,token=epoch;let snapshot=pending.get(id);
    if(!snapshot){
      const cleaned=String(text).trim();drafts.set(id,String(text));
      if(!cleaned||[...cleaned].length>5000){detailError='请填写 1–5000 字的作业内容。';display(detailHTML());return;}
      if(detail.overdue){detailError='作业已截止，无法提交。';display(detailHTML());return;}
      snapshot=Object.freeze({request_id:makeRequestId(),text:cleaned});pending.set(id,snapshot);
    }
    busy=true;detailError='';loadVersion++;cancelRead();loading=false;display(detailHTML());update();
    try {
      const receipt=await request('/api/learning/assignments/'+encodeURIComponent(id)+'/submissions',{body:snapshot});
      if(token!==epoch)return;
      receipts.set(id,receipt);pending.delete(id);drafts.delete(id);
      onHomeChange();
      if(active===id){display(receiptHTML(detail,receipt));root.querySelector('#learning-receipt-title')?.focus({preventScroll:true});}
      notify('作业已提交。');
    } catch(error){
      if(token!==epoch)return;
      if(error.status===409){
        try {const receipt=await request('/api/learning/assignments/'+encodeURIComponent(id)+'/submission');if(token!==epoch)return;
          if(receipt){receipts.set(id,receipt);pending.delete(id);drafts.delete(id);onHomeChange();if(active===id)display(receiptHTML(detail,receipt));notify('这份作业已提交，已显示提交内容。');}
          else {
            const latest=await request('/api/learning/assignments/'+encodeURIComponent(id));if(token!==epoch)return;
            if(latest.overdue){pending.delete(id);if(active===id)detail=latest;detailError='作业已截止，无法提交；你的内容已保留。';}
            else detailError='请求内容冲突，请刷新核对原提交；不会自动重新提交。';
          }
        } catch {if(token!==epoch)return;detailError='提交结果尚无法核对，请保留原内容后重试。';}
      } else if(error.status===422){pending.delete(id);detailError='内容不符合要求或作业已截止，请核对后再试。';}
      else {detailError='提交结果尚未确认，内容已保留。请恢复连接后重试原提交。';unauthorized(error,token);}
      if(active===id&&!receipts.has(id))display(detailHTML());
    } finally {
      if(token===epoch){busy=false;if(active===id&&!receipts.has(id))display(detailHTML());update();}
    }
    if(token===epoch&&receipts.has(id)){await start();if(token===epoch&&pageError)notify('提交已成功；学习列表稍后会自动更新。',true);}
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
    homeStatus:()=>homeMode==='assignment'&&active?(receipts.has(active)||detail?.submission?'已提交 · 本人只读内容':detail?.overdue?'作业已截止，原草稿保留。':drafts.get(active)?.trim()?'请核对作业要求和当前内容后确认提交。':''):'',
    hasDraft:()=>!!active&&!!drafts.get(active)&&!receipts.has(active),editVersion:()=>fieldRevision,
    semanticContext:()=>({intent:'learning',action:'submit',fields:{assignment_id:active,answer:drafts.get(active)||''},request_version:fieldRevision}),
    resetForNew(){if(!busy&&!pending.size){active=null;detail=null;homePlan=null;homeQuery=null;}},
    applyPlan(plan,since=fieldRevision){if(!busy&&!pending.size&&active&&plan.fields?.answer&&!(answerEdits.get(active)>since)){drafts.set(active,plan.fields.answer);const input=root.getElementById('learning-text');if(input)input.value=plan.fields.answer;return true;}return false;}
  };
}
