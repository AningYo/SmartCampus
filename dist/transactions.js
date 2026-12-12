import {t,copy,copyAttrs,copyBinding,dateCopy,formatDate,translateError,entityCopy,entityName} from './i18n.js';
import {copyId as studentCopyId} from './locales/student.js';
import {pilotRequest} from './repair-api.js';
import {escapeHTML as esc, icon, emptyState as baseEmptyState, refreshButton as baseRefreshButton} from './components.js';
import {weekdaySignature} from './weekday.js';
import {bookingResourceKind,bookingResourceLabel,bookingResourceLocation} from './booking.js';

const domains={booking:t("student.transactions.my_bookings"),repair:t("student.transactions.my_repairs"),material:t("student.transactions.my_documents"),learning:t("student.transactions.learning_history")};
const endpoints={booking:'/api/bookings',repair:'/api/repairs',material:'/api/administration/applications',assignment:'/api/learning/assignments',assessment:'/api/assessments'};
const filters={
  booking:[['all',t("student.administration.all")],['future',t("student.transactions.upcoming_bookings")],['history',t("student.transactions.history_and_cancellations")]],
  repair:[['all',t("student.administration.all")],['pending',t("student.repair_pilot.pending")],['working',t("student.repair_pilot.in_repair")],['done',t("student.repair_pilot.completed")]],
  material:[['all',t("student.administration.all")],['review',t("student.administration.awaiting_review")],['returned',t("student.transactions.needs_information")],['approved',t("student.administration.approved")]],
  learning:[['all',t("student.administration.all")],['assignment',t("student.transactions.assignment_submissions")],['assessment',t("student.transactions.assessment_records")],['unpublished',t("student.transactions.under_review")],['published',t("student.transactions.published_results")]]
};
const labels={confirmed:t("student.transactions.confirmed"),cancelled:t("student.transactions.cancelled"),pending:t("student.repair_pilot.pending"),working:t("student.repair_pilot.in_repair"),done:t("student.repair_pilot.completed"),review:t("student.administration.awaiting_review"),returned:t("student.administration.returned"),approved:t("student.administration.approved"),submitted:t("student.transactions.submitted"),active:t("student.transactions.in_progress"),expired:t("student.transactions.expired_not_submitted"),grading:t("student.transactions.awaiting_review"),reviewed:t("student.transactions.awaiting_release"),published:t("student.transactions.result_published")};
const dateFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'});
const timeFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const validDate=value=>value&&Number.isFinite(Date.parse(value));
const day=value=>validDate(value)?formatDate(value,"shortdate"):t("student.transactions.check_the_date");
const clock=value=>validDate(value)?formatDate(value,"time"):'--:--';
const moment=value=>validDate(value)?`${day(value)} ${clock(value)}`:t("student.transactions.check_the_time");
const badge=(value,text=labels[value]||t("student.transactions.check_status"))=>`<span class="badge ${['returned','pending','expired'].includes(value)?'amber':['review','working','grading'].includes(value)?'blue':['done','approved','published','submitted'].includes(value)?'green':''}">${systemHTML(text)}</span>`;
const detailButton=(kind,id,label=t("student.transactions.view_details"))=>`<button type="button" class="text-link" data-action="transactions-record" data-kind="${kind}" data-id="${esc(id)}">${systemHTML(label)} ${icon('chevron')}</button>`;
const freshSource=()=>({rows:[],loaded:false,loading:false,error:'',version:0});

