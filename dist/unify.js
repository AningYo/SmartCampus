import {pilotRequest} from './repair-api.js';
import {escapeHTML as esc, icon, aiIdentity, statusBadge, emptyState} from './components.js';

const labels={learning:'学习日程与作业',assessment:'课堂测验',booking:'场地预约',repair:'寝室报修',material:'材料与证明',progress:'我的事务'};
const routes={learning:'learning',assignment:'learning',assessment:'assessment',booking:'booking',repair:'repair',material:'materials',progress:'progress'};
const cardLabels={...labels,assignment:'提交作业'};
export const isAssignmentRequest=text=>!/(未交|没交|未提交|没提交|还有什么)/.test(text)&&/(提交.*作业|交.{0,12}作业|作业.*提交)/.test(text);
const statuses={pending:'待受理',working:'维修中',done:'已完成',confirmed:'已预约',cancelled:'已取消',review:'待审核',returned:'已退回',approved:'已批准'};
export function homeGuidance(summary,round=0){
  const choices=[];
  const pending=summary?.assignments?.filter(a=>a.status!=='submitted'&&!a.overdue)||[];
  if(pending.length)choices.push({kind:'learning',text:'我还有什么作业没交？',label:pending.some(a=>a.urgent)?'先看看临期作业':'查看未交作业',icon:'book'});
  else if(summary?.next_session)choices.push({kind:'learning',text:'下一节课是什么？',label:'安排下一节课',icon:'book'});
  else choices.push({kind:'learning',text:'本周课表是什么？',label:'看看本周课表',icon:'book'});
  if(summary?.records?.some(r=>r.status==='returned'))choices.push({kind:'progress',text:'查看退回的材料申请',label:'补充退回的材料',icon:'file'});
  else if(summary?.records?.some(r=>!['done','approved','cancelled'].includes(r.status)))choices.push({kind:'progress',text:'我的事务进度',label:'看看办理进度',icon:'clock'});
  else choices.push({kind:'booking',text:'',label:'安排运动或讨论',icon:'users'});
  choices.push(summary?.records?.some(r=>r.kind==='repair'&&!['done','cancelled'].includes(r.status))
    ?{kind:'material',text:'',label:'了解可办材料',icon:'file'}
    :{kind:'repair',text:'',label:'描述寝室故障',icon:'tool'});
  if(!round)return choices;
  const pool=[...choices,
    {kind:'learning',text:'今天课表是什么？',label:'看看今日课表',icon:'book'},
    {kind:'assignment',text:'',label:'准备提交作业',icon:'file'},
    {kind:'material',text:'',label:'选择需要的证明',icon:'file'},
    {kind:'booking',text:'',label:'找一段空闲时间',icon:'users'},
    {kind:'progress',text:'我的事务进度',label:'查看本人事务',icon:'clock'},
    {kind:'learning',text:'本周课表是什么？',label:'规划本周学习',icon:'book'}];
  const offset=round*3%pool.length;
  return Array.from({length:3},(_,i)=>pool[(offset+i)%pool.length]);
}
export const repairHandoffHTML=(text,canUse)=>`<section class="surface unify-repair-handoff" aria-label="首页新报修描述"><h2>已有报修信息待核对</h2><p>当前信息已保留。首页的新描述：</p><p class="unify-original">${esc(text)}</p><div class="result-options">${canUse?'<button class="btn secondary" data-action="unify-use-repair-text">返回描述，使用新原文</button>':'<p>请先核实当前提交结果，再开始新的报修。</p>'}<button class="btn ghost" data-action="unify-keep-repair-draft">继续当前报修</button></div></section>`;
export const beijingTime=value=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
const openLink=kind=>`<button class="text-link" data-action="unify-open" data-kind="${kind}">${labels[kind]} ${icon('arrow')}</button>`;
const closeButton=()=>`<button type="button" class="icon-button home-card-close" data-action="unify-close" aria-label="关闭办理卡片" title="关闭">${icon('close-small')}</button>`;
const cardHeading=(title,link='',kind='')=>`<div class="home-card-heading"><div class="home-card-title-group"><span class="home-card-symbol" aria-hidden="true">${icon({learning:'book',assignment:'file',assessment:'book',booking:'users',repair:'tool',material:'file',progress:'clock'}[kind]||'spark')}</span><h2 id="home-card-title" tabindex="-1">${title}</h2></div><div class="home-card-actions">${link}${closeButton()}</div></div>`;
const activityRows=records=>records.map(r=>`<button class="activity-row" data-action="unify-record" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}"><span class="service-icon">${icon(r.kind==='repair'?'tool':r.kind==='booking'?'users':'file')}</span><span class="row-copy"><span class="row-title">${esc(r.title)}</span><span class="row-subtitle" style="display:block">${esc(beijingTime(r.updated_at))}</span></span>${statusBadge(r.status,statuses)}</button>`).join('');

