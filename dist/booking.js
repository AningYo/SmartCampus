import { pilotRequest } from './repair-api.js';
import { escapeHTML as esc, icon, button, emptyState, statusBadge } from './components.js';
import { serviceIllustration } from './service-illustrations.js';

const clock = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateLabel = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'});
export const bookingTime = value => clock.format(new Date(value));
export const bookingDate = value => dateLabel.format(new Date(value));
const range = slot => `${bookingTime(slot.start_at)}–${bookingTime(slot.end_at)}`;
const labels = {confirmed:'已预约',cancelled:'已取消'};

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
  onUnauthorized=()=>{},makeRequestId=()=>globalThis.crypto.randomUUID(),now=()=>Date.now(),schedule=globalThis.setTimeout,cancelScheduled=globalThis.clearTimeout}) {
  let actor=null,epoch=0,selectionVersion=0,recordVersion=0,resources=[],records=[],resourceId='',date='',days=[],slots=[];
  let loading=false,slotsLoading=false,recordsLoading=false,recordsLoaded=false,busy=false,loaded=false,error='',listError='',slotError='',selected=null,snapshot=null,success=null;
  let queryFeedback=false,feedbackTimer=null;
  const cancelFeedback = () => {if(feedbackTimer!==null)cancelScheduled(feedbackTimer);feedbackTimer=null;};
  const update = () => {
    const mounted=root.querySelector('.booking-shell');
    if(!mounted || !root.createElement)return;
    const focused=root.activeElement;
    const template=root.createElement('template');template.innerHTML=pageHTML();
    patchBookingNode(mounted,template.content.firstElementChild);
    if(focused?.dataset.action==='booking-slots' && focused.hidden){
      mounted.querySelector('.booking-day.selected')?.focus({preventScroll:true});
    }
  };
  function setIdentity(next) {
    if (actor?.id === next?.id && actor?.role === next?.role) return;
    actor=next; epoch++; selectionVersion++;recordVersion++;
    cancelFeedback();queryFeedback=false;
    resources=[];records=[];slots=[];days=[];resourceId='';date='';selected=null;snapshot=null;success=null;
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
    if(!snapshot)selected=null;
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
    } catch(e){if(token===epoch&&version===recordVersion){
      listError=recordsLoaded?'预约记录暂时无法更新，显示的记录可能不是最新，请刷新重试。':'预约记录暂时无法加载，请刷新重试。';
      failure(e,token,listError);
    }} finally {if(token===epoch&&version===recordVersion){recordsLoading=false;update();}}
  }
  async function start() {
    if(actor?.role!=='student'||loading||busy) return;
    const token=epoch;let ready=false;
    loading=true;error='';update();
    try {
      const result=await request('/api/booking-resources');
      if(token!==epoch)return;
      resources=result;
      resourceId=resources.some(r=>r.id===resourceId)?resourceId:resources[0]?.id||'';
      loaded=true;
      if(!snapshot)selected=null;
      ready=true;
    } catch(e) {if(token===epoch){error='场地暂时无法加载，请重试。';failure(e,token,error);}}
    finally {if(token===epoch){loading=false;update();}}
    // Resource discovery must not keep a newer availability response blocked
    // by an obsolete slot request or a slow independent booking list request.
    if(token===epoch)await Promise.all([ready?loadSlots():Promise.resolve(),refreshRecords()]);
  }
  function confirmationHTML() {
    const value=snapshot||{resource_id:resourceId,...selected};
    const name=resources.find(r=>r.id===value.resource_id)?.name||'场地';
    return `<div class="booking-dialog"><div class="dialog-heading"><div><span class="eyebrow">核对预约</span><h2 id="dialog-title">为你的计划留好时间。</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭预约核对">${icon('close')}</button></div><div class="dialog-content"><dl class="detail-meta"><div><dt>场地</dt><dd>${esc(name)}</dd></div><div><dt>日期（北京时间）</dt><dd>${esc(bookingDate(value.start_at))}</dd></div><div><dt>时段</dt><dd>${esc(range(value))}</dd></div></dl><p>确认后将为你保留这一时段。开始前可以取消。</p><p id="booking-confirm-error" class="field-message" role="alert"></p></div><div class="dialog-actions">${button('确认预约','booking-confirm','primary')}</div></div>`;
  }
  function pageHTML() {
    if(actor?.role!=='student') return '<section class="booking-shell surface"><p>请使用学生账户预约场地。</p></section>';
    const blocked=busy||!!snapshot;
    const result=success?`<section class="surface booking-result" role="status"><div>${icon('check')}<h2>${success.status==='cancelled'?'这笔预约已取消。':'预约成功，时间已为你留好。'}</h2><p>${esc(success.resource_name)} · ${esc(bookingDate(success.start_at))} ${esc(range(success))}</p></div><div class="booking-actions">${button('查看我的预约','booking-mine','secondary')}${button('继续预约','booking-again','ghost')}</div></section>`:'';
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
      <div class="booking-resources" aria-label="场地">${shownResources.map(r=>`<button class="booking-resource ${r.id&&r.id===resourceId?'selected':''}" data-action="booking-resource" data-id="${esc(r.id)}" aria-pressed="${!!r.id&&r.id===resourceId}" ${blocked||!r.id?'disabled':''}><span class="booking-resource-copy"><strong>${esc(r.name)}</strong><small>${r.kind==='badminton'?'动起来，轻松一点。':'一起讨论，把想法展开。'}</small></span><span class="booking-resource-art" aria-hidden="true">${serviceIllustration(r.kind==='discussion'?'discussion':'badminton')}</span><span class="booking-resource-check ${r.id&&r.id===resourceId?'':'inactive'}" aria-hidden="true">${icon('check')}</span></button>`).join('')}</div>
      <div class="booking-days" aria-label="预约日期">${shownDays.map(d=>`<button class="booking-day ${d&&d===date?'selected':''}" data-action="booking-date" data-date="${esc(d)}" aria-pressed="${!!d&&d===date}" ${blocked||!d?'disabled':''}>${d?esc(bookingDate(d+'T04:00:00Z')):'--/--'}</button>`).join('')}</div>
      <p class="booking-caption">北京时间 · 每次 60 分钟 · 仅可预约尚未开始的时段</p>
      <div class="booking-query-status"><p role="${error||slotError?'alert':'status'}">${esc(message)}</p>${button(error?'重试加载':'重新查询',error?'booking-refresh':'booking-slots','secondary',error||slotError?'':'hidden')}</div>
      <div class="booking-slots" aria-label="可用时段" aria-busy="${slotsLoading}">${displayedSlots.map(s=>{const past=s.past||!!s.start_at&&Date.parse(s.start_at)<=now();const text=queryBlocked?'待查询':!s.start_at?'待查询':past?'已开始':s.available?'可预约':'已被预约';const label=s.start_at?range(s):`${String(s.hour).padStart(2,'0')}:00–${String(s.hour+1).padStart(2,'0')}:00`;return `<button class="booking-slot ${selected?.start_at===s.start_at?'selected':''}" data-action="booking-slot" data-start="${esc(s.start_at)}" aria-pressed="${selected?.start_at===s.start_at}" aria-label="${esc(label)} ${text}" ${blocked||queryBlocked||past||!s.available?'disabled':''}><strong>${esc(label)}</strong><small>${text}</small></button>`;}).join('')}</div>
      <div class="booking-selection-foot"><p>${snapshot?'上次提交结果尚未确认，请用原请求重试。':selected?`已选 ${esc(bookingDate(selected.start_at))} ${esc(range(selected))}`:'选择一个可用时段，再核对预约。'}</p>${button(snapshot?'重试原预约':'核对预约',snapshot?'booking-confirm':'booking-review','primary',busy||(!selected&&!snapshot)||(!snapshot&&queryBlocked)?'disabled':'')}</div>`;
    const listPending=recordsLoading||(!recordsLoaded&&!listError);
    const listMessage=listError||(listPending?(recordsLoaded?'正在刷新预约记录…':'正在加载预约记录…'):'');
    // A failed read must not erase the last successful records. An initial empty
    // array is meaningful only after the server actually returned it successfully.
    const mine=records.length?`<div class="surface booking-records">${records.map(r=>`<article class="booking-record"><div><h3>${esc(r.resource_name)}</h3><p>${esc(bookingDate(r.start_at))} · ${esc(range(r))}（北京时间）</p><small>${esc(r.id)}</small></div><div class="booking-record-actions">${statusBadge(r.status,labels)}${r.status==='confirmed'&&Date.parse(r.start_at)>now()?button('取消预约','booking-cancel','secondary',`data-id="${esc(r.id)}" ${busy?'disabled':''}`):''}</div></article>`).join('')}</div>`:recordsLoaded&&!listPending&&!listError?emptyState('clock','还没有预约','选一个喜欢的空间，为计划留好时间。'):'';
    return `<div class="booking-shell"><div class="page-heading"><div class="booking-intro-copy"><span class="eyebrow">Campus spaces / 03</span><h1><span>给计划，</span><span>留一片空间。</span></h1><p>运动、讨论，为你的校园日常留好时间。</p></div></div><div class="booking-receipt" ${success?'':'hidden'}>${result}</div><section class="surface booking-selection" aria-label="选择预约时段" aria-busy="${loading||slotsLoading||busy}">${selection}</section><section class="booking-my" id="booking-my"><div class="panel-head"><h2 tabindex="-1">我的预约</h2>${button('刷新预约','booking-refresh','secondary',loading||busy||recordsLoading?'disabled':'')}</div><div class="booking-my-content" aria-busy="${listPending}"><div class="booking-list-status" ${listMessage?'':'hidden'}><p class="${listError?'field-message':''}" role="${listError?'alert':'status'}">${esc(listMessage)}</p></div>${mine}</div></section></div>`;
  }
  async function confirm(control) {
    if(busy||actor?.role!=='student'||(!selected&&!snapshot)||(!snapshot&&(loading||slotsLoading||slotError||error)))return;
    if(!snapshot) snapshot=Object.freeze({request_id:makeRequestId(),resource_id:resourceId,start_at:selected.start_at});
    const token=epoch;
    busy=true;control.disabled=true;control.textContent='正在预约…';
    try {
      const record=await request('/api/bookings',{body:snapshot});
      if(token!==epoch)return;
      success=record;snapshot=null;selected=null;closeDialog();update();notify(record.status==='cancelled'?'原预约已取消，可使用新请求重新预约。':'预约成功。');
      await Promise.all([refreshRecords(),loadSlots()]);
    } catch(e) {
      if(token!==epoch)return;
      const known=[400,401,403,404,409,422].includes(e.status);
      const message=e.status===409?'这一时段已被预约或已开始，请重新查询选择。':known?'预约未完成，请重新核对场地、日期及登录状态。':'暂时无法确认预约结果，请用原请求重试。';
      if(known){snapshot=null;selected=null;closeDialog();await loadSlots();}
      else {const node=root.getElementById('booking-confirm-error');if(node)node.textContent=message;}
      failure(e,token,message);
    } finally {if(token===epoch){busy=false;control.disabled=false;control.textContent='确认预约';update();}}
  }
  root.addEventListener('click',async event=>{
    const control=event.target.closest('[data-action^="booking-"]');if(!control)return;
    const {action,id}=control.dataset;
    if(action==='booking-mine'){root.getElementById('booking-my')?.scrollIntoView({behavior:'auto',block:'start'});root.querySelector('#booking-my h2')?.focus();return;}
    if(busy)return;
    if(action==='booking-confirm'){await confirm(control);return;}
    if(action==='booking-refresh'){await start();return;}
    if(action==='booking-slots'){await loadSlots();return;}
    if(action==='booking-cancel') {
      const record=records.find(r=>r.id===id);if(!record||record.status!=='confirmed')return;
      openDialog(`<div class="booking-dialog"><div class="dialog-heading"><div><span class="eyebrow">取消预约</span><h2 id="dialog-title">释放这个时段？</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭取消核对">${icon('close')}</button></div><div class="dialog-content"><p>${esc(record.resource_name)} · ${esc(bookingDate(record.start_at))} ${esc(range(record))}</p><p>取消后，其他同学可以预约这个时段。</p><p id="booking-cancel-error" class="field-message" role="alert"></p></div><div class="dialog-actions">${button('确认取消','booking-cancel-confirm','secondary',`data-id="${esc(id)}"`)}</div></div>`);return;
    }
    if(action==='booking-cancel-confirm') {
      const token=epoch;busy=true;control.disabled=true;control.textContent='正在取消…';
      try{await request(`/api/bookings/${encodeURIComponent(id)}/cancel`,{body:{}});if(token!==epoch)return;closeDialog();notify('预约已取消，时段已释放。');success=null;await Promise.all([refreshRecords(),loadSlots()]);}
      catch(e){if(token===epoch){const node=root.getElementById('booking-cancel-error');if(node)node.textContent=e.status===409?'时段已开始，不能取消。':'取消结果尚未确认，请重试或刷新预约。';failure(e,token,'取消未完成，请重试或刷新预约。');}}
      finally{if(token===epoch){busy=false;control.disabled=false;control.textContent='确认取消';update();}}return;
    }
    if(snapshot)return;
    if(action==='booking-resource'){resourceId=id;selected=null;await loadSlots();}
    else if(action==='booking-date'){date=control.dataset.date;selected=null;await loadSlots();}
    else if(action==='booking-slot'&&!slotsLoading&&!slotError&&!loading&&!error){selected=slots.find(s=>s.start_at===control.dataset.start&&s.available&&!s.past&&Date.parse(s.start_at)>now())||null;update();}
    else if(action==='booking-review'&&selected&&!slotsLoading&&!slotError&&!loading&&!error)openDialog(confirmationHTML());
    else if(action==='booking-again'){success=null;selected=null;update();}
  });
  return {setIdentity,start,pageHTML,isBusy:()=>busy};
}
