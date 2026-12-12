import { escapeHTML as esc, icon, refreshButton } from './components.js';
import { pilotRequest } from './repair-api.js';
import {t, getLanguage, copy, copyAttrs, copyBinding, hasCopy, bindCopy, dateCopy, formatTime, formatDateTime, formatNumber, entityCopy, entityAttrs, entityName} from './i18n.js';

export const workCapabilities = ['academic_admin','resource_admin','repair_staff','material_staff','account_admin'];
export function hasWorkCapability(actor, capability) {
  return actor?.role === 'staff' && (actor.permissions || actor.capabilities || []).includes(capability);
}
export const workName = (value, field='name') => getLanguage()==='en' && value?.[field+'_en'] ? value[field+'_en'] : value?.[field] || value?.id || '';
export function workField(label,name,value='',type='text',extra='') {
  return `<label class="work-field">${copy(label)}<input class="input" name="${name}" type="${type}" value="${esc(value??'')}" ${extra}></label>`;
}
export function workOption(id,label,value){
  const entity=label?.entity,controlled=typeof label==='string'&&hasCopy(label),original=entity?label.original:label?.raw??label;
  const attrs=entity?entityAttrs(entity,label.field||'name',original,label.metadata||{}):controlled?copyBinding(label):'data-i18n-preserve';
  const text=entity?entityName(entity,label.field||'name',original,label.metadata||{}):controlled?t(label):original;
  return `<option value="${esc(id)}" ${attrs} ${String(id)===String(value??'')?'selected':''}>${esc(text)}</option>`;
}
export function workSelect(label,name,value,items,extra='') {
  return `<label class="work-field">${copy(label)}<select class="input" name="${name}" ${extra}>${items.map(([id,title])=>workOption(id,title,value)).join('')}</select></label>`;
}
export function workHeader(title,description,action) {
  return `<div class="page-heading"><div><h1 tabindex="-1">${copy(title)}</h1><p>${copy(description)}</p></div><div class="work-heading-actions"><a class="text-link" href="#workspace">${icon('back')} ${copy('work.workspace.back_to_workspace')}</a>${action?refreshButton(t('work.workspace.refresh_details'),action,copyAttrs('aria-label','work.workspace.refresh_details')+' '+copyAttrs('title','work.workspace.refresh_details')):''}</div></div>`;
}

