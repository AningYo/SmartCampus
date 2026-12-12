import {t,copy,copyAttrs,copyBinding,dateCopy,formatDate,translateError,entityCopy,entityName} from './i18n.js';
import {copyId as studentCopyId} from './locales/student.js';
import { pilotRequest } from './repair-api.js';
import { mergeHomeFields } from './home-fields.js';
import { escapeHTML as esc, icon, button as baseButton, statusBadge as baseStatusBadge, filterTabs as baseFilterTabs, emptyState as baseEmptyState } from './components.js';

export const administrationMaterials = Object.freeze({enrollment:'在读证明',transcript:'成绩单',status:'学籍证明'});
const states={review:t("student.administration.awaiting_review"),approved:t("student.administration.approved"),returned:t("student.administration.returned")};
export const administrationDate=value=>formatDate(value,"datetime");
export function administrationErrors(fields) {
  return {material:Object.values(administrationMaterials).includes(fields.material)?'':t("student.administration.choose_a_document_type"),
    language:['中文','英文'].includes(fields.language)?'':t("student.administration.choose_a_document_language"),
    purpose:fields.purpose.trim().length>=2&&fields.purpose.trim().length<=100&&!fields.purpose.includes('\0')?'':t("student.administration.enter_an_application_purpose_using_2_100_characters")};
}

// Patch only task-owned regions. Preserve focused inputs, selection and open details.
function patch(before,after) {
  if(before.nodeType!==after.nodeType||before.nodeName!==after.nodeName){before.replaceWith(after.cloneNode(true));return;}
  if(before.nodeType===3){if(before.nodeValue!==after.nodeValue)before.nodeValue=after.nodeValue;return;}
  if(before.nodeType!==1)return;
  for(const a of [...before.attributes])if(!after.hasAttribute(a.name)&&!(before.tagName==='DETAILS'&&a.name==='open'))before.removeAttribute(a.name);
  for(const a of [...after.attributes])if(before.getAttribute(a.name)!==a.value)before.setAttribute(a.name,a.value);
  if(['INPUT','TEXTAREA'].includes(before.tagName)){if(before.value!==after.value)before.value=after.value;return;}
  if(before.tagName==='SELECT'){if(before.value!==after.value)before.value=after.value;return;}
  const old=[...before.childNodes],next=[...after.childNodes];
  for(let i=0;i<Math.max(old.length,next.length);i++){
    if(!next[i])old[i].remove();else if(!old[i])before.append(next[i].cloneNode(true));else patch(old[i],next[i]);
  }
}