// The entry owns presentation only. Each existing controller remains the sole
// owner of drafts, confirmed snapshots, permissions and business writes.
export function createUnifiedUI({root=globalThis.document,request=pilotRequest,onUnauthorized,openModule,openRecord,notify,controllers={},transitionGuidance=async(_node,apply)=>apply()}) {
  let identity=null,epoch=0,version=0,summary=null,loading=false,readError='',query='',result=null,queryBusy=false,readVersion=0;
  let card=null,cardVersion=0,recordFilter='all',cardText='',mounted=false,cardClosed=false,guidanceRound=0,guidanceBusy=false,guidanceVersion=0;
  let planRecords=null;
  const semanticDisabled=new Map();
  function lockConfirmation(lock){
    if(!lock){for(const [node,disabled] of semanticDisabled)if(node.isConnected)node.disabled=disabled;semanticDisabled.clear();return;}
    root.querySelectorAll?.('#home-card button[type="submit"], #home-card [data-action="booking-confirm"], #home-card [data-action="booking-cancel-confirm"]').forEach(node=>{if(!semanticDisabled.has(node))semanticDisabled.set(node,node.disabled);node.disabled=true;});
  }
  root.addEventListener('submit',event=>{if(queryBusy&&event.target.closest?.('#home-card')){event.preventDefault();event.stopImmediatePropagation();notify('正在整理修改，请等待新信息后再确认。',true);}},true);
  root.addEventListener('click',event=>{if(queryBusy&&event.target.closest?.('#home-card [data-action="booking-confirm"], #home-card [data-action="booking-cancel-confirm"]')){event.preventDefault();event.stopImmediatePropagation();}},true);
  const controller=kind=>controllers[kind==='assignment'?'learning':kind];
  const pending=()=>Object.values(controllers).some(c=>c?.hasPending?.()||(c?.isWriting?.()??c?.isBusy?.()));
  function cancelEntryRead(){
    if(!queryBusy)return;
    version++;cardVersion++;queryBusy=false;lockConfirmation(false);
    for(const c of Object.values(controllers))c?.cancelHomeParsing?.();
    const submit=root.querySelector('#intent-form button[type="submit"]');if(submit)submit.disabled=false;
  }
  function leaveHome(){cardVersion++;version++;guidanceVersion++;guidanceBusy=false;root.getElementById('home-guidance-refresh')?.removeAttribute('aria-busy');queryBusy=false;lockConfirmation(false);mounted=false;for(const c of Object.values(controllers))c?.leaveHome?.();}
  function setIdentity(next) {
    if(identity?.account_id===next?.account_id&&identity?.role===next?.role){identity=next;return;}
    leaveHome();identity=next;epoch++;version++;readVersion++;summary=null;readError='';loading=false;query='';result=null;queryBusy=false;card=null;cardText='';recordFilter='all';cardClosed=false;guidanceRound=0;planRecords=null;
  }
  function listHTML(filter='all'){
    const notice=readError?`<p class="info-note" role="status">${esc(readError)} <button class="text-link" data-action="unify-refresh">重试读取</button></p>`:'';
    if(!summary)return notice+`<p role="status">${loading?'正在读取本人事务…':'尚未读取本人事务。'}</p>`;
    const records=(card?.kind==='progress'&&planRecords||summary.records).filter(r=>filter==='all'||r.kind===filter);
    return notice+(records.length?activityRows(records):emptyState('inbox',summary.records.length?'此分类暂无事务':'暂无事务','从校园服务或报修入口开始办理。'));
  }
  function attentionHTML(){
    if(!summary)return `<p role="status">${esc(readError||'正在读取学习信息…')}</p>`;
    const rows=summary.assignments.filter(a=>a.status!=='submitted').slice(0,2);
    const now=Date.parse(summary.now),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date(now));
    const quizzes=(summary.assessments||[]).filter(q=>q.attempt?.status==='active'||q.status==='published'&&!q.attempt&&Date.parse(q.close_at)>now&&(Date.parse(q.close_at)-now<=48*3600000||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date(q.open_at))===today)).sort((a,b)=>Date.parse(a.attempt?.effective_deadline||a.close_at)-Date.parse(b.attempt?.effective_deadline||b.close_at));
    const quizHTML=quizzes.slice(0,2).map(q=>`<button type="button" class="attention-row" data-action="unify-record" data-kind="assessment" data-id="${esc(q.id)}"><span class="date-tile amber">${icon('book')}</span><span class="row-copy"><span class="row-title">${esc(q.course_name)} · ${esc(q.title)}</span><span class="row-subtitle" style="display:block">${esc(beijingTime(q.attempt?.effective_deadline||q.close_at))} 截止 · ${q.attempt?'作答中':'未开考'} · 合成演示测验</span></span>${icon('chevron')}</button>`).join('');
    return quizHTML+(rows.length?rows.map(a=>`<a class="attention-row" href="#learning"><span class="date-tile amber">${icon('book')}</span><span class="row-copy"><span class="row-title">${esc(a.course_name)} · ${esc(a.title)}</span><span class="row-subtitle" style="display:block">${esc(beijingTime(a.due_at))} 截止 · ${a.overdue?'已截止':a.urgent?'即将到期':'尚未提交'}</span></span>${icon('chevron')}</a>`).join(''):quizzes.length?'':emptyState('check',summary.assignments.length?'近期作业已完成':'暂无作业安排','前往学习页查看课表与课程。'));
  }
  function guidanceHTML(){return homeGuidance(summary,guidanceRound).map(g=>`<button type="button" class="suggestion" data-action="unify-guide" data-kind="${g.kind}" data-query="${esc(g.text)}">${icon(g.icon)}<span>${esc(g.label)}</span></button>`).join('');}
  function updateGuidance(){
    const host=root.getElementById('home-guidance-items');if(!host)return;
    const buttons=host.querySelectorAll?.('[data-action="unify-guide"]');
    if(!buttons?.length){host.innerHTML=guidanceHTML();return;}
    // Three fixed buttons retain keyboard focus and their hit areas during a swap.
    homeGuidance(summary,guidanceRound).forEach((g,i)=>{const b=buttons[i];b.dataset.kind=g.kind;b.dataset.query=g.text;b.innerHTML=`${icon(g.icon)}<span>${esc(g.label)}</span>`;});
  }
  async function refreshGuidance(){
    const host=root.getElementById('home-guidance-items'),button=root.getElementById('home-guidance-refresh');
    if(!host||guidanceBusy)return;
    const owner=epoch,ticket=++guidanceVersion;guidanceBusy=true;
    if(button)button.setAttribute('aria-busy','true');
    try{await transitionGuidance(host,()=>{if(owner===epoch&&ticket===guidanceVersion&&root.getElementById('home-guidance-items')===host){guidanceRound++;updateGuidance();}});}
    finally{if(owner===epoch&&ticket===guidanceVersion){guidanceBusy=false;button?.removeAttribute('aria-busy');}}
  }
  function homeHTML(){
    const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'}).format(summary?new Date(summary.now):new Date());
    mounted=false;
return `<section class="home-intro"><div class="greeting">${icon('sun')}<span>你好，${esc(identity?.name||'同学')}</span><span>·</span><span>${esc(date)}</span></div><h1>今天有什么需要处理的？</h1><p>告诉 SmartCampus 你的需求，让校园事务更简单。</p></section><section class="intent-area" aria-label="智能校园入口"><form class="command" id="intent-form"><div class="command-top">${aiIdentity()}</div><textarea id="intent-input" name="query" maxlength="500" rows="2" aria-label="描述你的校园需求" placeholder="例如：我们寝室空调不制冷了…" required>${esc(query)}</textarea><div class="command-bottom"><div class="command-scope">${icon('shield')}<span>学习 · 预约 · 报修 · 材料</span><kbd class="kbd">Ctrl K</kbd></div><button class="btn primary" type="submit" ${queryBusy?'disabled':''}>开始办理 <span class="home-entry-arrow" aria-hidden="true">${icon('arrow')}</span></button></div></form><div class="suggestions home-guidance" id="home-guidance"><div id="home-guidance-items" class="home-guidance-items">${guidanceHTML()}</div><button type="button" class="icon-button home-guidance-refresh" id="home-guidance-refresh" data-action="unify-guidance-refresh" aria-label="换一组推荐" title="换一组推荐">${icon('refresh-small')}</button></div><p class="intent-footnote">整理信息和查询进度，提交仍由你确认</p><div id="intent-result" class="result">${resultHTML()}</div></section><div class="home-bottom"><section><div class="section-head"><h2>需要留意</h2><a class="text-link" href="#learning">全部任务 ${icon('chevron')}</a></div><div class="surface attention-list" id="unify-attention">${attentionHTML()}</div></section><section><div class="section-head"><h2>正在办理</h2><a class="text-link" href="#progress">我的事务 ${icon('chevron')}</a></div><div class="surface activity-list" id="unify-activity">${activeHTML()}</div></section></div>`;
  }
  function activeHTML(){
    if(!summary)return `<p role="status">${esc(readError||'正在读取本人事务…')}</p>`;
    const active=summary.records.filter(r=>!['done','approved','cancelled'].includes(r.status));
    return (readError?`<p class="info-note" role="status">${esc(readError)} <button class="text-link" data-action="unify-refresh">重试</button></p>`:'')+(active.length?activityRows(active.slice(0,2)):emptyState('inbox','暂无办理中的事务','有需要时，一句话开始。'));
  }
  function resultHTML(){
    if(cardClosed)return controller(card?.kind)?.hasPending?.()?`<p class="info-note" role="status">原提交快照已保留，请先核对结果。<button type="button" class="text-link" data-action="unify-recover">继续核对原提交</button></p>`:'';
    if(card)return cardHTML();
    if(!result)return '';
    if(result.loading)return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading('这次需要办理什么？')}<p class="home-card-status" id="home-card-status" role="status">正在识别需求…</p><div id="home-card-body" aria-busy="true"><p>原文已保留，正在整理…</p></div><div id="home-card-detail"></div></section>`;
    const choices=(title,body,kinds)=>`<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading(title)}<p class="home-card-status" id="home-card-status" role="status">${body}</p><div id="home-card-body"><div class="result-options">${kinds.map(openLink).join('')}</div></div><div id="home-card-detail"></div></section>`;
    if(result.error)return choices('暂时未能整理需求',`${esc(result.error)} 原文已保留，也可以直接选择下面的事项。`,Object.keys(labels));
    if(result.plans?.length>1)return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading('这次先处理哪一件？')}<p class="home-card-status" role="status">原文保留，每次只办理一个事项；选择后仍需核对。</p><div id="home-card-body"><div class="result-options">${result.plans.map((p,index)=>`<button class="btn secondary" data-action="unify-plan" data-index="${index}">${esc(labels[p.intent]||'校园事务')} · ${esc(p.fields?.assignment_name||p.fields?.service||p.fields?.date||p.fields?.description||p.action)}</button>`).join('')}</div></div><div id="home-card-detail"></div></section>`;
    if(!result.intents.length)return choices('请从支持的校园事务中选择','目前支持学习、场地预约、寝室报修、三类材料与本人进度查询。',Object.keys(labels));
    if(result.intents.length>1)return choices('这次先处理哪一件？','原文保留，每次只办理一个事项。',result.intents);
    const kind=result.intents[0];
    if(kind==='learning')return `<section class="surface query-result">${cardHeading('你的学习安排')}${readError?`<p role="status">${esc(readError)}</p>`:''}${summary?`<p>今日 ${summary.today_sessions.length} 节课 · ${summary.assignments.filter(a=>a.status!=='submitted').length} 项未提交作业</p>${summary.next_session?`<p>下一节课：${esc(summary.next_session.course_name)} · ${esc(beijingTime(summary.next_session.start_at))}</p>`:''}${attentionHTML()}`:'<p>正在读取学习信息…</p>'}${openLink(kind)}</section>`;
    if(kind==='progress')return `<section class="surface query-result">${cardHeading('本人事务进度')}${listHTML()}${openLink(kind)}</section>`;
    const booking=result.booking;
    return `<section class="surface query-result">${cardHeading(labels[kind])}<p>${kind==='booking'?`进入场地页核对并选择可用时段。${booking?.resource_id?' 已明确：'+(booking.resource_id==='badminton-1'?'羽毛球场':'讨论室')+'。':''}${booking?.date?' 日期：'+esc(booking.date)+'。':''}`:kind==='repair'?'将原文带入故障描述，核对后再确认提交。':'将原文带入材料匹配；普通选择入口也始终可用。'}</p>${openLink(kind)}</section>`;
  }
  function updateSummary(){
    const guides=root.getElementById('home-guidance');
    if(guides&&!guidanceBusy&&!guides.contains(root.activeElement))updateGuidance();
    const activity=root.getElementById('unify-activity'),attention=root.getElementById('unify-attention'),progress=root.getElementById('unify-progress');
    // Do not replace focused controls during background refresh; next navigation
    // still reads the current state. Error/status has a separate live region.
    for(const [node,html] of [[activity,activeHTML()],[attention,attentionHTML()],[progress,listHTML()]]) {
      if(node&&!node.contains(root.activeElement))node.innerHTML=html;
    }
    const records=root.getElementById('home-progress-records');if(records&&!records.contains(root.activeElement))records.innerHTML=listHTML(recordFilter);
  }
  function filtersHTML(){return `<div class="tabs" aria-label="事务分类">${[['all','全部'],['booking','预约'],['repair','报修'],['material','材料']].map(([id,label])=>`<button class="tab ${recordFilter===id?'active':''}" data-action="unify-filter" data-value="${id}" aria-pressed="${recordFilter===id}">${label}</button>`).join('')}</div>`;}
  function cardHTML(){
    const c=controller(card?.kind);
    return `<section class="surface home-card" id="home-card" aria-labelledby="home-card-title">${cardHeading(cardLabels[card.kind],`<a class="text-link" href="#${routes[card.kind]}">完整${card.kind==='progress'?'事务':'页面'} ${icon('chevron')}</a>`,card.kind)}<p class="home-card-status" id="home-card-status" role="status">${esc(card.status||'')}</p><div id="home-card-body"${card.detailOnly?' hidden':''}>${card.kind==='progress'&&!c?.homeHTML?filtersHTML()+`<div id="home-progress-records">${listHTML(recordFilter)}</div>`:c?.homeHTML?.()||'<p>正在读取…</p>'}</div><div id="home-card-detail"></div></section>`;
  }
  function closeCard(){
    // Presentation cancellation must never reset drafts or immutable write keys.
    leaveHome();cardClosed=true;result=null;
    const output=root.getElementById('intent-result');if(output)output.innerHTML=resultHTML();
    const button=root.querySelector('#intent-form button[type="submit"]');if(button)button.disabled=false;
    root.getElementById('intent-input')?.focus({preventScroll:true});
  }
  function cardStatus(text){if(card)card.status=text;const node=root.getElementById('home-card-status');if(node)node.textContent=text;}
  function displayResult(html){
    const output=root.getElementById('intent-result');if(!output)return;
    const shell=root.getElementById('home-card');
    if(shell&&root.createElement){const next=root.createElement('div');next.innerHTML=html;const replacement=next.querySelector('#home-card');if(replacement){shell.replaceChildren(...replacement.childNodes);return;}}
    output.innerHTML=html;
  }
  async function openCard(kind,data={},fromRecognition=false){
    if(identity?.role!=='student'||!cardLabels[kind])return;
    if(!fromRecognition)cancelEntryRead();
    const sameOwner=card&&(card.kind===kind||['learning','assignment'].includes(card.kind)&&['learning','assignment'].includes(kind));
    if(pending()&&!sameOwner){notify('请先核对当前提交结果，或重试原提交。',true);return;}
    if(pending()&&card)kind=card.kind;
    const c=controller(kind);
    if(kind!=='progress'&&!c?.openHome){await openModule?.(kind,data);return;}
    const ticket=++cardVersion,owner=epoch;cardClosed=false;
    for(const other of Object.values(controllers))other?.leaveHome?.();
    cardText=data.text??query;card={kind,detailOnly:!!data.id&&data.mode==='detail'&&['repair','material'].includes(kind),status:kind==='progress'?'正在读取本人记录…':'正在读取并整理信息…'};
    recordFilter=/预约/.test(cardText)?'booking':/报修|维修/.test(cardText)?'repair':/材料|证明|成绩单/.test(cardText)?'material':'all';
    const output=root.getElementById('intent-result');if(!output)return;
    displayResult(cardHTML());mounted=true;
    if(kind==='progress'){if(c?.openHome)await c.openHome({...data,text:cardText});await start();if(ticket===cardVersion&&owner===epoch)cardStatus('');return;}
    await c.openHome({...data,text:cardText,mode:kind==='assignment'?'assignment':data.mode||''});
    if(ticket===cardVersion&&owner===epoch&&mounted)cardStatus('');
  }
  async function recordInCard(kind,id){
    if(!root.getElementById('intent-result'))return openRecord?.(kind,id);
    if(pending()&&card?.kind!==kind){notify('请先核对当前提交结果。',true);return;}
    await openCard(kind,{id,mode:'detail',text:''});
  }
  async function start(){
    if(identity?.role!=='student')return;
    if(card&&!cardClosed&&!mounted&&root.getElementById('intent-result'))await openCard(card.kind,{text:'',mode:card.kind==='assignment'?'assignment':''});
    const ticket=++readVersion,owner=epoch;loading=true;updateSummary();
    try {const data=await request('/api/unify/summary');if(owner!==epoch||ticket!==readVersion)return;summary=data;readError='';if(controllers.progress&&!controllers.progress.homeActive?.())controllers.progress.start();}
    catch(e){if(owner!==epoch||ticket!==readVersion)return;if(e.status===401){onUnauthorized();return;}readError=summary?'更新失败，显示上次读取的信息，可能不是最新。':'暂时无法读取，请恢复连接后重试。';}
    finally{if(owner===epoch&&ticket===readVersion){loading=false;const c=controller(card?.kind);if(!queryBusy&&!pending()&&c?.hasDraft&&!c.hasDraft())cardStatus('');if(cardClosed){const output=root.getElementById('intent-result');if(output&&!output.contains?.(root.activeElement))output.innerHTML=resultHTML();}updateSummary();}}
  }
  async function runQuery(text){
    if(identity?.role!=='student'||queryBusy)return;
    text=String(text).trim();if(!text){notify('请先描述你的需求。',true);return;}
    if(pending()){notify('请先核对当前提交结果，或重试原提交。',true);return;}
    const previous=card,current=controller(previous?.kind);
    const domainVersions=Object.fromEntries(Object.entries(controllers).map(([kind,c])=>[kind,c?.editVersion?.()]));
    const context=current?.hasDraft?.()?current.semanticContext?.():null,editVersion=current?.editVersion?.();
    const keep=!!context&&!cardClosed&&mounted;
    if(!keep){for(const c of Object.values(controllers))c?.leaveHome?.();card=null;mounted=false;cardClosed=false;cardVersion++;}
    query=text;const ticket=++version,owner=epoch;queryBusy=true;lockConfirmation(true);result={loading:true};
    const output=root.getElementById('intent-result'),button=root.querySelector('#intent-form button[type="submit"]');
    if(keep)cardStatus('正在整理补充信息；已有内容保留。');else if(output)output.innerHTML=resultHTML();if(button)button.disabled=true;
    try {const data=await request('/api/unify/matches',{body:{text,request_version:ticket,...(context?{context}:{})}});if(owner!==epoch||ticket!==version||data.request_version!==ticket)return;result=data;
      const plan=data.plans?.length===1?data.plans[0]:null;
      if(context&&plan?.action==='correct'&&plan.intent===context.intent&&current?.applyPlan&&!(plan.intent==='learning'&&plan.fields?.assignment_id&&plan.fields.assignment_id!==context.fields?.assignment_id)){
        if(keep){await current.applyPlan(plan,editVersion);cardStatus((plan.messages||[]).join(' ')||'已更新点名字段，请核对。');}
        else await openCard(previous.kind,{text:'',plan,editVersion},true);
      }else if(context&&plan&&plan.intent!=='learning'&&plan.intent===context.intent&&current?.applyPlan&&!['invalid_input','out_of_scope'].includes(plan.status)){
        if(keep){await current.applyPlan(plan,editVersion);cardStatus((plan.messages||[]).join(' ')||'已更新需求，未提及的填写内容保留，请核对。');}
        else await openCard(previous.kind,{text:'',plan,editVersion},true);
      }else if((!data.plans||data.plans.length===1)&&data.intents.length===1&&(controller(data.intents[0])?.openHome||data.intents[0]==='progress'&&Object.keys(controllers).length))await acceptPlan(plan,data,text,domainVersions[plan?.intent||data.intents[0]]);
      else{displayResult(resultHTML());if(data.intents.some(k=>['learning','progress'].includes(k)))await start();}}
    catch(e){if(owner!==epoch||ticket!==version)return;if(e.status===401){onUnauthorized();return;}result={error:'在线服务暂不可用，请重试或直接选择事项。'};if(keep)cardStatus('整理失败，当前内容和原文保留，请重试。');else displayResult(resultHTML());}
    finally{if(owner===epoch&&ticket===version){queryBusy=false;lockConfirmation(false);if(button?.isConnected)button.disabled=false;}}
  }
  async function acceptPlan(plan,data,text,editVersion){
    const kind=plan?.intent||data.intents[0];
    if(plan&&['out_of_scope','invalid_input'].includes(plan.status)){card=null;displayResult(`<section class="surface home-card" id="home-card">${cardHeading('请核对这次需求')}<p role="status">${esc((plan.messages||[]).join(' ')||'这项需求超出当前服务范围，请修改原文。')}</p><div id="home-card-body"></div><div id="home-card-detail"></div></section>`);return;}
    if(kind==='progress'){
      planRecords=plan?.query_result?.records||null;
      if(plan?.fields?.record_id&&plan.fields.record_kind){
        await openCard(plan.fields.record_kind,{id:plan.fields.record_id,mode:'detail',text:'',plan},true);return;
      }
    }else planRecords=null;
    await openCard(kind==='learning'&&(plan?.action==='submit'||!plan&&isAssignmentRequest(text))?'assignment':kind,{text,plan,booking:data.booking,editVersion},true);
    if(card&&plan){const state=controller(card.kind)?.homeStatus?.();cardStatus((typeof state==='string'?state:state?.message)||(plan.messages||[]).join(' ')||((plan.missing_fields?.length||plan.uncertain_fields?.length)?'请补充必要信息，再核对确认。':plan.action==='query'?'查询结果':'已整理，请核对后确认。'));}
  }
  function progressHTML(){if(controllers.progress?.pageHTML)return controllers.progress.pageHTML();return `<div class="unify-progress-shell"><div class="page-heading"><div><h1>每一件事，都有进展。</h1><p>本人预约、报修和材料申请，统一查看。</p></div><button class="btn secondary" data-action="unify-refresh">刷新进度</button></div><div class="surface records" id="unify-progress">${listHTML()}</div></div>`;}
  root.addEventListener('input',event=>{if(event.target.id==='intent-input'){query=event.target.value;version++;queryBusy=false;lockConfirmation(false);const button=root.querySelector('#intent-form button[type="submit"]');if(button)button.disabled=false;if(card){controller(card.kind)?.cancelHomeParsing?.();cardStatus('');}else{result=null;const node=root.getElementById('intent-result');if(node)node.innerHTML='';}}});
  root.addEventListener('click',async event=>{
    const node=event.target.closest('[data-action^="unify-"]');if(!node)return;
    if(node.dataset.action==='unify-refresh')await start();
    else if(node.dataset.action==='unify-guidance-refresh')await refreshGuidance();
    else if(node.dataset.action==='unify-close')closeCard();
    else if(node.dataset.action==='unify-recover'&&cardClosed&&controller(card?.kind)?.hasPending?.())await openCard(card.kind,{text:''});
    else if(node.dataset.action==='unify-plan'){const plan=result?.plans?.[Number(node.dataset.index)];if(plan&&!pending())await acceptPlan(plan,{...result,intents:[plan.intent]},query);}
    else if(node.dataset.action==='unify-guide'){cancelEntryRead();if(node.dataset.query)await runQuery(node.dataset.query);else await openCard(node.dataset.kind,{text:''});}
    else if(node.dataset.action==='unify-open'){cancelEntryRead();const plan=result?.plans?.find(p=>p.intent===node.dataset.kind);await acceptPlan(plan,{...result,intents:[node.dataset.kind]},query);}
    else if(node.dataset.action==='unify-record'){cancelEntryRead();await recordInCard(node.dataset.kind,node.dataset.id);}
    else if(node.dataset.action==='unify-filter'){recordFilter=node.dataset.value;const host=root.getElementById('home-card-body');const tabs=host?.querySelector('.tabs');if(tabs)tabs.outerHTML=filtersHTML();updateSummary();root.querySelector(`[data-action="unify-filter"][data-value="${recordFilter}"]`)?.focus({preventScroll:true});}
  });
  root.defaultView?.addEventListener('focus',()=>{if(root.getElementById('unify-activity')||root.getElementById('unify-progress'))start();});
  return {setIdentity,start,homeHTML,progressHTML,runQuery,openCard,leaveHome,cardActive:()=>!!card&&mounted&&!cardClosed,detailOwner:()=>mounted&&!cardClosed?(card?.kind==='assignment'?'learning':card?.kind):null,isBusy:()=>queryBusy};
}
