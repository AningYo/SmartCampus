import {t,getLanguage,copy,copyAttrs,copyBinding,hasCopy,bindCopy,dateCopy,formatDate,formatTime,formatDateTime,formatNumber,entityCopy,entityName,codeCopies} from './i18n.js';
import {pilotRequest} from './repair-api.js';
import {bookingResourceLabel} from './booking.js';
import {boundedHomeContext,rememberHomeChange,homeReply,recordHomeDialogue,homeDialogueRequest} from './home-dialogue.js';
import {resourceDisplay} from './resource-display.js';
import {escapeHTML as esc, icon, aiIdentity, statusBadge as baseStatusBadge, emptyState as baseEmptyState, refreshButton} from './components.js';

const emptyState=(symbol,title,detail)=>baseEmptyState(symbol,copy(title),copy(detail));
const statusBadge=(status,labels)=>baseStatusBadge(status,Object.fromEntries(Object.entries(labels).map(([value,id])=>[value,copy(id)])));
export const planNotes=plan=>codeCopies(plan?.message_codes,'app.plan.review');
const labels={learning:'home.schedule_and_assignments',assessment:'home.classroom_quizzes',booking:'home.space_booking',repair:'home.room_repairs',material:'home.documents_and_certificates',progress:'home.my_activities'};
const routes={learning:'learning',assignment:'learning',assessment:'assessment',booking:'booking',repair:'repair',material:'materials',progress:'progress'};
const cardLabels={...labels,assignment:'home.submit_assignment'};
export const isAssignmentRequest=text=>!/(未交|没交|未提交|没提交|还有什么)/.test(text)&&/(提交.*作业|交.{0,12}作业|作业.*提交)/.test(text);
const raw=value=>`<span data-i18n-preserve>${esc(value)}</span>`;
const entity=(value,id,field='name')=>entityCopy(id,field,value);
const assistantReplyHTML=reply=>reply?.code&&hasCopy(reply.code)?`<p class="home-assistant-reply">${copy(reply.code,reply.params||{})}</p>`:'';
const understandingModeHTML=origin=>origin?`<span class="home-understanding-mode">${copy(origin==='online_ai'?'home.ai.online':origin==='replay'?'home.ai.replay':origin==='failure'?'home.ai.failure':'home.ai.rules')}</span>`:'';
const recoveryHTML=()=>`<div class="home-understanding-recovery"><button type="button" class="text-link" data-action="unify-retry-understanding">${copy('home.ai.retry')}</button><button type="button" class="text-link" data-action="unify-use-rules">${copy('home.ai.use_rules')}</button></div>`;
export function resourceCandidatesHTML(plan){
  const candidates=plan?.resource_candidates||[];
  if(candidates.length<2||plan.fields?.resource_id)return '';
  return `<aside class="home-resource-candidates"><p>${copy('home.choose_a_specific_resource_codes_names_and_locations_come_from_the_current_service_directory')}</p><ul>${candidates.map(row=>{const shown=resourceDisplay(row);return `<li>${raw(row.code)} · ${entityCopy(row.id,'name',shown.name,{en:shown.nameEn})} · ${entityCopy(row.id,'location',shown.location,{en:shown.locationEn})}</li>`;}).join('')}</ul></aside>`;
}
const statuses={pending:'home.pending',working:'home.in_repair',done:'home.completed',confirmed:'home.confirmed',cancelled:'home.cancelled',review:'home.awaiting_review',returned:'home.returned',approved:'home.approved'};
export function homeGuidance(summary,round=0){
  const choices=[];
  const pending=summary?.assignments?.filter(a=>a.status!=='submitted'&&!a.overdue&&!a.closed&&!a.not_open&&a.can_submit!==false)||[];
  if(pending.length)choices.push({kind:'learning',text:t('home.query.pending'),label:pending.some(a=>a.urgent)?'home.view_assignments_due_soon':'home.view_pending_assignments',icon:'book'});
  else if(summary?.next_session)choices.push({kind:'learning',text:t('home.query.next'),label:'home.view_next_class',icon:'book'});
  else choices.push({kind:'learning',text:t('home.query.week'),label:'home.view_this_weeks_timetable',icon:'book'});
  if(summary?.records?.some(r=>r.status==='returned'))choices.push({kind:'progress',text:t('home.query.returned'),label:'home.complete_returned_applications',icon:'file'});
  else if(summary?.records?.some(r=>!['done','approved','cancelled'].includes(r.status)))choices.push({kind:'progress',text:t('home.query.progress'),label:'home.view_activity_progress',icon:'clock'});
  else choices.push({kind:'booking',text:'',label:'home.plan_sport_or_discussion',icon:'users'});
  choices.push(summary?.records?.some(r=>r.kind==='repair'&&!['done','cancelled'].includes(r.status))
    ?{kind:'material',text:'',label:'home.explore_available_documents',icon:'file'}
    :{kind:'repair',text:'',label:'home.describe_a_room_fault',icon:'tool'});
  if(!round)return choices;
  const pool=[...choices,
    {kind:'learning',text:t('home.query.today'),label:'home.view_todays_timetable',icon:'book'},
    {kind:'assignment',text:'',label:'home.prepare_an_assignment_submission',icon:'file'},
    {kind:'material',text:'',label:'home.choose_a_certificate',icon:'file'},
    {kind:'booking',text:'',label:'home.find_an_available_time',icon:'users'},
    {kind:'progress',text:t('home.query.progress'),label:'home.view_my_activities',icon:'clock'},
    {kind:'learning',text:t('home.query.week'),label:'home.plan_this_weeks_learning',icon:'book'}];
  const offset=round*3%pool.length;
  return Array.from({length:3},(_,i)=>pool[(offset+i)%pool.length]);
}
export const repairHandoffHTML=(text,canUse)=>`<section class="surface unify-repair-handoff" ${copyAttrs('aria-label','home.card.handoff_label')}><h2>${copy('home.existing_repair_details_need_verification')}</h2><p>${copy('home.card.raw_note')}</p><p class="unify-original" data-i18n-preserve>${esc(text)}</p><div class="result-options">${canUse?`<button class="btn secondary" data-action="unify-use-repair-text">${copy('home.card.use_new')}</button>`:`<p>${copy('home.card.pending')}</p>`}<button class="btn ghost" data-action="unify-keep-repair-draft">${copy('home.card.keep')}</button></div></section>`;
export const beijingTime=value=>new Intl.DateTimeFormat(getLanguage()==='en'?'en-GB':'zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
const openLink=kind=>`<button class="text-link" data-action="unify-open" data-kind="${kind}">${copy(labels[kind])} ${icon('arrow')}</button>`;
const closeButton=()=>`<button type="button" class="icon-button home-card-close" data-action="unify-close" ${copyAttrs('aria-label','home.card.close')} ${copyAttrs('title','home.card.close')}>${icon('close-small')}</button>`;
const cardHeading=(title,link='',kind='')=>`<div class="home-card-heading"><div class="home-card-title-group"><span class="home-card-symbol" aria-hidden="true">${icon({learning:'book',assignment:'file',assessment:'book',booking:'users',repair:'tool',material:'file',progress:'clock'}[kind]||'spark')}</span><h2 id="home-card-title" tabindex="-1" ${title==='home.status.loading'?'role="status"':''}>${copy(title)}</h2></div><div class="home-card-actions">${link}${closeButton()}</div></div>`;
// Material titles are the server's fixed three-type enum, not user content.
const materialTitleIds={'在读证明':'student.administration.enrolment_certificate','成绩单':'student.administration.transcript','学籍证明':'student.administration.student_status_certificate'};
const activityTitle=r=>r.kind==='booking'?bookingResourceLabel({...r,resource_name:r.resource_name||r.title}):r.kind==='material'&&materialTitleIds[r.title]?copy(materialTitleIds[r.title]):raw(r.title);
const activityRows=records=>records.map(r=>`<button class="activity-row" data-action="unify-record" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}"><span class="service-icon">${icon(r.kind==='repair'?'tool':r.kind==='booking'?'users':'file')}</span><span class="row-copy"><span class="row-title">${activityTitle(r)}</span><span class="row-subtitle" style="display:block">${dateCopy(r.updated_at)}</span></span>${statusBadge(r.status,statuses)}</button>`).join('');

const journeyTitles={agenda:'home.journey.agenda',availability:'home.journey.availability',action_items:'home.journey.actions',learning_tasks:'home.journey.tasks',schedule:'home.journey.schedule'};
const journeyKinds={class:'home.journey.class',booking:'home.journey.booking',assignment:'home.journey.assignment',assessment:'home.journey.assessment',material:'home.journey.material'};
const journeyActions={
  view_booking:['booking','home.journey.view_booking'],submit_assignment:['assignment','home.journey.submit_assignment'],
  start_assessment:['assessment','home.journey.open_assessment'],resume_assessment:['assessment','home.journey.resume_assessment'],
  resubmit_material:['material','home.journey.resubmit_material']
};
const journeyStatuses={confirmed:'home.confirmed',returned:'home.returned',active:'assessment.in_progress',open:'home.journey.open',not_started:'home.not_started',pending:'home.pending',scheduled:'home.journey.scheduled'};
const journeyReasons={
  date_ambiguous:'home.journey.date_ambiguous',after_class_date_required:'home.journey.date_ambiguous',
  after_class_context_required:'home.journey.date_ambiguous',after_class_no_course:'home.journey.after_class_no_course',
  after_class_course_not_found:'home.journey.after_class_course_not_found',after_class_ambiguous:'home.journey.after_class_ambiguous',
  before_class_end:'home.journey.before_class_end',personal_schedule_conflict:'home.journey.personal_schedule_conflict'
};
const validTimestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const dateOnly=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:'';
function journeyRange(start,end){
  if(!dateOnly(start))return '';
  return dateCopy(start,'shortdate')+(dateOnly(end)&&end!==start?' – '+dateCopy(end,'shortdate'):'');
}
function journeyTime(row){
  if(validTimestamp(row.due_at))return copy('home.journey.due',{date:{date:row.due_at,kind:'shortdatetime'}});
  if(!validTimestamp(row.start_at))return '';
  return dateCopy(row.start_at,'shortdatetime')+(validTimestamp(row.end_at)?' – '+dateCopy(row.end_at,'time'):'');
}
export function homeJourneyHTML(facts,{inline=false}={}){
  if(!facts||!Object.hasOwn(journeyTitles,facts.kind))return '';
  const schedule=facts.kind==='schedule';
  const rows=(schedule?Array.isArray(facts.sessions)?facts.sessions.map(row=>({...row,kind:'class',title:row.course_name||row.title})):[]:Array.isArray(facts.items)?facts.items:[]).slice(0,30);
  const gaps=(facts.kind==='availability'&&Array.isArray(facts.free_intervals)?facts.free_intervals:[]).slice(0,16);
  const reason=Object.hasOwn(journeyReasons,facts.reason)?journeyReasons[facts.reason]:'';
  const heading=inline?'h3':'h2';
  const shell=`<section class="${inline?'':'surface '}home-journey"><header><${heading}>${copy(journeyTitles[facts.kind])}</${heading}><span class="home-journey-range">${journeyRange(facts.start_date,facts.end_date)}</span></header>`;
  if(facts.state==='needs_clarification')return shell+`<p class="home-journey-note">${copy(reason||'home.journey.date_ambiguous')}</p></section>`;
  return `${shell}${facts.kind==='availability'?`<p class="home-journey-note">${copy('home.journey.availability_note')}</p><ul class="home-journey-gaps">${gaps.map(gap=>`<li>${journeyTime(gap)}</li>`).join('')||`<li>${copy('home.journey.no_gaps')}</li>`}</ul>`:''}${rows.length?`<ul class="home-journey-rows">${rows.map(row=>{
    const kind=Object.hasOwn(journeyKinds,row.kind)?row.kind:'', action=Object.hasOwn(journeyActions,row.action)?journeyActions[row.action]:null;
    const status=Object.hasOwn(journeyStatuses,row.status)?journeyStatuses[row.status]:'';
    const title=entityCopy(row.display_id||row.id,'title',row.title||row.course_name,{en:row.title_en});
    const subtitle=[journeyTime(row),row.course_name&&row.course_name!==row.title?entity(row.course_name):'',row.location?raw(row.location):''].filter(Boolean).join(' · ');
    const details=[kind?copy(journeyKinds[kind]):'',status?copy(status):''].filter(Boolean).join(' · ');
    const enabled=action&&action[0]===kind&&typeof row.id==='string'&&row.id.length>0&&row.id.length<=180;
    return `<li><div class="home-journey-item"><strong>${title}</strong>${subtitle?`<small>${subtitle}</small>`:''}${details?`<small>${details}</small>`:''}</div>${enabled?`<button type="button" class="text-link" data-action="unify-record" data-kind="${kind}" data-id="${esc(row.id)}">${copy(action[1])} ${icon('chevron')}</button>`:''}</li>`;
  }).join('')}</ul>`:facts.kind==='availability'?'':`<p class="home-journey-note">${copy(schedule?'home.journey.no_classes':'home.journey.empty')}</p>`}</section>`;
}
export function homeConversationHTML(turns,busy=false,origin='',pendingText=''){
  if(!turns.length&&!busy)return '';
  const latest=homeReply(turns.at(-1)?.reply);
  const visible=busy&&pendingText?[...turns,{role:'user',text:pendingText}].slice(-6):turns;
  const history=visible.map(turn=>{
    const reply=homeReply(turn.reply);
    const sources=reply?.sources||[];
    return `<li class="home-conversation-turn home-conversation-${turn.role==='user'?'user':'assistant'}"><strong>${copy(turn.role==='user'?'home.chat.you':'app.assistant')}</strong><div class="home-conversation-message">${turn.role==='assistant'&&reply?.code&&hasCopy(reply.code)?copy(reply.code,reply.params):raw(turn.text)}</div>${sources.length?`<ul class="home-conversation-sources" ${copyAttrs('aria-label','home.chat.sources')}>${sources.map(({url,title})=>`<li><a class="text-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${raw(title)}</a></li>`).join('')}</ul>`:''}</li>`;
  }).join('');
  return `<section class="surface home-conversation" ${copyAttrs('aria-label','home.chat.label')}><header><h2>${copy('home.chat.label')}</h2><button type="button" class="text-link" data-action="unify-clear-dialogue">${copy('home.chat.clear')}</button></header><div role="log" aria-live="polite" aria-relevant="additions text" aria-atomic="false"><ol>${history}</ol>${busy?`<p class="home-journey-note" role="status">${copy('home.status.loading')}</p>`:''}</div>${latest?.suggestions?.length?`<div class="home-conversation-suggestions">${latest.suggestions.map(({label},i)=>`<button type="button" class="suggestion" data-action="unify-follow-up" data-index="${i}" ${busy?'disabled':''}>${raw(label)}</button>`).join('')}</div>`:''}${!busy&&latest?understandingModeHTML(origin):''}</section>`;
}

// The entry owns presentation only. Each existing controller remains the sole
// owner of drafts, confirmed snapshots, permissions and business writes.
export function createUnifiedUI({root=globalThis.document,request=pilotRequest,onUnauthorized,openModule,openRecord,notify,controllers={},transitionGuidance=async(_node,apply)=>apply()}) {
  let identity=null,epoch=0,version=0,summary=null,loading=false,readError='',query='',result=null,queryBusy=false,readVersion=0;
  let card=null,cardVersion=0,recordFilter='all',cardText='',mounted=false,cardClosed=false,guidanceRound=0,guidanceBusy=false,guidanceVersion=0;
  let planRecords=null;
  let dialogueHistory=[];
  let turns=[],scheduleDate='',scheduleAge=0,conversationOrigin='',conversationFacts=null;
  function updateConversation(){
    const transcript=root.getElementById('home-conversation');
    if(transcript)transcript.innerHTML=homeConversationHTML(turns,queryBusy,conversationOrigin,query);
    const facts=root.getElementById('home-conversation-facts');
    if(facts)facts.innerHTML=homeJourneyHTML(conversationFacts);
  }
  function clearConversation(){
    cancelEntryRead();turns=[];scheduleDate='';scheduleAge=0;conversationOrigin='';conversationFacts=null;result=null;dialogueHistory=[];
    if(!card)displayResult('');
    updateConversation();
    root.getElementById('intent-input')?.focus({preventScroll:true});
  }
  const semanticDisabled=new Map();
  function lockConfirmation(lock){
    if(!lock){for(const [node,disabled] of semanticDisabled)if(node.isConnected)node.disabled=disabled;semanticDisabled.clear();return;}
    root.querySelectorAll?.('#home-card button[type="submit"], #home-card [data-action="booking-confirm"], #home-card [data-action="booking-cancel-confirm"]').forEach(node=>{if(!semanticDisabled.has(node))semanticDisabled.set(node,node.disabled);node.disabled=true;});
  }
  root.addEventListener('submit',event=>{if(queryBusy&&event.target.closest?.('#home-card')){event.preventDefault();event.stopImmediatePropagation();notify(t('home.organising_changes_wait_for_the_new_information_before_confirming'),true);}},true);
  root.addEventListener('click',event=>{if(queryBusy&&event.target.closest?.('#home-card [data-action="booking-confirm"], #home-card [data-action="booking-cancel-confirm"]')){event.preventDefault();event.stopImmediatePropagation();}},true);
  const controller=kind=>controllers[kind==='assignment'?'learning':kind];
  const pending=()=>Object.values(controllers).some(c=>c?.hasPending?.()||(c?.isWriting?.()??c?.isBusy?.()));
  function cancelEntryRead(){
    if(!queryBusy)return;
    version++;cardVersion++;queryBusy=false;lockConfirmation(false);
    for(const c of Object.values(controllers))c?.cancelHomeParsing?.();
    const submit=root.querySelector('#intent-form button[type="submit"]');if(submit)submit.disabled=false;
    updateConversation();
  }
  function leaveHome(){cardVersion++;version++;guidanceVersion++;guidanceBusy=false;root.getElementById('home-guidance-refresh')?.removeAttribute('aria-busy');queryBusy=false;lockConfirmation(false);mounted=false;for(const c of Object.values(controllers))c?.leaveHome?.();}
  function setIdentity(next) {
    if(identity?.account_id===next?.account_id&&identity?.role===next?.role){identity=next;return;}
    leaveHome();identity=next;epoch++;version++;readVersion++;summary=null;readError='';loading=false;query='';result=null;queryBusy=false;card=null;cardText='';recordFilter='all';cardClosed=false;guidanceRound=0;planRecords=null;dialogueHistory=[];turns=[];scheduleDate='';scheduleAge=0;conversationOrigin='';conversationFacts=null;updateConversation();
  }
  function listHTML(filter='all'){
    const notice=readError?`<p class="info-note" role="status">${readError?copy(readError):''} <button class="text-link" data-action="unify-refresh">${copy('home.retry_loading')}</button></p>`:'';
    if(!summary)return notice+`<p role="status">${copy(loading?'home.loading_your_activities':'home.your_activities_have_not_loaded')}</p>`;
    const records=(card?.kind==='progress'&&planRecords||summary.records).filter(r=>filter==='all'||r.kind===filter);
    return notice+(records.length?activityRows(records):emptyState('inbox',summary.records.length?'home.no_activities_in_this_category':'home.no_activities','home.start_from_campus_services_or_repairs'));
  }
  function attentionHTML(){
    if(!summary)return `<p role="status">${copy(readError||'home.loading_learning_information')}</p>`;
    const rows=summary.assignments.filter(a=>a.status!=='submitted'&&!a.closed&&!a.not_open&&a.can_submit!==false).slice(0,2);
    const now=Date.parse(summary.now),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date(now));
    const quizzes=(summary.assessments||[]).filter(q=>q.attempt?.status==='active'||q.status==='published'&&!q.attempt&&Date.parse(q.close_at)>now&&(Date.parse(q.close_at)-now<=48*3600000||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date(q.open_at))===today)).sort((a,b)=>Date.parse(a.attempt?.effective_deadline||a.close_at)-Date.parse(b.attempt?.effective_deadline||b.close_at));
    const quizHTML=quizzes.slice(0,2).map(q=>`<button type="button" class="attention-row" data-action="unify-record" data-kind="assessment" data-id="${esc(q.id)}"><span class="date-tile amber">${icon('book')}</span><span class="row-copy"><span class="row-title">${entity(q.course_name)} · ${entity(q.title,q.id,'title')}</span><span class="row-subtitle" style="display:block">${copy('home.quiz.deadline',{date:{date:q.attempt?.effective_deadline||q.close_at},state:{copy:q.attempt?'assessment.in_progress':'home.not_started'}})}</span></span>${icon('chevron')}</button>`).join('');
    return quizHTML+(rows.length?rows.map(a=>`<a class="attention-row" href="#learning"><span class="date-tile amber">${icon('book')}</span><span class="row-copy"><span class="row-title">${entity(a.course_name)} · ${entity(a.title,a.display_id||a.id,'title')}</span><span class="row-subtitle" style="display:block">${copy('home.deadline',{date:{date:a.due_at},state:{copy:a.overdue?'learning.past_deadline':a.urgent?'home.due_soon':'home.not_submitted'}})}</span></span>${icon('chevron')}</a>`).join(''):quizzes.length?'':emptyState('check',summary.assignments.length?'home.recent_assignments_completed':'home.no_assignments_scheduled','home.view_timetable_and_courses_on_the_learning_page'));
  }
  function guidanceHTML(){return homeGuidance(summary,guidanceRound).map(g=>`<button type="button" class="suggestion" data-action="unify-guide" data-kind="${g.kind}" data-query="${esc(g.text)}">${icon(g.icon)}<span>${copy(g.label)}</span></button>`).join('');}
  function updateGuidance(){
    const host=root.getElementById('home-guidance-items');if(!host)return;
    const buttons=host.querySelectorAll?.('[data-action="unify-guide"]');
    if(!buttons?.length){host.innerHTML=guidanceHTML();return;}
    // Three fixed buttons retain keyboard focus and their hit areas during a swap.
    homeGuidance(summary,guidanceRound).forEach((g,i)=>{const b=buttons[i];b.dataset.kind=g.kind;b.dataset.query=g.text;b.innerHTML=`${icon(g.icon)}<span>${copy(g.label)}</span>`;});
  }
  async function refreshGuidance(){
    const host=root.getElementById('home-guidance-items'),button=root.getElementById('home-guidance-refresh');
    if(!host||guidanceBusy)return;
    const owner=epoch,ticket=++guidanceVersion;guidanceBusy=true;
    if(button)button.setAttribute('aria-busy','true');
    try{await transitionGuidance(host,()=>{if(owner===epoch&&ticket===guidanceVersion&&root.getElementById('home-guidance-items')===host){guidanceRound++;updateGuidance();}});}
    finally{if(owner===epoch&&ticket===guidanceVersion){guidanceBusy=false;button?.removeAttribute('aria-busy');}}
  }
  function homeHTML(){
    const date=summary?.now||new Date().toISOString();
    mounted=false;
return `<section class="home-intro"><div class="greeting">${icon('sun')}<span>${copy('home.greeting',{name:{entity:{id:'demo_account.'+identity?.username,field:'name',original:identity?.name||t('home.student')}}})}</span><span>·</span><span>${dateCopy(date,'longdate')}</span></div><h1>${copy('home.what_would_you_like_to_do_today')}</h1></section><section class="intent-area" ${copyAttrs('aria-label','home.entry.label')}><form class="command" id="intent-form"><div class="command-top">${aiIdentity(copy('app.assistant'))}</div><textarea id="intent-input" name="query" maxlength="500" rows="2" ${copyAttrs('aria-label','home.entry.input_label')} ${copyAttrs('placeholder','home.entry.placeholder')} required>${esc(query)}</textarea><div class="command-bottom"><div class="command-scope">${icon('shield')}<span>${copy('home.entry.scope')}</span><kbd class="kbd">Ctrl K</kbd></div><button class="btn primary" type="submit" ${queryBusy?'disabled':''}>${copy('home.entry.continue')} <span class="home-entry-arrow" aria-hidden="true">${icon('arrow')}</span></button></div></form><div class="suggestions home-guidance" id="home-guidance"><div id="home-guidance-items" class="home-guidance-items">${guidanceHTML()}</div><button type="button" class="icon-button home-guidance-refresh" id="home-guidance-refresh" data-action="unify-guidance-refresh" ${copyAttrs('aria-label','home.entry.refresh')} ${copyAttrs('title','home.entry.refresh')}>${icon('refresh-small')}</button></div><p class="intent-footnote">${copy('home.entry.note')}</p><div id="home-conversation">${homeConversationHTML(turns,queryBusy,conversationOrigin)}</div><div id="home-conversation-facts">${homeJourneyHTML(conversationFacts)}</div><div id="intent-result" class="result">${resultHTML()}</div></section><div class="home-bottom"><section><div class="section-head"><h2>${copy('home.needs_attention')}</h2><a class="text-link" href="#learning">${copy('home.all_tasks')} ${icon('chevron')}</a></div><div class="surface attention-list" id="unify-attention">${attentionHTML()}</div></section><section><div class="section-head"><h2>${copy('home.in_progress')}</h2><a class="text-link" href="#progress">${copy('home.my_activities')} ${icon('chevron')}</a></div><div class="surface activity-list" id="unify-activity">${activeHTML()}</div></section></div>`;
  }
  function activeHTML(){
    if(!summary)return `<p role="status">${copy(readError||'home.loading_your_activities')}</p>`;
    const active=summary.records.filter(r=>!['done','approved','cancelled'].includes(r.status));
    return (readError?`<p class="info-note" role="status">${readError?copy(readError):''} <button class="text-link" data-action="unify-refresh">${copy('home.retry')}</button></p>`:'')+(active.length?activityRows(active.slice(0,2)):emptyState('inbox','home.no_activities_in_progress',''));
  }
  function resultHTML(){
    if(cardClosed)return controller(card?.kind)?.hasPending?.()?`<p class="info-note" role="status">${copy('home.snapshot.retained')}<button type="button" class="text-link" data-action="unify-recover">${copy('home.snapshot.resume')}</button></p>`:'';
    if(card)return cardHTML();
    if(!result)return '';
    if(conversationFacts||result.assistant_reply?.text&&!result.intents?.length)return '';
    if(result.loading)return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading('home.status.loading')}<p class="home-card-status" id="home-card-status" role="status"></p><div id="home-card-body" aria-busy="true"></div><div id="home-card-detail"></div></section>`;
    const choices=(title,body,kinds)=>`<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading(title)}<p class="home-card-status" id="home-card-status" role="status">${hasCopy(body)?copy(body):body}</p><div id="home-card-body"><div class="result-options">${kinds.map(openLink).join('')}</div></div><div id="home-card-detail"></div></section>`;
    if(result.error)return choices('home.could_not_organise_this_request',copy(result.error==='error.ai.budget_exhausted'?result.error:'home.ai.failed_note')+recoveryHTML(),Object.keys(labels));
    if(result.plans?.length>1)return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading('home.which_activity_comes_first')}<p class="home-card-status" role="status">${copy('home.result.choose')}</p><div id="home-card-body"><div class="result-options">${result.plans.map((p,index)=>`<button class="btn secondary" data-action="unify-plan" data-index="${index}">${copy(labels[p.intent]||'home.campus_activity')} · ${esc(p.fields?.assignment_name||p.fields?.service||p.fields?.date||p.fields?.description||p.action)}</button>`).join('')}</div></div><div id="home-card-detail"></div></section>`;
    if(!result.intents.length&&result.assistant_reply)return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading('app.assistant')}<div class="home-card-advice">${assistantReplyHTML(result.assistant_reply)}${understandingModeHTML(result.origin)}</div></section>`; if(!result.intents.length)return choices('home.choose_a_supported_campus_activity','home.supported_learning_space_bookings_dormitory_repairs_three_document_types_and_your_activity_progress',Object.keys(labels));
    if(result.intents.length>1)return choices('home.which_activity_comes_first','home.original_text_remains_handle_one_activity_at_a_time',result.intents);
    const kind=result.intents[0];
    if(kind==='learning')return `<section class="surface query-result">${cardHeading('home.your_learning_schedule')}${readError?`<p role="status">${readError?copy(readError):''}</p>`:''}${summary?`<p>${copy('home.summary.learning',{classes:summary.today_sessions.length,assignments:summary.assignments.filter(a=>a.status!=='submitted').length})}</p>${summary.next_session?`<p>${copy('home.next_class',{course:summary.next_session.course_name,date:{date:summary.next_session.start_at}})}</p>`:''}${attentionHTML()}`:`<p>${copy('home.loading_learning_information')}</p>`}${openLink(kind)}</section>`;
    if(kind==='progress')return `<section class="surface query-result">${cardHeading('home.my_activity_progress_2')}${listHTML()}${openLink(kind)}</section>`;
    const booking=result.booking;
    return `<section class="surface query-result">${cardHeading(labels[kind])}<p>${copy(kind==='booking'?'home.booking.choose':kind==='repair'?'home.use_the_original_text_as_the_fault_description_then_review_and_confirm_submission':'home.use_the_original_text_for_document_matching_the_regular_selection_page_remains_available')}</p>${openLink(kind)}</section>`;
  }
  function updateSummary(){
    const guides=root.getElementById('home-guidance');
    if(guides&&!guidanceBusy&&!guides.contains(root.activeElement))updateGuidance();
    const activity=root.getElementById('unify-activity'),attention=root.getElementById('unify-attention'),progress=root.getElementById('unify-progress');
    // Do not replace focused controls during background refresh; next navigation
    // still reads the current state. Error/status has a separate live region.
    for(const [node,html] of [[activity,activeHTML()],[attention,attentionHTML()],[progress,listHTML()]]) {
      if(node&&!node.contains(root.activeElement))node.innerHTML=html;
    }
    const records=root.getElementById('home-progress-records');if(records&&!records.contains(root.activeElement))records.innerHTML=listHTML(recordFilter);
  }
  function filtersHTML(){return `<div class="tabs" ${copyAttrs('aria-label','home.filter.label')}>${[['all','home.all'],['booking','home.bookings'],['repair','home.repairs'],['material','home.document']].map(([id,label])=>`<button class="tab ${recordFilter===id?'active':''}" data-action="unify-filter" data-value="${id}" aria-pressed="${recordFilter===id}">${copy(label)}</button>`).join('')}</div>`;}
  function relatedScheduleHTML(plan){
    const planning=plan?.planning,anchor=planning?.schedule_anchor;
    const note=validTimestamp(anchor?.end_at)?`<p class="home-journey-note">${copy('home.journey.after_class',{course:{entity:{original:anchor.course_name||'',field:'name'}},time:{date:anchor.end_at,kind:'time'}})}</p>`:'';
    const reason=Object.hasOwn(journeyReasons,planning?.reason)?`<p class="home-journey-note">${copy(journeyReasons[planning.reason])}</p>`:'';
    return homeJourneyHTML(planning?.related_schedule,{inline:true})+note+reason;
  }
  function cardHTML(){
    const c=controller(card?.kind);
    return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading(cardLabels[card.kind],`<a class="text-link" href="#${routes[card.kind]}">${copy(card.kind==='progress'?'home.card.full_activities':'home.card.full_page')} ${icon('chevron')}</a>`,card.kind)}<p class="home-card-status" id="home-card-status" role="status">${card.status?copy(card.status):''}</p><div id="home-card-advice" class="home-card-advice" role="status">${assistantReplyHTML(card.assistantReply)}${understandingModeHTML(card.origin)}${card.recoverable?recoveryHTML():''}</div><div id="home-card-related">${relatedScheduleHTML(card.plan)}</div><div id="home-card-body"${card.detailOnly?' hidden':''}>${card.kind==='booking'&&c?.homeHTML?'':resourceCandidatesHTML(card.plan)}${card.kind==='progress'&&!c?.homeHTML?filtersHTML()+`<div id="home-progress-records">${listHTML(recordFilter)}</div>`:c?.homeHTML?.()||`<p>${copy('common.status.loading')}</p>`}</div><div id="home-card-detail"></div></section>`;
  }
  function updateRelatedSchedule(){const host=root.getElementById('home-card-related');if(host)host.innerHTML=relatedScheduleHTML(card?.plan);}
  function closeCard(){
    // Presentation cancellation must never reset drafts or immutable write keys.
    leaveHome();cardClosed=true;result=null;
    const output=root.getElementById('intent-result');if(output)output.innerHTML=resultHTML();
    const button=root.querySelector('#intent-form button[type="submit"]');if(button)button.disabled=false;
    root.getElementById('intent-input')?.focus({preventScroll:true});
  }
  function cardStatus(text){const message=typeof text==='object'&&text?.id?text:text&&hasCopy(text)?{id:text}:text?{id:'home.status.review'}:null;if(card)card.status=message;const node=root.getElementById('home-card-status');if(node)node.innerHTML=message?copy(message):'';}
  function updateAdvice(data){
    if(!card)return;
    card.origin=data.origin;card.assistantReply=data.assistant_reply;card.recoverable=data.origin==='failure';
    const node=root.getElementById('home-card-advice');
    if(node)node.innerHTML=assistantReplyHTML(card.assistantReply)+understandingModeHTML(card.origin)+(card.recoverable?recoveryHTML():'');
  }
  function displayResult(html){
    const output=root.getElementById('intent-result');if(!output)return;
    const shell=root.getElementById('home-card');
    if(shell&&root.createElement){const next=root.createElement('div');next.innerHTML=html;const replacement=next.querySelector('#home-card');if(replacement){shell.replaceChildren(...replacement.childNodes);return;}}
    output.innerHTML=html;
  }
  async function openCard(kind,data={},fromRecognition=false){
    if(identity?.role!=='student'||!cardLabels[kind])return;
    if(!fromRecognition)cancelEntryRead();
    const sameOwner=card&&(card.kind===kind||['learning','assignment'].includes(card.kind)&&['learning','assignment'].includes(kind));
    if(pending()&&!sameOwner){notify(t('home.verify_the_current_submission_result_or_retry_the_original_submission_first'),true);return;}
    if(pending()&&card)kind=card.kind;
    const c=controller(kind);
    if(kind!=='progress'&&!c?.openHome){await openModule?.(kind,data);return;}
    const ticket=++cardVersion,owner=epoch;cardClosed=false;
    for(const other of Object.values(controllers))other?.leaveHome?.();
    cardText=data.text??query;card={kind,plan:data.plan||null,detailOnly:!!data.id&&data.mode==='detail'&&['repair','material'].includes(kind),status:kind==='progress'?'home.loading_your_records':'home.loading_and_organising_details',origin:fromRecognition?data.origin:null,assistantReply:fromRecognition?data.assistant_reply:null,recoverable:false};
    recordFilter=/预约/.test(cardText)?'booking':/报修|维修/.test(cardText)?'repair':/材料|证明|成绩单/.test(cardText)?'material':'all';
    const output=root.getElementById('intent-result');if(!output)return;
    displayResult(cardHTML());mounted=true;
    if(kind==='progress'){if(c?.openHome)await c.openHome({...data,text:cardText});if(ticket!==cardVersion||owner!==epoch||!mounted||cardClosed)return false;await start();if(ticket===cardVersion&&owner===epoch&&mounted&&!cardClosed){cardStatus('');return true;}return false;}
    await c.openHome({...data,text:cardText,mode:kind==='assignment'?'assignment':data.mode||''});
    if(ticket===cardVersion&&owner===epoch&&mounted&&!cardClosed){cardStatus('');return true;}return false;
  }
  async function recordInCard(kind,id){
    if(!root.getElementById('intent-result'))return openRecord?.(kind,id);
    if(pending()&&card?.kind!==kind){notify(t('home.verify_the_current_submission_result_first'),true);return;}
    await openCard(kind,{id,mode:'detail',text:''});
  }
  async function start(){
    if(identity?.role!=='student')return;
    if(card&&!cardClosed&&!mounted&&root.getElementById('intent-result'))await openCard(card.kind,{text:'',mode:card.kind==='assignment'?'assignment':''});
    const ticket=++readVersion,owner=epoch;loading=true;updateSummary();
    try {const data=await request('/api/unify/summary');if(owner!==epoch||ticket!==readVersion)return;summary=data;readError='';if(controllers.progress&&!controllers.progress.homeActive?.())controllers.progress.start();}
    catch(e){if(owner!==epoch||ticket!==readVersion)return;if(e.status===401){onUnauthorized();return;}readError=summary?'home.update_failed_previous_information_is_shown_and_may_be_outdated':'home.loading_is_unavailable_restore_the_connection_and_try_again';}
    finally{if(owner===epoch&&ticket===readVersion){loading=false;const c=controller(card?.kind);if(!queryBusy&&!c?.hasPending?.()&&c?.hasDraft&&!c.hasDraft()&&!card?.recoverable){cardStatus('');updateAdvice({origin:card?.origin,assistant_reply:null});}if(cardClosed){const output=root.getElementById('intent-result');if(output&&!output.contains?.(root.activeElement))output.innerHTML=resultHTML();}updateSummary();}}
  }
  async function runQuery(text,mode='auto'){
    if(identity?.role!=='student'||queryBusy)return;
    text=String(text).trim();if(!text){notify(t('home.describe_your_need_first'),true);return;}
    if(pending()){notify(t('home.verify_the_current_submission_result_or_retry_the_original_submission_first'),true);return;}
    const previous=card,current=controller(previous?.kind),previousStatus=previous?.status;
    const domainVersions=Object.fromEntries(Object.entries(controllers).map(([kind,c])=>[kind,c?.editVersion?.()]));
    const context=boundedHomeContext(current?.hasDraft?.()?current.semanticContext?.():null,dialogueHistory),editVersion=current?.editVersion?.();
    const keep=!!context&&!cardClosed&&mounted;
    if(!keep){for(const c of Object.values(controllers))c?.leaveHome?.();card=null;mounted=false;cardClosed=false;cardVersion++;}
    query=text;const ticket=++version,owner=epoch;queryBusy=true;lockConfirmation(true);result={loading:true};conversationFacts=null;updateConversation();
    const output=root.getElementById('intent-result'),button=root.querySelector('#intent-form button[type="submit"]');
    if(keep)cardStatus('home.organising_additional_details_existing_content_remains');else if(output)output.innerHTML=resultHTML();if(button)button.disabled=true;
    try {const dialogue=homeDialogueRequest(turns);
      const data=await request('/api/unify/matches',{body:{text,request_version:ticket,language:getLanguage(),...(dialogue.length?{dialogue}:{}),...(scheduleDate?{schedule_date:scheduleDate}:{}),...(mode==='rules'?{mode:'rules'}:{}),...(context?{context}:{})}});if(owner!==epoch||ticket!==version||data.request_version!==ticket)return;result=data;
      const reply=homeReply(data.assistant_reply);
      const intents=Array.isArray(data.intents)?data.intents:[];
      const rememberResponse=()=>{
        if(owner!==epoch||ticket!==version)return;
        if(dateOnly(data.schedule_date)){scheduleDate=data.schedule_date;scheduleAge=0;}
        else if(++scheduleAge>=3)scheduleDate='';
        conversationOrigin=data.origin;
        recordHomeDialogue(turns,text,reply,reply?.code&&hasCopy(reply.code)?t(reply.code,reply.params):'');
      };
      if(data.query_result&&Object.hasOwn(journeyTitles,data.query_result.kind))conversationFacts=data.query_result;
      if(data.discard_draft&&context&&!current?.hasPendingWrite?.())current?.resetForNew?.();
      if(conversationFacts||reply&&!intents.length){
        if(keep)cardStatus(previousStatus);else displayResult('');
        rememberResponse();
        return;
      }
      const plan=data.plans?.length===1?data.plans[0]:null;
      if(context&&plan?.action==='correct'&&plan.intent===context.intent&&current?.applyPlan&&!(plan.intent==='learning'&&plan.fields?.assignment_id&&plan.fields.assignment_id!==context.fields?.assignment_id)){
        if(keep){const applied=await current.applyPlan(plan,editVersion);if(applied===false||owner!==epoch||ticket!==version||card!==previous||cardClosed||!mounted)return;card.plan=plan;updateRelatedSchedule();rememberHomeChange(dialogueHistory,plan);updateAdvice(data);cardStatus('home.the_named_fields_were_updated_please_review');}
        else await openCard(previous.kind,{text:'',plan,editVersion},true);
      }else if(context&&plan&&plan.intent!=='learning'&&plan.intent===context.intent&&current?.applyPlan&&!['invalid_input','out_of_scope'].includes(plan.status)){
        if(keep){const applied=await current.applyPlan(plan,editVersion);if(applied===false||owner!==epoch||ticket!==version||card!==previous||cardClosed||!mounted)return;card.plan=plan;updateRelatedSchedule();rememberHomeChange(dialogueHistory,plan);updateAdvice(data);cardStatus('home.request_updated_unmentioned_fields_remain_please_review');}
        else await openCard(previous.kind,{text:'',plan,editVersion},true);
      }else if((!data.plans||data.plans.length===1)&&data.intents.length===1&&(controller(data.intents[0])?.openHome||data.intents[0]==='progress'&&Object.keys(controllers).length))await acceptPlan(plan,data,text,domainVersions[plan?.intent||data.intents[0]]);
      else{displayResult(resultHTML());if(data.intents.some(k=>['learning','progress'].includes(k)))await start();}
      rememberResponse();}
    catch(e){if(owner!==epoch||ticket!==version)return;if(e.status===401){onUnauthorized();return;}result={error:e.code==='ai.budget_exhausted'?'error.ai.budget_exhausted':'home.the_parsing_service_is_unavailable_try_again_or_choose_an_activity_directly'};if(keep){card.recoverable=true;updateAdvice({origin:'failure',assistant_reply:{code:result.error==='error.ai.budget_exhausted'?result.error:'home.ai.failed_note'}});cardStatus('home.parsing_failed_current_details_and_original_text_remain_try_again');}else displayResult(resultHTML());}
    finally{if(owner===epoch&&ticket===version){queryBusy=false;lockConfirmation(false);if(button?.isConnected)button.disabled=false;updateConversation();}}
  }
  async function acceptPlan(plan,data,text,editVersion){
    const owner=epoch,entryVersion=version;
    const kind=plan?.intent||data.intents[0];
    if(plan&&['out_of_scope','invalid_input'].includes(plan.status)){card=null;displayResult(`<section class="surface home-card" id="home-card">${cardHeading('home.review_this_request')}<p role="status">${planNotes(plan)||copy('home.this_request_exceeds_the_current_service_scope_revise_the_original_text')}</p><div id="home-card-body"></div><div id="home-card-detail"></div></section>`);return;}
    if(kind==='progress'){
      planRecords=plan?.query_result?.records||null;
      if(plan?.fields?.record_id&&plan.fields.record_kind){
        await openCard(plan.fields.record_kind,{id:plan.fields.record_id,mode:'detail',text:'',plan},true);return;
      }
    }else planRecords=null;
    const opened=await openCard(kind==='learning'&&(plan?.action==='submit'||!plan&&isAssignmentRequest(text))?'assignment':kind,{text,plan,booking:data.booking,editVersion,origin:data.origin,assistant_reply:data.assistant_reply},true);if(!opened||owner!==epoch||entryVersion!==version)return;rememberHomeChange(dialogueHistory,plan);
    if(card&&plan){const state=controller(card.kind)?.homeStatus?.();cardStatus((typeof state==='string'?state:state?.message)||((plan.missing_fields?.length||plan.uncertain_fields?.length)?'home.add_the_required_details_then_review_and_confirm':plan.action==='query'?'home.query_results':kind==='booking'?'':'home.details_organised_review_and_confirm'));}
  }
  function progressHTML(){if(controllers.progress?.pageHTML)return controllers.progress.pageHTML();return `<div class="unify-progress-shell"><div class="page-heading"><div><h1>${copy('home.see_how_every_activity_is_progressing')}</h1><p>${copy('home.progress.description')}</p></div>${refreshButton(t('home.refresh_activities'),'unify-refresh',copyAttrs('aria-label','home.refresh_activities')+' '+copyAttrs('title','home.refresh_activities'))}</div><div class="surface records" id="unify-progress">${listHTML()}</div></div>`;}
  root.addEventListener('input',event=>{if(event.target.id==='intent-input'){query=event.target.value;const wasBusy=queryBusy;version++;queryBusy=false;lockConfirmation(false);const button=root.querySelector('#intent-form button[type="submit"]');if(button)button.disabled=false;if(card){controller(card.kind)?.cancelHomeParsing?.();cardStatus('');}else{result=null;const node=root.getElementById('intent-result');if(node)node.innerHTML='';}if(wasBusy)updateConversation();}});
  root.addEventListener('click',async event=>{
    const node=event.target.closest('[data-action^="unify-"]');if(!node)return;
    if(node.dataset.action==='unify-use-rules')await runQuery(query,'rules'); else if(node.dataset.action==='unify-retry-understanding')await runQuery(query); else if(node.dataset.action==='unify-refresh')await start();
    else if(node.dataset.action==='unify-guidance-refresh')await refreshGuidance();
    else if(node.dataset.action==='unify-clear-dialogue')clearConversation();
    else if(node.dataset.action==='unify-follow-up'){const follow=turns.at(-1)?.reply?.suggestions?.[Number(node.dataset.index)];if(follow){const input=root.getElementById('intent-input');if(input){input.value=follow.text;input.focus({preventScroll:true});}await runQuery(follow.text);}}
    else if(node.dataset.action==='unify-close')closeCard();
    else if(node.dataset.action==='unify-recover'&&cardClosed&&controller(card?.kind)?.hasPending?.())await openCard(card.kind,{text:''});
    else if(node.dataset.action==='unify-plan'){const plan=result?.plans?.[Number(node.dataset.index)];if(plan&&!pending())await acceptPlan(plan,{...result,intents:[plan.intent]},query);}
    else if(node.dataset.action==='unify-guide'){cancelEntryRead();if(node.dataset.query)await runQuery(node.dataset.query);else await openCard(node.dataset.kind,{text:''});}
    else if(node.dataset.action==='unify-open'){cancelEntryRead();const plan=result?.plans?.find(p=>p.intent===node.dataset.kind);await acceptPlan(plan,{...result,intents:[node.dataset.kind]},query);}
    else if(node.dataset.action==='unify-record'){cancelEntryRead();await recordInCard(node.dataset.kind,node.dataset.id);}
    else if(node.dataset.action==='unify-filter'){recordFilter=node.dataset.value;const host=root.getElementById('home-card-body');const tabs=host?.querySelector('.tabs');if(tabs)tabs.outerHTML=filtersHTML();updateSummary();root.querySelector(`[data-action="unify-filter"][data-value="${recordFilter}"]`)?.focus({preventScroll:true});}
  });
  root.defaultView?.addEventListener('focus',()=>{if(root.getElementById('unify-activity')||root.getElementById('unify-progress'))start();});
  function updateBookingPlanning(planning){
    if(card?.kind!=='booking'||!mounted||cardClosed)return;
    const code=planning.state==='proposed'?'app.home.recommendation':planning.state==='no_availability'?'app.home.no_availability':planning.state==='conflict'?'app.home.booking_conflict':planning.state==='failure'?'app.home.booking_read_failed':'app.home.needs_details';
    card.plan={...card.plan,planning};updateRelatedSchedule();updateAdvice({origin:card.origin,assistant_reply:{code,params:{}}});cardStatus('');
  }
  return {setIdentity,start,homeHTML,progressHTML,runQuery,openCard,leaveHome,updateBookingPlanning,cardActive:()=>!!card&&mounted&&!cardClosed,detailOwner:()=>mounted&&!cardClosed?(card?.kind==='assignment'?'learning':card?.kind):null,isBusy:()=>queryBusy};
}