export function createAdministrationUI({root=globalThis.document,request=pilotRequest,notify=()=>{},
  openDialog=()=>{},closeDialog=()=>{},navigate=()=>{},onUnauthorized=()=>{},
  onHomeUpdate=()=>{},onHomeChange=()=>{},
  currentView=()=>globalThis.location?.hash||'',
  makeRequestId=()=>globalThis.crypto.randomUUID()}={}) {
  let identity=null,owner=null,epoch=0,readVersion=0,parseVersion=0,detailVersion=0;
  let records=[],loaded=false,loading=false,listError='',filter='all',search='';
  let draft=null,returned=null,success=null,formError='',fieldErrors={},busy=false,snapshot=null;
  let original='',parseLoading=false,parseError='',matchResult=null;
  let detail=null,detailId=null,detailError='',detailLoading=false,reviewNote='',reviewBlocked=false;
  let atHome=false,homeText='',incomingText='';
  let fieldRevision=0,fieldEdits={};
  const node=id=>root.getElementById?.(id)||root.querySelector?.(`#${id}`);
  const student=()=>identity?.role==='student';
  function cancelDetail(){detailVersion++;detailId=null;detailLoading=false;}
  globalThis.addEventListener?.('hashchange',cancelDetail);
  node('dialog')?.addEventListener?.('close',cancelDetail);
  function updateRegion(selector,html) {
    const current=root.querySelector?.(selector);if(!current||!root.createElement)return;
    const container=root.createElement('div');container.innerHTML=html;
    const next=container.querySelector(selector);if(next)patch(current,next);
  }
  function update() {
    if(atHome) { updateRegion('#adm-home',homeHTML()); onHomeUpdate(); }
    updateRegion('#adm-workspace',workspaceHTML());
    updateRegion('#adm-list-content',listContentHTML());
    const input=node('adm-original');if(input&&input.value!==original&&root.activeElement!==input)input.value=original;
    const parseButton=node('adm-match-button');if(parseButton){parseButton.disabled=parseLoading||busy||!!snapshot;setSystem(parseButton,parseLoading?t("student.repair_pilot.understanding_your_request"):t("student.administration.find_documents"));}
    const catalogInput=root.querySelector?.('#admin-query input[name="query"]');
    if(catalogInput){if(catalogInput.value!==original&&root.activeElement!==catalogInput)catalogInput.value=original;catalogInput.readOnly=busy||!!snapshot;}
    const catalogButton=root.querySelector?.('#admin-query button[type="submit"]');
    if(catalogButton){catalogButton.disabled=parseLoading||busy||!!snapshot;setSystem(catalogButton,parseLoading?t("student.repair_pilot.understanding_your_request"):t("student.administration.find_documents"));}
  }
  function updateDialog() {if(detailId)updateRegion('.adm-dialog',detailHTML());}
  function unauthorized(error) {if(error.status===401){onUnauthorized();return true;}return false;}
  function setIdentity(next,forget=false) {
    const key=next?.account_id||next?.id||null;
    if(owner===key&&!forget){identity=next;return;}
    if(detailId)closeDialog();
    owner=key;identity=next;epoch++;readVersion++;parseVersion++;detailVersion++;
    records=[];loaded=false;loading=false;listError='';draft=null;returned=null;success=null;
    snapshot=null;busy=false;formError='';fieldErrors={};original='';parseError='';parseLoading=false;matchResult=null;
    detail=null;detailId=null;detailError='';detailLoading=false;reviewNote='';reviewBlocked=false;filter='all';search='';
    homeText='';incomingText='';
    update();
  }
  function homeHTML() {
    if(!student())return `<div id="adm-home" class="administration-shell"><p>${copy("student.administration.sign_in_with_a_student_account_to_apply_for_documents")}</p></div>`;
    const conflict=incomingText?`<section class="surface panel-pad"><h3>${copy("student.administration.an_existing_document_application_needs_verification")}</h3><p>${rawHTML(incomingText)}</p><div class="adm-choice-actions">${button(t("student.repair_pilot.continue_current_activity"),'adm-home-keep')}${button(t("student.repair_pilot.use_new_request"),'adm-home-replace','secondary',busy||snapshot?'disabled':'')}</div>${snapshot?`<p>${copy("student.administration.retry_the_original_application_before_continuing")}</p>`:''}</section>`:'';
    const descriptions={enrollment:t("student.administration.documents_for_current_enrolment"),transcript:t("student.administration.course_and_grade_documents"),status:t("student.administration.student_status_documents")};
    const choices=!draft&&!success&&(!matchResult||['out_of_scope','invalid_input'].includes(matchResult.status))?`<section class="adm-material-picker" ${copyAttrs("aria-label","student.administration.choose_a_document")}><h3>${copy("student.administration.which_document_do_you_need")}</h3><p>${copy("student.administration.choose_a_document_then_add_its_purpose_and_language")}</p><div class="adm-material-options">${Object.entries(administrationMaterials).map(([id,title])=>`<button type="button" class="adm-material-option" data-action="adm-choose" data-service="${id}" ${busy||snapshot?'disabled':''}><span class="adm-material-symbol">${icon('file')}</span><span class="adm-material-copy"><strong>${systemHTML(title)}</strong><small>${systemHTML(descriptions[id])}</small></span>${icon('chevron')}</button>`).join('')}</div></section>`:'';
    return `<div id="adm-home" class="administration-shell adm-home-card${draft?' has-application-draft':''}">${conflict}${matchResultHTML()}${choices}${formHTML()}${parseError||(!draft&&!success&&original&&!parseLoading)?matchHTML(false):''}${listError?`<p class="field-message" role="alert">${copy("student.administration.record_updates_failed_the_displayed_submission_result_remains_valid")}</p>`:''}</div>`;
  }
  function applyPlan(plan,since=fieldRevision) {
    if(!student()||busy||snapshot||!plan||['out_of_scope','invalid_input'].includes(plan.status))return false;
    const fields={...plan.fields};if(fields.service)fields.material=administrationMaterials[fields.service]||'';
    draft=mergeHomeFields(draft||{material:'',language:'',purpose:''},{...plan,fields},fieldEdits,since);
    for(const key of plan.uncertain_fields||[]) {
      const name=key==='service'?'material':key;
      if(name in draft&&!(fieldEdits[name]>since))draft[name]='';
    }
    matchResult={...plan,...plan.fields,service:plan.fields?.service||Object.keys(administrationMaterials).find(k=>administrationMaterials[k]===draft.material)};
    success=null;formError='';fieldErrors={};parseError='';parseLoading=false;update();return true;
  }
  async function openHome({text='',id,mode,plan,editVersion}={}) {
    atHome=true;
    if(!student()){update();return;}
    if(id&&mode==='detail'){
      const token=epoch;await openDetail(id);
      if(token===epoch&&atHome&&plan?.action==='resubmit'&&detail?.id===id&&detail.status==='returned'&&!busy&&!snapshot){
        returned=detail;draft={material:detail.material,language:detail.language,purpose:detail.purpose};
        applyPlan(plan,editVersion);returnToEditableApplication();
      }
      return;
    }
    if(plan?.action==='correct'){applyPlan(plan,editVersion);return;}
    text=text.trim();
    if(!text||text===homeText){update();return;}
    if(busy||snapshot||draft||(original&&!success)){incomingText=text;update();return;}
    homeText=text;success=null;original=text;update();
    if(plan){applyPlan(plan,editVersion);return;}
    await match(text);
  }
  function leaveHome(){syncFields();atHome=false;parseVersion++;parseLoading=false;readVersion++;loading=false;detailVersion++;detailLoading=false;incomingText='';}
  function cancelHomeParsing(){
    if(!atHome||!parseLoading)return;
    parseVersion++;parseLoading=false;parseError=t("student.administration.parsing_cancelled_original_text_remains_retry_or_select_a_document");update();
  }
  async function start() {
    if(!identity)return;
    const token=epoch,version=++readVersion;loading=true;listError='';update();
    try {
      const response=await request('/api/administration/applications');
      if(token!==epoch||version!==readVersion)return;
      if(!Array.isArray(response))throw new Error('Invalid applications response');
      records=response;loaded=true;
    } catch(error) {
      if(token!==epoch||version!==readVersion)return;
      if(!unauthorized(error))listError=loaded?t("student.administration.update_failed_previous_information_is_shown_and_may_be_outdated"):t("student.administration.applications_could_not_load_try_again");
    } finally {if(token===epoch&&version===readVersion){loading=false;update();}}
  }
  function choose(service,prefill={}) {
    if(!student()||busy||snapshot)return false;
    const material=administrationMaterials[service]||service;
    if(!Object.values(administrationMaterials).includes(material))return false;
    parseVersion++;parseLoading=false;matchResult=null;parseError='';returned=null;success=null;
    draft={material,language:prefill.language===null?'':prefill.language||'中文',purpose:prefill.purpose||''};
    formError='';fieldErrors={};update();
    node('adm-purpose')?.focus?.();return true;
  }
  async function match(text) {
    if(!student()||busy||snapshot||parseLoading)return null;
    original=text;const version=++parseVersion,token=epoch;
    if(!text.trim()||text.length>500){parseError=t("student.administration.describe_the_document_or_service_purpose_using_1_500_characters");parseLoading=false;update();return null;}
    parseLoading=true;parseError='';matchResult=null;update();
    try {
      const result=await request('/api/administration/matches',{body:{text,request_version:version}});
      if(token!==epoch||version!==parseVersion)return null;
      if(result.request_version!==undefined&&result.request_version!==version)throw new Error('Unexpected match version');
      matchResult=result;
      if(result.service&&['ready','needs_review'].includes(result.status)) {
        draft={material:administrationMaterials[result.service]||'',language:result.language||'',purpose:result.purpose||''};
        returned=null;success=null;formError='';fieldErrors={};
      }
      update();return result;
    } catch(error) {
      if(token!==epoch||version!==parseVersion)return null;
      if(!unauthorized(error))parseError=error.status===429?t("student.administration.too_many_parsing_requests_try_later_or_select_a_document_directly"):t("student.administration.online_parsing_is_unavailable_original_text_remains_retry_or_select_a_document");
      update();return null;
    } finally {if(token===epoch&&version===parseVersion){parseLoading=false;update();}}
  }
  function matchResultHTML() {
    let content='';
    if(parseLoading)content=`<p role="status">${copy("student.administration.organising_document_requirements")}</p>`;
    else if(parseError)content=`<p class="field-message" role="alert">${systemHTML(parseError)}</p>`;
    else if(matchResult) {
      if(matchResult.status==='out_of_scope')content=`<p role="status">${copy("student.administration.only_enrolment_certificates_transcripts_and_student_status_certificates_are_supported_or")}</p>`;
      else if(matchResult.status==='invalid_input')content=`<p role="status">${copy("student.administration.describe_the_required_document_or_service_purpose_original_text_remains")}</p>`;
      else if(!matchResult.service)content=`<p>${copy("student.administration.confirm_the_document_type_for_this_application")}</p><div class="adm-choice-actions">${(matchResult.candidates?.length?matchResult.candidates:Object.keys(administrationMaterials)).filter(s=>administrationMaterials[s]).map(s=>button(esc(administrationMaterials[s]),'adm-choose','secondary',`data-service="${s}"`)).join('')}</div>`;
      else content=`<p class="adm-ready-status" role="status">${copy("student.administration.details_organised_review_and_complete_the_information_below")}</p>`;
    }
    return `<div id="adm-match-result" class="administration-shell adm-match-result" aria-live="polite">${content}${original&&content&&!parseLoading?`<details class="adm-original"><summary>${copy("student.repair_pilot.original_description")}</summary><p>${rawHTML(original)}</p></details>`:''}</div>`;
  }
  function matchHTML(includeResult=true) {
    if(!student())return '';
    return `<div class="administration-shell"><form id="adm-match-form" class="surface adm-match-form"><label for="adm-original">${copy("student.administration.describe_the_required_document_or_purpose")}</label><div class="adm-match-controls"><input id="adm-original" class="input" name="text" maxlength="500" ${copyAttrs("placeholder","student.administration.for_example_i_need_an_enrolment_certificate_for_my_internship")} value="${esc(original)}" ${snapshot||busy?'readonly':''}><button class="btn secondary" id="adm-match-button" type="submit" ${parseLoading||snapshot||busy?'disabled':''}>${systemHTML(parseLoading?t("student.repair_pilot.understanding_your_request"):t("student.administration.find_documents"))}</button></div><small>${copy("student.administration.we_organise_document_requirements_you_still_review_and_confirm_the_application")}</small></form>${includeResult?matchResultHTML():''}</div>`;
  }
  function hint(field) {
    if(fieldErrors[field])return fieldErrors[field];
    const aiField=field==='material'?'service':field;
    if(matchResult?.uncertain_fields?.includes(aiField))return t("student.administration.review_and_clarify_this_field");
    if(matchResult?.missing_fields?.includes(aiField)&&!draft?.[field])return t("student.administration.complete_this_field");
    return '';
  }
  function formHTML() {
    let content='';
    if(student()&&success)content=`<section class="surface adm-success"><h3 tabindex="-1" id="adm-success-title">${icon('check')} ${copy("student.administration.application_submitted")}</h3><p>${copy("student.administration.awaiting_staff_review")}</p><p>${systemHTML(success.material)} · ${dateCopy(success.updated_at)}</p><div class="adm-choice-actions">${button(t("student.repair_pilot.view_progress"),'adm-detail','primary',`data-id="${esc(success.id)}"`)}${button(t("student.administration.continue_application"),'adm-new','secondary')}</div></section>`;
    else if(student()&&draft) {
      const errors=administrationErrors(draft),lock=busy||!!snapshot;
      content=`<form id="adm-application-form" class="surface adm-application-form" aria-busy="${busy}"><div class="adm-form-heading"><h3>${systemHTML(returned?t("student.administration.edit_and_resubmit"):t("student.administration.review_application_details"))}</h3><p>${copy("student.administration.applicant")}${entityCopy("demo_account."+identity.username,"name",identity.display_name||identity.name||identity.username||t("student.repair_pilot.students"))}<span class="adm-caption">${identity.username?` · ${esc(identity.username)}`:''}</span></p></div>${returned?`<p class="adm-return-note">${copy("student.administration.return_reason")}${esc(returned.history?.filter(h=>h.to_status==='returned').at(-1)?.note||t("student.administration.view_review_history"))}</p>`:''}<fieldset ${lock?'disabled':''}><div class="adm-form-grid"><div class="field"><label for="adm-material">${copy("student.administration.document_type")}</label><select id="adm-material" name="material" class="input" aria-describedby="adm-hint-material"><option value="" ${copyBinding("student.administration.choose_a_document_d8b9a8")}>${t("student.administration.choose_a_document_d8b9a8")}</option>${Object.values(administrationMaterials).map(m=>`<option value="${esc(m)}" ${draft.material===m?'selected':''} ${copyBinding(studentCopyId(m))}>${esc(t(studentCopyId(m)))}</option>`).join('')}</select><small id="adm-hint-material" class="field-message">${systemHTML(hint('material'))}</small></div><div class="field"><label for="adm-language">${copy("student.administration.document_language")}</label><select id="adm-language" name="language" class="input" aria-describedby="adm-hint-language"><option value="" ${copyBinding("student.administration.choose_a_language")}>${t("student.administration.choose_a_language")}</option>${['中文','英文'].map(l=>`<option value="${esc(l)}" ${draft.language===l?'selected':''} ${copyBinding(studentCopyId(l))}>${esc(t(studentCopyId(l)))}</option>`).join('')}</select><small id="adm-hint-language" class="field-message">${systemHTML(hint('language'))}</small></div><div class="field adm-field-wide"><label for="adm-purpose">${copy("student.administration.application_purpose")}</label><textarea id="adm-purpose" name="purpose" class="input" rows="3" maxlength="100" aria-describedby="adm-hint-purpose">${esc(draft.purpose)}</textarea><small id="adm-hint-purpose" class="field-message">${systemHTML(hint('purpose'))}</small></div></div></fieldset><section class="adm-precheck" ${copyAttrs("aria-label","student.administration.field_validation")}><h4>${copy("student.administration.field_validation")}</h4><ul>${[['material',t("student.administration.supported_document_types")],['language',t("student.administration.chinese_or_english")],['purpose',t("student.administration.purpose_2_100_characters")]].map(([field,label])=>`<li>${icon(errors[field]?'info':'check')}<span>${systemHTML(label)}</span><span>${systemHTML(errors[field]?t("student.administration.needs_information"):t("student.administration.provided"))}</span></li>`).join('')}</ul><p>${copy("student.administration.only_entered_fields_are_checked_staff_decides_approval_no_real_school_certificates_are_i")}</p></section><p id="adm-form-error" class="field-message" role="alert">${systemHTML(formError)}</p>${studentCopyId(formError)==="student.administration.an_open_application_exists_or_the_original_status_changed_view_the_existing_application_"?button(t("student.administration.view_existing_application"),'adm-show-records','secondary'):''}<div class="adm-form-actions">${snapshot?`<span>${copy("student.administration.the_previous_result_is_unconfirmed_retry_the_original_details")}</span>`:button(t("student.administration.cancel_editing"),'adm-discard','ghost',busy?'disabled':'')}<button type="submit" class="btn primary" ${busy?'disabled':''}>${systemHTML(busy?t("student.repair_pilot.submitting"):snapshot?t("student.administration.retry_original_application"):returned?t("student.administration.confirm_resubmission"):t("student.administration.confirm_application"))}</button></div></form>`;
    }
    return `<div class="adm-form-content">${content}</div>`;
  }
  function workspaceHTML() {return `<div id="adm-workspace" class="administration-shell">${matchResultHTML()}${formHTML()}</div>`;}
  function listContentHTML() {
    let state='';
    if(loading)state=loaded?t("student.administration.updating_applications"):t("student.administration.loading_applications");
    else if(listError)state=listError;
    else if(!loaded)state=t("student.administration.loading_applications");
    const rows=records.filter(r=>(filter==='all'||r.status===filter)&&(!search||`${r.material} ${r.purpose} ${r.applicant_name||''}`.includes(search)));
    return `<div id="adm-list-content" class="administration-shell" aria-busy="${loading}"><p class="adm-read-status" role="${listError?'alert':'status'}">${systemHTML(state)}</p>${!loaded?'':rows.length?`<div class="surface adm-record-list">${rows.map(r=>`<button class="adm-record-row" data-action="adm-detail" data-id="${esc(r.id)}"><span class="service-icon">${icon('file')}</span><span class="adm-record-copy"><strong>${systemHTML(r.material)} · ${esc(r.purpose)}</strong><small>${esc(identity?.role==='staff'?`${r.applicant_name||r.applicant_username} · `:'')}${dateCopy(r.updated_at)}</small></span>${statusBadge(r.status,states)}${icon('chevron')}</button>`).join('')}</div>`:emptyState('inbox',records.length?t("student.administration.no_matching_applications"):t("student.administration.no_document_applications_yet"),records.length?t("student.administration.change_the_status_or_search_criteria"):identity?.role==='staff'?t("student.administration.student_applications_will_appear_here"):t("student.administration.choose_the_required_document_from_document_services"))}</div>`;
  }
  function listHTML(staff=false) {
    if(!identity)return `<p>${copy("student.administration.sign_in_to_view_document_applications")}</p>`;
    if(staff&&identity.role!=='staff')return `<p>${copy("student.administration.only_authorised_staff_can_view_the_review_workspace")}</p>`;
    return `<section class="administration-shell adm-my-applications"><div class="panel-head"><h2>${systemHTML(staff?t("student.administration.application_review"):t("student.administration.my_document_applications"))}</h2>${button(t("student.administration.refresh_applications"),'adm-refresh','secondary')}</div><div class="adm-toolbar">${filterTabs([['all',t("student.administration.all")],['review',t("student.administration.awaiting_review")],['returned',t("student.administration.returned")],['approved',t("student.administration.approved")]],filter,'adm-filter',t("student.administration.application_status"))}<input id="adm-search" class="input" type="search" ${copyAttrs("aria-label","student.administration.search_documents_or_purposes")} ${copyAttrs("placeholder","student.administration.search_documents_or_purposes_dbc5d1")} value="${esc(search)}"></div>${listContentHTML()}</section>`;
  }
  function heading(title) {return `<div class="dialog-heading"><div><h2 id="dialog-title">${systemHTML(title)}</h2></div><button class="icon-button" data-action="close-dialog" ${copyAttrs("aria-label","student.administration.close_application_details")}>${icon('close')}</button></div>`;}
  function detailHTML() {
    if(!detail)return `<div class="adm-dialog administration-shell">${heading(t("student.administration.document_application_details"))}<div class="dialog-content"><p role="${detailError?'alert':'status'}">${systemHTML(detailError||t("student.administration.loading_application_details"))}</p>${detailError?button(t("student.profile.retry_loading"),'adm-detail-refresh','secondary'):''}</div></div>`;
    const errors=administrationErrors(detail);
    const checks=identity?.role==='staff'?`<section class="adm-precheck"><h3>${copy("student.administration.field_validation")}</h3><ul>${[['material',t("student.administration.document_type")],['language',t("student.administration.document_language")],['purpose',t("student.administration.application_purpose")]].map(([field,label])=>`<li>${icon(errors[field]?'info':'check')}${systemHTML(label)} · ${systemHTML(errors[field]?t("student.administration.needs_verification"):t("student.administration.fields_are_valid"))}</li>`).join('')}</ul><p>${copy("student.administration.only_entered_fields_are_checked_school_eligibility_is_not_determined")}</p></section>`:'';
    return `<div class="adm-dialog administration-shell">${heading(detail.material)}<div class="dialog-content"><dl class="detail-meta"><div><dt>${copy("student.administration.applicant_0a2a5c")}</dt><dd>${rawHTML(detail.applicant_name||detail.applicant_username)}</dd></div><div><dt>${copy("student.administration.status")}</dt><dd>${statusBadge(detail.status,states)}</dd></div><div><dt>${copy("student.administration.language")}</dt><dd>${systemHTML(detail.language)}</dd></div><div><dt>${copy("student.administration.updated_at")}</dt><dd>${dateCopy(detail.updated_at)}</dd></div></dl><h3>${copy("student.administration.application_purpose")}</h3><p class="adm-purpose-text">${rawHTML(detail.purpose)}</p>${checks}${detail.status==='returned'?`<div class="adm-return-note"><strong>${copy("student.administration.return_reason_405dd1")}</strong><p>${esc(detail.history?.filter(h=>h.to_status==='returned').at(-1)?.note||t("student.administration.view_review_history"))}</p></div>`:''}${detail.status==='approved'?`<div class="info-note"><p>${copy("student.administration.staff_approved_this_application_this_is_a_demo_result_no_real_school_certificate_is_issu")}</p></div>`:''}<details class="adm-history" open><summary>${copy("student.administration.application_and_review_history")}</summary><ol>${(detail.history||[]).map(h=>`<li><strong>${systemHTML(states[h.to_status])}</strong><small>${dateCopy(h.occurred_at)} · ${rawHTML(h.actor_name)}</small><p>${historyNote(h)}</p><small>${systemHTML(h.material)} · ${systemHTML(h.language)} · ${rawHTML(h.purpose)}</small></li>`).join('')}</ol></details><p class="adm-caption">${copy("student.administration.field_checks_cover_document_type_language_and_purpose_school_eligibility_requires_human_")}</p><p id="adm-detail-error" class="field-message" role="alert">${systemHTML(detailError)}</p>${detailLoading?`<p role="status">${copy("student.administration.updating_details")}</p>`:''}${identity?.role==='staff'&&detail.status==='review'?`<div class="field"><label for="adm-review-note">${copy("student.administration.review_note")}</label><textarea id="adm-review-note" class="input" rows="3" maxlength="500" ${busy?'readonly':''}>${esc(reviewNote)}</textarea><small>${copy("student.administration.approval_and_return_both_require_a_note_using_1_500_characters")}</small></div><div class="adm-choice-actions">${button(busy?t("student.administration.processing"):t("student.administration.approve"),'adm-review','primary',`data-status="approved" ${busy||reviewBlocked?'disabled':''}`)}${button(t("student.administration.return"),'adm-review','secondary',`data-status="returned" ${busy||reviewBlocked?'disabled':''}`)}</div>`:''}</div><div class="dialog-actions">${student()&&detail.status==='returned'?button(t("student.administration.edit_and_resubmit"),'adm-resubmit','primary',busy||snapshot?'disabled':''):''}${button(t("student.administration.refresh_details"),'adm-detail-refresh','secondary',busy?'disabled':'')}${button(t("student.administration.close"),'close-dialog','ghost')}</div></div>`;
  }
  async function openDetail(id,{refresh=false}={}) {
    if(!identity||busy)return;
    const token=epoch,version=++detailVersion,home=atHome,view=currentView();
    const current=()=>token===epoch&&version===detailVersion&&detailId===id&&atHome===home&&currentView()===view;
    if(!refresh){detailId=id;detail=null;detailError='';reviewNote='';reviewBlocked=false;openDialog(detailHTML());}
    detailLoading=true;updateDialog();
    try {
      const response=await request(`/api/administration/applications/${encodeURIComponent(id)}`);
      if(!current())return;
      if(!response?.history||!Array.isArray(response.history))throw new Error('Invalid application history');
      detail=response;detailError='';reviewBlocked=false;
    } catch(error) {if(current()&&!unauthorized(error))detailError=detail?t("student.administration.details_update_failed_previously_loaded_information_is_shown"):t("student.administration.application_details_are_unavailable_try_again");}
    finally {if(current()){detailLoading=false;updateDialog();}}
  }
  function syncFields() {
    if(!draft||snapshot||busy)return;
    for(const field of ['material','language','purpose']){const input=node(`adm-${field}`);if(input)draft[field]=input.value;}
  }
  async function submitApplication() {
    if(!student()||!draft||busy)return;
    syncFields();const token=epoch;parseVersion++;parseLoading=false;
    if(!snapshot) {
      fieldErrors=administrationErrors(draft);
      const first=Object.keys(fieldErrors).find(k=>fieldErrors[k]);
      if(first){update();node(`adm-${first}`)?.focus?.();return;}
      busy=true;formError='';update();
      try {const result=await request('/api/administration/precheck',{body:{...draft,purpose:draft.purpose.trim()}});if(result?.valid!==true)throw new Error('Precheck rejected');}
      catch(error){if(token===epoch&&!unauthorized(error)){formError=t("student.administration.validation_is_unavailable_input_remains_try_again_later");busy=false;update();}return;}
      if(token!==epoch)return;
      snapshot={path:returned?`/api/administration/applications/${encodeURIComponent(returned.id)}/resubmissions`:'/api/administration/applications',
        body:{...draft,purpose:draft.purpose.trim(),request_id:makeRequestId(),...(returned?{expected_version:returned.version,expected_status:'returned'}:{})}};
    }
    busy=true;formError='';update();
    try {
      const record=await request(snapshot.path,{body:{...snapshot.body}});
      if(token!==epoch)return;
      success=record;snapshot=null;draft=null;returned=null;busy=false;formError='';matchResult=null;update();
      if(atHome)onHomeChange();
      notify(t("student.administration.document_application_submitted_for_staff_review"));await start();
      if(token===epoch&&listError)notify(t("student.administration.application_submitted_the_list_could_not_update_check_later"));
    } catch(error) {
      if(token!==epoch)return;
      if(!unauthorized(error)) {
        if(error.status&&error.status<500){snapshot=null;formError=error.status===409?t("student.administration.an_open_application_exists_or_the_original_status_changed_view_the_existing_application_"):error.status===403?t("student.administration.this_account_cannot_submit_this_application"):t("student.administration.the_application_failed_server_validation_review_details_and_try_again");}
        else formError=t("student.administration.submission_result_is_unknown_input_remains_restore_the_connection_and_retry_the_original");
      }
    } finally {if(token===epoch){busy=false;update();}}
  }
  async function review(status) {
    if(identity?.role!=='staff'||busy||detailLoading||reviewBlocked||detail?.status!=='review'||!['approved','returned'].includes(status))return;
    reviewNote=node('adm-review-note')?.value??reviewNote;
    const note=reviewNote.trim();if(!note||note.length>500||note.includes('\0')){detailError=t("student.administration.enter_a_review_note_using_1_500_characters");updateDialog();node('adm-review-note')?.focus?.();return;}
    const token=epoch,record=detail;busy=true;detailError='';updateDialog();
    try {
      const response=await request(`/api/administration/applications/${encodeURIComponent(record.id)}/reviews`,{body:{expected_version:record.version,expected_status:'review',status,note}});
      if(token!==epoch)return;detail=response;reviewNote='';notify(`${copy("student.administration.apply")}${states[status]}。`);await start();
      if(token===epoch&&listError)notify(t("student.administration.review_saved_the_list_could_not_update_check_later"));
    } catch(error) {
      if(token!==epoch)return;
      if(!unauthorized(error)){reviewBlocked=!error.status||error.status===409||error.status>=500;detailError=error.status===409?t("student.administration.the_application_changed_refresh_and_verify_again_the_review_will_not_retry_automatically"):reviewBlocked?t("student.administration.handling_result_is_unknown_refresh_and_verify_before_continuing_your_note_remains"):t("student.administration.handling_incomplete_check_the_note_and_permissions");}
    } finally {if(token===epoch){busy=false;updateDialog();}}
  }
  function returnToEditableApplication() {
    const dialog=node('dialog'),token=epoch,id=returned.id;
    // The shared close handler restores its opener after the exit animation.
    // Wait for the native close event, then focus only this surviving M05 draft.
    const focus=()=>{
      if(token===epoch&&student()&&returned?.id===id&&draft&&!busy&&!snapshot&&!dialog?.open)node('adm-purpose')?.focus?.();
    };
    const closing=dialog?.open&&typeof dialog.addEventListener==='function';
    // One task also lets an already queued hashchange mount #admin when the
    // original detail was opened from My Transactions rather than the catalog.
    if(closing)dialog.addEventListener('close',()=>setTimeout(focus,0),{once:true});
    closeDialog();detailId=null;detailVersion++;if(!atHome)navigate('materials');update();
    if(!closing)focus();
  }
  root.addEventListener?.('submit',event=>{
    if(event.target.id==='adm-match-form'){event.preventDefault();void match(node('adm-original')?.value||'');}
    else if(event.target.id==='adm-application-form'){event.preventDefault();void submitApplication();}
  });
  root.addEventListener?.('input',event=>{
    if((event.target.id==='adm-original'||event.target.closest?.('#admin-query'))&&!snapshot&&!busy){original=event.target.value;parseVersion++;parseLoading=false;parseError='';matchResult=null;update();}
    else if(event.target.id==='adm-search'){search=event.target.value;update();}
    else if(event.target.id==='adm-review-note')reviewNote=event.target.value;
    else if(['adm-material','adm-language','adm-purpose'].includes(event.target.id)&&draft&&!snapshot&&!busy){const key=event.target.id.slice(4);draft[key]=event.target.value;fieldEdits[key]=++fieldRevision;parseVersion++;parseLoading=false;matchResult=null;fieldErrors={};formError='';update();}
  });
  root.addEventListener?.('change',event=>{
    if(['adm-material','adm-language'].includes(event.target.id)&&draft&&!snapshot&&!busy){const key=event.target.id.slice(4);draft[key]=event.target.value;fieldEdits[key]=++fieldRevision;parseVersion++;parseLoading=false;matchResult=null;fieldErrors={};update();}
  });
  root.addEventListener?.('click',async event=>{
    const target=event.target.closest?.('[data-action]');if(!target||target.disabled)return;
    if(target.dataset.action==='close-dialog'){cancelDetail();return;}
    const {action}=target.dataset;if(!action?.startsWith('adm-'))return;
    if(action==='adm-home-keep'){homeText=incomingText;incomingText='';update();}
    else if(action==='adm-home-replace'&&!busy&&!snapshot){const text=incomingText;incomingText='';draft=null;returned=null;success=null;original='';matchResult=null;homeText=text;await match(text);}
    else if(action==='adm-refresh')await start();
    else if(action==='adm-filter'){filter=target.dataset.value;root.querySelectorAll?.('[data-action="adm-filter"]').forEach(b=>{b.classList.toggle('active',b===target);b.setAttribute('aria-pressed',String(b===target));});update();}
    else if(action==='adm-choose')choose(target.dataset.service||target.dataset.id,{language:matchResult?matchResult.language??null:'中文',purpose:matchResult?.purpose||''});
    else if(action==='adm-detail')await openDetail(target.dataset.id);
    else if(action==='adm-detail-refresh'&&detailId)await openDetail(detailId,{refresh:true});
    else if(action==='adm-review')await review(target.dataset.status);
    else if(action==='adm-resubmit'&&student()&&detail?.status==='returned'&&!busy&&!detailLoading&&!snapshot){returned=detail;draft={material:detail.material,language:detail.language,purpose:detail.purpose};success=null;fieldErrors={};formError='';parseVersion++;returnToEditableApplication();}
    else if(action==='adm-discard'&&!busy&&!snapshot){draft=null;returned=null;matchResult=null;parseVersion++;parseLoading=false;update();}
    else if(action==='adm-new'&&!busy&&!snapshot){success=null;draft=null;returned=null;original='';homeText='';incomingText='';matchResult=null;update();}
    else if(action==='adm-show-records'){await start();node('adm-list-content')?.scrollIntoView?.({block:'nearest'});}
  });
  return {setIdentity,start,formHTML,listHTML,choose,match,matchHTML,openDetail,detailHTML,
    workspaceHTML,homeHTML,openHome,leaveHome,cancelHomeParsing,cancelDetail,invalidateDetail:cancelDetail,homeActive:()=>atHome,
    applyPlan,hasDraft:()=>!!draft,editVersion:()=>fieldRevision,
    resetForNew(){if(!busy&&!snapshot){draft=null;returned=null;success=null;original='';homeText='';matchResult=null;fieldEdits={};}},
    semanticContext:()=>({intent:'material',action:'create',fields:{service:Object.keys(administrationMaterials).find(k=>administrationMaterials[k]===draft?.material)||'',language:draft?.language||'',purpose:draft?.purpose||''},request_version:fieldRevision}),
    isBusy:()=>busy||!!snapshot,hasPending:()=>!!snapshot,submit:submitApplication};
}

