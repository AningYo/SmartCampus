import {pilotRequest} from './repair-api.js';
import {escapeHTML as esc, icon, emptyState} from './components.js';
import {weekdaySignature} from './weekday.js';
import {bookingResourceKind} from './booking.js';

const domains={booking:'我的预约',repair:'我的报修',material:'我的材料',learning:'学习记录'};
const endpoints={booking:'/api/bookings',repair:'/api/repairs',material:'/api/administration/applications',assignment:'/api/learning/assignments',assessment:'/api/assessments'};
const filters={
  booking:[['all','全部'],['future','未来预约'],['history','历史与取消']],
  repair:[['all','全部'],['pending','待受理'],['working','维修中'],['done','已完成']],
  material:[['all','全部'],['review','待审核'],['returned','需补充'],['approved','已批准']],
  learning:[['all','全部'],['assignment','作业提交'],['assessment','测验记录'],['unpublished','评阅中'],['published','已公布成绩']]
};
const labels={confirmed:'已预约',cancelled:'已取消',pending:'待受理',working:'维修中',done:'已完成',review:'待审核',returned:'已退回',approved:'已批准',submitted:'已提交',active:'答题中',expired:'超时未提交',grading:'待评阅',reviewed:'待公布',published:'成绩已公布'};
const dateFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short'});
const timeFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const validDate=value=>value&&Number.isFinite(Date.parse(value));
const day=value=>validDate(value)?dateFormatter.format(new Date(value)):'日期待核对';
const clock=value=>validDate(value)?timeFormatter.format(new Date(value)):'--:--';
const moment=value=>validDate(value)?`${day(value)} ${clock(value)}`:'时间待核对';
const badge=(value,text=labels[value]||'状态待核对')=>`<span class="badge ${['returned','pending','expired'].includes(value)?'amber':['review','working','grading'].includes(value)?'blue':['done','approved','published','submitted'].includes(value)?'green':''}">${esc(text)}</span>`;
const detailButton=(kind,id,label='查看详情')=>`<button type="button" class="text-link" data-action="transactions-record" data-kind="${kind}" data-id="${esc(id)}">${esc(label)} ${icon('chevron')}</button>`;
const freshSource=()=>({rows:[],loaded:false,loading:false,error:'',version:0});

