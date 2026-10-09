import { pilotRequest } from './repair-api.js';
import { escapeHTML as esc, button, statusBadge, emptyState } from './components.js';

const labels = { pending:'待受理', working:'维修中', done:'已完成' };
const devices = ['空调','照明','水电','网络','其他'];
const stamp = value => new Date(value).toLocaleString();

export function createRepairPilot({ render, notify, openDialog, closeDialog, student }) {
  let identity = null, records = [], draft = null, confirmed = null, requestId = null;
  let busy = false, error = '', loading = true;
  let refreshVersion = 0;
  const normalDraft = () => ({ device:'空调', location:student.dorm, description:'', phone:student.phone });
  const message = () => `<p class="field-message" role="alert">${esc(error)}</p>`;
  const getFormValues = form => Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,String(v).trim()]));

  function sessionHTML() {
    return `<section class="surface panel-pad"><h2>Backend Pilot · 本地演示报修</h2><p>工单仅保存到本地服务，不与旧 Mock 工单混合；当前无在线 AI。演示会话不是生产认证。</p>
      <p>当前会话：${identity ? esc(identity.role === 'staff' ? '工作人员' : '学生') + ' · ' + esc(identity.id) : '未登录'}</p>
      <form id="pilot-login"><label class="field" for="pilot-code"><span>本次启动的演示码（由本机服务启动窗口提供）</span><input id="pilot-code" class="input" name="code" type="password" autocomplete="off" required maxlength="100"></label>
      <button class="btn secondary" type="submit" ${busy ? 'disabled' : ''}>建立或切换演示会话</button></form>
      <div class="result-options">${identity ? button('退出演示会话','pilot-logout','ghost','type="button"') : ''}${button('刷新工单','pilot-refresh','secondary','type="button"')}<a class="text-link" href="?backend=pilot#repair">学生报修</a><a class="text-link" href="?backend=pilot#staff-repair">工作人员工单</a><a class="text-link" href="?#repair">返回旧 Mock 模式</a></div>${message()}</section>`;
  }

  function formHTML() {
    draft ||= normalDraft();
    if (identity?.role !== 'student') return '<p class="info-note">请建立 Student 演示会话后填写报修。Staff 会话只能处理工单。</p>';
    if (confirmed) return `<section class="surface panel-pad"><h2>核对并确认报修信息</h2><dl class="detail-meta"><div><dt>设备</dt><dd>${esc(confirmed.device)}</dd></div><div><dt>寝室</dt><dd>${esc(confirmed.location)}</dd></div><div><dt>演示手机号</dt><dd>${esc(confirmed.phone)}</dd></div></dl><p class="detail-description">${esc(confirmed.description)}</p><p>确认后才向服务端提交；连接失败保留原请求标识。</p>${message()}<div class="result-options">${button(busy ? '正在提交…' : '确认提交报修','pilot-create','primary',`type="button" ${busy ? 'disabled' : ''}`)}${button('返回编辑','pilot-edit','secondary',`type="button" ${busy ? 'disabled' : ''}`)}</div></section>`;
    return `<form class="surface" id="pilot-repair-form"><div class="form-section"><h2>普通表单报修</h2><p>目前仅支持寝室设施。下一步核对信息，此处不会创建工单。</p><div class="field-grid"><div class="field"><label for="pilot-device">故障设备</label><select class="input" id="pilot-device" name="device">${devices.map(v => `<option ${v === draft.device ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label for="pilot-location">寝室地点</label><input class="input" id="pilot-location" name="location" value="${esc(draft.location)}" required maxlength="60"></div><div class="field full"><label for="repair-detail">故障描述</label><textarea class="input" id="repair-detail" name="description" required minlength="4" maxlength="500">${esc(draft.description)}</textarea></div><div class="field full"><label for="pilot-phone">演示手机号</label><input class="input" id="pilot-phone" name="phone" value="${esc(draft.phone)}" required pattern="1[0-9]{10}" inputmode="tel" maxlength="11"><small>不会发送短信或联系真实人员。</small></div></div>${message()}</div><div class="form-foot"><span>不会写入旧 Mock 数据</span><button class="btn primary" type="submit" ${busy ? 'disabled' : ''}>核对报修信息</button></div></form>`;
  }

  function listHTML(staffView = false) {
    if (loading) return '<p role="status">正在读取服务端工单…</p>';
    if (!identity) return '<p>请先建立演示会话。</p>';
    if (staffView && identity.role !== 'staff') return '<p>当前 Student 会话不能处理工单，请使用 Staff 演示码。</p>';
    return `<div class="surface records">${records.length ? records.map(r => `<button class="record-row" data-action="pilot-detail" data-id="${esc(r.id)}"><span class="row-copy"><span class="row-title">${esc(r.device)} · ${esc(r.description)}</span><span class="row-subtitle">${esc(r.id)} · ${esc(r.location)}</span></span><span class="record-meta">${statusBadge(r.status,labels)}<small>${esc(stamp(r.created_at))}</small></span></button>`).join('') : emptyState('inbox','暂无服务端工单','确认报修后将在这里显示。')}</div>`;
  }

  async function refresh() {
    const version = ++refreshVersion;
    loading = true;
    try {
      const session = await pilotRequest('/api/demo/session');
      const list = await pilotRequest('/api/repairs');
      if (version !== refreshVersion) return;
      identity = session; records = list; error = '';
    } catch (e) {
      if (version !== refreshVersion) return;
      identity = null; records = []; error = e.message;
    } finally {
      if (version === refreshVersion) { loading = false; render(false); }
    }
  }

  async function detail(id) {
    const r = await pilotRequest('/api/repairs/' + encodeURIComponent(id));
    const action = identity?.role === 'staff' && r.status !== 'done'
      ? `<form id="pilot-transition" data-id="${esc(id)}" data-status="${esc(r.status)}"><label class="field" for="pilot-note"><span>处理备注（必填）</span><textarea class="input" id="pilot-note" name="note" required maxlength="500"></textarea></label><p class="field-message" id="pilot-transition-error" role="alert"></p><button class="btn primary" type="submit">${r.status === 'pending' ? '受理并开始维修' : '标记维修完成'}</button></form>` : '';
    openDialog(`<div class="dialog-heading"><h2 id="dialog-title">服务端工单 · ${esc(r.id)}</h2></div><div class="dialog-content"><p>${statusBadge(r.status,labels)}</p><p>${esc(r.location)} · ${esc(r.device)}</p><p class="detail-description">${esc(r.description)}</p><p>更新时间：${esc(stamp(r.updated_at))}</p><h3>处理历史</h3><ol>${r.history.map(h => `<li>${esc(labels[h.to_status])} · ${esc(h.note)}<br><small>${esc(h.actor_id)} · ${esc(stamp(h.occurred_at))}</small></li>`).join('')}</ol>${action}</div><div class="dialog-actions">${button('关闭详情','close-dialog','secondary')}</div>`);
  }

  async function perform(work) {
    if (busy) return;
    busy = true; error = '';
    try { await work(); } catch (e) { error = e.message; notify(e.message,true); }
    finally { busy = false; render(false); }
  }

  document.addEventListener('input', event => {
    if (event.target.closest('#pilot-repair-form') && draft && event.target.name) {
      draft[event.target.name] = event.target.value;
    }
  });
  document.addEventListener('change', event => {
    if (event.target.closest('#pilot-repair-form') && draft && event.target.name) draft[event.target.name] = event.target.value;
  });
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.id.startsWith('pilot-')) return;
    event.preventDefault();
    if (busy) return;
    if (form.id === 'pilot-repair-form') {
      draft = getFormValues(form);
      confirmed = {...draft}; requestId = crypto.randomUUID(); error = ''; render(false);
    } else if (form.id === 'pilot-login') {
      const values = getFormValues(form);
      await perform(async () => {
        const previousId = identity?.id;
        identity = await pilotRequest('/api/demo/session',{body:values});
        if (previousId !== identity.id || identity.role !== 'student') { confirmed = null; requestId = null; }
        closeDialog(); await refresh();
      });
    } else if (form.id === 'pilot-transition') {
      await perform(async () => {
        const submit = form.querySelector('button'); submit.disabled = true;
        try {
          await pilotRequest(`/api/repairs/${encodeURIComponent(form.dataset.id)}/transitions`, {body:{expected_status:form.dataset.status,status:form.dataset.status === 'pending' ? 'working' : 'done',note:getFormValues(form).note}});
          closeDialog(); await refresh(); notify('服务端工单状态已更新。');
        } catch (e) {
          form.querySelector('#pilot-transition-error').textContent = e.message; submit.disabled = false; throw e;
        }
      });
    }
  });
  document.addEventListener('click', async event => {
    const control = event.target.closest('[data-action^="pilot-"]');
    if (!control || control.disabled || busy) return;
    const action = control.dataset.action;
    if (action === 'pilot-edit') { confirmed = null; requestId = null; error = ''; render(false); }
    else if (action === 'pilot-detail') await perform(() => detail(control.dataset.id));
    else if (action === 'pilot-refresh') await perform(refresh);
    else if (action === 'pilot-logout') await perform(async () => { await pilotRequest('/api/demo/logout',{body:{}}); identity = null; records = []; confirmed = null; requestId = null; closeDialog(); });
    else if (action === 'pilot-create') {
      control.disabled = true;
      await perform(async () => {
        if (!confirmed || !requestId) throw new Error('请先核对报修信息');
        const record = await pilotRequest('/api/repairs',{body:{...confirmed,request_id:requestId}});
        draft = normalDraft(); confirmed = null; requestId = null;
        await refresh(); notify('服务端报修已创建：' + record.id); await detail(record.id);
      });
    }
  });

  return {
    start: refresh, formHTML,
    pageHTML: staffView => sessionHTML() + (staffView ? '' : formHTML()) + '<h2>服务端报修进度</h2>' + listHTML(staffView),
    progressHTML: () => sessionHTML() + '<h2>服务端报修进度</h2>' + listHTML(),
    setDraft(values) { draft = {...normalDraft(),...Object.fromEntries(Object.entries(values).filter(([k,v]) => ['device','location','description'].includes(k) && v !== undefined))}; confirmed = null; requestId = null; },
    isBusy: () => busy
  };
}