// A shared read/write lifecycle for the new work pages. Reads never discard a
// draft or resolve an unknown write by guessing from a newer version. Retrying
// an unknown operation reuses its immutable path, payload and request key.
export function createWorkState({root,selector,request=pilotRequest,notify=()=>{},capability,render,read}) {
  let actor=null,epoch=0,readTicket=0,loading=false,busy=false,mounted=false;
  let loaded=false,data=null,error='',pending=null,conflicts=[];
  const allowed=()=>hasWorkCapability(actor,capability);
  function update() {
    if(!mounted)return;
    const host=root.querySelector?.(selector);if(!host||!root.createElement)return;
    const focus=root.activeElement,owned=host.contains?.(focus),name=owned?focus.name:null;
    const action=owned?focus.dataset?.action:null,id=owned?focus.dataset?.id:null;
    const heading=owned&&focus.tagName==='H1',view=root.defaultView||globalThis.window;
    const position=Number.isFinite(view?.scrollY)?{top:view.scrollY,left:view.scrollX,behavior:'instant'}:null;
    const selection=owned&&typeof focus.selectionStart==='number'?[focus.selectionStart,focus.selectionEnd]:null;
    const template=root.createElement('template');template.innerHTML=render();
    host.replaceWith(template.content.firstElementChild);
    const next=heading?root.querySelector(`${selector} h1`):name?root.querySelector(`${selector} [name="${name}"]`):action?Array.from(root.querySelectorAll?.(`${selector} [data-action="${action}"]`)||[]).find(node=>!id||node.dataset.id===id):null;
    if(next&&!next.disabled){next.focus?.({preventScroll:true});if(selection)next.setSelectionRange?.(...selection);}
    if(position)view.scrollTo?.(position);
  }
  async function load() {
    if(!allowed()||busy||loading)return;
    const token=epoch,ticket=++readTicket;loading=true;error='';update();
    try {const result=await read(request);if(token!==epoch||ticket!==readTicket)return;data=result;loaded=true;}
    catch(e){if(token!==epoch||ticket!==readTicket)return;error=(e.status===403?'work.workspace.this_account_does_not_have_the_required_work_permission':loaded?'work.workspace.loading_failed_existing_details_are_retained_and_may_be_outdated':'work.workspace.details_could_not_be_loaded_try_again');}
    finally {if(token===epoch&&ticket===readTicket){loading=false;update();}}
  }
  async function write(path,body,onSuccess=()=>{}) {
    if(!allowed()||busy)return false;
    const token=epoch,wasPending=Boolean(pending);
    if(!pending)pending={path,body:structuredClone(body)};
    busy=true;error='';conflicts=[];update();
    try {
      const result=await request(pending.path,{body:pending.body});if(token!==epoch)return false;
      pending=null;onSuccess(result);notify(t('work.workspace.operation_saved'));return true;
    }catch(e){
      if(token!==epoch)return false;
      const unknown=!Number.isInteger(e.status)||e.status>=500||(wasPending&&e.status===409);
      if(!unknown)pending=null;
      conflicts=Array.isArray(e.conflicts)?e.conflicts:[];
      error=(unknown?'work.workspace.the_save_result_is_unconfirmed_original_details_and_request_are_retained_retry_the_original_operation':e.status===409?'work.workspace.a_version_or_time_conflict_occurred_your_edits_are_retained_check_the_latest_details':e.status===403?'work.workspace.this_account_does_not_have_the_required_work_permission':'work.workspace.saving_failed_check_your_entries_and_retry');
      return false;
    }finally {if(token===epoch){busy=false;update();}}
  }
  return {get actor(){return actor;},get data(){return data;},get loaded(){return loaded;},get loading(){return loading;},get busy(){return busy;},get pending(){return pending;},get error(){return error;},get conflicts(){return conflicts;},allowed,update,load,write,
    mount(){mounted=true;update();return load();},leave(){mounted=false;},isBusy:()=>busy,hasPending:()=>busy||Boolean(pending),
    setIdentity(next){if(actor?.account_id===next?.account_id&&actor?.role===next?.role){actor=next;return false;}actor=next;epoch++;readTicket++;loading=false;busy=false;loaded=false;data=null;pending=null;error='';conflicts=[];update();return true;}
  };
}
export function workStatus(state, retry) {
  return `<p class="work-status" role="${state.error?'alert':'status'}">${state.error?copy(state.error):!state.loaded?copy('work.workspace.loading_details'):state.busy?copy('work.workspace.saving'):''}</p>${state.conflicts?.length?`<section class="work-warning"><h3>${copy('work.workspace.conflicts.title')}</h3>${state.conflicts.map(c=>`<p>${copy({lesson:'work.workspace.scheduled_class',booking:'work.workspace.booking',maintenance:'work.workspace.maintenance_block'}[c.kind]||'work.workspace.existing_occupancy')} · <span data-i18n-preserve>${esc(c.resource_id)}</span> · ${esc(c.start_at)} – ${esc(c.end_at)}</p>`).join('')}<p>${copy('work.workspace.adjust_the_plan_and_save_again_no_other_event_is_cancelled_or_moved_automatically')}</p></section>`:''}${state.pending?`<aside class="work-unknown"><p>${copy('work.workspace.result_unknown_original_operation_details_are_retained_refreshing_does_not_change_the_request')}</p><button class="btn secondary" type="button" data-action="${retry}">${copy('work.workspace.retry_original_operation')}</button></aside>`:''}`;
}

