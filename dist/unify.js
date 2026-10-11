import {pilotRequest} from './repair-api.js';
import {escapeHTML as esc, icon, aiIdentity, statusBadge, emptyState} from './components.js';

const labels={learning:'学习日程与作业',booking:'场地预约',repair:'寝室报修',material:'材料与证明',progress:'我的事务'};
const statuses={pending:'待受理',working:'维修中',done:'已完成',confirmed:'已预约',cancelled:'已取消',review:'待审核',returned:'已退回',approved:'已批准'};
export const repairHandoffHTML=(text,canUse)=>`<section class="surface unify-repair-handoff" aria-label="首页新报修描述"><h2>已有报修信息待核对</h2><p>当前信息已保留。首页的新描述：</p><p class="unify-original">${esc(text)}</p><div class="result-options">${canUse?'<button class="btn secondary" data-action="unify-use-repair-text">返回描述，使用新原文</button>':'<p>请先核实当前提交结果，再开始新的报修。</p>'}<button class="btn ghost" data-action="unify-keep-repair-draft">继续当前报修</button></div></section>`;
export const beijingTime=value=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
const openLink=kind=>`<button class="text-link" data-action="unify-open" data-kind="${kind}">${labels[kind]} ${icon('arrow')}</button>`;
const activityRows=records=>records.map(r=>`<button class="activity-row" data-action="unify-record" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}"><span class="service-icon">${icon(r.kind==='repair'?'tool':r.kind==='booking'?'users':'file')}</span><span class="row-copy"><span class="row-title">${esc(r.title)}</span><span class="row-subtitle" style="display:block">${esc(beijingTime(r.updated_at))} · 北京时间</span></span>${statusBadge(r.status,statuses)}</button>`).join('');