const systemHTML=value=>{const id=studentCopyId(value);return id?copy(id):esc(value);};
const systemAttr=(attribute,value)=>{const id=studentCopyId(value);return id?copyAttrs(attribute,id):`${attribute}="${esc(value)}"`;};
const button=(label,action,classes='secondary',attrs='')=>{const id=studentCopyId(label);if(["adm-refresh","adm-detail-refresh"].includes(action))return baseButton("",action,classes,`${systemAttr("aria-label",label)} ${systemAttr("title",label)} ${attrs}`).replace('aria-label="" title="" ','');return baseButton(id?copy(id):label,action,classes,attrs);};
const statusBadge=(status,states)=>baseStatusBadge(status,Object.fromEntries(Object.entries(states).map(([key,value])=>[key,systemHTML(value)])));
const emptyState=(symbol,title,text)=>baseEmptyState(symbol,systemHTML(title),systemHTML(text));
const filterTabs=(items,selected,action,label)=>`<div class="tabs" ${systemAttr('aria-label',label)}>${items.map(([id,text])=>`<button class="tab ${id===selected?'active':''}" data-action="${esc(action)}" data-value="${esc(id)}" aria-pressed="${id===selected}">${systemHTML(text)}</button>`).join('')}</div>`;

const rawHTML=value=>`<span data-i18n-preserve>${esc(value)}</span>`;

function setSystem(node,value){if(!node)return;node.textContent=String(value??"");node.innerHTML=systemHTML(value);}

function historyNote(h){if(h.to_status==='review'&&h.from_status===null&&h.note==='学生核对后确认申请')return copy("student.administration.history.confirmed");if(h.to_status==='review'&&h.from_status==='returned'&&h.note==='学生修改后确认重提')return copy("student.administration.history.resubmitted");return rawHTML(h.note);}