export function createWorkspaceUI({root=globalThis.document,request=pilotRequest}={}) {
  let actor=null,mounted=false,ticket=0,loading=false,failed=false,queue=null;
  const canRepair=()=>hasWorkCapability(actor,'repair_staff');
  const canReview=()=>hasWorkCapability(actor,'material_staff');
  const canRead=()=>canRepair()||canReview();
  const isCount=value=>Number.isSafeInteger(value)&&value>=0;
  function queueHTML(){
    if(!canRead())return '';
    const detail=(label,count)=>`<span class="work-queue-count">${copy(label)} <strong>${esc(formatNumber(count))}</strong></span>`;
    const row=(link,label,items)=>`<a class="work-queue-row" href="#${link}"><span>${copy(label)}</span><span class="work-queue-counts">${items}</span>${icon('chevron')}</a>`;
    return `<section class="surface work-queue" aria-labelledby="work-queue-title"><header><h2 id="work-queue-title">${copy('work.queue.title')}</h2>${refreshButton(t('work.queue.refresh'),'workspace-queue-refresh',copyAttrs('aria-label','work.queue.refresh')+' '+copyAttrs('title','work.queue.refresh')+` aria-disabled="${loading}"`)}</header><div class="work-queue-summary" aria-busy="${loading}">${failed?`<p role="alert">${copy('work.queue.failed')}</p>`:!queue?`<p role="status">${copy('work.queue.loading')}</p>`:`${canRepair()&&queue.repair?row('staff-repair','work.queue.open_repairs',detail('work.queue.repair_pending',queue.repair.pending)+detail('work.queue.repair_working',queue.repair.working)):''}${canReview()&&queue.material?row('staff-admin','work.queue.open_materials',detail('work.queue.material_pending',queue.material.pending)):''}`}</div></section>`;
  }
  function updateQueue(){
    if(!mounted)return;
    const host=root.getElementById?.('workspace-queue');if(!host)return;
    const focus=root.activeElement?.dataset?.action==='workspace-queue-refresh'&&host.contains?.(root.activeElement);
    host.innerHTML=queueHTML();
    if(focus)host.querySelector?.('[data-action="workspace-queue-refresh"]')?.focus({preventScroll:true});
  }
  async function load(){
    if(!mounted||!canRead()||loading)return;
    const owner=++ticket;queue=null;failed=false;loading=true;updateQueue();
    try {
      const data=await request('/api/workspace/queue');if(owner!==ticket||!mounted)return;
      if(canRepair()&&(!isCount(data?.repair?.pending)||!isCount(data?.repair?.working))||
        canReview()&&!isCount(data?.material?.pending))throw Error('Invalid work queue');
      queue={...(canRepair()?{repair:data.repair}:{}),...(canReview()?{material:data.material}:{})};
    }catch{if(owner===ticket&&mounted)failed=true;}
    finally{if(owner===ticket&&mounted){loading=false;updateQueue();}}
  }
  root?.addEventListener?.('click',event=>{if(event.target.closest?.('[data-action="workspace-queue-refresh"]'))load();});
  const entries=[
    ['academic_admin','book','work.workspace.teaching_workspace','work.workspace.classes_courses_schedules_assignments_and_quizzes','academic-admin'],
    ['resource_admin','users','work.workspace.resource_management','work.workspace.manage_specific_venues_classrooms_and_shared_occupancy','resource-admin'],
    ['repair_staff','tool','work.workspace.repair_handling','work.workspace.review_faults_and_locations_then_update_progress','staff-repair'],
    ['material_staff','file','work.workspace.application_review','work.workspace.review_applications_and_purposes_then_approve_or_return_them','staff-admin'],
    ['account_admin','user','work.workspace.work_accounts','work.workspace.create_authorise_and_deactivate_work_accounts','account-admin']
  ];
  function html(){const visible=entries.filter(([cap])=>hasWorkCapability(actor,cap));return `<div class="workspace-shell"><div class="page-heading"><div><h1>${copy('work.workspace.keep_campus_work_organised')}</h1><p>${copy('work.workspace.only_your_authorised_workspace_entries_are_shown')}</p></div></div>${!actor?`<section class="surface work-panel"><p>${copy('work.workspace.sign_in_with_a_work_account')}</p><a class="btn primary" href="#login">${copy('work.workspace.go_to_login')}</a></section>`:!visible.length?`<section class="surface work-panel"><p>${copy('work.workspace.this_account_has_no_workspace_permissions')}</p><a class="text-link" href="#home">${copy('work.workspace.back_to_home')}</a></section>`:`<div id="workspace-queue">${queueHTML()}</div><div class="workspace-entries">${visible.map(([cap,symbol,title,description,route])=>`<a class="surface workspace-entry" href="#${route}" data-capability="${cap}"><span class="workspace-signature" aria-hidden="true">${icon(symbol)}</span><div><h2>${copy(title)}</h2><p>${copy(description)}</p></div>${icon('chevron')}</a>`).join('')}</div>`}</div>`;}
  const scope=value=>JSON.stringify([value?.account_id,value?.role,hasWorkCapability(value,'repair_staff'),hasWorkCapability(value,'material_staff')]);
  return {html,mount(){mounted=true;return load();},leave(){mounted=false;ticket++;loading=false;queue=null;failed=false;},
    setIdentity(next){const changed=scope(next)!==scope(actor);actor=next;if(changed){ticket++;queue=null;failed=false;loading=false;updateQueue();}},
    isBusy:()=>false,hasPending:()=>false};
}