// This read model is shared by the full transaction page and the compact home
// card. All writes and detail reads stay with the original domain controller.
export function createTransactionsUI({root=globalThis.document,request=pilotRequest,onUnauthorized=()=>{},notify=()=>{},openRecord=()=>{},now=()=>Date.now(),view=root?.defaultView||globalThis.window}={}) {
  let actor=null,epoch=0,category='all',homeCategory='all',home=false,pageMounted=false,scroll=0;
  let homeIds=null;
  let sources=Object.fromEntries(Object.keys(endpoints).map(key=>[key,freshSource()]));
  let state=Object.fromEntries(Object.keys(domains).map(key=>[key,{search:'',filter:'all'}]));
  const ownerId=value=>value?.account_id||value?.id||null;
  const sourceKeys=kind=>kind==='learning'?['assignment','assessment']:[kind];
  const authorized=()=>actor?.role==='student';
  const hosts=()=>Array.from(root.querySelectorAll?.('.transactions-shell')||[]);
  const listeners=new Set();
  const changed=()=>listeners.forEach(fn=>fn());
  function setIdentity(next){
    if(ownerId(actor)===ownerId(next)&&actor?.role===next?.role){actor=next;return;}
    actor=next;epoch++;category='all';homeCategory='all';home=false;pageMounted=false;scroll=0;homeIds=null;
    sources=Object.fromEntries(Object.keys(endpoints).map(key=>[key,freshSource()]));
    state=Object.fromEntries(Object.keys(domains).map(key=>[key,{search:'',filter:'all'}]));
    // Clear an old mounted account immediately; the route owner may mount the
    // next page later, after a session read has finished.
    for(const host of hosts())host.innerHTML=authorized()?bodyHTML(host.classList.contains('transactions-home')):`<p>${copy("student.transactions.use_a_student_account_to_view_your_activities")}</p>`;
    update();changed();
  }
  const examAttempt=row=>row.attempt||null;
  const examStatus=row=>examAttempt(row)?.review_status==='published'?'published':examAttempt(row)?.status||'active';
  function allRows(kind){
    if(kind==='learning')return [...sources.assignment.rows.map(row=>({...row,kind:'assignment'})),...sources.assessment.rows.map(row=>({...row,kind:'assessment'}))];
    return sources[kind].rows.map(row=>({...row,kind}));
  }
  function visibleRows(kind,compact=false){
    const {search,filter}=state[kind],query=search.trim().toLocaleLowerCase();
    return allRows(kind).filter(row=>{
      if(compact&&homeIds&&!homeIds.has(`${row.kind}:${row.id}`))return false;
      let words=[];
      if(kind==='booking'){
        const future=row.status==='confirmed'&&Date.parse(row.start_at)>now();
        if(filter==='future'&&!future||filter==='history'&&future)return false;
        words=[row.resource_name,row.resource_name_en,row.resource_code,row.resource_location,day(row.start_at),clock(row.start_at),row.status,labels[row.status],studentCopyId(labels[row.status])?t(studentCopyId(labels[row.status])):''];
      }else if(kind==='repair'){
        if(filter!=='all'&&filter!==row.status)return false;
        words=[row.device,row.location,row.description,labels[row.status],studentCopyId(labels[row.status])?t(studentCopyId(labels[row.status])):''];
      }else if(kind==='material'){
        if(filter!=='all'&&filter!==row.status)return false;
        words=[row.material,row.language,row.purpose,labels[row.status],...((row.history||[]).map(h=>h.note))];
      }else{
        const status=row.kind==='assignment'?'submitted':examStatus(row);
        if(['assignment','assessment'].includes(filter)&&filter!==row.kind||filter==='published'&&status!=='published'||filter==='unpublished'&&(row.kind!=='assessment'||status!=='submitted'))return false;
        words=[row.title,row.course_name,row.kind==='assignment'?t("student.transactions.assignments"):t("student.transactions.quizzes"),labels[status]];
      }
      return !query||words.some(value=>String(value||'').toLocaleLowerCase().includes(query));
    });
  }
  function bookingRows(rows){return rows.map(row=>`<article class="transaction-booking"><div class="transaction-booking-date">${weekdaySignature(row.start_at)}<strong>${esc(clock(row.start_at))}</strong><small>${copy("student.transactions.to")} ${esc(clock(row.end_at))}</small></div><div class="transaction-booking-place"><h3><span class="transaction-booking-icon" data-resource-kind="${esc(bookingResourceKind(row))}" aria-hidden="true">${icon(bookingResourceKind(row)||'info')}</span>${bookingResourceLabel(row)}</h3>${bookingResourceLocation(row)}${badge(row.status)}</div><div class="transaction-booking-actions">${detailButton('booking',row.id,row.status==='confirmed'&&Date.parse(row.start_at)>now()?t("student.transactions.view_or_cancel"):t("student.transactions.view_booking"))}</div></article>`).join('');}
  function repairRows(rows){return rows.map(row=>{
    const latest=(row.history||[]).at(-1);
    return `<article class="transaction-repair"><div class="transaction-repair-heading"><div><p class="transaction-location">${icon('tool')} ${rawHTML(row.location)}</p><h3>${systemHTML(row.device)}</h3></div>${badge(row.status)}</div><p class="transaction-fault">${rawHTML(row.description)}</p><div class="transaction-repair-progress"><span>${dateCopy(latest?.occurred_at||row.updated_at)} · ${systemHTML(labels[row.status]||row.status)}</span>${latest?.note?`<p>${latest.from_status===null&&latest.to_status==='pending'&&latest.note==='学生确认后提交演示报修'?copy('student.repair_pilot.history.confirmed'):rawHTML(latest.note)}</p>`:''}</div><div class="transaction-repair-actions">${detailButton('repair',row.id,t("student.transactions.view_progress"))}</div></article>`;
  }).join('');}
  function materialRows(rows){return rows.map(row=>{
    const returned=row.status==='returned'?(row.history||[]).filter(event=>event.to_status==='returned').at(-1):null;
    return `<article class="transaction-material"><div class="transaction-material-heading"><div><h3>${systemHTML(row.material)}</h3><p>${systemHTML(row.language)} · ${rawHTML(row.purpose)}</p></div>${badge(row.status)}</div>${row.status==='returned'?`<div class="transaction-return-reason"><strong>${copy("student.transactions.needs_information_bd1147")}</strong><p>${esc(returned?.note||t("student.transactions.open_the_details_to_check_why_it_was_returned"))}</p></div>`:`<p class="transaction-material-time">${copy("student.transactions.last_review_update")} ${dateCopy(row.updated_at)}</p>`}<div class="transaction-material-actions">${detailButton('material',row.id,row.status==='returned'?t("student.transactions.view_and_supplement"):t("student.transactions.view_review_details"))}</div></article>`;
  }).join('');}
  function learningRows(rows){return rows.map(row=>{
    if(row.kind==='assignment')return `<article class="transaction-assignment"><div class="transaction-learning-type">${icon('file')} ${copy("student.transactions.assignment_submissions")}</div><div><h3>${entityCopy(row.display_id||row.id,"title",row.title)}</h3><p>${rawHTML(row.course_name)}</p><p class="transaction-learning-meta">${copy("student.transactions.submitted_at")} ${dateCopy(row.submission?.submitted_at)}</p></div><div class="transaction-learning-actions">${badge('submitted')}${detailButton('assignment',row.id,t("student.transactions.view_my_submission"))}</div></article>`;
    const attempt=examAttempt(row),status=examStatus(row),published=status==='published';
    const resultText=status==='active'?t("student.transactions.not_finally_submitted"):status==='expired'?t("student.transactions.last_saved_draft_retained"):t("student.transactions.final_grade_not_published");
    return `<article class="transaction-assessment"><div class="transaction-learning-type">${icon('book')} ${copy("student.transactions.classroom_quizzes")}</div><div class="transaction-assessment-copy"><h3>${entityCopy(row.display_id||row.id,"title",row.title)}</h3><p>${rawHTML(row.course_name)}</p><p class="transaction-learning-meta">${attempt?.submitted_at?copy("student.transactions.submitted_at")+" "+dateCopy(attempt.submitted_at):copy("student.transactions.effective_deadline")+" "+dateCopy(attempt?.effective_deadline)}</p></div><div class="transaction-assessment-result">${badge(status,status==='submitted'?t("student.transactions.submitted_awaiting_review"):labels[status]||t("student.transactions.awaiting_review"))}${published&&Number.isFinite(attempt?.result?.total_score)?`<strong>${esc(attempt.result.total_score)} / ${esc(attempt.result.max_score)} ${copy("student.transactions.points")}</strong>`:published?`<span>${copy("student.transactions.view_published_result")}</span>`:`<span>${systemHTML(resultText)}</span>`}${detailButton('assessment',row.id,status==='active'?t("student.transactions.continue_my_quiz"):t("student.transactions.view_quiz_history"))}</div></article>`;
  }).join('');}
  const rowRenderers={booking:bookingRows,repair:repairRows,material:materialRows,learning:learningRows};
  function notice(kind){
    const keys=sourceKeys(kind),errors=keys.filter(key=>sources[key].error),pending=keys.some(key=>sources[key].loading||!sources[key].loaded&&!sources[key].error);
    return errors.map(key=>`<p class="transaction-read-error" role="status">${esc(key==='assessment'?t("student.transactions.assessment_records"):key==='assignment'?t("student.transactions.assignment_submissions"):domains[kind])}${systemHTML(sources[key].loaded?t("student.transactions.updates_are_unavailable_previous_records_remain_visible_and_may_be_out_of_date"):t("student.transactions.reading_is_currently_unavailable"))} <button type="button" class="text-link" data-action="transactions-refresh" data-source="${key}">${copy("student.profile.retry_loading")}</button></p>`).join('')+(pending?`<p class="transaction-read-status" role="status">${systemHTML(keys.some(key=>sources[key].loaded)?t("student.transactions.checking_the_latest_records"):t("student.transactions.loading_domain"))}</p>`:'');
  }
  function listHTML(kind,compact=false){
    const rows=visibleRows(kind,compact),keys=sourceKeys(kind);
    if(rows.length)return rowRenderers[kind](compact?rows.slice(0,3):rows);
    if(keys.some(key=>sources[key].loading||!sources[key].loaded||sources[key].error))return '';
    const filtered=state[kind].search||state[kind].filter!=='all'||compact&&homeIds;
    const texts={booking:[t("student.transactions.no_bookings_yet"),t("student.transactions.choose_a_space_and_time_in_campus_services")],repair:[t("student.transactions.no_repair_requests_yet"),t("student.transactions.describe_your_dormitory_fault_on_the_homepage_then_confirm_and_submit")],material:[t("student.administration.no_document_applications_yet"),t("student.transactions.find_available_documents_in_campus_services")],learning:[t("student.transactions.no_learning_records_yet"),t("student.transactions.submitted_assignments_and_started_assessments_appear_here")]};
    return emptyState(kind==='learning'?'book':'inbox',filtered?t("student.transactions.no_matching_records"):texts[kind][0],filtered?t("student.transactions.adjust_the_search_or_filter_for_this_category"):texts[kind][1]);
  }
  function panelHTML(kind,compact=false){
    const chosen=(compact?homeCategory:category)==='all'||(compact?homeCategory:category)===kind;
    const controls=compact?'':`<div class="transaction-controls"><label class="transaction-search">${copy("student.transactions.search_"+kind)}<input class="input" type="search" maxlength="100" data-transactions-search="${kind}" value="${esc(state[kind].search)}" ${copyAttrs("placeholder",kind==='booking'?"student.transactions.venue_or_slot":kind==='repair'?"student.transactions.location_or_fault":kind==='material'?"student.transactions.document_or_purpose":"student.transactions.course_or_title")}></label><label>${copy("student.transactions.filter")}<select class="input" data-transactions-filter="${kind}">${filters[kind].map(([value,text])=>`<option value="${value}" ${value===state[kind].filter?'selected':''} ${copyBinding(studentCopyId(text))}>${esc(t(studentCopyId(text)))}</option>`).join('')}</select></label></div>`;
    return `<section class="transaction-section transaction-${kind}${compact?'':' surface'}" data-transaction-domain="${kind}" ${chosen?'':'hidden'} aria-labelledby="transactions-${compact?'home':'page'}-${kind}"><div class="transaction-section-head"><h2 id="transactions-${compact?'home':'page'}-${kind}">${systemHTML(domains[kind])}</h2>${compact?'':`${refreshButton(t("student.transactions.refresh_details"),'transactions-refresh',`data-domain="${kind}"`)}`}</div>${controls}<div data-transaction-notice="${kind}">${notice(kind)}</div><p class="transaction-deferred" data-transaction-deferred="${kind}" role="status" hidden>${copy("student.transactions.updates_are_available_and_will_appear_after_the_current_operation")}</p><div class="transaction-list" data-transaction-list="${kind}">${listHTML(kind,compact)}</div></section>`;
  }
  function overviewHTML(){
    const returned=sources.material.rows.filter(row=>row.status==='returned').length;
    const active=sources.booking.rows.filter(row=>row.status==='confirmed'&&Date.parse(row.start_at)>now()).length;
    const attempts=sources.assessment.rows.filter(row=>examStatus(row)==='active').length;
    const ready=sources.material.loaded&&sources.booking.loaded&&sources.assessment.loaded;
    const partialError=['material','booking','assessment'].some(key=>sources[key].error);
    return `<div class="transaction-attention" ${copyAttrs("aria-label","student.transactions.pending_activities")}><h2>${copy("student.transactions.pending_activities")}</h2>${partialError?`<p>${copy("student.transactions.some_records_could_not_be_verified_loaded_categories_remain_available")}</p>`:!ready?`<p>${copy("student.transactions.verifying_your_records_existing_records_remain_available")}</p>`:!returned&&!active&&!attempts?`<p>${copy("student.transactions.there_are_no_activities_for_you_to_handle")}</p>`:''}<div class="transaction-attention-items">${returned?`<button type="button" data-action="transactions-attention" data-domain="material">${icon('file')} <span>${copy("student.transactions.documents_need_information",{count:returned})}</span></button>`:''}${attempts?`<button type="button" data-action="transactions-attention" data-domain="learning">${icon('book')} <span>${copy("student.transactions.assessments_answering",{count:attempts})}</span></button>`:''}${active?`<button type="button" data-action="transactions-attention" data-domain="booking">${icon('users')} <span>${copy("student.transactions.bookings_upcoming",{count:active})}</span></button>`:''}</div></div>`;
  }
  function tabsHTML(compact=false){return `<nav class="transaction-categories" ${copyAttrs("aria-label","student.transactions.activity_categories")}>${[['all',t("student.administration.all")],...Object.entries(domains)].map(([key,title])=>`<button type="button" data-action="transactions-category" data-category="${key}" aria-pressed="${key===(compact?homeCategory:category)}">${systemHTML(title)}</button>`).join('')}</nav>`;}
  function bodyHTML(compact=false){return authorized()?`${compact?'':`<div data-transactions-overview>${overviewHTML()}</div>`}${tabsHTML(compact)}${Object.keys(domains).map(kind=>panelHTML(kind,compact)).join('')}`:`<p>${copy("student.transactions.use_a_student_account_to_view_your_activities")}</p>`;}
  function pageHTML(){return `<div class="transactions-shell transactions-page"><div class="page-heading"><div><h1>${copy("student.transactions.see_how_every_activity_is_progressing")}</h1><p>${copy("student.transactions.track_bookings_repairs_documents_and_learning_records_by_their_own_progress")}</p></div></div>${bodyHTML()}</div>`;}
  function homeHTML(){return `<div class="transactions-shell transactions-home">${bodyHTML(true)}</div>`;}
  function update(){
    for(const host of hosts()){
      const compact=host.classList.contains('transactions-home');
      if(compact&&!home||!compact&&!pageMounted)continue;
      const focus=root.activeElement;
      const overview=host.querySelector('[data-transactions-overview]');if(overview&&!overview.contains(focus))overview.innerHTML=overviewHTML();
      host.querySelectorAll('[data-action="transactions-category"]').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.category===(compact?homeCategory:category))));
      for(const kind of Object.keys(domains)){
        const section=host.querySelector(`[data-transaction-domain="${kind}"]`);if(!section)continue;
        section.hidden=(compact?homeCategory:category)!=='all'&&(compact?homeCategory:category)!==kind;
        const filter=section.querySelector('[data-transactions-filter]');if(filter&&filter!==focus)filter.value=state[kind].filter;
        const noticeNode=section.querySelector('[data-transaction-notice]');if(noticeNode&&!noticeNode.contains(focus))noticeNode.innerHTML=notice(kind);
        const list=section.querySelector('[data-transaction-list]'),deferred=section.querySelector('[data-transaction-deferred]');
        const next=listHTML(kind,compact);
        if(list&&list.innerHTML!==next){
          if(list.contains(focus)){if(deferred)deferred.hidden=false;}
          else{list.innerHTML=next;if(deferred)deferred.hidden=true;}
        }
      }
    }
  }
  async function refreshSource(key){
    if(!authorized()||!endpoints[key])return;
    const owner=epoch,source=sources[key],ticket=++source.version;
    source.loading=true;source.error='';update();
    try{
      const data=await request(endpoints[key]);
      if(owner!==epoch||ticket!==source.version)return;
      const rows=key==='assessment'?data?.assessments:data;
      if(!Array.isArray(rows))throw new Error('Invalid transaction records');
      source.rows=key==='assignment'?rows.filter(row=>row.status==='submitted'&&row.submission):key==='assessment'?rows.filter(row=>examAttempt(row)):rows;
      source.loaded=true;
    }catch(error){
      if(owner!==epoch||ticket!==source.version)return;
      source.error=error.message||t("student.transactions.read_failed");
      if(error.status===401)onUnauthorized();
    }finally{if(owner===epoch&&ticket===source.version){source.loading=false;update();changed();}}
  }
  async function start(){if(authorized())await Promise.allSettled(Object.keys(endpoints).map(refreshSource));}
  function mount(){pageMounted=true;home=false;update();view?.requestAnimationFrame?.(()=>{if(pageMounted)view.scrollTo?.({top:scroll,behavior:'instant'});});return start();}
  function leave(){if(pageMounted)scroll=view?.scrollY||0;pageMounted=false;}
  function leaveHome(){home=false;homeIds=null;}
  async function openHome({text='',plan}={}){
    home=true;homeCategory=Object.hasOwn(domains,plan?.fields?.record_kind)?plan.fields.record_kind:/预约/.test(text)?'booking':/报修|维修/.test(text)?'repair':/材料|证明/.test(text)?'material':/作业|测验|学习/.test(text)?'learning':'all';
    homeIds=plan?.query_result?.kind==='records'?new Set(plan.query_result.records.map(row=>`${row.kind}:${row.id}`)):null;
    update();await start();
  }
  const scoped=node=>node?.closest?.('.transactions-shell');
  root?.addEventListener?.('input',event=>{
    const kind=event.target.dataset?.transactionsSearch;if(!kind||!scoped(event.target)||!authorized())return;
    state[kind].search=event.target.value;update();
  });
  root?.addEventListener?.('change',event=>{
    const kind=event.target.dataset?.transactionsFilter;if(!kind||!scoped(event.target)||!authorized())return;
    state[kind].filter=event.target.value;update();
  });
  root?.addEventListener?.('focusout',()=>{Promise.resolve().then(update);});
  root?.addEventListener?.('click',async event=>{
    const node=event.target.closest?.('[data-action^="transactions-"]');if(!node||!scoped(node)||!authorized())return;
    const action=node.dataset.action;
    if(action==='transactions-category'||action==='transactions-attention'){
      const value=node.dataset.category||node.dataset.domain;if(value!=='all'&&!domains[value])return;
      if(scoped(node).classList.contains('transactions-home'))homeCategory=value;else category=value;
      if(action==='transactions-attention')state[value].filter=value==='material'?'returned':value==='booking'?'future':'assessment';
      update();
      // Changing category must not hide the triggering attention control under
      // keyboard focus. Category controls themselves stay mounted.
      if(action==='transactions-attention')scoped(node).querySelector(`[data-action="transactions-category"][data-category="${value}"]`)?.focus({preventScroll:true});
    }else if(action==='transactions-refresh')await Promise.allSettled((node.dataset.source?[node.dataset.source]:sourceKeys(node.dataset.domain)).map(refreshSource));
    else if(action==='transactions-record'){
      const {kind,id}=node.dataset;
      // Revalidate against this account's loaded records, not a DOM-supplied ID.
      if(!sources[kind]?.rows.some(row=>row.id===id)){notify(t("student.transactions.this_record_changed_check_the_list_again"),true);return;}
      // Opening an original modal does not leave the transaction route. Keep
      // its read lifecycle alive; the route owner calls leave on real navigation.
      if(pageMounted)scroll=view?.scrollY||0;
      await openRecord(kind,id);
    }
  });
  view?.addEventListener?.('focus',()=>{if(pageMounted||home)start();});
  return {setIdentity,start,mount,resume:mount,leave,leaveHome,openHome,homeHTML,pageHTML,progressHTML:pageHTML,isBusy:()=>false,hasPending:()=>false,
    get records(){return Object.keys(domains).flatMap(allRows);},
    get viewState(){return {category,homeCategory,scroll,domains:structuredClone(state)};},
    subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
}

const systemHTML=value=>{const id=studentCopyId(value);return id?copy(id):esc(value);};
const systemAttr=(attribute,value)=>{const id=studentCopyId(value);return id?copyAttrs(attribute,id):`${attribute}="${esc(value)}"`;};
const emptyState=(symbol,title,text)=>baseEmptyState(symbol,systemHTML(title),systemHTML(text));
const refreshButton=(label,action,attrs='')=>baseRefreshButton('',action,`${systemAttr('aria-label',label)} ${systemAttr('title',label)} ${attrs}`).replace('aria-label="" title="" ','');

const rawHTML=value=>`<span data-i18n-preserve>${esc(value)}</span>`;

function setSystem(node,value){if(!node)return;node.textContent=String(value??"");node.innerHTML=systemHTML(value);}