// This read model is shared by the full transaction page and the compact home
// card. All writes and detail reads stay with the original domain controller.
export function createTransactionsUI({root=globalThis.document,request=pilotRequest,onUnauthorized=()=>{},notify=()=>{},openRecord=()=>{},now=()=>Date.now(),view=root?.defaultView||globalThis.window}={}) {
  let actor=null,epoch=0,category='all',homeCategory='all',home=false,pageMounted=false,scroll=0;
  let homeIds=null;
  let sources=Object.fromEntries(Object.keys(endpoints).map(key=>[key,freshSource()]));
  let state=Object.fromEntries(Object.keys(domains).map(key=>[key,{search:'',filter:'all'}]));
  const ownerId=value=>value?.account_id||value?.id||null;
  const sourceKeys=kind=>kind==='learning'?['assignment','assessment']:[kind];
  const authorized=()=>actor?.role==='student';
  const hosts=()=>Array.from(root.querySelectorAll?.('.transactions-shell')||[]);
  const listeners=new Set();
  const changed=()=>listeners.forEach(fn=>fn());
  function setIdentity(next){
    if(ownerId(actor)===ownerId(next)&&actor?.role===next?.role){actor=next;return;}
    actor=next;epoch++;category='all';homeCategory='all';home=false;pageMounted=false;scroll=0;homeIds=null;
    sources=Object.fromEntries(Object.keys(endpoints).map(key=>[key,freshSource()]));
    state=Object.fromEntries(Object.keys(domains).map(key=>[key,{search:'',filter:'all'}]));
    // Clear an old mounted account immediately; the route owner may mount the
    // next page later, after a session read has finished.
    for(const host of hosts())host.innerHTML=authorized()?bodyHTML(host.classList.contains('transactions-home')):'<p>请使用学生账户查看本人的事务。</p>';
    update();changed();
  }
  const examAttempt=row=>row.attempt||null;
  const examStatus=row=>examAttempt(row)?.review_status==='published'?'published':examAttempt(row)?.status||'active';
  function allRows(kind){
    if(kind==='learning')return [...sources.assignment.rows.map(row=>({...row,kind:'assignment'})),...sources.assessment.rows.map(row=>({...row,kind:'assessment'}))];
    return sources[kind].rows.map(row=>({...row,kind}));
  }
  function visibleRows(kind,compact=false){
    const {search,filter}=state[kind],query=search.trim().toLocaleLowerCase();
    return allRows(kind).filter(row=>{
      if(compact&&homeIds&&!homeIds.has(`${row.kind}:${row.id}`))return false;
      let words=[];
      if(kind==='booking'){
        const future=row.status==='confirmed'&&Date.parse(row.start_at)>now();
        if(filter==='future'&&!future||filter==='history'&&future)return false;
        words=[row.resource_name,day(row.start_at),clock(row.start_at),row.status,labels[row.status]];
      }else if(kind==='repair'){
        if(filter!=='all'&&filter!==row.status)return false;
        words=[row.device,row.location,row.description,labels[row.status]];
      }else if(kind==='material'){
        if(filter!=='all'&&filter!==row.status)return false;
        words=[row.material,row.language,row.purpose,labels[row.status],...((row.history||[]).map(h=>h.note))];
      }else{
        const status=row.kind==='assignment'?'submitted':examStatus(row);
        if(['assignment','assessment'].includes(filter)&&filter!==row.kind||filter==='published'&&status!=='published'||filter==='unpublished'&&(row.kind!=='assessment'||status!=='submitted'))return false;
        words=[row.title,row.course_name,row.kind==='assignment'?'作业':'测验',labels[status]];
      }
      return !query||words.some(value=>String(value||'').toLocaleLowerCase().includes(query));
    });
  }
  function bookingRows(rows){return rows.map(row=>`<article class="transaction-booking"><div class="transaction-booking-date">${weekdaySignature(row.start_at)}<strong>${esc(clock(row.start_at))}</strong><small>至 ${esc(clock(row.end_at))}</small></div><div class="transaction-booking-place"><h3><span class="transaction-booking-icon" data-resource-kind="${esc(bookingResourceKind(row))}" aria-hidden="true">${icon(bookingResourceKind(row)||'info')}</span>${esc(row.resource_name)}</h3>${badge(row.status)}</div><div class="transaction-booking-actions">${detailButton('booking',row.id,row.status==='confirmed'&&Date.parse(row.start_at)>now()?'查看或取消':'查看预约')}</div></article>`).join('');}
  function repairRows(rows){return rows.map(row=>{
    const latest=(row.history||[]).at(-1);
    return `<article class="transaction-repair"><div class="transaction-repair-heading"><div><p class="transaction-location">${icon('tool')} ${esc(row.location)}</p><h3>${esc(row.device)}</h3></div>${badge(row.status)}</div><p class="transaction-fault">${esc(row.description)}</p><div class="transaction-repair-progress"><span>${esc(moment(latest?.occurred_at||row.updated_at))} · ${esc(labels[row.status]||row.status)}</span>${latest?.note?`<p>${esc(latest.note)}</p>`:''}</div><div class="transaction-repair-actions">${detailButton('repair',row.id,'查看处理进度')}</div></article>`;
  }).join('');}
  function materialRows(rows){return rows.map(row=>{
    const returned=row.status==='returned'?(row.history||[]).filter(event=>event.to_status==='returned').at(-1):null;
    return `<article class="transaction-material"><div class="transaction-material-heading"><div><h3>${esc(row.material)}</h3><p>${esc(row.language)} · ${esc(row.purpose)}</p></div>${badge(row.status)}</div>${row.status==='returned'?`<div class="transaction-return-reason"><strong>需要补充</strong><p>${esc(returned?.note||'请打开详情核对退回说明。')}</p></div>`:`<p class="transaction-material-time">最近审核更新 ${esc(moment(row.updated_at))}</p>`}<div class="transaction-material-actions">${detailButton('material',row.id,row.status==='returned'?'查看并补充资料':'查看审核详情')}</div></article>`;
  }).join('');}
  function learningRows(rows){return rows.map(row=>{
    if(row.kind==='assignment')return `<article class="transaction-assignment"><div class="transaction-learning-type">${icon('file')} 作业提交</div><div><h3>${esc(row.title)}</h3><p>${esc(row.course_name)}</p><p class="transaction-learning-meta">提交于 ${esc(moment(row.submission?.submitted_at))}</p></div><div class="transaction-learning-actions">${badge('submitted')}${detailButton('assignment',row.id,'查看本人提交')}</div></article>`;
    const attempt=examAttempt(row),status=examStatus(row),published=status==='published';
    const resultText=status==='active'?'尚未最终提交':status==='expired'?'保留最后已保存草稿':'未公布最终成绩';
    return `<article class="transaction-assessment"><div class="transaction-learning-type">${icon('book')} 课堂测验</div><div class="transaction-assessment-copy"><h3>${esc(row.title)}</h3><p>${esc(row.course_name)}</p><p class="transaction-learning-meta">${attempt?.submitted_at?'提交于 '+esc(moment(attempt.submitted_at)):'有效截止 '+esc(moment(attempt?.effective_deadline))}</p></div><div class="transaction-assessment-result">${badge(status,status==='submitted'?'已提交 · 待评阅':labels[status]||'待评阅')}${published&&Number.isFinite(attempt?.result?.total_score)?`<strong>${esc(attempt.result.total_score)} / ${esc(attempt.result.max_score)} 分</strong>`:published?'<span>查看已公布结果</span>':`<span>${resultText}</span>`}${detailButton('assessment',row.id,status==='active'?'继续本人测验':'查看测验记录')}</div></article>`;
  }).join('');}
  const rowRenderers={booking:bookingRows,repair:repairRows,material:materialRows,learning:learningRows};
  function notice(kind){
    const keys=sourceKeys(kind),errors=keys.filter(key=>sources[key].error),pending=keys.some(key=>sources[key].loading||!sources[key].loaded&&!sources[key].error);
    return errors.map(key=>`<p class="transaction-read-error" role="status">${esc(key==='assessment'?'测验记录':key==='assignment'?'作业提交':domains[kind])}${sources[key].loaded?'暂时无法更新，保留上次记录，可能不是最新。':'暂时无法读取。'} <button type="button" class="text-link" data-action="transactions-refresh" data-source="${key}">重试读取</button></p>`).join('')+(pending?`<p class="transaction-read-status" role="status">${keys.some(key=>sources[key].loaded)?'正在核对最新记录…':'正在读取'+domains[kind]+'…'}</p>`:'');
  }
  function listHTML(kind,compact=false){
    const rows=visibleRows(kind,compact),keys=sourceKeys(kind);
    if(rows.length)return rowRenderers[kind](compact?rows.slice(0,3):rows);
    if(keys.some(key=>sources[key].loading||!sources[key].loaded||sources[key].error))return '';
    const filtered=state[kind].search||state[kind].filter!=='all'||compact&&homeIds;
    const texts={booking:['还没有预约记录','从校园服务选择场地和时段。'],repair:['还没有报修记录','在首页描述寝室故障，核对后提交。'],material:['还没有材料申请','从校园服务了解可以申请的材料。'],learning:['还没有学习记录','已提交的作业和已开考的测验会保留在这里。']};
    return emptyState(kind==='learning'?'book':'inbox',filtered?'没有符合条件的记录':texts[kind][0],filtered?'调整本分类的搜索或筛选条件。':texts[kind][1]);
  }
  function panelHTML(kind,compact=false){
    const chosen=(compact?homeCategory:category)==='all'||(compact?homeCategory:category)===kind;
    const controls=compact?'':`<div class="transaction-controls"><label class="transaction-search">搜索${domains[kind]}<input class="input" type="search" maxlength="100" data-transactions-search="${kind}" value="${esc(state[kind].search)}" placeholder="${kind==='booking'?'场地或时段':kind==='repair'?'地点或故障':kind==='material'?'材料或用途':'课程或标题'}"></label><label>筛选<select class="input" data-transactions-filter="${kind}">${filters[kind].map(([value,text])=>`<option value="${value}" ${value===state[kind].filter?'selected':''}>${text}</option>`).join('')}</select></label></div>`;
    return `<section class="transaction-section transaction-${kind}${compact?'':' surface'}" data-transaction-domain="${kind}" ${chosen?'':'hidden'} aria-labelledby="transactions-${compact?'home':'page'}-${kind}"><div class="transaction-section-head"><h2 id="transactions-${compact?'home':'page'}-${kind}">${domains[kind]}</h2>${compact?'':`<button type="button" class="text-link" data-action="transactions-refresh" data-domain="${kind}">核对最新</button>`}</div>${controls}<div data-transaction-notice="${kind}">${notice(kind)}</div><p class="transaction-deferred" data-transaction-deferred="${kind}" role="status" hidden>已有更新，离开当前操作后显示。</p><div class="transaction-list" data-transaction-list="${kind}">${listHTML(kind,compact)}</div></section>`;
  }
  function overviewHTML(){
    const returned=sources.material.rows.filter(row=>row.status==='returned').length;
    const active=sources.booking.rows.filter(row=>row.status==='confirmed'&&Date.parse(row.start_at)>now()).length;
    const attempts=sources.assessment.rows.filter(row=>examStatus(row)==='active').length;
    const ready=sources.material.loaded&&sources.booking.loaded&&sources.assessment.loaded;
    const partialError=['material','booking','assessment'].some(key=>sources[key].error);
    return `<div class="transaction-attention" aria-label="需要我处理"><h2>需要我处理</h2>${partialError?'<p>部分记录无法核对，仍可查看已加载的分类。</p>':!ready?'<p>正在核对本人记录，已有记录可继续查看。</p>':!returned&&!active&&!attempts?'<p>目前没有需要你处理的事务。</p>':''}<div class="transaction-attention-items">${returned?`<button type="button" data-action="transactions-attention" data-domain="material">${icon('file')} <span>${returned} 笔材料需要补充</span></button>`:''}${attempts?`<button type="button" data-action="transactions-attention" data-domain="learning">${icon('book')} <span>${attempts} 场测验正在答题</span></button>`:''}${active?`<button type="button" data-action="transactions-attention" data-domain="booking">${icon('users')} <span>${active} 笔即将使用的预约</span></button>`:''}</div></div>`;
  }
  function tabsHTML(compact=false){return `<nav class="transaction-categories" aria-label="事务分类">${[['all','全部'],...Object.entries(domains)].map(([key,title])=>`<button type="button" data-action="transactions-category" data-category="${key}" aria-pressed="${key===(compact?homeCategory:category)}">${title}</button>`).join('')}</nav>`;}
  function bodyHTML(compact=false){return authorized()?`${compact?'':`<div data-transactions-overview>${overviewHTML()}</div>`}${tabsHTML(compact)}${Object.keys(domains).map(kind=>panelHTML(kind,compact)).join('')}`:'<p>请使用学生账户查看本人的事务。</p>';}
  function pageHTML(){return `<div class="transactions-shell transactions-page"><div class="page-heading"><div><h1>每一件事，都有进展。</h1><p>预约、报修、材料与学习记录，按各自的进度查看。</p></div></div>${bodyHTML()}</div>`;}
  function homeHTML(){return `<div class="transactions-shell transactions-home">${bodyHTML(true)}</div>`;}
  function update(){
    for(const host of hosts()){
      const compact=host.classList.contains('transactions-home');
      if(compact&&!home||!compact&&!pageMounted)continue;
      const focus=root.activeElement;
      const overview=host.querySelector('[data-transactions-overview]');if(overview&&!overview.contains(focus))overview.innerHTML=overviewHTML();
      host.querySelectorAll('[data-action="transactions-category"]').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.category===(compact?homeCategory:category))));
      for(const kind of Object.keys(domains)){
        const section=host.querySelector(`[data-transaction-domain="${kind}"]`);if(!section)continue;
        section.hidden=(compact?homeCategory:category)!=='all'&&(compact?homeCategory:category)!==kind;
        const filter=section.querySelector('[data-transactions-filter]');if(filter&&filter!==focus)filter.value=state[kind].filter;
        const noticeNode=section.querySelector('[data-transaction-notice]');if(noticeNode&&!noticeNode.contains(focus))noticeNode.innerHTML=notice(kind);
        const list=section.querySelector('[data-transaction-list]'),deferred=section.querySelector('[data-transaction-deferred]');
        const next=listHTML(kind,compact);
        if(list&&list.innerHTML!==next){
          if(list.contains(focus)){if(deferred)deferred.hidden=false;}
          else{list.innerHTML=next;if(deferred)deferred.hidden=true;}
        }
      }
    }
  }
  async function refreshSource(key){
    if(!authorized()||!endpoints[key])return;
    const owner=epoch,source=sources[key],ticket=++source.version;
    source.loading=true;source.error='';update();
    try{
      const data=await request(endpoints[key]);
      if(owner!==epoch||ticket!==source.version)return;
      const rows=key==='assessment'?data?.assessments:data;
      if(!Array.isArray(rows))throw new Error('Invalid transaction records');
      source.rows=key==='assignment'?rows.filter(row=>row.status==='submitted'&&row.submission):key==='assessment'?rows.filter(row=>examAttempt(row)):rows;
      source.loaded=true;
    }catch(error){
      if(owner!==epoch||ticket!==source.version)return;
      source.error=error.message||'读取失败';
      if(error.status===401)onUnauthorized();
    }finally{if(owner===epoch&&ticket===source.version){source.loading=false;update();changed();}}
  }
  async function start(){if(authorized())await Promise.allSettled(Object.keys(endpoints).map(refreshSource));}
  function mount(){pageMounted=true;home=false;update();view?.requestAnimationFrame?.(()=>{if(pageMounted)view.scrollTo?.({top:scroll,behavior:'instant'});});return start();}
  function leave(){if(pageMounted)scroll=view?.scrollY||0;pageMounted=false;}
  function leaveHome(){home=false;homeIds=null;}
  async function openHome({text='',plan}={}){
    home=true;homeCategory=Object.hasOwn(domains,plan?.fields?.record_kind)?plan.fields.record_kind:/预约/.test(text)?'booking':/报修|维修/.test(text)?'repair':/材料|证明/.test(text)?'material':/作业|测验|学习/.test(text)?'learning':'all';
    homeIds=plan?.query_result?.kind==='records'?new Set(plan.query_result.records.map(row=>`${row.kind}:${row.id}`)):null;
    update();await start();
  }
  const scoped=node=>node?.closest?.('.transactions-shell');
  root?.addEventListener?.('input',event=>{
    const kind=event.target.dataset?.transactionsSearch;if(!kind||!scoped(event.target)||!authorized())return;
    state[kind].search=event.target.value;update();
  });
  root?.addEventListener?.('change',event=>{
    const kind=event.target.dataset?.transactionsFilter;if(!kind||!scoped(event.target)||!authorized())return;
    state[kind].filter=event.target.value;update();
  });
  root?.addEventListener?.('focusout',()=>{Promise.resolve().then(update);});
  root?.addEventListener?.('click',async event=>{
    const node=event.target.closest?.('[data-action^="transactions-"]');if(!node||!scoped(node)||!authorized())return;
    const action=node.dataset.action;
    if(action==='transactions-category'||action==='transactions-attention'){
      const value=node.dataset.category||node.dataset.domain;if(value!=='all'&&!domains[value])return;
      if(scoped(node).classList.contains('transactions-home'))homeCategory=value;else category=value;
      if(action==='transactions-attention')state[value].filter=value==='material'?'returned':value==='booking'?'future':'assessment';
      update();
      // Changing category must not hide the triggering attention control under
      // keyboard focus. Category controls themselves stay mounted.
      if(action==='transactions-attention')scoped(node).querySelector(`[data-action="transactions-category"][data-category="${value}"]`)?.focus({preventScroll:true});
    }else if(action==='transactions-refresh')await Promise.allSettled((node.dataset.source?[node.dataset.source]:sourceKeys(node.dataset.domain)).map(refreshSource));
    else if(action==='transactions-record'){
      const {kind,id}=node.dataset;
      // Revalidate against this account's loaded records, not a DOM-supplied ID.
      if(!sources[kind]?.rows.some(row=>row.id===id)){notify('这条记录已更新，请重新核对列表。',true);return;}
      // Opening an original modal does not leave the transaction route. Keep
      // its read lifecycle alive; the route owner calls leave on real navigation.
      if(pageMounted)scroll=view?.scrollY||0;
      await openRecord(kind,id);
    }
  });
  view?.addEventListener?.('focus',()=>{if(pageMounted||home)start();});
  return {setIdentity,start,mount,resume:mount,leave,leaveHome,openHome,homeHTML,pageHTML,progressHTML:pageHTML,isBusy:()=>false,hasPending:()=>false,
    get records(){return Object.keys(domains).flatMap(allRows);},
    get viewState(){return {category,homeCategory,scroll,domains:structuredClone(state)};},
    subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
}