export function createUnifiedUI({root=globalThis.document,request=pilotRequest,onUnauthorized,openModule,openRecord,notify}) {
  let identity=null,epoch=0,version=0,summary=null,loading=false,readError='',query='',result=null,queryBusy=false,readVersion=0;
  function setIdentity(next) {
    if(identity?.account_id===next?.account_id&&identity?.role===next?.role)return;
    identity=next;epoch++;version++;readVersion++;summary=null;readError='';loading=false;query='';result=null;queryBusy=false;
  }
  function listHTML(){
    const notice=readError?`<p class="info-note" role="status">${esc(readError)} <button class="text-link" data-action="unify-refresh">重试读取</button></p>`:'';
    if(!summary)return notice+`<p role="status">${loading?'正在读取本人事务…':'尚未读取本人事务。'}</p>`;
    return notice+(summary.records.length?activityRows(summary.records):emptyState('inbox','暂无事务','从校园服务或报修入口开始办理。'));
  }
  function attentionHTML(){
    if(!summary)return `<p role="status">${esc(readError||'正在读取学习信息…')}</p>`;
    const rows=summary.assignments.filter(a=>a.status!=='submitted').slice(0,2);
    return rows.length?rows.map(a=>`<a class="attention-row" href="#learning"><span class="date-tile amber">${icon('book')}</span><span class="row-copy"><span class="row-title">${esc(a.course_name)} · ${esc(a.title)}</span><span class="row-subtitle" style="display:block">${esc(beijingTime(a.due_at))} 截止 · ${a.overdue?'已截止':a.urgent?'即将到期':'尚未提交'}</span></span>${icon('chevron')}</a>`).join(''):emptyState('check','近期作业已完成','前往学习页查看课表与课程。');
  }
  function homeHTML(){
    const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'}).format(summary?new Date(summary.now):new Date());
    return `<section class="home-intro"><div class="greeting">${icon('sun')}<span>你好，${esc(identity?.name||'同学')}</span><span>·</span><span>${esc(date)}</span></div><h1>今天有什么需要处理的？</h1><p>告诉 SmartCampus 你的需求，让校园事务更简单。</p></section><section class="intent-area" aria-label="智能校园入口"><form class="command" id="intent-form"><div class="command-top">${aiIdentity()}</div><textarea id="intent-input" name="query" maxlength="500" rows="2" aria-label="描述你的校园需求" placeholder="例如：我们寝室空调不制冷了…" required>${esc(query)}</textarea><div class="command-bottom"><div class="command-scope">${icon('shield')}<span>学习 · 预约 · 报修 · 材料</span><kbd class="kbd">Ctrl K</kbd></div><button class="btn primary" type="submit" ${queryBusy?'disabled':''}>开始办理 ${icon('arrow')}</button></div></form><div class="suggestions"><button class="suggestion" data-action="prompt" data-query="我还有什么作业没交？">${icon('book')}查看未交作业</button><button class="suggestion" data-action="prompt" data-query="寝室空调不制冷了">${icon('tool')}寝室报修</button><button class="suggestion" data-action="prompt" data-query="我要申请在读证明">${icon('file')}申请在读证明</button></div><p class="intent-footnote">整理信息和查询进度，提交仍由你确认</p><div id="intent-result" class="result" aria-live="polite">${resultHTML()}</div></section><div class="home-bottom"><section><div class="section-head"><h2>需要留意</h2><a class="text-link" href="#learning">全部任务 ${icon('chevron')}</a></div><div class="surface attention-list" id="unify-attention">${attentionHTML()}</div></section><section><div class="section-head"><h2>正在办理</h2><a class="text-link" href="#progress">我的事务 ${icon('chevron')}</a></div><div class="surface activity-list" id="unify-activity">${activeHTML()}</div></section></div>`;
  }
  function activeHTML(){
    if(!summary)return `<p role="status">${esc(readError||'正在读取本人事务…')}</p>`;
    const active=summary.records.filter(r=>!['done','approved','cancelled'].includes(r.status));
    return (readError?`<p class="info-note" role="status">${esc(readError)} <button class="text-link" data-action="unify-refresh">重试</button></p>`:'')+(active.length?activityRows(active.slice(0,2)):emptyState('inbox','暂无办理中的事务','有需要时，一句话开始。'));
  }
  function resultHTML(){
    if(!result)return '';
    if(result.loading)return '<section class="surface query-result" role="status">正在识别需求…</section>';
    if(result.error)return `<section class="surface query-result"><h2>暂时未能整理需求</h2><p>${esc(result.error)}</p><p>原文已保留，也可以直接使用模块入口。</p><div class="result-options">${Object.keys(labels).map(openLink).join('')}</div></section>`;
    if(!result.intents.length)return `<section class="surface query-result"><h2>请从支持的校园事务中选择</h2><p>目前支持学习、场地预约、寝室报修、三类材料与本人进度查询。</p><div class="result-options">${Object.keys(labels).map(openLink).join('')}</div></section>`;
    if(result.intents.length>1)return `<section class="surface query-result"><h2>这次先处理哪一件？</h2><p>原文保留，每次只进入一个办理流程。</p><div class="result-options">${result.intents.map(openLink).join('')}</div></section>`;
    const kind=result.intents[0];
    if(kind==='learning')return `<section class="surface query-result"><h2>你的学习安排</h2>${readError?`<p role="status">${esc(readError)}</p>`:''}${summary?`<p>今日 ${summary.today_sessions.length} 节课 · ${summary.assignments.filter(a=>a.status!=='submitted').length} 项未提交作业 · 北京时间</p>${summary.next_session?`<p>下一节课：${esc(summary.next_session.course_name)} · ${esc(beijingTime(summary.next_session.start_at))}</p>`:''}${attentionHTML()}`:'<p>正在读取学习信息…</p>'}${openLink(kind)}</section>`;
    if(kind==='progress')return `<section class="surface query-result"><h2>本人事务进度</h2>${listHTML()}${openLink(kind)}</section>`;
    const booking=result.booking;
    return `<section class="surface query-result"><h2>${labels[kind]}</h2><p>${kind==='booking'?`进入场地页核对并选择可用时段。${booking?.resource_id?' 已明确：'+(booking.resource_id==='badminton-1'?'羽毛球场':'讨论室')+'。':''}${booking?.date?' 日期：'+esc(booking.date)+'。':''}`:kind==='repair'?'将原文带入故障描述，核对后再确认提交。':'将原文带入材料匹配；普通选择入口也始终可用。'}</p>${openLink(kind)}</section>`;
  }
  function updateSummary(){
    const activity=root.getElementById('unify-activity'),attention=root.getElementById('unify-attention'),progress=root.getElementById('unify-progress');
    // Do not replace focused controls during background refresh; next navigation
    // still reads the current state. Error/status has a separate live region.
    for(const [node,html] of [[activity,activeHTML()],[attention,attentionHTML()],[progress,listHTML()]]) {
      if(node&&!node.contains(root.activeElement))node.innerHTML=html;
    }
    const output=root.getElementById('intent-result');if(output&&result?.intents?.some(k=>['learning','progress'].includes(k))&&!output.contains(root.activeElement))output.innerHTML=resultHTML();
  }
  async function start(){
    if(identity?.role!=='student')return;
    const ticket=++readVersion,owner=epoch;loading=true;updateSummary();
    try {const data=await request('/api/unify/summary');if(owner!==epoch||ticket!==readVersion)return;summary=data;readError='';}
    catch(e){if(owner!==epoch||ticket!==readVersion)return;if(e.status===401){onUnauthorized();return;}readError=summary?'更新失败，显示上次读取的信息，可能不是最新。':'暂时无法读取，请恢复连接后重试。';}
    finally{if(owner===epoch&&ticket===readVersion){loading=false;updateSummary();}}
  }
  async function runQuery(text){
    if(identity?.role!=='student'||queryBusy)return;
    text=String(text).trim();if(!text){notify('请先描述你的需求。',true);return;}
    query=text;const ticket=++version,owner=epoch;queryBusy=true;result={loading:true};
    const output=root.getElementById('intent-result'),button=root.querySelector('#intent-form button[type="submit"]');
    if(output)output.innerHTML=resultHTML();if(button)button.disabled=true;
    try {const data=await request('/api/unify/matches',{body:{text,request_version:ticket}});if(owner!==epoch||ticket!==version||data.request_version!==ticket)return;result=data;const node=root.getElementById('intent-result');if(node)node.innerHTML=resultHTML();if(data.intents.some(k=>['learning','progress'].includes(k)))await start();}
    catch(e){if(owner!==epoch||ticket!==version)return;if(e.status===401){onUnauthorized();return;}result={error:'在线服务暂不可用，请重试或直接选择模块。'};const node=root.getElementById('intent-result');if(node)node.innerHTML=resultHTML();}
    finally{if(owner===epoch){queryBusy=false;if(button?.isConnected)button.disabled=false;}}
  }
  function progressHTML(){return `<div class="unify-progress-shell"><div class="page-heading"><div><h1>每一件事，都有进展。</h1><p>本人预约、报修和材料申请，统一查看。</p></div><button class="btn secondary" data-action="unify-refresh">刷新进度</button></div><div class="surface records" id="unify-progress">${listHTML()}</div></div>`;}
  root.addEventListener('input',event=>{if(event.target.id==='intent-input'){query=event.target.value;version++;result=null;const node=root.getElementById('intent-result');if(node)node.innerHTML='';}});
  root.addEventListener('click',async event=>{
    const node=event.target.closest('[data-action^="unify-"]');if(!node)return;
    if(node.dataset.action==='unify-refresh')await start();
    else if(node.dataset.action==='unify-open')await openModule(node.dataset.kind,{text:query,booking:result?.booking});
    else if(node.dataset.action==='unify-record')await openRecord(node.dataset.kind,node.dataset.id);
  });
  root.defaultView?.addEventListener('focus',()=>{if(root.getElementById('unify-activity')||root.getElementById('unify-progress'))start();});
  return {setIdentity,start,homeHTML,progressHTML,runQuery,isBusy:()=>queryBusy};
}
