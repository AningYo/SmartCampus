import { pilotRequest } from './repair-api.js';
import { mergeHomeFields } from './home-fields.js';
import {resourceDisplay,bookingResourceDisplay} from './resource-display.js';
import {goalAsHomePlan,goalChoice,goalDate} from './booking-goal.js';
import { escapeHTML as esc, icon, button, emptyState, statusBadge } from './components.js';
import { serviceIllustration } from './service-illustrations.js';
import { serviceBreadcrumb } from './campus-services.js';
import { weekdaySignature } from './weekday.js';
import { t, copy, copyAttrs, bindCopy, dateCopy, entityCopy, getLanguage } from './i18n.js';

const clock = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateLabel = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'});
const englishDateLabel = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Shanghai',month:'short',day:'numeric',weekday:'short'});
export const bookingTime = value => clock.format(new Date(value));
export const bookingDate = value => (getLanguage()==='en'?englishDateLabel:dateLabel).format(new Date(value));
const range = slot => `${bookingTime(slot.start_at)}–${bookingTime(slot.end_at)}`;
const labels = {confirmed:'booking.status.confirmed',cancelled:'booking.status.cancelled'};
const kinds=['badminton','discussion','classroom'];
const kindNames={badminton:'booking.kind.badminton',discussion:'booking.kind.discussion',classroom:'booking.kind.classroom'};
const resourceState=r=>r?.active===false?'booking.status.archived':r?.verified===false?'booking.status.unverified':r?.booking_enabled===false?'booking.status.paused':'booking.status.available';
const resourceReady=r=>!!r&&r.active!==false&&r.verified!==false&&r.booking_enabled!==false;
const bookingButton=(id,action,classes='secondary',attrs='')=>action==='booking-refresh'?`<button type="button" class="quiet-refresh" data-action="${action}" ${copyAttrs('aria-label',id)} ${copyAttrs('title',id)} ${attrs}>${icon('refresh-small')}</button>`:button(copy(id),action,classes,attrs);
const bookingBadge=status=>statusBadge(status,Object.fromEntries(Object.entries(labels).map(([key,id])=>[key,copy(id)])));
// Only explicit server resource identities/types select a visual signature.
// The cold transaction-detail path may not have loaded resource discovery yet.
export function bookingResourceKind(record,resources=[]){
  const discovered=record?.resource_kind||resources.find(resource=>resource.id===record?.resource_id)?.kind;
  if(['badminton','discussion','classroom'].includes(discovered))return discovered;
  return {'badminton-1':'badminton','discussion-1':'discussion'}[record?.resource_id]||'';
}
const resourceSignature=(record,resources=[])=>`<span class="booking-place-icon" data-resource-kind="${esc(bookingResourceKind(record,resources))}" aria-hidden="true">${icon(bookingResourceKind(record,resources)||'info')}</span>`;
export function bookingResourceLabel(record,resources=[]) {
  const r=resources.find(value=>value.id===record?.resource_id);
  const historical=!!record&&(Object.hasOwn(record,'id')||Object.hasOwn(record,'resource_name')||Object.hasOwn(record,'resource_code')||Object.hasOwn(record,'resource_location'));
  const legacyNames={'badminton-1':'羽毛球场','discussion-1':'讨论室'};
  const shown=historical?bookingResourceDisplay(record):resourceDisplay(r);
  const name=shown.name||legacyNames[record?.resource_id]||t('booking.term.venue');
  // A renamed current directory entry is not an English translation of an old
  // receipt. Missing old code/location likewise cannot be invented from today.
  const english=shown.nameEn||(historical&&record.resource_name&&r?.name===record.resource_name&&name===resourceDisplay(r).name?resourceDisplay(r).nameEn:'');
  const code=historical?(record.resource_code||''):(r?.code||'');
  return `${code&&!/^LEGACY-/i.test(code)&&!name.includes(code)?`<span class="booking-resource-code" data-i18n-preserve>${esc(code)}</span> `:''}${entityCopy(record?.resource_id||r?.id||'','name',name,english?{en:english}:{})}`;
}
export function bookingResourceLocation(record,resources=[]) {
  const historical=!!record&&(Object.hasOwn(record,'id')||Object.hasOwn(record,'resource_name')||Object.hasOwn(record,'resource_code')||Object.hasOwn(record,'resource_location'));
  const shown=historical?bookingResourceDisplay(record):resourceDisplay(resources.find(value=>value.id===record?.resource_id));
  return shown.location?`<p class="booking-resource-location">${entityCopy(record?.resource_id,'location',shown.location,{en:shown.locationEn})}</p>`:'';
}

// Reconcile only this mounted page. Preserve controls, focus, scroll and the
// outer page while asynchronous availability changes; never replay page entry.
export function patchBookingNode(current, next) {
  if(current.nodeType!==next.nodeType || current.nodeName!==next.nodeName){current.replaceWith(next.cloneNode(true));return;}
  if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
  if(current.nodeType!==1)return;
  for(const attribute of [...current.attributes])if(!next.hasAttribute(attribute.name))current.removeAttribute(attribute.name);
  for(const attribute of [...next.attributes])if(current.getAttribute(attribute.name)!==attribute.value)current.setAttribute(attribute.name,attribute.value);
  const before=[...current.childNodes],after=[...next.childNodes];
  for(let i=0;i<Math.max(before.length,after.length);i++){
    if(!after[i])before[i].remove();
    else if(!before[i])current.append(after[i].cloneNode(true));
    else patchBookingNode(before[i],after[i]);
  }
}

