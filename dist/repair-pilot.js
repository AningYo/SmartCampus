import { pilotRequest } from './repair-api.js';
import { mergeHomeFields, validProfileContact } from './home-fields.js';
import { serviceIllustration } from './service-illustrations.js';
import { escapeHTML as esc, icon, aiIdentity, button, statusBadge, emptyState } from './components.js';

const labels = { pending:'待受理', working:'维修中', done:'已完成' };
const devices = ['空调','照明','水电','网络','其他'];
const stamp = value => new Date(value).toLocaleString();
const act = (label, action, kind = 'secondary', attrs = '') => button(label, action, kind, `type="button" ${attrs}`);

export function createRepairPilot({ render, notify, openDialog, closeDialog, student, navigate = () => {}, request = pilotRequest, root = globalThis.document, currentView = () => globalThis.location?.hash || '#repair', onIdentity = () => {}, onHomeUpdate = () => render(false), onHomeChange = () => {}, makeRequestId = () => crypto.randomUUID() }) {
  let identity = null, records = [], phase = 'describe', description = '', confirmed = null, requestId = null;
  let busy = false, loading = true, error = '', listError = '', draftOwner = null, created = null;
  let writing = false, operationVersion = 0;
  let refreshVersion = 0, statusFilter = 'all', search = '', fieldErrors = [];
  let fieldRevision = 0, fieldEdits = {}, fieldSources = {}, homePlan = null;
  const normalDraft = () => ({device:'',description:'',...validProfileContact(identity?.profile)});
  let draft = normalDraft();
  let hints = {}, originalText = '', originalContext = false, formDescriptionEdited = false;
  let revision = 0, parsePending = false, parseNotice = '', parseTicket = 0;
  let atHome = false, homeText = '', incomingText = '', homeVersion = 0;
  let detailTicket = 0;
  let detailNote = '', detailNoteId = '';
  const cancelDetail = () => { detailTicket++; };
  function invalidateParse() { revision++; }
  function cancelParse() { invalidateParse(); parseTicket++; parsePending = false; parseNotice = ''; }
  // Leaving and returning to the same route must also invalidate an in-flight result.
  globalThis.addEventListener?.('hashchange', () => { invalidateParse(); cancelDetail(); });
  root.getElementById?.('dialog')?.addEventListener?.('close', cancelDetail);
  function edited(name) {
    fieldEdits[name] = ++fieldRevision; fieldSources[name] = 'manual';
    invalidateParse();
    delete hints[name];
    const node = root.getElementById('pilot-hint-' + name);
    if (node) node.textContent = '';
    if (parsePending) { parseNotice = '描述已修改，请重新点击下一步。'; const notice = root.getElementById('pilot-parse-notice'); if (notice) notice.textContent = parseNotice; }
  }
  const values = form => Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,String(v).trim()]));
  const disabled = () => busy ? 'disabled' : '';
  const alert = text => text ? `<p class="field-message" role="alert">${esc(text)}</p>` : '';
  const focus = id => root.getElementById(id)?.focus({preventScroll:true});
  function update(id) {
    const active = root.activeElement;
    const restore = id || (active?.closest('.m04-shell') ? active.id : null);
    if (atHome) onHomeUpdate(); else render(false); if (restore) focus(restore);
  }
  function markProfileDefaults() { for(const name of ['location','phone']) if(draft[name]&&!fieldSources[name]){fieldSources[name]='profile';hints[name]='来自本人联系资料，仅用于本次报修，请核对。';} }
  function resetDraft() { cancelParse(); draft = normalDraft(); fieldEdits = {}; fieldSources = {}; homePlan = null; hints = {}; markProfileDefaults(); fieldErrors = []; originalText = ''; originalContext = false; formDescriptionEdited = false; description = ''; confirmed = null; requestId = null; created = null; phase = 'describe'; error = ''; }
  function acceptIdentity(next) {
    const previous = identity;
    if (identity?.id !== next.id || identity?.role !== next.role) { invalidateParse(); cancelDetail(); detailNote = ''; detailNoteId = ''; }
    identity = next;
    if (draftOwner && next.id !== draftOwner) { resetDraft(); homeText = ''; incomingText = ''; }
    if (!previous && !description && phase === 'describe') { draft = normalDraft(); markProfileDefaults(); }
    if (next.role === 'student') draftOwner = next.id;
    else { confirmed = null; requestId = null; }
    if (previous?.id !== next.id) records = [];
    identity = next; onIdentity(next);
  }
  function gate(role) {
    if (loading && !identity) return '<div class="surface panel-pad" role="status" aria-busy="true">正在确认登录状态…</div>';
    if (!identity) return `<div class="surface panel-pad m04-session"><h2>登录后，开始报修</h2><p>使用你的 SmartCampus 账户登录。</p>${alert(listError)}${act('前往登录','pilot-view','primary','data-view="login"')}</div>`;
    if (identity.role !== role) return `<div class="surface panel-pad m04-session"><h2>${role === 'staff' ? '这是工作人员视图' : '这是学生报修视图'}</h2><p>当前${identity.role === 'staff' ? '工作人员' : '学生'}会话不能使用此视图的操作。</p>${act(role === 'staff' ? '返回学生报修' : '前往维修工单','pilot-view','primary',`data-view="${role === 'staff' ? 'repair' : 'staff-repair'}"`)}</div>`;
    return '';
  }
  function openSettings() { navigate('login'); }
  function homeHTML() {
    const pending = incomingText ? `<section class="surface panel-pad"><h3>已有报修信息待核对</h3><p>${esc(incomingText)}</p><div class="result-options">${act('继续当前办理','pilot-home-keep')}${act('使用新需求','pilot-home-replace','secondary',busy || confirmed ? 'disabled' : '')}</div>${confirmed ? '<p>上次提交结果尚未确认，请先重试原提交或核对工单。</p>' : ''}</section>` : '';
    return `<div class="m04-shell m04-home-card">${pending}${formHTML()}${listError ? alert('工单更新失败，已显示的提交结果仍然有效。') : ''}</div>`;
  }
  function applyPlan(plan, since = fieldRevision) {
    if (busy || confirmed || !plan || ['out_of_scope','invalid_input'].includes(plan.status)) return false;
    homePlan = plan;
    draft = mergeHomeFields(draft, plan, fieldEdits, since);
    hints = {};
    for (const name of ['device','description','location','phone']) {
      if ((plan.uncertain_fields || []).includes(name)) {
        if (!(fieldEdits[name] > since)) draft[name] = '';
        hints[name] = '此项存在否定、歧义或冲突，请明确填写。';
      } else if (plan.fields?.[name] && !(fieldEdits[name] > since)) fieldSources[name] = 'text';
      else if (!draft[name] && name in validProfileContact(identity?.profile)) {
        draft[name] = validProfileContact(identity?.profile)[name];
        if (draft[name]) fieldSources[name] = 'profile';
      }
    }
    for (const name of ['location','phone']) if (fieldSources[name] === 'profile') hints[name] = '来自本人联系资料，仅用于本次报修，请核对。';
    originalContext = true; phase = 'form'; error = ''; fieldErrors = []; update(); return true;
  }
  async function openHome({text = '',id,mode,plan,editVersion} = {}) {
    atHome = true; const token = ++homeVersion;
    await refresh();
    if (!atHome || token !== homeVersion || identity?.role !== 'student') return;
    if (id && mode === 'detail') { await detail(id); return; }
    if (plan?.action === 'correct') { applyPlan(plan, editVersion); return; }
    text = text.trim();
    if (!text || text === homeText) { update(); return; }
    if (busy || confirmed || (description && phase !== 'success') || phase === 'form') { incomingText = text; update(); return; }
    resetDraft(); homeText = text; description = text; draft.description = text; update();
    originalText = text;
    if (plan) { applyPlan(plan, editVersion); return; }
    await parseOnline();
  }
  function leaveHome() { atHome = false; ++homeVersion; ++refreshVersion; loading = false; cancelParse(); cancelDetail(); incomingText = ''; if(busy&&!writing){++operationVersion;busy=false;} }
  function cancelHomeParsing() {
    if (!atHome) return;
    // A home session read may still be pending before the parser starts.
    ++homeVersion;
    if (!parsePending) return;
    cancelParse(); parseNotice = '整理已取消，原文已保留，可重试或直接填写。'; update();
  }
  function describeHTML() {
    return `<form class="surface flow-intro m04-description" id="pilot-describe" aria-busy="${parsePending}"><div class="m04-description-intro"><div class="form-heading"><div>${aiIdentity()}</div><div><h2>哪里需要维修？</h2><p>描述故障，我们会整理成报修信息。</p></div></div><div class="m04-illustration" aria-hidden="true">${serviceIllustration('repair')}</div></div><label class="field" for="pilot-description"><span>故障描述</span><textarea id="pilot-description" class="input" name="description" required maxlength="500" aria-describedby="pilot-description-help pilot-description-error" placeholder="例如：3 栋 512 寝室空调不制冷。">${esc(description)}</textarea><small id="pilot-description-help">最多 500 字，请勿填写姓名或联系方式。仅支持寝室设施报修。</small></label><p id="pilot-description-error" class="field-message" role="alert">${esc(error)}</p><p id="pilot-parse-notice" class="m04-parse-status" role="status" aria-live="polite">${esc(parseNotice)}</p><div class="m04-entry-actions"><button class="btn primary" type="submit" ${busy || parsePending ? 'disabled' : ''}>${parsePending ? '正在整理…' : '下一步'}</button>${act('直接填写报修单','pilot-form','ghost m04-manual-entry',disabled())}</div></form>`;
  }
  function formHTML() {
    if (identity?.role !== 'student') return gate('student');
    if (phase === 'success') return `<section class="surface success-card" role="status"><span class="success-mark">${icon('check')}</span><h2 id="pilot-success-title" tabindex="-1">报修已提交</h2><p>可在“我的工单”查看处理进度。</p><p class="success-id">${esc(created.id)}</p><p>${statusBadge(created.status,labels)}</p><div class="result-options">${act('查看进度','pilot-detail','primary',`data-id="${esc(created.id)}"`)}${act('继续报修','pilot-new')}</div></section>`;
    if (phase === 'describe') return describeHTML();
    const attrs = name => `aria-describedby="pilot-hint-${name}" ${fieldErrors.includes(name) ? 'aria-invalid="true"' : ''}`;
    const hint = name => `<small id="pilot-hint-${name}" class="field-message">${esc(name === 'description' && hints[name] === '请确认这里的信息是否正确。' ? '' : hints[name] || '')}</small>`;
    return `<form class="surface" id="pilot-repair-form" aria-busy="${busy}"><div class="form-section"><div class="form-heading"><span class="service-icon">${icon('tool')}</span><div><h2 id="pilot-form-title" tabindex="-1">核对报修信息</h2><p>请核对并补充信息，确认后提交。</p></div></div>${originalText && originalContext ? `<details class="m04-original"><summary>原始描述</summary><p>${esc(originalText)}</p></details>` : ''}<fieldset class="m04-fields" ${busy || confirmed ? 'disabled' : ''}><div class="field-grid"><div class="field"><label for="pilot-device">故障设备</label><select class="input" id="pilot-device" name="device" required ${attrs('device')}><option value="" ${draft.device ? '' : 'selected'}>请选择设备类别</option>${devices.map(v => `<option ${v === draft.device ? 'selected' : ''}>${v}</option>`).join('')}</select>${hint('device')}</div><div class="field"><label for="pilot-location">寝室地点</label><input class="input" id="pilot-location" name="location" value="${esc(draft.location)}" required maxlength="60" ${attrs('location')}>${hint('location')}</div><div class="field full"><label for="repair-detail">故障描述</label><textarea class="input" id="repair-detail" name="description" required minlength="4" maxlength="500" ${attrs('description')}>${esc(draft.description)}</textarea>${hint('description')}</div><div class="field full"><label for="pilot-phone">联系电话</label><input class="input" id="pilot-phone" name="phone" value="${esc(draft.phone)}" required pattern="1[0-9]{10}" inputmode="tel" maxlength="11" ${attrs('phone')}>${hint('phone')}</div></div></fieldset><p class="field-message" id="pilot-form-error" role="alert">${esc(error)}</p></div><div class="form-foot"><div class="form-buttons">${act('返回描述','pilot-describe-mode','ghost',busy || confirmed ? 'disabled' : '')}<button class="btn primary" type="submit" ${disabled()}>${busy ? '正在提交…' : confirmed ? '重试原提交' : '确认提交'}</button></div></div></form>`;
  }
  function toolbar() {
    return `<div class="toolbar"><label class="field m04-filter" for="pilot-filter"><span class="m04-filter-label">工单状态</span><select id="pilot-filter" class="input" name="status"><option value="all">全部状态</option>${Object.entries(labels).map(([id,label]) => `<option value="${id}" ${id === statusFilter ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="search-box">${icon('search')}<input id="pilot-search" aria-label="搜索维修工单" placeholder="搜索编号、设备或地点" value="${esc(search)}"></label>${act(loading ? '正在刷新…' : '刷新工单','pilot-refresh','secondary',loading || busy ? 'disabled' : '')}</div>`;
  }
  function listHTML(staffView = false) {
    if (identity?.role !== (staffView ? 'staff' : 'student')) return '';
    const filtered = records.filter(r => (statusFilter === 'all' || r.status === statusFilter) && `${r.id} ${r.device} ${r.location} ${r.description}`.toLowerCase().includes(search.toLowerCase()));
    return `<div class="m04-list-feedback">${loading ? '<p role="status">正在读取工单…</p>' : ''}${listError ? `${alert(listError)}<p class="muted">${records.length ? '下方是上次读取的工单，可能不是最新状态。' : '工单暂不可读取，请恢复连接后刷新。'}</p>` : ''}</div><div class="surface records" aria-busy="${loading}">${filtered.length ? filtered.map(r => `<button class="record-row" data-action="pilot-detail" data-id="${esc(r.id)}"><span class="service-icon">${icon('tool')}</span><span class="row-copy"><span class="row-title">${esc(r.device)} · ${esc(r.description)}</span><span class="row-subtitle">${esc(r.location)} · ${esc(r.id)}</span></span><span class="record-meta">${statusBadge(r.status,labels)}<time datetime="${esc(r.created_at)}">${esc(stamp(r.created_at))}</time></span></button>`).join('') : !loading && !listError ? emptyState('inbox',records.length ? '没有符合筛选的工单' : staffView ? '暂无维修工单' : '还没有报修工单', records.length ? '试试其他状态或搜索条件。' : staffView ? '学生提交后会出现在这里。' : '描述故障，或直接填写报修单。') : ''}</div>`;
  }
  function pageHTML(staffView = false) {
    const blocked = gate(staffView ? 'staff' : 'student');
    const steps = `<div class="steps" aria-label="报修步骤">${['描述故障','核对信息','查看进度'].map((label,i) => `<span class="step ${i === (phase === 'success' ? 2 : phase === 'describe' ? 0 : 1) ? 'current' : ''}"><span>${i+1}</span><span>${label}</span></span>${i < 2 ? '<span class="step-line"></span>' : ''}`).join('')}</div>`;
    const heading = `<div class="page-heading"><div><span class="eyebrow">${staffView ? 'Staff workspace' : 'Dormitory / 02'}</span><h1>${staffView ? '维修工单' : '把故障交给我们。'}</h1><p>${staffView ? '查看待处理事务，记录每一次受理与维修。' : '描述故障，核对信息，确认后提交。'}</p></div>${staffView ? '<span class="badge">本地演示</span>' : ''}</div>`;
    if (blocked) return `<div class="m04-shell">${heading}${blocked}</div>`;
    return `<div class="m04-shell">${heading}${staffView ? toolbar() + '<div id="pilot-record-list">' + listHTML(true) + '</div>' : `<div class="flow-layout"><div class="flow-main">${steps}${formHTML()}<section class="m04-my-tickets"><div class="panel-head"><div><h2>我的工单</h2></div></div>${toolbar()}<div id="pilot-record-list">${listHTML()}</div></section></div></div>`}</div>`;
  }
  function progressHTML() {
    const blocked = gate('student');
    return `<section class="m04-shell"><h2>我的报修工单</h2>${blocked || toolbar() + '<div id="pilot-record-list">' + listHTML() + '</div>'}</section>`;
  }
  async function refresh() {
    const version = ++refreshVersion;
    loading = true; update();
    try {
      const session = await request('/api/auth/session');
      if (version !== refreshVersion) return;
      acceptIdentity(session);
      const list = await request('/api/repairs');
      if (version !== refreshVersion) return;
      records = list; listError = '';
    } catch (e) {
      if (version !== refreshVersion) return;
      if (e.status === 401) { invalidateParse(); identity = null; onIdentity(null); records = []; listError = '登录已失效，请重新登录；填写内容已保留。'; }
      else listError = '暂时无法加载工单，请重试。';
    } finally { if (version === refreshVersion) { loading = false; update(); } }
  }
  function showDetail(r) {
    const allowed = identity?.role === 'staff' || (identity?.role === 'student' && r.student_id === identity.id);
    if (!allowed) throw new Error('请确认当前会话后重新打开工单。');
    const processing = identity.role === 'staff' && r.status !== 'done';
    const action = processing ? `<form id="pilot-transition" data-id="${esc(r.id)}" data-status="${esc(r.status)}"><div class="field"><label for="pilot-note">处理备注（必填）</label><textarea class="input" id="pilot-note" name="note" required maxlength="500" aria-describedby="pilot-transition-error" placeholder="说明本次处理情况或维修结果。"></textarea></div><p class="field-message" id="pilot-transition-error" role="alert"></p><div class="result-options"><button class="btn primary" type="submit">${r.status === 'pending' ? '受理并开始维修' : '标记维修完成'}</button>${act('刷新工单详情','pilot-detail-refresh','secondary',`data-id="${esc(r.id)}"`)}</div></form>` : '';
    openDialog(`<div class="m04-dialog"><div class="dialog-heading"><div><span class="eyebrow">维修工单</span><h2 id="dialog-title">${esc(r.device)} · ${esc(r.description.slice(0,26))}</h2></div>${act(icon('close'),'close-dialog','icon-button','aria-label="关闭工单详情"')}</div><div class="dialog-content"><dl class="detail-meta"><div><dt>工单编号</dt><dd>${esc(r.id)}</dd></div><div><dt>当前状态</dt><dd>${statusBadge(r.status,labels)}</dd></div><div><dt>寝室地点</dt><dd>${esc(r.location)}</dd></div><div><dt>演示联系电话</dt><dd>${esc(r.phone)}</dd></div></dl><p class="detail-description">${esc(r.description)}</p><h3>处理记录</h3><ol class="timeline">${r.history.map(h => `<li><span class="timeline-dot">${icon('check')}</span><strong>${esc(labels[h.to_status])}</strong><p>${esc(h.note)}</p><time datetime="${esc(h.occurred_at)}">${h.to_status === 'pending' ? '学生提交' : '工作人员处理'} · ${esc(stamp(h.occurred_at))}</time></li>`).join('')}</ol>${action}</div><div class="dialog-actions">${act('关闭详情','close-dialog')}</div></div>`);
  }
  async function detail(id, {note} = {}) {
    if (id !== detailNoteId) { detailNoteId = id; detailNote = ''; }
    if (note !== undefined) detailNote = note;
    const ticket = ++detailTicket, owner = identity?.id, role = identity?.role;
    const home = atHome, host = homeVersion, view = currentView();
    const current = () => ticket === detailTicket && identity?.id === owner && identity?.role === role
      && atHome === home && currentView() === view && (!home || homeVersion === host);
    const messageHTML = failed => `<div class="m04-dialog"><div class="dialog-heading"><h2 id="dialog-title">维修工单详情</h2>${act(icon('close'),'close-dialog','icon-button','aria-label="关闭工单详情"')}</div><div class="dialog-content"><p role="${failed ? 'alert' : 'status'}">${failed ? '工单详情暂时无法读取，请重试。' : '正在读取工单详情…'}</p>${detailNote && role === 'staff' ? `<p class="info-note">未提交的备注：${esc(detailNote)}</p>` : ''}${failed ? act('重试读取','pilot-detail','secondary',`data-id="${esc(id)}"`) : ''}</div><div class="dialog-actions">${act('关闭详情','close-dialog','ghost')}</div></div>`;
    openDialog(messageHTML(false));
    try {
      const record = await request('/api/repairs/' + encodeURIComponent(id));
      if (!current()) return false;
      showDetail(record);
      const field = root.getElementById('pilot-note');
      if (field && detailNote) field.value = detailNote;
      else if (detailNote && role === 'staff') root.querySelector('.m04-dialog .dialog-content')?.insertAdjacentHTML('beforeend',`<p class="info-note">未提交的备注：${esc(detailNote)}</p>`);
      return true;
    } catch (e) {
      if (!current()) return false;
      if (e.status === 401) { identity = null; onIdentity(null); notify('登录已失效，请重新登录后查看工单。',true); return false; }
      openDialog(messageHTML(true)); notify('工单详情暂时无法读取，请重试。',true); return false;
    }
  }
  async function parseOnline() {
    if (identity?.role !== 'student' || phase !== 'describe' || parsePending) return;
    const text = description.trim();
    if (!text || [...text].length > 500) { error = text ? '故障描述最多 500 字。' : '请先描述故障。'; update('pilot-description'); return; }
    const version = revision, owner = identity.id, view = currentView(), ticket = ++parseTicket;
    const current = () => revision === version && identity?.id === owner && identity.role === 'student' && phase === 'describe' && currentView() === view;
    parsePending = true; error = ''; parseNotice = '正在整理…'; update('pilot-description');
    try {
      const result = await request('/api/repair-parses',{body:{text,request_version:version}});
      if (!current() || result.request_version !== version) return;
      if (['out_of_scope','invalid_input'].includes(result.status)) {
        error = result.status === 'out_of_scope' ? '目前仅支持寝室设施报修，请修改描述后再试。' : '描述无法用于报修，请补充具体故障。';
        parseNotice = ''; return;
      }
      if (!['ready','needs_review'].includes(result.status) || result.origin !== 'online_ai' || (result.device !== null && !devices.includes(result.device)) || !Array.isArray(result.missing_fields) || !Array.isArray(result.uncertain_fields) || [result.description,result.location].some(v => v !== null && typeof v !== 'string')) throw new Error('解析结果无效，原文已保留，请直接填写。');
      const parsed = {device:result.device || '',location:result.location || draft.location,description:result.description || text};
      draft = {...draft,...parsed};
      if (result.contact_fields) {
        for (const name of ['location','phone']) {
          if (result.contact_uncertain?.includes(name)) draft[name] = '';
          else if (result.contact_fields[name]) draft[name] = result.contact_fields[name];
        }
      }
      hints = {};
      for (const name of result.missing_fields) if (['device','location','description'].includes(name)&&!draft[name]) hints[name] = name === 'device' ? '请选择故障设备。' : name === 'location' ? '请填写寝室地点。' : '请补充具体故障。';
      for (const name of result.uncertain_fields) if (['device','location','description'].includes(name)) hints[name] = '请确认这里的信息是否正确。';
      if (!result.description) hints.description = '已保留你的原始描述，请核对并补充具体故障。';
      if (result.location && /(?:南|北|东|西)\s*[0-9]+\s*[-－—#]\s*[0-9]{3,4}/.test(text)) hints.location = '已按原文简称整理，请核对完整寝室地点。';
      for(const name of ['location','phone']) {
        if(result.contact_uncertain?.includes(name)) {draft[name]='';hints[name]='此项存在否定、歧义或冲突，请明确填写。';fieldSources[name]='uncertain';}
        else if(result.contact_fields?.[name]||name==='location'&&result.location)fieldSources[name]='text';
        else if(fieldSources[name]==='profile'&&draft[name])hints[name]='来自本人联系资料，仅用于本次报修，请核对。';
      }
      if (result.uncertain_fields.includes('device')) {
        draft.device = '';
        hints.device = '本次工单只报修一种设备，请选择本次报修的设备。';
        hints.description = '请保留与所选设备有关的故障描述。';
      }
      originalText = text; originalContext = result.uncertain_fields.includes('device'); formDescriptionEdited = false; fieldErrors = [];
      parseNotice = ''; invalidateParse(); phase = 'form';
    } catch (e) {
      if (current()) { error = e.status === 401 ? '登录已失效，请重新登录；填写内容已保留。' : '暂时无法整理，原文已保留；你可以直接填写报修单，或点击下一步重试。'; parseNotice = ''; }
    } finally {
      if (ticket === parseTicket) { parsePending = false; update(phase === 'form' ? (draft.device ? 'pilot-form-title' : 'pilot-device') : undefined); }
    }
  }
  async function perform(work, {renderBusy = true, write = true} = {}) {
    if (busy) return;
    const ticket=++operationVersion;busy = true; writing=write; error = ''; if (renderBusy) update();
    try { await work(); }
    catch (e) {
      if(ticket!==operationVersion)return;
      if (e.status === 401) { invalidateParse(); identity = null; records = []; onIdentity(null); }
      error = e.message;
      notify(e.message,true);
    } finally { if(ticket===operationVersion){busy = false;writing=false;update();} }
  }
  function fieldError(form, message, names = []) {
    error = message;
    const node = form.querySelector('.field-message'); if (node) node.textContent = message;
    for (const name of names) {
      const control = form.querySelector(`[name="${name}"]`); control?.setAttribute('aria-invalid','true');
      if (node?.id) control?.setAttribute('aria-describedby',node.id);
    }
    form.querySelector('[aria-invalid="true"]')?.focus();
  }
  root.addEventListener('input', event => {
    const target = event.target;
    if (target.id === 'pilot-description') {
      if (description !== target.value) { hints = {}; fieldErrors = []; originalContext = false; }
      description = target.value; draft.description = target.value; edited('description');
    }
    if (target.closest('#pilot-repair-form') && target.name && !busy && !confirmed) { draft[target.name] = target.value; if (target.name === 'description') formDescriptionEdited = true; edited(target.name); }
    if (target.name) fieldErrors = fieldErrors.filter(name => name !== target.name);
    if (target.id === 'pilot-search') {
      search = target.value;
      const list = root.getElementById('pilot-record-list');
      if (list) list.innerHTML = listHTML(identity?.role === 'staff');
    }
  });
  root.addEventListener('change', event => {
    const target = event.target;
    if (target.closest('#pilot-repair-form') && target.name && !busy && !confirmed) { draft[target.name] = target.value; edited(target.name); }
    if (target.id === 'pilot-filter') { statusFilter = target.value; update('pilot-filter'); }
  });
  root.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.id.startsWith('pilot-')) return;
    event.preventDefault(); if (busy) return;
    if (form.id === 'pilot-describe') {
      description = values(form).description;
      draft.description = description;
      await parseOnline();
    } else if (form.id === 'pilot-repair-form') {
      if (identity?.role !== 'student' || phase !== 'form') return;
      invalidateParse();
      const supplied = values(form);
      if (confirmed && Object.keys(supplied).some(name => supplied[name] !== confirmed[name])) {
        error = '上次提交结果尚未确认，请重试原提交，或刷新工单核对。'; update('pilot-form-title'); return;
      }
      draft = confirmed ? {...confirmed} : supplied;
      hints = {}; fieldErrors = [];
      if (!devices.includes(draft.device)) { hints.device = '请选择故障设备。'; fieldErrors.push('device'); }
      if (!draft.location) { hints.location = '请填写寝室地点。'; fieldErrors.push('location'); }
      if (draft.description.length < 4 || draft.description.length > 500) { hints.description = '请填写 4 至 500 字的具体故障。'; fieldErrors.push('description'); }
      if (!/^1[0-9]{10}$/.test(draft.phone)) { hints.phone = '请输入有效的 11 位手机号码。'; fieldErrors.push('phone'); }
      if (fieldErrors.length) { error = '请核对标记的字段。'; update(fieldErrors[0] === 'description' ? 'repair-detail' : 'pilot-' + fieldErrors[0]); return; }
      // An unknown outcome must retry the same immutable snapshot, never silently create a new key.
      if (confirmed && Object.keys(confirmed).some(name => confirmed[name] !== draft[name])) {
        error = '上次提交结果尚未确认，请恢复原填写内容后重试，或刷新工单核对。'; update('pilot-form-title'); return;
      }
      confirmed ||= Object.freeze({...draft}); requestId ||= makeRequestId();
      const snapshot = confirmed, key = requestId;
      await perform(async () => {
        try { created = await request('/api/repairs',{body:{...snapshot,request_id:key}}); }
        catch (e) {
          if (e.status === 401) { invalidateParse(); identity = null; records = []; onIdentity(null); }
          if (e.status === 422) {
            confirmed = null; requestId = null; fieldErrors = (e.fields || []).filter(name => ['device','location','description','phone'].includes(name));
            for (const name of fieldErrors) hints[name] = name === 'location' ? '请填写寝室楼栋及房间号，如 3 栋 512。' : name === 'phone' ? '请输入有效的 11 位手机号码。' : '请核对这里的信息。';
          }
          throw new Error(e.status === 401 ? '登录已失效，请重新登录；填写内容已保留。' : e.status === 409 ? '提交信息与已有记录冲突，请刷新工单核对。' : e.status === 422 ? '请核对标记的字段后重新提交。' : '暂时无法提交，上次提交结果尚未确认，请重试原提交。');
        }
        // Acknowledged creation stays successful even if subsequent reads fail.
        phase = 'success'; confirmed = null; requestId = null;
        records = [created,...records.filter(r => r.id !== created.id)];
        if (atHome) onHomeChange();
        update('pilot-success-title'); notify('报修已提交，可查看工单进展。');
        await refresh();
      });
      if (phase === 'form' && fieldErrors.length) focus(fieldErrors[0] === 'description' ? 'repair-detail' : 'pilot-' + fieldErrors[0]);
    } else if (form.id === 'pilot-transition') {
      if (form.dataset.conflict === 'true') return;
      const note = values(form).note;
      if (!note) { fieldError(form,'请填写处理备注。',['note']); return; }
      const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
      await perform(async () => {
        try {
          await request(`/api/repairs/${encodeURIComponent(form.dataset.id)}/transitions`, {body:{expected_status:form.dataset.status,status:form.dataset.status === 'pending' ? 'working' : 'done',note}});
          closeDialog(); await refresh(); notify('工单状态已更新。');
        } catch (e) {
          fieldError(form,e.status === 409 ? '工单状态已变化。备注已保留，请刷新详情并核对后再处理。' : e.message,['note']);
          if (e.status === 409) form.dataset.conflict = 'true'; else submit.disabled = false;
          throw e;
        }
      });
    }
  });
  root.addEventListener('click', async event => {
    if (event.target.closest('[data-action="close-dialog"]')) cancelDetail();
    const control = event.target.closest('[data-action^="pilot-"]');
    if (!control || control.disabled || busy) return;
    const action = control.dataset.action;
    if (confirmed && ['pilot-form','pilot-describe-mode','pilot-new','pilot-home-replace'].includes(action)) return;
    if (action === 'pilot-home-keep') { homeText = incomingText; incomingText = ''; update(); }
    else if (action === 'pilot-home-replace' && !confirmed) { const text = incomingText; incomingText = ''; resetDraft(); homeText = text; description = text; draft.description = text; update(); await parseOnline(); }
    else if (action === 'pilot-view') { closeDialog(); navigate(control.dataset.view); }
    else if (action === 'pilot-form') { cancelParse(); phase = 'form'; error = ''; update('pilot-form-title'); }
    else if (action === 'pilot-describe-mode') { cancelParse(); if (formDescriptionEdited) description = draft.description; phase = 'describe'; error = ''; update('pilot-description'); }
    else if (action === 'pilot-new') { resetDraft(); homeText = ''; incomingText = ''; update('pilot-description'); }
    else if (action === 'pilot-refresh') await perform(refresh,{write:false});
    else if (action === 'pilot-detail') await perform(() => detail(control.dataset.id),{renderBusy:false,write:false});
    else if (action === 'pilot-detail-refresh') await perform(async () => {
      const note = root.getElementById('pilot-note')?.value || '';
      await detail(control.dataset.id,{note});
    },{renderBusy:false,write:false});
  });
  return {
    start: refresh, formHTML, pageHTML, progressHTML, openRecord:detail, openSettings, homeHTML, openHome, leaveHome, cancelHomeParsing, cancelDetail, invalidateDetail: cancelDetail, homeActive: () => atHome,
    applyPlan, hasDraft: () => phase === 'form' || !!description && phase !== 'success',
    homeStatus: () => phase === 'form' && ['device','description','location','phone'].every(name=>!!draft[name]) ? '已整理，请核对本人资料与本次信息后确认。' : '',
    resetForNew() { if (!busy && !confirmed) { resetDraft(); homeText = ''; } },
    semanticContext: () => ({intent:'repair',action:'create',fields:{...draft},request_version:fieldRevision}),
    editVersion: () => fieldRevision,
    updateProfile(profile) { if (identity) identity = {...identity,profile}; },
    signOut(forget = false) { ++refreshVersion; cancelParse(); cancelDetail(); detailNote = ''; detailNoteId = ''; identity = null; records = []; loading = false; homeText = ''; incomingText = ''; if (forget) { resetDraft(); draftOwner = null; } },
    setDraft(data) {
      if (busy || confirmed) return;
      cancelParse();
      draft = {...draft,...Object.fromEntries(Object.entries(data).filter(([k,v]) => ['device','location','description'].includes(k) && v !== undefined))};
      description = draft.description; originalText = description; originalContext = false; formDescriptionEdited = false; hints = {}; phase = 'form'; error = '';
    },
    isBusy: () => busy, isWriting: () => busy&&writing, hasPending: () => !!confirmed
  };
}
