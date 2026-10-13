import { pilotRequest } from './repair-api.js';
import { mergeHomeFields } from './home-fields.js';
import { escapeHTML as esc, icon, button, emptyState, statusBadge } from './components.js';
import { serviceIllustration } from './service-illustrations.js';
import { serviceBreadcrumb } from './campus-services.js';
import { weekdaySignature } from './weekday.js';

const clock = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateLabel = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'});
export const bookingTime = value => clock.format(new Date(value));
export const bookingDate = value => dateLabel.format(new Date(value));
const range = slot => `${bookingTime(slot.start_at)}–${bookingTime(slot.end_at)}`;
const labels = {confirmed:'已预约',cancelled:'已取消'};
// Only explicit server resource identities/types select a visual signature.
// The cold transaction-detail path may not have loaded resource discovery yet.
export function bookingResourceKind(record,resources=[]){
  const discovered=resources.find(resource=>resource.id===record?.resource_id)?.kind;
  if(['badminton','discussion'].includes(discovered))return discovered;
  return {'badminton-1':'badminton','discussion-1':'discussion'}[record?.resource_id]||'';
}
const resourceSignature=(record,resources=[])=>`<span class="booking-place-icon" data-resource-kind="${esc(bookingResourceKind(record,resources))}" aria-hidden="true">${icon(bookingResourceKind(record,resources)||'info')}</span>`;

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
  onHomeChange=()=>{},
  onUnauthorized=()=>{},makeRequestId=()=>globalThis.crypto.randomUUID(),now=()=>Date.now(),schedule=globalThis.setTimeout,cancelScheduled=globalThis.clearTimeout}) {
  let actor=null,epoch=0,selectionVersion=0,recordVersion=0,resources=[],records=[],resourceId='',date='',days=[],slots=[];
  let loading=false,slotsLoading=false,recordsLoading=false,recordsLoaded=false,busy=false,loaded=false,error='',listError='',slotError='',selected=null,snapshot=null,success=null;
  let queryFeedback=false,feedbackTimer=null;
  let home=false,homeMode='booking',homeVersion=0,choiceVersion=0,startVersion=0,detailVersion=0,cancelSnapshot=null,writeError='';
  let homePlan=null,expanded=false,fieldEdits={};
  const closeDetail=()=>{if(!root.createElement||root.querySelector(home?'#home-card-body .booking-shell':'.booking-shell')||root.querySelector('#dialog .booking-dialog'))closeDialog();};
  const invalidateDetail=()=>{detailVersion++;};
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
    resources=[];records=[];slots=[];days=[];resourceId='';date='';selected=null;snapshot=null;success=null;
    homePlan=null;expanded=false;fieldEdits={};
    loading=false;slotsLoading=false;recordsLoading=false;recordsLoaded=false;busy=false;loaded=false;error='';listError='';slotError='';
  }
  function failure(e, token, message) {
    if (token!==epoch) return;
    if(e.status===401) {onUnauthorized();notify('登录已过期，请重新登录。',true);}
    else notify(message,true);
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
      date=result.date;slots=result.slots;
      if(selected&&!slots.some(s=>s.start_at===selected.start_at&&s.available&&!s.past)) selected=null;
    } catch(e) {
      if(token!==epoch||version!==selectionVersion) return;
      slotError='时段暂时无法加载，请重试。';failure(e,token,slotError);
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
      listError=recordsLoaded?'预约记录暂时无法更新，显示的记录可能不是最新，请刷新重试。':'预约记录暂时无法加载，请刷新重试。';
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
      resourceId=resources.some(r=>r.id===resourceId)?resourceId:resources[0]?.id||'';
      loaded=true;
      if(!snapshot&&selected&&!slots.some(s=>s.start_at===selected.start_at))selected=null;
      ready=true;
    } catch(e) {if(token===epoch&&version===startVersion){error='场地暂时无法加载，请重试。';failure(e,token,error);}}
    finally {if(token===epoch&&version===startVersion){loading=false;update();}}
    // Resource discovery must not keep a newer availability response blocked
    // by an obsolete slot request or a slow independent booking list request.
    if(token===epoch&&version===startVersion)await Promise.all([ready?loadSlots():Promise.resolve(),refreshRecords()]);
  }
  function confirmationHTML() {
    const value=snapshot?{...snapshot,end_at:new Date(Date.parse(snapshot.start_at)+3600000).toISOString()}:{resource_id:resourceId,...selected};
    const name=resources.find(r=>r.id===value.resource_id)?.name||'场地';
    return `<div class="booking-dialog"><div class="dialog-heading"><div><span class="eyebrow">核对预约</span><h2 id="dialog-title">为你的计划留好时间。</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭预约核对">${icon('close')}</button></div><div class="dialog-content"><dl class="detail-meta"><div><dt>场地</dt><dd class="booking-place-label">${resourceSignature(value,resources)}${esc(name)}</dd></div><div><dt>日期</dt><dd>${weekdaySignature(value.start_at)}</dd></div><div><dt>时段</dt><dd>${esc(range(value))}</dd></div></dl><p>${snapshot?'上次提交结果尚未确认，重试将使用原信息和原请求。':'确认后将为你保留这一时段。开始前可以取消。'}</p><p id="booking-confirm-error" class="field-message" role="alert">${snapshot?esc(writeError):''}</p></div><div class="dialog-actions">${button(snapshot?'重试原预约':'确认预约','booking-confirm','primary')}</div></div>`;
  }
  function pageHTML(embedded=false) {
    if(actor?.role!=='student') return '<section class="booking-shell surface"><p>请使用学生账户预约场地。</p></section>';
    const blocked=busy||!!snapshot||!!cancelSnapshot;
    const result=success?`<section class="surface booking-result" role="status"><div>${icon('check')}<h2>${success.status==='cancelled'?'这笔预约已取消。':'预约成功，时间已为你留好。'}</h2><p class="booking-place-label">${resourceSignature(success,resources)}${esc(success.resource_name)}</p><p class="booking-record-schedule">${weekdaySignature(success.start_at)}<span>${esc(range(success))}</span></p></div><div class="booking-actions">${button('查看我的预约','booking-mine','secondary')}${button('继续预约','booking-again','ghost')}</div></section>`:'';
    const queryBlocked=loading||slotsLoading||!!slotError||!!error;
    const shownResources=resources.length?resources:[{id:'',name:'正在加载场地…',kind:'badminton'},{id:'',name:'正在加载场地…',kind:'discussion'}];
    const shownDays=days.length?days:Array(7).fill('');
    const message=error||slotError||(slotsLoading&&queryFeedback?'正在查询可用时段…':!loaded?'正在加载场地…':'');
    const displayedSlots=Array.from({length:14},(_,i)=>{
      const start=date?new Date(Date.parse(date+'T00:00:00+08:00')+(i+8)*3600000).toISOString():'';
      const value=slots.find(s=>Date.parse(s.start_at)===Date.parse(start));
      return {start_at:start,end_at:date?new Date(Date.parse(start)+3600000).toISOString():'',available:false,past:false,...value,hour:i+8};
    });
    const selection=`
      <h2 id="booking-selection-title">选一个空间，安排一段时间。</h2>
      <div class="booking-resources" aria-label="场地">${shownResources.map(r=>`<button class="booking-resource ${r.id&&r.id===resourceId?'selected':''}" data-action="booking-resource" data-id="${esc(r.id)}" aria-pressed="${!!r.id&&r.id===resourceId}" ${blocked||!r.id?'disabled':''}><span class="booking-resource-copy"><strong class="booking-place-label">${resourceSignature({resource_id:r.id},resources)}${esc(r.name)}</strong><small>${r.kind==='badminton'?'动起来，轻松一点。':'一起讨论，把想法展开。'}</small></span><span class="booking-resource-art" aria-hidden="true">${serviceIllustration(r.kind==='discussion'?'discussion':'badminton')}</span><span class="booking-resource-check ${r.id&&r.id===resourceId?'':'inactive'}" aria-hidden="true">${icon('check')}</span></button>`).join('')}</div>
      <div class="booking-days" aria-label="预约日期">${shownDays.map(d=>`<button class="booking-day ${d&&d===date?'selected':''}" data-action="booking-date" data-date="${esc(d)}" aria-pressed="${!!d&&d===date}" aria-label="${d?esc(bookingDate(d+'T04:00:00Z')):'正在加载日期'}" ${blocked||!d?'disabled':''}>${d?weekdaySignature(d):'--/--'}</button>`).join('')}</div>
      <p class="booking-caption">每次 60 分钟 · 仅可预约尚未开始的时段</p>
      <p class="field-message booking-write-status" role="alert" ${writeError?'':'hidden'}>${esc(writeError)}</p>
      <div class="booking-query-status"><p role="${error||slotError?'alert':'status'}">${esc(message)}</p>${button(error?'重试加载':'重新查询',error?'booking-refresh':'booking-slots','secondary',error||slotError?'':'hidden')}</div>
      <div class="booking-slots" aria-label="可用时段" aria-busy="${slotsLoading}">${displayedSlots.map(s=>{const past=s.past||!!s.start_at&&Date.parse(s.start_at)<=now();const text=queryBlocked?'待查询':!s.start_at?'待查询':past?'已开始':s.available?'可预约':'已被预约';const label=s.start_at?range(s):`${String(s.hour).padStart(2,'0')}:00–${String(s.hour+1).padStart(2,'0')}:00`;return `<button class="booking-slot ${selected?.start_at===s.start_at?'selected':''}" data-action="booking-slot" data-start="${esc(s.start_at)}" aria-pressed="${selected?.start_at===s.start_at}" aria-label="${esc(label)} ${text}" ${blocked||queryBlocked||past||!s.available?'disabled':''}><strong>${esc(label)}</strong><small>${text}</small></button>`;}).join('')}</div>
      <div class="booking-selection-foot"><p>${snapshot?'上次提交结果尚未确认，请用原请求重试。':cancelSnapshot?'取消结果尚未确认，请先核对或重试原取消。':selected?`已选 ${weekdaySignature(selected.start_at)} <span>${esc(range(selected))}</span>`:'选择一个可用时段，再核对预约。'}</p>${cancelSnapshot?button('重试原取消','booking-cancel-confirm','secondary',`data-id="${esc(cancelSnapshot)}" ${busy?'disabled':''}`):button(snapshot?'重试原预约':'核对预约',snapshot?'booking-confirm':'booking-review','primary',embedded&&!snapshot?'hidden':busy||(!selected&&!snapshot)||(!snapshot&&queryBlocked)?'disabled':'')}</div>`;
    const listPending=recordsLoading||(!recordsLoaded&&!listError);
    const listMessage=(home&&homeMode==='records'?writeError:'')||listError||(listPending?(recordsLoaded?'正在刷新预约记录…':'正在加载预约记录…'):'');
    // A failed read must not erase the last successful records. An initial empty
    // array is meaningful only after the server actually returned it successfully.
    const mine=records.length?`<div class="surface booking-records">${records.map(r=>`<article class="booking-record"><div class="booking-record-date">${weekdaySignature(r.start_at)}<strong>${esc(bookingTime(r.start_at))}</strong><small>至 ${esc(bookingTime(r.end_at))}</small></div><div class="booking-record-main"><h3 class="booking-place-label">${resourceSignature(r,resources)}${esc(r.resource_name)}</h3><small>${esc(r.id)}</small></div><div class="booking-record-actions">${statusBadge(r.status,labels)}${button('查看详情','booking-detail','ghost',`data-id="${esc(r.id)}" ${busy?'disabled':''}`)}${r.status==='confirmed'&&Date.parse(r.start_at)>now()?button('取消预约','booking-cancel','secondary',`data-id="${esc(r.id)}" ${busy?'disabled':''}`):''}</div></article>`).join('')}</div>`:recordsLoaded&&!listPending&&!listError?emptyState('clock','还没有预约','选一个喜欢的空间，为计划留好时间。'):'';
    return `<div class="booking-shell${embedded?' booking-home booking-home-'+homeMode:''}">${embedded?'':`${serviceBreadcrumb('场地与空间')}<div class="page-heading"><div class="booking-intro-copy"><span class="eyebrow">Campus spaces / 03</span><h1><span>给计划，</span><span>留一片空间。</span></h1><p>运动、讨论，为你的校园日常留好时间。</p></div></div>`}<div class="booking-receipt" ${success?'':'hidden'}>${result}</div><section class="surface booking-selection" ${embedded&&homeMode==='records'?'hidden':''} aria-label="选择预约时段" aria-busy="${loading||slotsLoading||busy}">${selection}</section><section class="booking-my" id="booking-my" ${embedded&&homeMode!=='records'?'hidden':''}><div class="panel-head"><h2 tabindex="-1">我的预约</h2>${button('刷新预约','booking-refresh','secondary',loading||busy||recordsLoading?'disabled':'')}</div><div class="booking-my-content" aria-busy="${listPending}"><div class="booking-list-status" ${listMessage?'':'hidden'}><p class="${listError?'field-message':''}" role="${listError?'alert':'status'}">${esc(listMessage)}</p></div>${mine}</div></section></div>`;
  }
  const homeHTML=()=>{
    const html=pageHTML(true),held=snapshot?{...snapshot,end_at:new Date(Date.parse(snapshot.start_at)+3600000).toISOString()}:selected,compact=!!snapshot||!!selected&&!expanded;
    if(!homePlan&&!compact)return html;
    const notes=(homePlan?.messages||[]).map(message=>`<p class="info-note">${esc(message)}</p>`).join('');
    const selectedHTML=compact?`<section class="booking-home-review"><h3>${snapshot?'核对原预约':'核对本次预约'}</h3><p class="booking-place-label">${resourceSignature({resource_id:snapshot?.resource_id||resourceId},resources)}${esc(resources.find(r=>r.id===(snapshot?.resource_id||resourceId))?.name||'场地')}</p><p class="booking-record-schedule">${weekdaySignature(held.start_at)}<span>${esc(range(held))}</span></p>${snapshot?'<p role="status">结果尚未确认，原提交信息已保留。</p>':button('修改场地或时段','booking-edit','ghost')}</section>`:'';
    const recommendation=!snapshot&&!selected&&!success&&homePlan?.candidates?.length?'<p class="booking-caption">下面是服务端查询的真实可用时段，属于推荐，请选择本次时段；不会自动替换指定时间。</p>':'';
    return html.replace('<section class="surface booking-selection"',`${notes}${selectedHTML}${recommendation}<section class="surface booking-selection" ${compact||success?'hidden':''}`);
  };
  async function applyPlan(plan,since=choiceVersion){
    if(!home||snapshot||cancelSnapshot||busy||!plan)return false;
    const owner=epoch,host=homeVersion;
    homePlan=plan;
    const current={resource_id:resourceId,date,start_at:selected?.start_at||''};
    const next=mergeHomeFields(current,plan,fieldEdits,since);
    const changed=next.resource_id!==resourceId||next.date!==date||next.start_at!==current.start_at;
    if(resources.some(r=>r.id===next.resource_id))resourceId=next.resource_id;
    if(days.includes(next.date))date=next.date;
    if(changed){selected=null;closeDetail();}
    if(changed||!slots.length)await loadSlots();
    if(!home||owner!==epoch||host!==homeVersion||snapshot||cancelSnapshot)return false;
    if(next.start_at&&!(fieldEdits.start_at>since))selected=slots.find(s=>s.start_at===next.start_at&&s.available&&!s.past&&Date.parse(s.start_at)>now())||null;
    if(plan.uncertain_fields?.includes('start_at')&&!(fieldEdits.start_at>since))selected=null;
    if((plan.uncertain_fields||[]).some(name=>['date','resource_id'].includes(name)&&!(fieldEdits[name]>since)))selected=null;
    expanded=!selected;update();if(selected)showConfirmation();else closeDetail();return true;
  }
  function leaveHome() {
    home=false;homeVersion++;startVersion++;detailVersion++;selectionVersion++;recordVersion++;cancelFeedback();
    loading=false;slotsLoading=false;recordsLoading=false;queryFeedback=false;
  }
  async function openHome({booking=null,mode='',id=null,plan,editVersion}={}) {
    home=true;homeMode=mode==='records'||id?'records':'booking';const version=++homeVersion,choice=choiceVersion;invalidateDetail();
    // Explicit prefill applies once, only when no existing selection or unknown
    // write would be overwritten. Returning from a directory never reapplies it.
    const prefill=!snapshot&&!cancelSnapshot&&!selected?booking:null;
    const token=epoch;await start();if(token!==epoch||!home||version!==homeVersion)return;
    if(plan){if(!id)await applyPlan(plan,editVersion);if(id){await openRecordDetail(id);if(plan.action==='cancel'&&token===epoch&&home&&version===homeVersion)openCancel(id);}return;}
    if(prefill&&choice===choiceVersion) {
      const candidate=resources.find(r=>r.id===prefill.resource_id||r.kind===prefill.kind||r.kind===prefill.resource||r.name===prefill.resource);
      if(candidate)resourceId=candidate.id;
      if(prefill.date&&days.includes(prefill.date))date=prefill.date;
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
    const heading=`<div class="dialog-heading"><h2 id="dialog-title">预约详情</h2><button class="icon-button" data-action="close-dialog" aria-label="关闭预约详情">${icon('close')}</button></div>`;
    openDialog(`<div class="booking-dialog">${heading}<div class="dialog-content"><p role="status">正在读取预约…</p></div></div>`);
    try {
      const record=await request('/api/bookings/'+encodeURIComponent(id));
      if(token!==epoch||version!==detailVersion)return;
      // The transactions page can open a detail before this controller's own
      // list has mounted. Hydrate the owned read so the original cancel flow
      // can find the same authoritative record without a separate page visit.
      records=records.some(item=>item.id===record.id)?records.map(item=>item.id===record.id?record:item):[record,...records];
      const stamp=value=>`${bookingDate(value)} ${bookingTime(value)}`;
      openDialog(`<div class="booking-dialog">${heading}<div class="dialog-content"><h3 class="booking-place-label">${resourceSignature(record,resources)}${esc(record.resource_name)}</h3>${statusBadge(record.status,labels)}<p class="booking-record-schedule">${weekdaySignature(record.start_at)}<span>${esc(range(record))}</span></p><h3>预约历史</h3><ol class="booking-history">${record.created_at?`<li>确认预约 · ${esc(stamp(record.created_at))}</li>`:''}${record.cancelled_at?`<li>取消预约 · ${esc(stamp(record.cancelled_at))}</li>`:''}</ol></div><div class="dialog-actions">${record.status==='confirmed'&&Date.parse(record.start_at)>now()?button('取消预约','booking-cancel','secondary',`data-id="${esc(id)}"`):''}</div></div>`);
    } catch(e){if(token===epoch&&version===detailVersion){openDialog(`<div class="booking-dialog">${heading}<div class="dialog-content"><p role="alert">预约详情暂时无法加载，已有记录已保留。</p>${button('重试读取','booking-detail','secondary',`data-id="${esc(id)}"`)}</div></div>`);failure(e,token,'预约详情暂时无法加载，请重试。');}}
  }
  function openCancel(id) {
    const record=records.find(r=>r.id===id);if(!record||record.status!=='confirmed')return;
    invalidateDetail();
    openDialog(`<div class="booking-dialog"><div class="dialog-heading"><div><span class="eyebrow">取消预约</span><h2 id="dialog-title">释放这个时段？</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭取消核对">${icon('close')}</button></div><div class="dialog-content"><p class="booking-place-label">${resourceSignature(record,resources)}${esc(record.resource_name)}</p><p class="booking-record-schedule">${weekdaySignature(record.start_at)}<span>${esc(range(record))}</span></p><p>取消后，其他同学可以预约这个时段。</p><p id="booking-cancel-error" class="field-message" role="alert">${cancelSnapshot?'上次取消结果尚未确认，请重试原取消。':''}</p></div><div class="dialog-actions">${button(cancelSnapshot?'重试原取消':'确认取消','booking-cancel-confirm','secondary',`data-id="${esc(id)}"`)}</div></div>`);
  }
  async function confirm(control) {
    if(busy||actor?.role!=='student'||(!selected&&!snapshot)||(!snapshot&&(loading||slotsLoading||slotError||error)))return;
    if(!snapshot) snapshot=Object.freeze({request_id:makeRequestId(),resource_id:resourceId,start_at:selected.start_at});
    const token=epoch;
    busy=true;writeError='';control.disabled=true;control.textContent='正在预约…';
    try {
      const record=await request('/api/bookings',{body:snapshot});
      if(token!==epoch)return;
      success=record;snapshot=null;selected=null;closeDetail();update();onHomeChange();notify(record.status==='cancelled'?'原预约已取消，可使用新请求重新预约。':'预约成功。');
      await Promise.all([refreshRecords(),loadSlots()]);
    } catch(e) {
      if(token!==epoch)return;
      const known=[400,401,403,404,409,422].includes(e.status);
      const message=e.status===409?'这一时段已被预约或已开始，请重新查询选择。':known?'预约未完成，请重新核对场地、日期及登录状态。':'暂时无法确认预约结果，请用原请求重试。';
      writeError=message;
      if(known){snapshot=null;selected=null;closeDetail();await loadSlots();}
      else {const node=root.getElementById('booking-confirm-error');if(node)node.textContent=message;}
      failure(e,token,message);
    } finally {if(token===epoch){busy=false;control.disabled=false;control.textContent=snapshot?'重试原预约':'确认预约';update();}}
  }
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-action="close-dialog"]'))invalidateDetail();
    const control=event.target.closest('[data-action^="booking-"]');if(!control||control.disabled)return;
    const {action,id}=control.dataset;
    if(action==='booking-mine'){
      if(home){homeMode='records';closeDetail();update();root.querySelector('#home-card-body #booking-my h2')?.focus({preventScroll:true});}
      else {root.getElementById('booking-my')?.scrollIntoView({behavior:'auto',block:'start'});root.querySelector('#booking-my h2')?.focus();}
      return;
    }
    if(busy)return;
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
      const token=epoch;cancelSnapshot=id;busy=true;writeError='';control.disabled=true;control.textContent='正在取消…';
      try{const record=await request(`/api/bookings/${encodeURIComponent(id)}/cancel`,{body:{}});if(token!==epoch)return;cancelSnapshot=null;closeDetail();onHomeChange();notify('预约已取消，时段已释放。');success=home?record:null;await Promise.all([refreshRecords(),loadSlots()]);}
      catch(e){if(token===epoch){if([400,401,403,404,409,422].includes(e.status))cancelSnapshot=null;writeError=e.status===409?'时段已开始，不能取消。':'取消结果尚未确认，请重试或刷新预约。';const node=root.getElementById('booking-cancel-error');if(node)node.textContent=writeError;failure(e,token,'取消未完成，请重试或刷新预约。');}}
      finally{if(token===epoch){busy=false;control.disabled=false;control.textContent='确认取消';update();}}return;
    }
    if(snapshot||cancelSnapshot)return;
    if(action==='booking-edit'){expanded=true;closeDetail();update();return;}
    if(action==='booking-resource'){choiceVersion++;fieldEdits.resource_id=choiceVersion;fieldEdits.start_at=choiceVersion;writeError='';resourceId=id;selected=null;if(home)closeDetail();await loadSlots();}
    else if(action==='booking-date'){choiceVersion++;fieldEdits.date=choiceVersion;fieldEdits.start_at=choiceVersion;writeError='';date=control.dataset.date;selected=null;if(home)closeDetail();await loadSlots();}
    else if(action==='booking-slot'&&!slotsLoading&&!slotError&&!loading&&!error){choiceVersion++;fieldEdits.start_at=choiceVersion;writeError='';selected=slots.find(s=>s.start_at===control.dataset.start&&s.available&&!s.past&&Date.parse(s.start_at)>now())||null;expanded=false;update();if(home&&selected)showConfirmation();}
    else if(action==='booking-review'&&selected&&!slotsLoading&&!slotError&&!loading&&!error)showConfirmation();
    else if(action==='booking-again'){success=null;selected=null;if(home){homeMode='booking';closeDetail();}update();}
  });
  root.getElementById?.('dialog')?.addEventListener('close',invalidateDetail);
  return {setIdentity,start,pageHTML,homeHTML,openHome,openDetail:openRecordDetail,homeActive:()=>home,leaveHome,invalidateDetail,openRecord:id=>openHome({mode:'records',id}),hasPending:()=>!!snapshot||!!cancelSnapshot,isBusy:()=>busy,
    applyPlan,editVersion:()=>choiceVersion,hasDraft:()=>!success&&(!!selected||!!homePlan),
    semanticContext:()=>({intent:'booking',action:'create',fields:{resource_id:resourceId,date,start_at:selected?.start_at||'',day_part:homePlan?.fields?.day_part||''},request_version:choiceVersion}),
    resetForNew(){if(!busy&&!snapshot&&!cancelSnapshot){selected=null;homePlan=null;expanded=true;success=null;fieldEdits={};}}
  };
}
