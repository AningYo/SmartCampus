import { pilotRequest } from './repair-api.js';
import { mergeHomeFields } from './home-fields.js';
import { escapeHTML as esc, icon, button, statusBadge, filterTabs, emptyState } from './components.js';

export const administrationMaterials = Object.freeze({enrollment:'在读证明',transcript:'成绩单',status:'学籍证明'});
const states={review:'待审核',approved:'已批准',returned:'已退回'};
const dateFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const administrationDate=value=>dateFormatter.format(new Date(value));
export function administrationErrors(fields) {
  return {material:Object.values(administrationMaterials).includes(fields.material)?'':'请选择材料类型。',
    language:['中文','英文'].includes(fields.language)?'':'请选择材料语言。',
    purpose:fields.purpose.trim().length>=2&&fields.purpose.trim().length<=100&&!fields.purpose.includes('\0')?'':'请填写 2–100 字的申请用途。'};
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
    const parseButton=node('adm-match-button');if(parseButton){parseButton.disabled=parseLoading||busy||!!snapshot;parseButton.textContent=parseLoading?'正在整理…':'匹配材料';}
    const catalogInput=root.querySelector?.('#admin-query input[name="query"]');
    if(catalogInput){if(catalogInput.value!==original&&root.activeElement!==catalogInput)catalogInput.value=original;catalogInput.readOnly=busy||!!snapshot;}
    const catalogButton=root.querySelector?.('#admin-query button[type="submit"]');
    if(catalogButton){catalogButton.disabled=parseLoading||busy||!!snapshot;catalogButton.textContent=parseLoading?'正在整理…':'匹配材料';}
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
    if(!student())return '<div id="adm-home" class="administration-shell"><p>请使用学生账户登录后办理材料。</p></div>';
    const conflict=incomingText?`<section class="surface panel-pad"><h3>已有材料申请待核对</h3><p>${esc(incomingText)}</p><div class="adm-choice-actions">${button('继续当前办理','adm-home-keep')}${button('使用新需求','adm-home-replace','secondary',busy||snapshot?'disabled':'')}</div>${snapshot?'<p>上次提交结果尚未确认，请先重试原申请。</p>':''}</section>`:'';
    const descriptions={enrollment:'当前在读情况相关材料',transcript:'课程与成绩相关材料',status:'学籍信息相关材料'};
    const choices=!draft&&!success&&(!matchResult||['out_of_scope','invalid_input'].includes(matchResult.status))?`<section class="adm-material-picker" aria-label="选择材料"><h3>你需要哪一种材料？</h3><p>选择需要的材料，再补充用途和语言。</p><div class="adm-material-options">${Object.entries(administrationMaterials).map(([id,title])=>`<button type="button" class="adm-material-option" data-action="adm-choose" data-service="${id}" ${busy||snapshot?'disabled':''}><span class="adm-material-symbol">${icon('file')}</span><span class="adm-material-copy"><strong>${esc(title)}</strong><small>${descriptions[id]}</small></span>${icon('chevron')}</button>`).join('')}</div></section>`:'';
    return `<div id="adm-home" class="administration-shell adm-home-card${draft?' has-application-draft':''}">${conflict}${matchResultHTML()}${choices}${formHTML()}${parseError||(!draft&&!success&&original&&!parseLoading)?matchHTML(false):''}${listError?'<p class="field-message" role="alert">记录更新失败，已显示的提交结果仍然有效。</p>':''}</div>`;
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
    parseVersion++;parseLoading=false;parseError='整理已取消，原文已保留，可重试或直接选择材料。';update();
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
      if(!unauthorized(error))listError=loaded?'更新失败，显示上次读取的信息，可能不是最新。':'申请记录暂时无法加载，请重试。';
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
    if(!text.trim()||text.length>500){parseError='请填写 1–500 字的材料或办事用途。';parseLoading=false;update();return null;}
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
      if(!unauthorized(error))parseError=error.status===429?'整理请求较多，请稍后重试或直接选择材料。':'在线整理暂不可用，原文已保留。请重试或直接选择材料。';
      update();return null;
    } finally {if(token===epoch&&version===parseVersion){parseLoading=false;update();}}
  }
  function matchResultHTML() {
    let content='';
    if(parseLoading)content='<p role="status">正在整理材料需求…</p>';
    else if(parseError)content=`<p class="field-message" role="alert">${esc(parseError)}</p>`;
    else if(matchResult) {
      if(matchResult.status==='out_of_scope')content='<p role="status">目前仅支持在读证明、成绩单和学籍证明。原文已保留，请核对所需材料。</p>';
      else if(matchResult.status==='invalid_input')content='<p role="status">请描述需要的材料或办事用途，原文已保留。</p>';
      else if(!matchResult.service)content=`<p>请确认本次需要哪一类材料。</p><div class="adm-choice-actions">${(matchResult.candidates?.length?matchResult.candidates:Object.keys(administrationMaterials)).filter(s=>administrationMaterials[s]).map(s=>button(esc(administrationMaterials[s]),'adm-choose','secondary',`data-service="${s}"`)).join('')}</div>`;
      else content='<p class="adm-ready-status" role="status">已整理，请在下方核对并补充信息。</p>';
    }
    return `<div id="adm-match-result" class="administration-shell adm-match-result" aria-live="polite">${content}${original&&content&&!parseLoading?`<details class="adm-original"><summary>原始描述</summary><p>${esc(original)}</p></details>`:''}</div>`;
  }
  function matchHTML(includeResult=true) {
    if(!student())return '';
    return `<div class="administration-shell"><form id="adm-match-form" class="surface adm-match-form"><label for="adm-original">描述所需材料或办事用途</label><div class="adm-match-controls"><input id="adm-original" class="input" name="text" maxlength="500" placeholder="例如：实习需要一份在读证明" value="${esc(original)}" ${snapshot||busy?'readonly':''}><button class="btn secondary" id="adm-match-button" type="submit" ${parseLoading||snapshot||busy?'disabled':''}>${parseLoading?'正在整理…':'匹配材料'}</button></div><small>只整理材料需求，申请仍由你核对确认。</small></form>${includeResult?matchResultHTML():''}</div>`;
  }
  function hint(field) {
    if(fieldErrors[field])return fieldErrors[field];
    const aiField=field==='material'?'service':field;
    if(matchResult?.uncertain_fields?.includes(aiField))return '请核对并明确此项。';
    if(matchResult?.missing_fields?.includes(aiField)&&!draft?.[field])return '请补充此项。';
    return '';
  }
  function formHTML() {
    let content='';
    if(student()&&success)content=`<section class="surface adm-success"><h3 tabindex="-1" id="adm-success-title">${icon('check')} 申请已提交</h3><p>等待工作人员审核。</p><p>${esc(success.material)} · ${esc(administrationDate(success.updated_at))}</p><div class="adm-choice-actions">${button('查看进度','adm-detail','primary',`data-id="${esc(success.id)}"`)}${button('继续申请','adm-new','secondary')}</div></section>`;
    else if(student()&&draft) {
      const errors=administrationErrors(draft),lock=busy||!!snapshot;
      content=`<form id="adm-application-form" class="surface adm-application-form" aria-busy="${busy}"><div class="adm-form-heading"><h3>${returned?'修改并重提':'核对申请信息'}</h3><p>申请人：${esc(identity.display_name||identity.name||identity.username||'学生')}<span class="adm-caption">${identity.username?` · ${esc(identity.username)}`:''}</span></p></div>${returned?`<p class="adm-return-note">退回原因：${esc(returned.history?.filter(h=>h.to_status==='returned').at(-1)?.note||'请查看审核历史')}</p>`:''}<fieldset ${lock?'disabled':''}><div class="adm-form-grid"><div class="field"><label for="adm-material">材料类型</label><select id="adm-material" name="material" class="input" aria-describedby="adm-hint-material"><option value="">请选择材料</option>${Object.values(administrationMaterials).map(m=>`<option ${draft.material===m?'selected':''}>${esc(m)}</option>`).join('')}</select><small id="adm-hint-material" class="field-message">${esc(hint('material'))}</small></div><div class="field"><label for="adm-language">材料语言</label><select id="adm-language" name="language" class="input" aria-describedby="adm-hint-language"><option value="">请选择语言</option>${['中文','英文'].map(l=>`<option ${draft.language===l?'selected':''}>${l}</option>`).join('')}</select><small id="adm-hint-language" class="field-message">${esc(hint('language'))}</small></div><div class="field adm-field-wide"><label for="adm-purpose">申请用途</label><textarea id="adm-purpose" name="purpose" class="input" rows="3" maxlength="100" aria-describedby="adm-hint-purpose">${esc(draft.purpose)}</textarea><small id="adm-hint-purpose" class="field-message">${esc(hint('purpose'))}</small></div></div></fieldset><section class="adm-precheck" aria-label="填写信息检查"><h4>填写信息检查</h4><ul>${[['material','支持的材料类型'],['language','中文或英文'],['purpose','用途为 2–100 字']].map(([field,label])=>`<li>${icon(errors[field]?'info':'check')}<span>${label}</span><span>${errors[field]?'待补充':'已填写'}</span></li>`).join('')}</ul><p>仅检查填写信息，是否批准由工作人员决定。不签发真实学校证明。</p></section><p id="adm-form-error" class="field-message" role="alert">${esc(formError)}</p>${formError.includes('未结束')?button('查看已有申请','adm-show-records','secondary'):''}<div class="adm-form-actions">${snapshot?'<span>上次提交结果尚未确认，重试使用原信息。</span>':button('取消填写','adm-discard','ghost',busy?'disabled':'')}<button type="submit" class="btn primary" ${busy?'disabled':''}>${busy?'正在提交…':snapshot?'重试原申请':returned?'确认重提':'确认申请'}</button></div></form>`;
    }
    return `<div class="adm-form-content">${content}</div>`;
  }
  function workspaceHTML() {return `<div id="adm-workspace" class="administration-shell">${matchResultHTML()}${formHTML()}</div>`;}
  function listContentHTML() {
    let state='';
    if(loading)state=loaded?'正在更新申请记录…':'正在读取申请记录…';
    else if(listError)state=listError;
    else if(!loaded)state='正在读取申请记录…';
    const rows=records.filter(r=>(filter==='all'||r.status===filter)&&(!search||`${r.material} ${r.purpose} ${r.applicant_name||''}`.includes(search)));
    return `<div id="adm-list-content" class="administration-shell" aria-busy="${loading}"><p class="adm-read-status" role="${listError?'alert':'status'}">${esc(state)}</p>${!loaded?'':rows.length?`<div class="surface adm-record-list">${rows.map(r=>`<button class="adm-record-row" data-action="adm-detail" data-id="${esc(r.id)}"><span class="service-icon">${icon('file')}</span><span class="adm-record-copy"><strong>${esc(r.material)} · ${esc(r.purpose)}</strong><small>${esc(identity?.role==='staff'?`${r.applicant_name||r.applicant_username} · `:'')}${esc(administrationDate(r.updated_at))}</small></span>${statusBadge(r.status,states)}${icon('chevron')}</button>`).join('')}</div>`:emptyState('inbox',records.length?'没有匹配的申请':'还没有材料申请',records.length?'请调整状态或搜索条件。':identity?.role==='staff'?'学生申请将在这里显示。':'从材料服务选择所需材料。')}</div>`;
  }
  function listHTML(staff=false) {
    if(!identity)return '<p>请先登录后查看材料申请。</p>';
    if(staff&&identity.role!=='staff')return '<p>仅工作人员可查看审核工作台。</p>';
    return `<section class="administration-shell adm-my-applications"><div class="panel-head"><h2>${staff?'材料审核':'我的材料申请'}</h2>${button('刷新申请','adm-refresh','secondary')}</div><div class="adm-toolbar">${filterTabs([['all','全部'],['review','待审核'],['returned','已退回'],['approved','已批准']],filter,'adm-filter','申请状态')}<input id="adm-search" class="input" type="search" aria-label="搜索材料或用途" placeholder="搜索材料、用途" value="${esc(search)}"></div>${listContentHTML()}</section>`;
  }
  function heading(title) {return `<div class="dialog-heading"><div><h2 id="dialog-title">${esc(title)}</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭材料申请详情">${icon('close')}</button></div>`;}
  function detailHTML() {
    if(!detail)return `<div class="adm-dialog administration-shell">${heading('材料申请详情')}<div class="dialog-content"><p role="${detailError?'alert':'status'}">${esc(detailError||'正在读取申请详情…')}</p>${detailError?button('重试读取','adm-detail-refresh','secondary'):''}</div></div>`;
    const errors=administrationErrors(detail);
    const checks=identity?.role==='staff'?`<section class="adm-precheck"><h3>填写信息检查</h3><ul>${[['material','材料类型'],['language','材料语言'],['purpose','申请用途']].map(([field,label])=>`<li>${icon(errors[field]?'info':'check')}${label} · ${errors[field]?'待核对':'符合字段规则'}</li>`).join('')}</ul><p>仅检查填写信息，不判定学校资格。</p></section>`:'';
    return `<div class="adm-dialog administration-shell">${heading(detail.material)}<div class="dialog-content"><dl class="detail-meta"><div><dt>申请人</dt><dd>${esc(detail.applicant_name||detail.applicant_username)}</dd></div><div><dt>状态</dt><dd>${statusBadge(detail.status,states)}</dd></div><div><dt>语言</dt><dd>${esc(detail.language)}</dd></div><div><dt>更新时间</dt><dd>${esc(administrationDate(detail.updated_at))}</dd></div></dl><h3>申请用途</h3><p class="adm-purpose-text">${esc(detail.purpose)}</p>${checks}${detail.status==='returned'?`<div class="adm-return-note"><strong>退回原因</strong><p>${esc(detail.history?.filter(h=>h.to_status==='returned').at(-1)?.note||'请查看审核历史')}</p></div>`:''}${detail.status==='approved'?'<div class="info-note"><p>材料申请已由工作人员批准。本地演示结果，不签发真实学校证明。</p></div>':''}<details class="adm-history" open><summary>申请与审核历史</summary><ol>${(detail.history||[]).map(h=>`<li><strong>${esc(states[h.to_status])}</strong><small>${esc(administrationDate(h.occurred_at))} · ${esc(h.actor_name)}</small><p>${esc(h.note)}</p><small>${esc(h.material)} · ${esc(h.language)} · ${esc(h.purpose)}</small></li>`).join('')}</ol></details><p class="adm-caption">字段检查仅核对材料、语言和用途；学校资格由人工审核。</p><p id="adm-detail-error" class="field-message" role="alert">${esc(detailError)}</p>${detailLoading?'<p role="status">正在更新详情…</p>':''}${identity?.role==='staff'&&detail.status==='review'?`<div class="field"><label for="adm-review-note">审核备注</label><textarea id="adm-review-note" class="input" rows="3" maxlength="500" ${busy?'readonly':''}>${esc(reviewNote)}</textarea><small>批准和退回都需填写备注，1–500 字。</small></div><div class="adm-choice-actions">${button(busy?'正在处理…':'批准','adm-review','primary',`data-status="approved" ${busy||reviewBlocked?'disabled':''}`)}${button('退回','adm-review','secondary',`data-status="returned" ${busy||reviewBlocked?'disabled':''}`)}</div>`:''}</div><div class="dialog-actions">${student()&&detail.status==='returned'?button('修改并重提','adm-resubmit','primary',busy||snapshot?'disabled':''):''}${button('刷新详情','adm-detail-refresh','secondary',busy?'disabled':'')}${button('关闭','close-dialog','ghost')}</div></div>`;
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
    } catch(error) {if(current()&&!unauthorized(error))detailError=detail?'详情更新失败，显示上次读取的信息。':'申请详情暂时无法读取，请重试。';}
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
      catch(error){if(token===epoch&&!unauthorized(error)){formError='填写信息暂时无法检查，输入已保留，请稍后重试。';busy=false;update();}return;}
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
      notify('材料申请已提交，等待人工审核。');await start();
      if(token===epoch&&listError)notify('申请已提交，列表更新失败，请稍后查看。');
    } catch(error) {
      if(token!==epoch)return;
      if(!unauthorized(error)) {
        if(error.status&&error.status<500){snapshot=null;formError=error.status===409?'已有未结束申请，或原申请状态已更新。请查看已有申请后核对。':error.status===403?'当前账号不能提交此申请。':'申请未通过服务端检查，请核对信息后重试。';}
        else formError='尚未确认提交结果。输入已保留，请恢复连接后重试原申请。';
      }
    } finally {if(token===epoch){busy=false;update();}}
  }
  async function review(status) {
    if(identity?.role!=='staff'||busy||detailLoading||reviewBlocked||detail?.status!=='review'||!['approved','returned'].includes(status))return;
    reviewNote=node('adm-review-note')?.value??reviewNote;
    const note=reviewNote.trim();if(!note||note.length>500||note.includes('\0')){detailError='请填写 1–500 字的审核备注。';updateDialog();node('adm-review-note')?.focus?.();return;}
    const token=epoch,record=detail;busy=true;detailError='';updateDialog();
    try {
      const response=await request(`/api/administration/applications/${encodeURIComponent(record.id)}/reviews`,{body:{expected_version:record.version,expected_status:'review',status,note}});
      if(token!==epoch)return;detail=response;reviewNote='';notify(`申请${states[status]}。`);await start();
      if(token===epoch&&listError)notify('审核已保存，列表更新失败，请稍后查看。');
    } catch(error) {
      if(token!==epoch)return;
      if(!unauthorized(error)){reviewBlocked=!error.status||error.status===409||error.status>=500;detailError=error.status===409?'申请已更新，请刷新后重新核对；不会自动重试审核。':reviewBlocked?'尚未确认处理结果，请刷新核对后再操作。备注已保留。':'处理未完成，请核对备注或权限。';}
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
