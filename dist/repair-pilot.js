import { pilotRequest } from './repair-api.js';
import { recognize } from './intent.js';
import { escapeHTML as esc, icon, aiIdentity, button, statusBadge, emptyState } from './components.js';

const labels = { pending:'待受理', working:'维修中', done:'已完成' };
const devices = ['空调','照明','水电','网络','其他'];
const stamp = value => new Date(value).toLocaleString();
const act = (label, action, kind = 'secondary', attrs = '') => button(label, action, kind, `type="button" ${attrs}`);

export function createRepairPilot({ render, notify, openDialog, closeDialog, student, navigate = () => {}, request = pilotRequest, root = globalThis.document, makeRequestId = () => crypto.randomUUID() }) {
  let identity = null, records = [], phase = 'describe', description = '', confirmed = null, requestId = null;
  let busy = false, loading = true, error = '', listError = '', settingsError = '', draftOwner = null, created = null;
  let refreshVersion = 0, statusFilter = 'all', search = '', fieldErrors = [];
  const normalDraft = () => ({device:'空调',location:student.dorm,description:'',phone:student.phone});
  let draft = normalDraft();
  const values = form => Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,String(v).trim()]));
  const disabled = () => busy ? 'disabled' : '';
  const alert = text => text ? `<p class="field-message" role="alert">${esc(text)}</p>` : '';
  const focus = id => root.getElementById(id)?.focus({preventScroll:true});
  function update(id) {
    const active = root.activeElement;
    const restore = id || (active?.closest('.m04-shell') ? active.id : null);
    render(false); if (restore) focus(restore);
  }
  function resetDraft() { draft = normalDraft(); description = ''; confirmed = null; requestId = null; created = null; phase = 'describe'; error = ''; }
  function acceptIdentity(next) {
    if (draftOwner && next.id !== draftOwner) resetDraft();
    if (next.role === 'student') draftOwner = next.id;
    else { confirmed = null; requestId = null; }
    if (identity?.id !== next.id) records = [];
    identity = next;
  }
  function gate(role) {
    if (loading && !identity) return '<div class="surface panel-pad" role="status" aria-busy="true">正在确认演示会话…</div>';
    if (!identity) return `<div class="surface panel-pad m04-session"><h2>开始前，确认你的演示身份</h2><p>请在本地演示设置中建立会话。</p>${alert(listError)}${act('打开本地演示设置','pilot-settings','primary')}</div>`;
    if (identity.role !== role) return `<div class="surface panel-pad m04-session"><h2>${role === 'staff' ? '这是工作人员视图' : '这是学生报修视图'}</h2><p>当前${identity.role === 'staff' ? '工作人员' : '学生'}会话不能使用此视图的操作。</p>${act(role === 'staff' ? '返回学生报修' : '前往维修工单','pilot-view','primary',`data-view="${role === 'staff' ? 'repair' : 'staff-repair'}"`)}${act('本地演示设置','pilot-settings')}</div>`;
    return '';
  }
  function settingsHTML() {
    return `<div class="m04-dialog"><div class="dialog-heading"><div><span class="eyebrow">受控本机环境</span><h2 id="dialog-title">本地演示设置</h2></div>${act(icon('close'),'close-dialog','icon-button','aria-label="关闭设置"')}</div><div class="dialog-content"><p>当前模式：Python 报修（Backend Pilot）</p><p>当前会话：${identity ? (identity.role === 'staff' ? '工作人员' : '学生') : '未登录'}</p><form id="pilot-login"><div class="field"><label for="pilot-code">本次启动的演示码</label><input class="input" id="pilot-code" name="code" type="password" autocomplete="off" required maxlength="100" aria-describedby="pilot-code-help pilot-settings-error"><small id="pilot-code-help">由本机启动窗口提供；切换视图不会授予权限。</small></div><p id="pilot-settings-error" class="field-message" role="alert">${esc(settingsError)}</p><button class="btn primary" type="submit" ${disabled()}>${busy ? '正在建立会话…' : '建立或切换会话'}</button></form><div class="result-options">${identity ? act('退出当前会话','pilot-logout') : ''}${act('学生报修','pilot-view','ghost','data-view="repair"')}${act('工作人员工单','pilot-view','ghost','data-view="staff-repair"')}</div><div class="info-note">${icon('info')}<p>本地演示会话不是生产认证。报修记录存于本机 SQLite；旧 Mock 数据保持独立，不自动导入或混合。未接入在线 AI。</p></div><a class="text-link" href="?#repair">切换到旧 Mock 模式</a></div><div class="dialog-actions">${act('返回页面','close-dialog')}</div></div>`;
  }
  function openSettings() { settingsError = ''; openDialog(settingsHTML()); }
  function describeHTML() {
    return `<form class="surface flow-intro m04-description" id="pilot-describe"><div class="form-heading"><div>${aiIdentity()}</div><div><h2>哪里需要维修？</h2><p id="m04-rule-note">规则模拟整理，未接入在线 AI；请核对提取结果。</p></div></div><label class="field" for="pilot-description"><span>描述设备和故障</span><textarea id="pilot-description" class="input" name="description" required maxlength="500" aria-describedby="m04-rule-note pilot-description-error" placeholder="例如：南湖 3 栋 512 寝室空调不制冷了">${esc(description)}</textarea></label><p id="pilot-description-error" class="field-message" role="alert">${esc(error)}</p><div class="m04-entry-actions"><button class="btn primary" type="submit" ${disabled()}>整理报修信息 ${icon('arrow')}</button>${act('直接填写报修单','pilot-form','ghost',disabled())}</div></form>`;
  }
  function formHTML() {
    if (identity?.role !== 'student') return gate('student');
    if (phase === 'review') return `<section class="surface panel-pad m04-review" aria-busy="${busy}"><h2 tabindex="-1" id="pilot-review-title">核对报修信息</h2><p>确认后提交。需要修改时可返回编辑。</p><dl class="detail-meta"><div><dt>设备</dt><dd>${esc(confirmed.device)}</dd></div><div><dt>寝室地点</dt><dd>${esc(confirmed.location)}</dd></div><div><dt>演示联系电话</dt><dd>${esc(confirmed.phone)}</dd></div></dl><p class="detail-description">${esc(confirmed.description)}</p>${alert(error)}<div class="result-options">${act(busy ? '正在提交…' : '确认提交报修','pilot-create','primary',disabled())}${act('返回编辑','pilot-edit','secondary',disabled())}</div></section>`;
    if (phase === 'success') return `<section class="surface success-card" role="status"><span class="success-mark">${icon('check')}</span><h2 id="pilot-success-title" tabindex="-1">报修已提交</h2><p>工作人员受理后，你可以在“我的工单”查看进展。</p><p class="success-id">${esc(created.id)}</p><p>${statusBadge(created.status,labels)}</p><div class="result-options">${act('查看工单详情','pilot-detail','primary',`data-id="${esc(created.id)}"`)}${act('再报修一件','pilot-new')}</div></section>`;
    if (phase === 'describe') return describeHTML();
    const invalid = name => fieldErrors.includes(name) ? 'aria-invalid="true" aria-describedby="pilot-form-error"' : '';
    return `<form class="surface" id="pilot-repair-form"><div class="form-section"><div class="form-heading"><span class="service-icon">${icon('tool')}</span><div><h2>填写报修单</h2><p>核对并补充信息，下一步确认提交。</p></div></div><div class="field-grid"><div class="field"><label for="pilot-device">故障设备</label><select class="input" id="pilot-device" name="device" ${invalid('device')}>${devices.map(v => `<option ${v === draft.device ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label for="pilot-location">寝室地点</label><input class="input" id="pilot-location" name="location" value="${esc(draft.location)}" required maxlength="60" ${invalid('location')}></div><div class="field full"><label for="repair-detail">故障描述</label><textarea class="input" id="repair-detail" name="description" required minlength="4" maxlength="500" ${invalid('description')}>${esc(draft.description)}</textarea></div><div class="field full"><label for="pilot-phone">演示联系电话</label><input class="input" id="pilot-phone" name="phone" value="${esc(draft.phone)}" required pattern="1[0-9]{10}" inputmode="tel" maxlength="11" ${invalid('phone')}><small>不会发送短信或联系真实人员。</small></div></div><p class="field-message" id="pilot-form-error" role="alert">${esc(error)}</p></div><div class="form-foot"><span>你确认，才提交</span><div class="form-buttons">${act('返回描述','pilot-describe-mode','ghost',disabled())}<button class="btn primary" type="submit" ${disabled()}>核对报修信息</button></div></div></form>`;
  }
  function toolbar() {
    return `<div class="toolbar"><label class="field m04-filter" for="pilot-filter">工单状态<select id="pilot-filter" class="input" name="status"><option value="all">全部状态</option>${Object.entries(labels).map(([id,label]) => `<option value="${id}" ${id === statusFilter ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="search-box">${icon('search')}<input id="pilot-search" aria-label="搜索维修工单" placeholder="搜索编号、设备或地点" value="${esc(search)}"></label>${act(loading ? '正在刷新…' : '刷新工单','pilot-refresh','secondary',loading || busy ? 'disabled' : '')}</div>`;
  }
  function listHTML(staffView = false) {
    if (identity?.role !== (staffView ? 'staff' : 'student')) return '';
    const filtered = records.filter(r => (statusFilter === 'all' || r.status === statusFilter) && `${r.id} ${r.device} ${r.location} ${r.description}`.toLowerCase().includes(search.toLowerCase()));
    return `<div class="m04-list-feedback">${loading ? '<p role="status">正在读取工单…</p>' : ''}${listError ? `${alert(listError)}<p class="muted">${records.length ? '下方是上次读取的工单，可能不是最新状态。' : '工单暂不可读取，请恢复连接后刷新。'}</p>` : ''}</div><div class="surface records" aria-busy="${loading}">${filtered.length ? filtered.map(r => `<button class="record-row" data-action="pilot-detail" data-id="${esc(r.id)}"><span class="service-icon">${icon('tool')}</span><span class="row-copy"><span class="row-title">${esc(r.device)} · ${esc(r.description)}</span><span class="row-subtitle">${esc(r.location)} · ${esc(r.id)}</span></span><span class="record-meta">${statusBadge(r.status,labels)}<time datetime="${esc(r.created_at)}">${esc(stamp(r.created_at))}</time></span></button>`).join('') : !loading && !listError ? emptyState('inbox',records.length ? '没有符合筛选的工单' : staffView ? '暂无维修工单' : '还没有报修工单', records.length ? '试试其他状态或搜索条件。' : staffView ? '学生提交后会出现在这里。' : '描述故障，或直接填写报修单。') : ''}</div>`;
  }
  function aside() {
    return `<aside class="context-aside"><h3>简单，也有边界</h3><div class="aside-item">${icon('shield')}<div><strong>你确认，才提交</strong><p>描述整理后仍可修改，确认后才创建工单。</p></div></div><div class="aside-item">${icon('tool')}<div><strong>支持寝室设施</strong><p>空调、照明、水电、网络及其他寝室故障。</p></div></div><div class="aside-item">${icon('clock')}<div><strong>进度随时可查</strong><p>工作人员受理及完成时，会留下处理记录。</p></div></div></aside>`;
  }
  function pageHTML(staffView = false) {
    const blocked = gate(staffView ? 'staff' : 'student');
    const steps = `<div class="steps" aria-label="报修步骤">${['描述故障','核对信息','查看进度'].map((label,i) => `<span class="step ${i === (phase === 'success' ? 2 : phase === 'describe' ? 0 : 1) ? 'current' : ''}"><span>${i+1}</span><span>${label}</span></span>${i < 2 ? '<span class="step-line"></span>' : ''}`).join('')}</div>`;
    const heading = `<div class="page-heading"><div><span class="eyebrow">${staffView ? 'Staff workspace' : 'Dormitory / 02'}</span><h1>${staffView ? '维修工单' : '把故障交给我们。'}</h1><p>${staffView ? '查看待处理事务，记录每一次受理与维修。' : '描述故障，核对信息，确认后提交。'}</p></div><span class="badge">本地演示</span></div>`;
    if (blocked) return `<div class="m04-shell">${heading}${blocked}</div>`;
    return `<div class="m04-shell">${heading}${staffView ? toolbar() + '<div id="pilot-record-list">' + listHTML(true) + '</div>' : `<div class="flow-layout"><div class="flow-main">${steps}${formHTML()}<section class="m04-my-tickets"><div class="panel-head"><div><h2>我的工单</h2><p>这里只显示你的报修记录。</p></div></div>${toolbar()}<div id="pilot-record-list">${listHTML()}</div></section></div>${aside()}</div>`}</div>`;
  }
  function progressHTML() {
    const blocked = gate('student');
    return `<section class="m04-shell"><h2>我的报修工单</h2>${blocked || toolbar() + '<div id="pilot-record-list">' + listHTML() + '</div>'}</section>`;
  }
  async function refresh() {
    const version = ++refreshVersion;
    loading = true; update();
    try {
      const session = await request('/api/demo/session');
      if (version !== refreshVersion) return;
      acceptIdentity(session);
      const list = await request('/api/repairs');
      if (version !== refreshVersion) return;
      records = list; listError = '';
    } catch (e) {
      if (version !== refreshVersion) return;
      if (e.status === 401) { identity = null; records = []; listError = '演示会话已失效，请打开本地演示设置。'; }
      else listError = e.message;
    } finally { if (version === refreshVersion) { loading = false; update(); } }
  }
  function showDetail(r) {
    const allowed = identity?.role === 'staff' || (identity?.role === 'student' && r.student_id === identity.id);
    if (!allowed) throw new Error('请确认当前会话后重新打开工单。');
    const processing = identity.role === 'staff' && r.status !== 'done';
    const action = processing ? `<form id="pilot-transition" data-id="${esc(r.id)}" data-status="${esc(r.status)}"><div class="field"><label for="pilot-note">处理备注（必填）</label><textarea class="input" id="pilot-note" name="note" required maxlength="500" aria-describedby="pilot-transition-error" placeholder="说明本次处理情况或维修结果。"></textarea></div><p class="field-message" id="pilot-transition-error" role="alert"></p><div class="result-options"><button class="btn primary" type="submit">${r.status === 'pending' ? '受理并开始维修' : '标记维修完成'}</button>${act('刷新工单详情','pilot-detail-refresh','secondary',`data-id="${esc(r.id)}"`)}</div></form>` : '';
    openDialog(`<div class="m04-dialog"><div class="dialog-heading"><div><span class="eyebrow">维修工单</span><h2 id="dialog-title">${esc(r.device)} · ${esc(r.description.slice(0,26))}</h2></div>${act(icon('close'),'close-dialog','icon-button','aria-label="关闭工单详情"')}</div><div class="dialog-content"><dl class="detail-meta"><div><dt>工单编号</dt><dd>${esc(r.id)}</dd></div><div><dt>当前状态</dt><dd>${statusBadge(r.status,labels)}</dd></div><div><dt>寝室地点</dt><dd>${esc(r.location)}</dd></div><div><dt>演示联系电话</dt><dd>${esc(r.phone)}</dd></div></dl><p class="detail-description">${esc(r.description)}</p><h3>处理记录</h3><ol class="timeline">${r.history.map(h => `<li><span class="timeline-dot">${icon('check')}</span><strong>${esc(labels[h.to_status])}</strong><p>${esc(h.note)}</p><time datetime="${esc(h.occurred_at)}">${h.to_status === 'pending' ? '学生提交' : '工作人员处理'} · ${esc(stamp(h.occurred_at))}</time></li>`).join('')}</ol>${action}</div><div class="dialog-actions">${act('关闭详情','close-dialog')}</div></div>`);
  }
  async function detail(id) { showDetail(await request('/api/repairs/' + encodeURIComponent(id))); }
  async function perform(work, {settings = false, renderBusy = true} = {}) {
    if (busy) return;
    busy = true; error = ''; if (renderBusy) update();
    try { await work(); }
    catch (e) {
      if (settings) { settingsError = e.message; const node = root.getElementById('pilot-settings-error'); if (node) node.textContent = e.message; }
      else {
        error = e.message;
        if (e.status === 422 && phase === 'review') { phase = 'form'; confirmed = null; requestId = null; fieldErrors = e.fields || []; }
      }
      notify(e.message,true);
    } finally { busy = false; update(); }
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
    if (target.id === 'pilot-description') { description = target.value; draft.description = target.value; }
    if (target.closest('#pilot-repair-form') && target.name) draft[target.name] = target.value;
    if (target.name) fieldErrors = fieldErrors.filter(name => name !== target.name);
    if (target.id === 'pilot-search') {
      search = target.value;
      const list = root.getElementById('pilot-record-list');
      if (list) list.innerHTML = listHTML(identity?.role === 'staff');
    }
  });
  root.addEventListener('change', event => {
    const target = event.target;
    if (target.closest('#pilot-repair-form') && target.name) draft[target.name] = target.value;
    if (target.id === 'pilot-filter') { statusFilter = target.value; update('pilot-filter'); }
  });
  root.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.id.startsWith('pilot-')) return;
    event.preventDefault(); if (busy) return;
    if (form.id === 'pilot-describe') {
      description = values(form).description;
      const result = recognize(description);
      if (!['repair','clarifyRepair'].includes(result.type)) { fieldError(form,'请描述寝室设备的具体故障。',['description']); return; }
      draft = {...draft, ...(result.device ? {device:result.device} : {}), ...(result.location ? {location:result.location} : {}), description:result.description || description};
      confirmed = null; requestId = null; phase = 'form'; error = ''; update('repair-detail');
    } else if (form.id === 'pilot-repair-form') {
      draft = values(form);
      if (draft.description.length < 4) { fieldError(form,'请补充至少 4 个字的故障现象。',['description']); return; }
      if (!/^1[0-9]{10}$/.test(draft.phone)) { fieldError(form,'请填写 11 位演示手机号。',['phone']); return; }
      confirmed = {...draft}; requestId = makeRequestId(); phase = 'review'; error = ''; fieldErrors = []; update('pilot-review-title');
    } else if (form.id === 'pilot-login') {
      const data = values(form), submit = form.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      await perform(async () => { acceptIdentity(await request('/api/demo/session',{body:data})); closeDialog(); await refresh(); notify('演示会话已建立。'); },{settings:true});
      if (submit) submit.disabled = false;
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
    const control = event.target.closest('[data-action^="pilot-"]');
    if (!control || control.disabled || busy) return;
    const action = control.dataset.action;
    if (action === 'pilot-settings') openSettings();
    else if (action === 'pilot-view') { closeDialog(); navigate(control.dataset.view); }
    else if (action === 'pilot-form' || action === 'pilot-edit') { confirmed = null; requestId = null; phase = 'form'; error = ''; update('repair-detail'); }
    else if (action === 'pilot-describe-mode') { description = draft.description; phase = 'describe'; update('pilot-description'); }
    else if (action === 'pilot-new') { resetDraft(); update('pilot-description'); }
    else if (action === 'pilot-refresh') await perform(refresh);
    else if (action === 'pilot-detail') await perform(() => detail(control.dataset.id),{renderBusy:false});
    else if (action === 'pilot-detail-refresh') await perform(async () => {
      const note = root.getElementById('pilot-note')?.value || '';
      await detail(control.dataset.id);
      const field = root.getElementById('pilot-note'); if (field) field.value = note;
      else if (note) root.querySelector('.m04-dialog .dialog-content')?.insertAdjacentHTML('beforeend',`<p class="info-note">未提交的备注：${esc(note)}</p>`);
    },{renderBusy:false});
    else if (action === 'pilot-logout') await perform(async () => { await request('/api/demo/logout',{body:{}}); identity = null; records = []; closeDialog(); });
    else if (action === 'pilot-create') await perform(async () => {
      if (identity?.role !== 'student' || !confirmed || !requestId) throw new Error('请先确认学生会话及报修信息。');
      created = await request('/api/repairs',{body:{...confirmed,request_id:requestId}});
      // Acknowledged creation stays successful even if subsequent reads fail.
      phase = 'success'; confirmed = null; requestId = null;
      records = [created,...records.filter(r => r.id !== created.id)];
      update('pilot-success-title'); notify('报修已提交，可查看工单进展。');
      await refresh();
    });
  });
  return {
    start: refresh, formHTML, pageHTML, progressHTML, openSettings,
    setDraft(data) {
      draft = {...draft,...Object.fromEntries(Object.entries(data).filter(([k,v]) => ['device','location','description'].includes(k) && v !== undefined))};
      description = draft.description; confirmed = null; requestId = null; phase = 'form'; error = '';
    },
    isBusy: () => busy
  };
}