// Selection is not a write. Only the confirmation control sends an immutable,
// per-account request; uncertain failures retain it until the same key is retried.
export function createBookingUI({root=globalThis.document,request=pilotRequest,render,notify,openDialog,closeDialog,
  onHomeChange=()=>{},onPlanning=()=>{},
  onUnauthorized=()=>{},makeRequestId=()=>globalThis.crypto.randomUUID(),now=()=>Date.now(),schedule=globalThis.setTimeout,cancelScheduled=globalThis.clearTimeout}) {
  let actor=null,epoch=0,selectionVersion=0,recordVersion=0,resources=[],records=[],resourceKind='',resourceId='',date='',dateExplicit=false,days=[],slots=[];
  let loading=false,slotsLoading=false,recordsLoading=false,recordsLoaded=false,busy=false,loaded=false,error='',listError='',slotError='',selected=null,snapshot=null,success=null;
  let queryFeedback=false,feedbackTimer=null;
  let home=false,homeMode='booking',homeVersion=0,choiceVersion=0,startVersion=0,detailVersion=0,cancelSnapshot=null,writeError='';
  let homePlan=null,requestedStart='',expanded=false,editType=false,editResource=false,editDate=false,fieldEdits={};
  let goalReadVersion=0,planningRead=false,goalReadError='',goalPicker='',pendingGoal=null,goalNotice='';
  // Revision watermarks protect in-flight reads; current provenance comes from
  // the last accepted plan. A released old manual hour must not harden a newer
  // recommended hour merely because that field was once edited.
  const contextFieldSource=name=>homePlan?.planning?(homePlan.field_sources?.[name]||'missing'):(fieldEdits[name]>0?'manual':homePlan?.field_sources?.[name]||'missing');
  const deriveDays=()=>{const today=new Date(now()+8*3600000).toISOString().slice(0,10);return Array.from({length:7},(_,i)=>new Date(Date.parse(today+'T00:00:00Z')+i*86400000).toISOString().slice(0,10));};
  const clearAvailability=(preserveSlots=false)=>{selectionVersion++;cancelFeedback();if(!preserveSlots)slots=[];selected=null;slotsLoading=false;queryFeedback=false;slotError='';writeError='';invalidateDetail();closeDetail();};
  const closeDetail=()=>{if(!root.createElement||root.querySelector(home?'#home-card-body .booking-shell':'.booking-shell')||root.querySelector('#dialog .booking-dialog'))closeDialog();};
  const invalidateDetail=()=>{detailVersion++;};
  const cancelGoalRead=()=>{if(planningRead){goalReadVersion++;homeVersion++;selectionVersion++;planningRead=false;slotsLoading=false;cancelFeedback();}};
  const showConfirmation=()=>{invalidateDetail();openDialog(confirmationHTML());};
  const cancelFeedback = () => {if(feedbackTimer!==null)cancelScheduled(feedbackTimer);feedbackTimer=null;};
  const update = () => {
    const mounted=root.querySelector(home?'#home-card-body .booking-shell':'.booking-shell');
    if(!mounted || !root.createElement)return;
    const focused=root.activeElement;
    const template=root.createElement('template');template.innerHTML=home?homeHTML():pageHTML();
    patchBookingNode(mounted,template.content.firstElementChild);
    if(focused?.dataset.action==='booking-slots' && focused.hidden){
      mounted.querySelector('.booking-day.selected')?.focus({preventScroll:true});
    }
  };
  function setIdentity(next) {
    if ((actor?.account_id||actor?.id) === (next?.account_id||next?.id) && actor?.role === next?.role) return;
    actor=next; epoch++; selectionVersion++;recordVersion++;
    home=false;homeMode='booking';homeVersion++;choiceVersion++;startVersion++;detailVersion++;cancelSnapshot=null;writeError='';
    cancelFeedback();queryFeedback=false;
    resources=[];records=[];slots=[];days=[];resourceKind='';resourceId='';date='';dateExplicit=false;selected=null;snapshot=null;success=null;
    homePlan=null;requestedStart='';expanded=false;editType=false;editResource=false;editDate=false;fieldEdits={};goalReadVersion++;planningRead=false;goalReadError='';goalPicker='';pendingGoal=null;goalNotice='';
    loading=false;slotsLoading=false;recordsLoading=false;recordsLoaded=false;busy=false;loaded=false;error='';listError='';slotError='';
  }
  function failure(e, token, message) {
    if (token!==epoch) return;
    if(e.status===401) {onUnauthorized();notify(t('booking.error.session'),true);}
    else notify(t(message),true);
  }
  async function loadSlots() {
    if(!resourceId || actor?.role!=='student') return;
    const token=epoch,version=++selectionVersion,requestedDate=date,requestedResource=resourceId;
    cancelFeedback();queryFeedback=false;
    slotsLoading=true;slotError='';update();
    // Fast availability requests should not flash a one-frame status message.
    // The slot guard stays immediate; a slow query still receives visible feedback.
    feedbackTimer=schedule(()=>{if(token===epoch&&version===selectionVersion&&slotsLoading){feedbackTimer=null;queryFeedback=true;update();}},250);
    try {
      const result=await request(`/api/booking-resources/${encodeURIComponent(requestedResource)}/slots${requestedDate?'?date='+encodeURIComponent(requestedDate):''}`);
      if(token!==epoch||version!==selectionVersion) return;
      days=Array.from({length:7},(_,i)=>new Date(Date.parse(result.today+'T00:00:00Z')+i*86400000).toISOString().slice(0,10));
      if(requestedDate&&result.date!==requestedDate)throw new Error('Availability date mismatch');
      date=result.date;slots=result.slots;
      if(dateExplicit&&!days.includes(date)){dateExplicit=false;selected=null;}
      if(selected&&!slots.some(s=>s.start_at===selected.start_at&&s.available&&!s.past)) selected=null;
    } catch(e) {
      if(token!==epoch||version!==selectionVersion) return;
      slotError='booking.error.slots';failure(e,token,slotError);
    } finally {if(token===epoch&&version===selectionVersion){cancelFeedback();queryFeedback=false;slotsLoading=false;update();}}
  }
  async function refreshRecords() {
    const token=epoch,version=++recordVersion;
    recordsLoading=true;listError='';update();
    try {
      const result=await request('/api/bookings');
      if(token!==epoch||version!==recordVersion)return;
      if(!Array.isArray(result))throw new Error('Invalid booking list');
      records=result;recordsLoaded=true;
      // A fresh read can authoritatively resolve an uncertain idempotent cancel.
      if(cancelSnapshot&&records.some(r=>r.id===cancelSnapshot&&r.status==='cancelled')){cancelSnapshot=null;onHomeChange();}
    } catch(e){if(token===epoch&&version===recordVersion){
      listError=recordsLoaded?'booking.error.records_refresh':'booking.error.records_load';
      failure(e,token,listError);
    }} finally {if(token===epoch&&version===recordVersion){recordsLoading=false;update();}}
  }
  async function start() {
    if(actor?.role!=='student'||loading||busy) return;
    const token=epoch,version=++startVersion;let ready=false;
    loading=true;error='';update();
    try {
      const result=await request('/api/booking-resources');
      if(token!==epoch||version!==startVersion)return;
      resources=result;
      resourceId=resources.some(r=>r.id===resourceId)?resourceId:'';
      if(resourceId)resourceKind=resources.find(r=>r.id===resourceId).kind;
      days=deriveDays();if(dateExplicit&&!days.includes(date)){date='';dateExplicit=false;selected=null;}
      loaded=true;
      if(!snapshot&&selected&&!slots.some(s=>s.start_at===selected.start_at))selected=null;
      ready=true;
    } catch(e) {if(token===epoch&&version===startVersion){error='booking.error.resources';failure(e,token,error);}}
    finally {if(token===epoch&&version===startVersion){loading=false;update();}}
    // Resource discovery must not keep a newer availability response blocked
    // by an obsolete slot request or a slow independent booking list request.
    if(token===epoch&&version===startVersion)await Promise.all([ready?loadSlots():Promise.resolve(),refreshRecords()]);
  }
  function goalOptions(mode=goalPicker){
    const p=homePlan?.planning;
    return mode==='time'?p?.time_options||[]:mode==='resource'?p?.resource_options||[]:p?.alternatives||[];
  }
  function goalPartValue(parts=[]){
    if(!parts.length)return '';
    if(parts.length===1)return {copy:'booking.part.'+parts[0]};
    return {copy:'booking.goal.join_windows',params:{first:{copy:'booking.part.'+parts[0]},rest:goalPartValue(parts.slice(1))}};
  }
  function goalChoiceHTML(row,index,mode){
    const shown=resourceDisplay(resources.find(value=>value.id===row.resource_id)||{...row,id:row.resource_id});
    const aria=copyAttrs('aria-label','booking.goal.choice',{date:row.date,time:range(row),venue:{entity:{id:row.resource_id,field:'name',original:shown.name,metadata:{en:shown.nameEn}}}});
    return `<button type="button" class="booking-goal-option" data-action="booking-goal-choice" data-mode="${mode}" data-index="${index}" ${aria} ${planningRead?'disabled':''}><strong>${esc(range(row))}</strong><span>${bookingResourceLabel({resource_id:row.resource_id},resources)}</span>${mode==='alternative'&&row.relaxed_fields?.length?`<small>${copy('booking.goal.change_choice')}</small>`:''}</button>`;
  }
  function goalPickerHTML(){
    if(!goalPicker)return '';
    const items=goalPicker==='date'?deriveDays().map(day=>`<button type="button" class="booking-goal-option" data-action="booking-goal-date" data-date="${day}" ${planningRead?'disabled':''}>${weekdaySignature(day)}</button>`).join(''):goalOptions().map((row,index)=>goalChoiceHTML(row,index,goalPicker)).join('');
    return `<section class="booking-goal-picker"><div class="booking-group-heading"><h3>${copy(goalPicker==='time'?'booking.goal.change_time':goalPicker==='resource'?'booking.goal.change_resource':'booking.action.change_date')}</h3>${bookingButton('booking.goal.keep_plan','booking-goal-close','ghost')}</div><div class="booking-goal-options">${items||`<p>${copy('booking.goal.no_choices')}</p>`}</div></section>`;
  }
  function goalFeedbackHTML(){
    const part=goalPartValue(homePlan?.planning?.constraints?.day_parts);
    return `${part?`<p class="booking-caption">${copy('booking.goal.window',{part})}</p>`:''}${planningRead?`<p role="status">${copy('booking.goal.checking')}</p>`:''}${goalReadError?`<p class="field-message" role="alert">${copy(goalReadError)}</p>${bookingButton('booking.action.retry_read','booking-goal-retry','ghost')}${bookingButton('booking.goal.keep_plan','booking-goal-close','ghost')}`:''}${goalNotice?`<p class="info-note" role="status">${copy(goalNotice)}</p>`:''}`;
  }
  function goalStateHTML(){
    const p=homePlan.planning,g=p.constraints||{},part=goalPartValue(g.day_parts);
    const code=p.state==='no_availability'?'booking.goal.no_slots':p.state==='conflict'?'booking.goal.conflict':'booking.goal.clarify';
    return `<section class="booking-goal-state"><p role="status">${copy(code,{date:g.date||'',part})}</p>${goalFeedbackHTML()}<div class="booking-goal-options">${(p.alternatives||[]).slice(0,3).map((row,index)=>goalChoiceHTML(row,index,'alternative')).join('')}</div><div class="booking-goal-actions">${!g.day_parts?.includes('afternoon')?bookingButton('booking.goal.see_afternoon','booking-goal-afternoon','ghost'):''}${bookingButton('booking.action.change_date','booking-goal-open-date','ghost')}${bookingButton('booking.action.edit','booking-goal-manual','ghost')}</div>${goalPickerHTML()}</section>`;
  }
  function confirmationHTML() {
    const value=snapshot?{...snapshot,end_at:new Date(Date.parse(snapshot.start_at)+3600000).toISOString()}:{resource_id:resourceId,...selected};
    const goal=home&&!snapshot&&homePlan?.planning;
    return `<div class="booking-dialog"><div class="dialog-heading"><div><h2 id="dialog-title">${copy('booking.review.title')}</h2></div><button class="icon-button" data-action="close-dialog" ${copyAttrs('aria-label','booking.aria.close_review')}>${icon('close')}</button></div><div class="dialog-content">${goal?`<p class="booking-goal-reason">${Object.values(goal.primary?.field_sources||{}).includes('recommendation')?copy('booking.goal.recommended')+' · ':''}${copy('booking.goal.available')}</p>`:''}<dl class="detail-meta"><div><dt>${copy('booking.term.type')}</dt><dd>${copy(kindNames[bookingResourceKind(value,resources)]||'booking.term.venue')}</dd></div><div><dt>${copy('booking.term.venue')}</dt><dd class="booking-place-label">${resourceSignature(value,resources)}${bookingResourceLabel(value,resources)}${bookingResourceLocation(value,resources)}${goal?bookingButton('booking.goal.change_resource','booking-goal-open-resource','ghost'):''}</dd></div><div><dt>${copy('booking.term.date')}</dt><dd>${weekdaySignature(value.start_at)}${goal?bookingButton('booking.action.change_date','booking-goal-open-date','ghost'):''}</dd></div><div><dt>${copy('booking.term.time')}</dt><dd>${esc(range(value))}${goal?bookingButton('booking.goal.change_time','booking-goal-open-time','ghost'):''}</dd></div></dl>${goal?goalFeedbackHTML()+goalPickerHTML()+(!goalPicker?`<div class="booking-goal-alternatives">${(goal.alternatives||[]).slice(0,2).map((row,index)=>goalChoiceHTML(row,index,'alternative')).join('')}</div>`:''):''}<p>${copy(snapshot?'booking.review.unknown_note':'booking.review.confirm_note')}</p><p id="booking-confirm-error" class="field-message" role="alert">${snapshot?writeError?copy(writeError):'':''}</p></div><div class="dialog-actions">${home&&!snapshot&&!goal?bookingButton('booking.action.edit','booking-edit','ghost'):''}${bookingButton(snapshot?'booking.action.retry_original':'booking.action.confirm','booking-confirm','primary',planningRead||goalReadError?'disabled':'')}</div></div>`;
  }
  function pageHTML(embedded=false) {
    if(actor?.role!=='student') return `<section class="booking-shell surface"><p>${copy('booking.prompt.student')}</p></section>`;
    const blocked=busy||!!snapshot||!!cancelSnapshot;
    const result=success?`<section class="surface booking-result" role="status"><div>${icon('check')}<h2>${copy(success.status==='cancelled'?'booking.receipt.cancelled':'booking.receipt.success')}</h2><p class="booking-place-label">${resourceSignature(success,resources)}${bookingResourceLabel(success,resources)}</p>${bookingResourceLocation(success,resources)}<p class="booking-record-schedule">${weekdaySignature(success.start_at)}<span>${esc(range(success))}</span></p></div><div class="booking-actions">${bookingButton('booking.action.mine','booking-mine','secondary')}${success.status==='confirmed'&&Date.parse(success.start_at)>now()?bookingButton('booking.action.cancel','booking-cancel','ghost',`data-id="${esc(success.id)}" ${busy?'disabled':''}`):''}${bookingButton('booking.action.again','booking-again','ghost')}</div></section>`:'';
    const queryBlocked=loading||slotsLoading||!!slotError||!!error;
    const chosen=resources.find(r=>r.id===resourceId),shownResources=resources.filter(r=>r.kind===resourceKind);
    const shownDays=days.length?days:deriveDays();
    const message=error||slotError||(slotsLoading&&queryFeedback?'booking.status.querying':!loaded?'booking.status.resources_loading':!resourceKind?'booking.prompt.type':!resourceId?'booking.prompt.resource':!dateExplicit?'booking.prompt.date':!resourceReady(chosen)?'booking.prompt.unavailable':'');
    const displayedSlots=resourceId&&dateExplicit&&slots.length?Array.from({length:14},(_,i)=>{
      const start=date?new Date(Date.parse(date+'T00:00:00+08:00')+(i+8)*3600000).toISOString():'';
      const value=slots.find(s=>Date.parse(s.start_at)===Date.parse(start));
      return {start_at:start,end_at:date?new Date(Date.parse(start)+3600000).toISOString():'',available:false,past:false,...value,hour:i+8};
    }):[];
    const typeKnown=embedded&&!!resourceKind&&!editType;
    const resourceKnown=embedded&&!!chosen&&!editResource;
    const dateKnown=embedded&&dateExplicit&&!editDate;
    const typesHTML=kinds.map(kind=>`<button class="booking-type ${resourceKind===kind?'selected':''}" data-action="booking-type" data-kind="${kind}" aria-pressed="${resourceKind===kind}" ${blocked?'disabled':''}><span class="booking-type-copy"><strong>${copy(kindNames[kind])}</strong></span><span class="booking-type-art" aria-hidden="true">${kind==='classroom'?icon('classroom'):serviceIllustration(kind)}</span><span class="booking-type-check ${resourceKind===kind?'':'inactive'}" aria-hidden="true">${icon('check')}</span></button>`).join('');
    const resourceOptions=shownResources.map(r=>`<button class="booking-resource ${r.id===resourceId?'selected':''}" data-action="booking-resource" data-id="${esc(r.id)}" aria-pressed="${r.id===resourceId}" ${blocked?'disabled':''}>${['badminton-1','discussion-1'].includes(r.id)?`<small>${copy('booking.resource.legacy')}</small>`:''}${bookingResourceLabel({resource_id:r.id},resources)}${resourceState(r)!=='booking.status.available'?`<small>${copy(resourceState(r))}</small>`:''}</button>`).join('');
    const resourceSummary=chosen?`<div class="booking-resource-summary"><div><strong class="booking-place-label">${resourceSignature({resource_id:resourceId},resources)}${bookingResourceLabel({resource_id:resourceId},resources)}</strong>${bookingResourceLocation({resource_id:resourceId},resources)}</div><div class="booking-resource-meta">${chosen.capacity?`<span>${copy('booking.term.capacity')} ${esc(chosen.capacity)}</span>`:''}<span class="booking-resource-state ${resourceReady(chosen)?'':'unavailable'}">${copy(resourceState(chosen))}</span>${embedded?bookingButton('booking.action.change_resource','booking-change-resource','ghost',blocked?'disabled':''):''}</div></div>`:'';
    const selection=`
      <h2 id="booking-selection-title" hidden>${copy('booking.heading.selection')}</h2>
      <section class="booking-type-group" ${copyAttrs('aria-label','booking.term.type')}><div class="booking-group-heading"><h3>${typeKnown?copy(kindNames[resourceKind]):copy('booking.heading.type')}</h3>${typeKnown?bookingButton('booking.action.change_type','booking-change-type','ghost',blocked?'disabled':''):''}</div><div class="booking-types" ${typeKnown?'hidden':''}>${typesHTML}</div></section>
      <section class="booking-resource-group" ${resourceKind?'':'hidden'} ${copyAttrs('aria-label','booking.aria.resource')}><div class="booking-group-heading" ${resourceKnown?'hidden':''}><h3>${copy('booking.heading.resource')}</h3></div><div class="booking-resources" ${resourceKnown?'hidden':''}>${resourceOptions}</div><p class="booking-empty-resources" ${loaded&&!shownResources.length?'':'hidden'}>${copy('booking.empty.resources')}</p>${resourceSummary}</section>
      <section class="booking-time-group" ${chosen?'':'hidden'} ${copyAttrs('aria-label','booking.term.time_group')}><div class="booking-group-heading"><h3>${copy('booking.term.time_group')}</h3><div class="booking-date-summary" ${dateKnown?'':'hidden'}>${dateExplicit?weekdaySignature(date):''}${bookingButton('booking.action.change_date','booking-change-date','ghost',blocked?'disabled':'')}</div></div>
      <div class="booking-days" ${dateKnown?'hidden':''} ${copyAttrs('aria-label','booking.aria.dates')}>${shownDays.map(d=>`<button class="booking-day ${dateExplicit&&d===date?'selected':''}" data-action="booking-date" data-date="${esc(d)}" aria-pressed="${dateExplicit&&d===date}" ${copyAttrs('aria-label','booking.aria.date',{date:d})} ${blocked?'disabled':''}>${weekdaySignature(d)}</button>`).join('')}</div>
      <p class="booking-caption">${copy('booking.caption.policy')}</p></section>
      <p class="field-message booking-write-status" role="alert" ${writeError?'':'hidden'}>${writeError?copy(writeError):''}</p>
      <div class="booking-query-status" ${message?'':'hidden'}><p role="${error||slotError?'alert':'status'}">${copy(message||'booking.blank')}</p>${bookingButton(error?'booking.action.retry_load':'booking.action.query',error?'booking-refresh':'booking-slots','secondary',error||slotError?'':'hidden')}</div>
      <div class="booking-slots" ${copyAttrs('aria-label','booking.aria.slots')} aria-busy="${slotsLoading&&dateExplicit}">${displayedSlots.map(s=>{const past=s.past||!!s.start_at&&Date.parse(s.start_at)<=now();const text=queryBlocked?'booking.status.pending_query':!s.start_at?'booking.status.pending_query':past?'booking.status.started':s.available?'booking.status.available':['room_unverified','resource_unverified'].includes(s.blocked_reason)?'booking.status.unverified':s.blocked_reason==='resource_paused'?'booking.status.paused':s.occupancy?.some(o=>o.kind==='lesson')?'booking.status.lesson':s.occupancy?.some(o=>o.kind==='maintenance')?'booking.status.maintenance':'booking.status.occupied';const label=s.start_at?range(s):`${String(s.hour).padStart(2,'0')}:00–${String(s.hour+1).padStart(2,'0')}:00`;return `<button class="booking-slot ${selected?.start_at===s.start_at?'selected':''}" data-action="booking-slot" data-start="${esc(s.start_at)}" aria-pressed="${selected?.start_at===s.start_at}" ${copyAttrs('aria-label','booking.aria.slot',{time:label,status:{copy:text}})} ${blocked||queryBlocked||past||!s.available||!resourceReady(chosen)?'disabled':''}><strong>${esc(label)}</strong><small>${copy(text)}</small></button>`;}).join('')}</div>
      <div class="booking-selection-foot"><p>${snapshot?copy('booking.prompt.original'):cancelSnapshot?copy('booking.prompt.original_cancel'):selected?`${copy('booking.caption.selected')} ${weekdaySignature(selected.start_at)} <span>${esc(range(selected))}</span>`:copy('booking.prompt.slot')}</p>${cancelSnapshot?bookingButton('booking.action.retry_cancel','booking-cancel-confirm','secondary',`data-id="${esc(cancelSnapshot)}" ${busy?'disabled':''}`):bookingButton(snapshot?'booking.action.retry_original':'booking.heading.review',snapshot?'booking-confirm':'booking-review','primary',embedded&&!snapshot?'hidden':busy||(!selected&&!snapshot)||(!snapshot&&queryBlocked)?'disabled':'')}</div>`;
    const listPending=recordsLoading||(!recordsLoaded&&!listError);
    const listMessage=(home&&homeMode==='records'?writeError:'')||listError||(listPending?(recordsLoaded?'booking.status.records_refreshing':'booking.status.records_loading'):'');
    // A failed read must not erase the last successful records. An initial empty
    // array is meaningful only after the server actually returned it successfully.
    const mine=records.length?`<div class="surface booking-records">${records.map(r=>`<article class="booking-record"><div class="booking-record-date">${weekdaySignature(r.start_at)}<strong>${esc(bookingTime(r.start_at))}</strong><small>${copy('booking.caption.until',{end:bookingTime(r.end_at)})}</small></div><div class="booking-record-main"><h3 class="booking-place-label">${resourceSignature(r,resources)}${bookingResourceLabel(r,resources)}</h3>${bookingResourceLocation(r,resources)}</div><div class="booking-record-actions">${bookingBadge(r.status)}${bookingButton('booking.action.detail','booking-detail','ghost',`data-id="${esc(r.id)}" ${busy?'disabled':''}`)}${r.status==='confirmed'&&Date.parse(r.start_at)>now()?bookingButton('booking.action.cancel','booking-cancel','secondary',`data-id="${esc(r.id)}" ${busy?'disabled':''}`):''}</div></article>`).join('')}</div>`:recordsLoaded&&!listPending&&!listError?emptyState('clock',copy('booking.empty.title'),''):'';
    return `<div class="booking-shell${embedded?' booking-home booking-home-'+homeMode:''}">${embedded?'':`${serviceBreadcrumb(t('booking.heading.page'))}<div class="page-heading"><div class="booking-intro-copy"><h1>${copy('booking.heading.title')}</h1></div></div>`}<div class="booking-receipt" ${success?'':'hidden'}>${result}</div><section class="surface booking-selection" ${embedded&&homeMode==='records'?'hidden':''} ${copyAttrs('aria-label','booking.aria.selection')} aria-busy="${loading||slotsLoading||busy}">${selection}</section><section class="booking-my" id="booking-my" ${embedded&&homeMode!=='records'?'hidden':''}><div class="panel-head"><h2 tabindex="-1">${copy('booking.heading.mine')}</h2>${bookingButton('booking.action.refresh','booking-refresh','secondary',loading||busy||recordsLoading?'disabled':'')}</div><div class="booking-my-content" aria-busy="${listPending}"><div class="booking-list-status" ${listMessage?'':'hidden'}><p class="${listError?'field-message':''}" role="${listError?'alert':'status'}">${copy(listMessage||'booking.blank')}</p></div>${mine}</div></section></div>`;
  }
  const homeHTML=()=>{
    if(homePlan?.planning&&!snapshot&&!cancelSnapshot&&!success&&homeMode==='booking'){
      const content=selected?`<section class="booking-goal-resume"><p class="booking-place-label">${bookingResourceLabel({resource_id:resourceId},resources)} · ${esc(range(selected))}</p>${bookingButton('booking.heading.review','booking-review','primary')}</section>`:planningRead?goalFeedbackHTML():homePlan.planning.state==='proposed'&&(error||slotError)?`<p role="alert">${copy(error||slotError)}</p>${bookingButton('booking.action.retry_load','booking-refresh','secondary')}`:goalStateHTML();
      return `<div class="booking-shell booking-home booking-home-booking booking-goal-home">${content}</div>`;
    }
    const html=pageHTML(true),held=snapshot?{...snapshot,end_at:new Date(Date.parse(snapshot.start_at)+3600000).toISOString()}:selected,compact=!!snapshot||!!selected&&!expanded;
    if(!homePlan&&!compact)return html;
    const notes=success||snapshot||cancelSnapshot||busy?'':(homePlan?.message_codes||[]).filter(note=>!['app.plan.finite_rules','app.plan.choose_resource'].includes(note.code)).map(note=>`<p class="info-note">${copy(note.code,note.params||{})}</p>`).join('');
    const selectedHTML=compact?`<section class="booking-home-review"><h3>${copy(snapshot?'booking.review.original':'booking.review.current')}</h3><p class="booking-place-label">${resourceSignature({resource_id:snapshot?.resource_id||resourceId},resources)}${bookingResourceLabel({resource_id:snapshot?.resource_id||resourceId},resources)}</p>${bookingResourceLocation({resource_id:snapshot?.resource_id||resourceId},resources)}<p class="booking-record-schedule">${weekdaySignature(held.start_at)}<span>${esc(range(held))}</span></p>${snapshot?`<p role="status">${copy('booking.review.unknown_status')}</p>`:bookingButton('booking.action.edit','booking-edit','ghost')}</section>`:'';
    const recommendation=!snapshot&&!success&&!cancelSnapshot&&homePlan?.recommendations?.length?`<section class="booking-home-recommendations" ${copyAttrs('aria-label','booking.prompt.recommended')}><p class="booking-caption">${copy('booking.prompt.recommended')}</p><div>${homePlan.recommendations.map((row,index)=>`<button class="booking-recommendation" data-action="booking-recommendation" data-index="${index}" ${busy?'disabled':''}><strong class="booking-place-label">${resourceSignature(row,resources)}${bookingResourceLabel(row,resources)}</strong><span>${weekdaySignature(row.start_at)} <span>${esc(range(row))}</span></span></button>`).join('')}</div></section>`:'';
    return html.replace('<section class="surface booking-selection"',`${notes}${selectedHTML}${recommendation}<section class="surface booking-selection" ${compact||success?'hidden':''}`);
  };
  async function applyPlan(plan,since=choiceVersion){
    if(!home||snapshot||cancelSnapshot||busy||!plan)return false;
    if(plan.planning&&choiceVersion>since)return false;
    const owner=epoch,host=homeVersion,choiceAtApply=choiceVersion;
    if(plan.planning){plan=goalAsHomePlan(plan.planning,plan);goalPicker='';goalReadError='';}
    homePlan=plan;
    if(plan.planning&&!plan.planning.primary){
      clearAvailability();const g=plan.planning.constraints||{};resourceKind=g.resource_kind||resourceKind;resourceId=g.resource_id||'';date=g.date||date;dateExplicit=!!date;requestedStart=g.start_at||'';update();onPlanning(plan.planning);return true;
    }
    if(plan.planning?.primary){
      const row=plan.planning.primary;
      if(!resources.some(value=>value.id===row.resource_id)){
        error='booking.error.resources';selected=null;update();return false;
      }
      // The shared planner already checked these exact live slots. Do not add a
      // second availability read between choosing a complete plan and review.
      // The existing atomic create still checks occupancy again on confirmation.
      clearAvailability();resourceKind=row.kind;resourceId=row.resource_id;date=row.date;dateExplicit=true;
      selected={start_at:row.start_at,end_at:row.end_at,available:true,past:false};requestedStart=row.start_at;
      slots=(plan.planning.options||[row]).filter(value=>value.resource_id===resourceId).map(value=>({...value,available:true,past:false}));
      expanded=false;editType=false;editResource=false;editDate=false;update();showConfirmation();onPlanning(plan.planning);return true;
    }
    const current={resource_kind:resourceKind,resource_id:resourceId,date:dateExplicit?date:'',start_at:selected?.start_at||'',requested_start_at:requestedStart};
    const next=mergeHomeFields(current,plan,fieldEdits,since);
    // This hint belongs to the current draft, rather than the original parsed
    // plan. A newer manual hour must survive a fresh resource availability read.
    requestedStart=next.requested_start_at;
    if(Object.hasOwn(plan.fields||{},'start_at')&&!(fieldEdits.start_at>since)&&!plan.uncertain_fields?.includes('start_at'))requestedStart=next.start_at;
    if(plan.uncertain_fields?.includes('start_at')&&!(fieldEdits.start_at>since))requestedStart='';
    const candidate=resources.find(r=>r.id===next.resource_id);
    if(kinds.includes(next.resource_kind))resourceKind=next.resource_kind;
    else if(candidate)resourceKind=candidate.kind;
    else if(plan.resource_candidates?.length&&new Set(plan.resource_candidates.map(r=>r.kind)).size===1&&!(fieldEdits.resource_kind>since))resourceKind=plan.resource_candidates[0].kind;
    if(candidate&&candidate.kind===resourceKind)resourceId=candidate.id;
    if((plan.resource_conflict||plan.uncertain_fields?.includes('resource_id')||plan.resource_candidates?.length&&!plan.fields?.resource_id||candidate&&candidate.kind!==resourceKind)&&!(fieldEdits.resource_id>since))resourceId='';
    if(plan.uncertain_fields?.includes('resource_kind')&&!(fieldEdits.resource_kind>since)){resourceKind='';resourceId='';}
    if(/^\d{4}-\d{2}-\d{2}$/.test(next.date||'')){date=next.date;dateExplicit=true;}
    if(plan.uncertain_fields?.includes('date')&&!(fieldEdits.date>since))dateExplicit=false;
    const changed=resourceKind!==current.resource_kind||resourceId!==current.resource_id||(dateExplicit?date:'')!==current.date||next.start_at!==current.start_at;
    if(changed){clearAvailability();}
    if(resourceId&&(changed||!slots.length))await loadSlots();
    if(!home||owner!==epoch||host!==homeVersion||snapshot||cancelSnapshot||plan.planning&&choiceVersion!==choiceAtApply)return false;
    if(next.start_at&&dateExplicit&&resourceReady(resources.find(r=>r.id===resourceId))&&!(fieldEdits.start_at>since))selected=slots.find(s=>s.start_at===next.start_at&&s.available&&!s.past&&Date.parse(s.start_at)>now())||null;
    if(plan.uncertain_fields?.includes('start_at')&&!(fieldEdits.start_at>since))selected=null;
    if((plan.uncertain_fields||[]).some(name=>['date','resource_id'].includes(name)&&!(fieldEdits[name]>since)))selected=null;
    expanded=!selected;editType=false;editResource=false;editDate=false;update();if(selected)showConfirmation();else closeDetail();if(plan.planning)onPlanning(plan.planning);return true;
  }
  async function replanGoal(constraints,sources={},notice=''){
    if(!home||snapshot||cancelSnapshot||busy)return false;
    const owner=epoch,host=homeVersion,ticket=++goalReadVersion,version=++choiceVersion;
    pendingGoal={constraints,sources,notice};planningRead=true;goalReadError='';goalNotice=notice;
    if(selected)showConfirmation();else update();
    try{
      const previousSources=Object.fromEntries(Object.entries(homePlan?.field_sources||{}).filter(([,source])=>['text','manual','recommendation','server_lookup'].includes(source)));
      const data=await request('/api/booking-plans',{body:{constraints,field_sources:{...previousSources,...sources},request_version:ticket}});
      if(owner!==epoch||host!==homeVersion||ticket!==goalReadVersion||version!==choiceVersion||!home||snapshot||cancelSnapshot||data.request_version!==ticket)return false;
      if(!data.planning||!['proposed','conflict','no_availability','needs_clarification'].includes(data.planning.state))throw new Error('Invalid booking plan');
      const plan=goalAsHomePlan(data.planning,homePlan||{});
      planningRead=false;goalPicker='';goalReadError='';
      if(!data.planning.primary){
        clearAvailability();homePlan=plan;requestedStart=constraints.start_at||'';date=constraints.date||date;dateExplicit=!!date;resourceKind=constraints.resource_kind||resourceKind;resourceId=constraints.resource_id||'';update();onPlanning(data.planning);return true;
      }
      for(const name of Object.keys(sources))fieldEdits[name]=version;
      return await applyPlan(plan,version);
    }catch(e){if(owner!==epoch||host!==homeVersion||ticket!==goalReadVersion||!home)return false;goalReadError='booking.goal.read_failed';onPlanning({state:'failure',constraints});if(e.status===401)onUnauthorized();return false;}
    finally{if(owner===epoch&&host===homeVersion&&ticket===goalReadVersion){planningRead=false;update();if(selected)showConfirmation();}}
  }
  function leaveHome() {
    home=false;homeVersion++;startVersion++;detailVersion++;selectionVersion++;recordVersion++;goalReadVersion++;planningRead=false;cancelFeedback();
    loading=false;slotsLoading=false;recordsLoading=false;queryFeedback=false;
  }
  async function openHome({booking=null,mode='',id=null,plan,editVersion}={}) {
    home=true;homeMode=mode==='records'||id?'records':'booking';const version=++homeVersion,choice=choiceVersion;invalidateDetail();
    // Explicit prefill applies once, only when no existing selection or unknown
    // write would be overwritten. Returning from a directory never reapplies it.
    const prefill=!snapshot&&!cancelSnapshot&&!selected?booking:null;
    const token=epoch;await start();if(token!==epoch||!home||version!==homeVersion)return;
    if(plan){if(!id)await applyPlan(plan,editVersion??choice);if(id){await openRecordDetail(id);if(plan.action==='cancel'&&token===epoch&&home&&version===homeVersion)openCancel(id);}return;}
    if(prefill&&choice===choiceVersion) {
      const candidates=resources.filter(r=>prefill.resource_id?r.id===prefill.resource_id:r.kind===prefill.kind||r.kind===prefill.resource||r.name===prefill.resource||r.code===prefill.resource);
      const candidate=prefill.resource_id||!kinds.includes(prefill.kind||prefill.resource)?candidates.length===1?candidates[0]:null:null;
      if(candidate){resourceId=candidate.id;resourceKind=candidate.kind;}
      else if(kinds.includes(prefill.kind||prefill.resource)){resourceKind=prefill.kind||prefill.resource;resourceId='';clearAvailability();}
      if(/^\d{4}-\d{2}-\d{2}$/.test(prefill.date||'')){date=prefill.date;dateExplicit=true;}
      await loadSlots();
    }
    if(token!==epoch||!home||version!==homeVersion)return;
    if(snapshot)showConfirmation();
    else if(selected&&homeMode!=='records')showConfirmation();
    if(cancelSnapshot)openCancel(cancelSnapshot);
    else if(id)await openRecordDetail(id);
  }
  async function openRecordDetail(id) {
    if(actor?.role!=='student'||busy)return;
    const token=epoch,version=++detailVersion;
    const heading=`<div class="dialog-heading"><h2 id="dialog-title">${copy('booking.heading.detail')}</h2><button class="icon-button" data-action="close-dialog" ${copyAttrs('aria-label','booking.aria.close_detail')}>${icon('close')}</button></div>`;
    openDialog(`<div class="booking-dialog">${heading}<div class="dialog-content"><p role="status">${copy('booking.status.detail_loading')}</p></div></div>`);
    try {
      const record=await request('/api/bookings/'+encodeURIComponent(id));
      if(token!==epoch||version!==detailVersion)return;
      // The transactions page can open a detail before this controller's own
      // list has mounted. Hydrate the owned read so the original cancel flow
      // can find the same authoritative record without a separate page visit.
      records=records.some(item=>item.id===record.id)?records.map(item=>item.id===record.id?record:item):[record,...records];
      openDialog(`<div class="booking-dialog">${heading}<div class="dialog-content"><h3 class="booking-place-label">${resourceSignature(record,resources)}${bookingResourceLabel(record,resources)}</h3>${bookingResourceLocation(record,resources)}${bookingBadge(record.status)}<p class="booking-record-schedule">${weekdaySignature(record.start_at)}<span>${esc(range(record))}</span></p><h3>${copy('booking.heading.history')}</h3><ol class="booking-history">${record.created_at?`<li>${copy('booking.action.confirm')} · ${dateCopy(record.created_at,'shortdate')} ${esc(bookingTime(record.created_at))}</li>`:''}${record.cancelled_at?`<li>${copy('booking.action.cancel')} · ${dateCopy(record.cancelled_at,'shortdate')} ${esc(bookingTime(record.cancelled_at))}</li>`:''}</ol></div><div class="dialog-actions">${record.status==='confirmed'&&Date.parse(record.start_at)>now()?bookingButton('booking.action.cancel','booking-cancel','secondary',`data-id="${esc(id)}"`):''}</div></div>`);
    } catch(e){if(token===epoch&&version===detailVersion){openDialog(`<div class="booking-dialog">${heading}<div class="dialog-content"><p role="alert">${copy('booking.error.detail_preserved')}</p>${bookingButton('booking.action.retry_read','booking-detail','secondary',`data-id="${esc(id)}"`)}</div></div>`);failure(e,token,'booking.error.detail');}}
  }
  function openCancel(id) {
    const record=records.find(r=>r.id===id)||(success?.id===id?success:null);if(!record||record.status!=='confirmed')return;
    invalidateDetail();
    openDialog(`<div class="booking-dialog"><div class="dialog-heading"><div><span class="eyebrow">${copy('booking.action.cancel')}</span><h2 id="dialog-title">${copy('booking.cancel.title')}</h2></div><button class="icon-button" data-action="close-dialog" ${copyAttrs('aria-label','booking.aria.close_cancel')}>${icon('close')}</button></div><div class="dialog-content"><p class="booking-place-label">${resourceSignature(record,resources)}${bookingResourceLabel(record,resources)}</p>${bookingResourceLocation(record,resources)}<p class="booking-record-schedule">${weekdaySignature(record.start_at)}<span>${esc(range(record))}</span></p><p>${copy('booking.cancel.note')}</p><p id="booking-cancel-error" class="field-message" role="alert">${cancelSnapshot?copy('booking.cancel.unknown_note'):''}</p></div><div class="dialog-actions">${bookingButton(cancelSnapshot?'booking.action.retry_cancel':'booking.action.confirm_cancel','booking-cancel-confirm','secondary',`data-id="${esc(id)}"`)}</div></div>`);
  }
  async function confirm(control) {
    if(planningRead||goalReadError)return;
    if(busy||actor?.role!=='student'||(!selected&&!snapshot)||(!snapshot&&(!dateExplicit||!resourceReady(resources.find(r=>r.id===resourceId))||loading||slotsLoading||slotError||error)))return;
    if(!snapshot) snapshot=Object.freeze({request_id:makeRequestId(),resource_id:resourceId,start_at:selected.start_at});
    const token=epoch;
    busy=true;writeError='';control.disabled=true;bindCopy(control,'booking.status.submitting');
    const reviewEdit=root.querySelector?.('#home-card-detail [data-action="booking-edit"]');if(reviewEdit)reviewEdit.disabled=true;
    let conflictGoal=null;
    try {
      const record=await request('/api/bookings',{body:snapshot});
      if(token!==epoch)return;
      success=record;snapshot=null;selected=null;closeDetail();update();onHomeChange();notify(t(record.status==='cancelled'?'booking.receipt.original_cancelled':'booking.receipt.notice'));
      await Promise.all([refreshRecords(),loadSlots()]);
    } catch(e) {
      if(token!==epoch)return;
      const known=[400,401,403,404,409,422].includes(e.status);
      const message=e.status===409?'booking.error.conflict':known?'booking.error.rejected':'booking.error.unknown';
      writeError=message;
      if(known){if(e.status===409&&home&&homePlan?.planning)conflictGoal=homePlan.planning.constraints;snapshot=null;selected=null;closeDetail();await loadSlots();}
      else {bindCopy(root.getElementById('booking-confirm-error'),message);}
      failure(e,token,message);
    } finally {if(token===epoch){busy=false;control.disabled=false;if(reviewEdit)reviewEdit.disabled=!!snapshot;bindCopy(control,snapshot?'booking.action.retry_original':'booking.action.confirm');update();if(conflictGoal&&home)await replanGoal(conflictGoal,{},'booking.goal.recheck');}}
  }
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-action="close-dialog"]')?.dataset.action==='close-dialog'){invalidateDetail();cancelGoalRead();}
    const control=event.target.closest('[data-action^="booking-"]');if(!control||control.disabled)return;
    const {action,id}=control.dataset;
    if(action==='booking-mine'){
      if(home){homeMode='records';closeDetail();update();root.querySelector('#home-card-body #booking-my h2')?.focus({preventScroll:true});}
      else {root.getElementById('booking-my')?.scrollIntoView({behavior:'auto',block:'start'});root.querySelector('#booking-my h2')?.focus();}
      return;
    }
    if(busy)return;
    if(action.startsWith('booking-goal-')&&home&&!snapshot&&!cancelSnapshot&&homePlan?.planning){
      if(action==='booking-goal-close'){goalReadVersion++;planningRead=false;goalReadError='';goalPicker='';update();if(selected)showConfirmation();onPlanning(homePlan.planning);return;}
      if(action.startsWith('booking-goal-open-')){goalPicker=action.slice('booking-goal-open-'.length);if(selected)showConfirmation();else update();return;}
      if(action==='booking-goal-choice'){
        const row=goalOptions(control.dataset.mode)[Number(control.dataset.index)];
        if(row)await replanGoal(goalChoice(homePlan.planning,row),{resource_id:'manual',start_at:'manual',date:'manual',resource_kind:'manual'});return;
      }
      if(action==='booking-goal-date'){
        if(deriveDays().includes(control.dataset.date))await replanGoal(goalDate(homePlan.planning,control.dataset.date,bookingTime),{date:'manual'});return;
      }
      if(action==='booking-goal-afternoon'){
        const goal={...homePlan.planning.constraints,day_parts:['afternoon']};delete goal.start_at;delete goal.after_start_at;delete goal.before_start_at;await replanGoal(goal,{day_part:'manual'});return;
      }
      if(action==='booking-goal-retry'&&pendingGoal){await replanGoal(pendingGoal.constraints,pendingGoal.sources,pendingGoal.notice);return;}
      if(action==='booking-goal-manual'){homePlan={...homePlan,planning:null};goalPicker='';clearAvailability();expanded=true;update();await loadSlots();return;}
    }
    if(action==='booking-recommendation'&&home&&!snapshot&&!cancelSnapshot){
      const row=homePlan?.recommendations?.[Number(control.dataset.index)];
      if(row){choiceVersion++;const fields={resource_kind:row.kind,resource_id:row.resource_id,date:row.date,start_at:row.start_at,requested_start_at:row.start_at};for(const key of Object.keys(fields))fieldEdits[key]=choiceVersion;await applyPlan({...homePlan,fields,uncertain_fields:[],field_sources:Object.fromEntries(Object.keys(fields).map(key=>[key,'recommendation']))},choiceVersion);}return;
    }
    if(action==='booking-confirm'){await confirm(control);return;}
    if(action==='booking-refresh'){await start();return;}
    if(action==='booking-slots'){await loadSlots();return;}
    if(action==='booking-detail'){await openRecordDetail(id);return;}
    if(action==='booking-cancel') {
      if(snapshot||cancelSnapshot&&cancelSnapshot!==id)return;
      openCancel(id);return;
    }
    if(action==='booking-cancel-confirm') {
      if(snapshot||cancelSnapshot&&cancelSnapshot!==id)return;
      const token=epoch;cancelSnapshot=id;busy=true;writeError='';control.disabled=true;bindCopy(control,'booking.status.cancelling');
      try{const record=await request(`/api/bookings/${encodeURIComponent(id)}/cancel`,{body:{}});if(token!==epoch)return;cancelSnapshot=null;closeDetail();onHomeChange();notify(t('booking.receipt.cancel_notice'));success=home?record:null;await Promise.all([refreshRecords(),loadSlots()]);}
      catch(e){if(token===epoch){if([400,401,403,404,409,422].includes(e.status))cancelSnapshot=null;writeError=e.status===409?'booking.error.cancel_started':'booking.error.cancel_unknown';bindCopy(root.getElementById('booking-cancel-error'),writeError);failure(e,token,'booking.error.cancel_retry');}}
      finally{if(token===epoch){busy=false;control.disabled=false;bindCopy(control,'booking.action.confirm_cancel');update();}}return;
    }
    if(snapshot||cancelSnapshot)return;
    if(action==='booking-edit'){expanded=true;closeDetail();update();return;}
    if(action==='booking-change-type'){editType=true;update();return;}
    if(action==='booking-change-resource'){editResource=true;update();return;}
    if(action==='booking-change-date'){editDate=true;update();return;}
    if(action==='booking-type'){
      const kind=control.dataset.kind;if(!kinds.includes(kind)||kind===resourceKind)return;
      choiceVersion++;fieldEdits.resource_kind=choiceVersion;fieldEdits.resource_id=choiceVersion;fieldEdits.start_at=choiceVersion;
      resourceKind=kind;resourceId='';success=null;clearAvailability();editType=true;editResource=false;
      if(dateExplicit&&!days.includes(date)){date='';dateExplicit=false;}update();return;
    }
    if(action==='booking-resource'){
      const chosen=resources.find(r=>r.id===id);if(!chosen||resourceKind&&chosen.kind!==resourceKind)return;
      choiceVersion++;fieldEdits.resource_kind=choiceVersion;fieldEdits.resource_id=choiceVersion;fieldEdits.start_at=choiceVersion;
      const chosenVersion=choiceVersion,owner=epoch,host=homeVersion,requestedDate=date;
      const requested=selected?.start_at||requestedStart;
      resourceKind=chosen.kind;resourceId=id;success=null;clearAvailability();editResource=true;await loadSlots();
      // Selecting an explicit candidate completes the missing resource, not the
      // requested time. Recheck fresh availability and never substitute a slot.
      if(home&&requested&&dateExplicit&&resourceReady(chosen)&&owner===epoch&&host===homeVersion&&chosenVersion===choiceVersion&&resourceId===id&&date===requestedDate&&!snapshot&&!cancelSnapshot&&!slotError){
        selected=slots.find(s=>s.start_at===requested&&s.available&&!s.past&&Date.parse(s.start_at)>now())||null;
        expanded=!selected;if(!selected)writeError='booking.prompt.requested_unavailable';update();if(selected)showConfirmation();
      }
    }
    else if(action==='booking-date'){if(!days.includes(control.dataset.date))return;choiceVersion++;fieldEdits.date=choiceVersion;fieldEdits.start_at=choiceVersion;fieldEdits.requested_start_at=choiceVersion;requestedStart='';date=control.dataset.date;dateExplicit=true;clearAvailability(true);editDate=true;await loadSlots();}
    else if(action==='booking-slot'&&dateExplicit&&resourceReady(resources.find(r=>r.id===resourceId))&&!slotsLoading&&!slotError&&!loading&&!error){choiceVersion++;fieldEdits.start_at=choiceVersion;writeError='';selected=slots.find(s=>s.start_at===control.dataset.start&&s.available&&!s.past&&Date.parse(s.start_at)>now())||null;if(home&&selected){requestedStart=selected.start_at;fieldEdits.requested_start_at=choiceVersion;}expanded=false;update();if(home&&selected)showConfirmation();}
    else if(action==='booking-review'&&selected&&!slotsLoading&&!slotError&&!loading&&!error)showConfirmation();
    else if(action==='booking-again'){success=null;selected=null;if(home){homeMode='booking';homePlan=null;goalPicker='';goalReadError='';goalNotice='';closeDetail();}update();}
  });
  root.getElementById?.('dialog')?.addEventListener('close',invalidateDetail);
  return {setIdentity,start,pageHTML,homeHTML,openHome,openDetail:openRecordDetail,homeActive:()=>home,leaveHome,invalidateDetail,openRecord:id=>openHome({mode:'records',id}),hasPending:()=>!!snapshot||!!cancelSnapshot,isBusy:()=>busy,
    applyPlan,editVersion:()=>choiceVersion,hasDraft:()=>!success&&(!!selected||!!homePlan),
    semanticContext:()=>({intent:'booking',action:'create',fields:{resource_kind:resourceKind,resource_id:resourceId,date:dateExplicit?date:'',start_at:selected?.start_at||'',requested_start_at:requestedStart,day_part:homePlan?.fields?.day_part||'',...(homePlan?.fields?.floor?{floor:homePlan.fields.floor}:{}),...(homePlan?.fields?.capacity?{capacity:homePlan.fields.capacity}:{})},field_sources:Object.fromEntries(['resource_kind','resource_id','date','start_at','requested_start_at','day_part','floor','capacity'].map(name=>[name,contextFieldSource(name)])),...(homePlan?.planning?{booking_goal:homePlan.planning.constraints}:{}),request_version:choiceVersion}),
    cancelHomeParsing:cancelGoalRead,cancelGoalRead,
    resetForNew(){if(!busy&&!snapshot&&!cancelSnapshot){clearAvailability();homePlan=null;requestedStart='';expanded=true;success=null;fieldEdits={};resourceKind='';resourceId='';date='';dateExplicit=false;days=[];editType=false;editResource=false;editDate=false;goalReadVersion++;planningRead=false;goalReadError='';goalPicker='';pendingGoal=null;goalNotice='';}}
  };
}
