import {pilotRequest} from './repair-api.js';
import {escapeHTML as esc,icon,emptyState} from './components.js';

const formatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const assessmentTime=value=>value?formatter.format(new Date(value)):'未设置';
export const assessmentState=attempt=>attempt?.status==='submitted'?(attempt.review_status==='published'?'成绩已公布':'已提交 · 待评阅'):attempt?.status==='expired'?'已到时 · 未提交':attempt?'作答中':'未开考';
const clone=value=>JSON.parse(JSON.stringify(value));
const same=(a,b)=>JSON.stringify(Object.entries(a||{}).sort())===JSON.stringify(Object.entries(b||{}).sort());
const knownError=error=>[400,401,403,404,409,410,422,429].includes(error.status);
function patch(current,next){
  if(current.nodeType!==next.nodeType||current.nodeName!==next.nodeName){current.replaceWith(next.cloneNode(true));return;}
  if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
  if(current.nodeType!==1)return;
  for(const a of [...current.attributes])if(!next.hasAttribute(a.name))current.removeAttribute(a.name);
  for(const a of [...next.attributes])if(current.getAttribute(a.name)!==a.value)current.setAttribute(a.name,a.value);
  if(current.matches?.('[data-answer]'))return;
  const old=[...current.childNodes],fresh=[...next.childNodes];
  for(let i=0;i<Math.max(old.length,fresh.length);i++)if(!fresh[i])old[i].remove();else if(!old[i])current.append(fresh[i].cloneNode(true));else patch(old[i],fresh[i]);
}

export function createAssessmentUI({root=globalThis.document,request=pilotRequest,notify=()=>{},onUnauthorized=()=>{},onHomeChange=()=>{},onEnterExam=()=>{},makeRequestId=()=>globalThis.crypto.randomUUID(),now=()=>Date.now(),setTimer=globalThis.setTimeout,clearTimer=globalThis.clearTimeout,view=globalThis.window}={}){
  let actor=null,epoch=0,reads=0,loaded=false,loading=false,error='',rows=[],active=null,home=false,homePlan=null,clock=null,writing=false,serverBase=null,localBase=0;
  const sessions=new Map(),pending=new Map();
  const owner=value=>value?.account_id||value?.id||null;
  const selected=()=>active?sessions.get(active):null;
  const serverNow=()=>serverBase==null?now():serverBase+(now()-localBase);
  const expired=s=>s?.attempt&&(s.attempt.status==='expired'||(s.attempt.status!=='submitted'&&Date.parse(s.attempt.effective_deadline)<=serverNow()));
  function syncTime(value){if(value){serverBase=Date.parse(value);localBase=now();}}
  function stopClock(){if(clock!==null)clearTimer(clock);clock=null;}
  function focusHost(selector){const host=root.querySelector?.(home?'#home-card-body .assessment-shell':'.assessment-page');host?.querySelector?.(selector)?.focus?.({preventScroll:true});}
  function visible(){return !!root.querySelector?.(home?'#home-card-body .assessment-shell':'.assessment-page');}
  function clockRefresh(){
    const s=selected();if(!s?.attempt)return;
    const duration=Math.max(0,Math.ceil((Date.parse(s.attempt.effective_deadline)-serverNow())/1000));
    root.querySelectorAll?.('[data-assessment-state]').forEach(node=>{node.textContent=assessmentState(expired(s)?{...s.attempt,status:'expired'}:s.attempt);});
    if(home&&s.attempt.status!=='submitted'){
      const uncertain=!!pending.get(active),late=expired(s);
      root.querySelectorAll?.('[data-assessment-home-note]').forEach(node=>{node.textContent=uncertain?'上次操作结果待核实。原请求和答案快照已保留，请进入考试页核对。':late?'已到时，未自动交卷。可进入考试页查看最后草稿，不能新保存或提交。':'测验已开始，请进入独立考试页继续作答。计时、草稿和有效截止保持不变。';});
      root.querySelectorAll?.('[data-action="assessment-enter"]').forEach(node=>{node.textContent=uncertain?'进入考试页核对':late?'查看考试草稿':'继续考试';});
    }
    root.querySelectorAll?.('[data-assessment-clock]').forEach(node=>{node.textContent=s.attempt.status==='submitted'?'已提交':duration?`剩余 ${Math.floor(duration/60)}:${String(duration%60).padStart(2,'0')}`:'已到时 · 未提交';});
    root.querySelectorAll?.('.assessment-shell [data-answer],.assessment-shell [data-assessment-write]').forEach(node=>{node.disabled=writing||!!pending.get(active)||!!s.conflict||!!s.saveUnknown||expired(s)||s.attempt.status==='submitted';});
    root.querySelectorAll?.('[data-assessment-timeout]').forEach(node=>{node.hidden=!expired(s);});
  }
  function queueClock(){stopClock();if(!visible()||!selected()?.attempt||selected().attempt.status==='submitted')return;clock=setTimer(()=>{clock=null;clockRefresh();queueClock();},1000);}
  function render(structural=false){
    const current=root.querySelector?.(home?'#home-card-body .assessment-shell':'.assessment-page');
    if(current&&root.createElement){const template=root.createElement('template');template.innerHTML=home?homeHTML():pageHTML();if(structural)current.replaceWith(template.content.firstElementChild);else patch(current,template.content.firstElementChild);}
    clockRefresh();queueClock();
  }
  function fail(e,token){if(token===epoch&&e.status===401)onUnauthorized();}
  function install(id,value){
    syncTime(value.server_now);let s=sessions.get(id);
    if(!s){s={assessment:null,attempt:null,answers:{},dirty:false,revision:0,message:'',conflict:null,review:false};sessions.set(id,s);}
    if(value.questions){
      if(value.status==='submitted'){s.answers=clone(value.answers||{});s.dirty=false;s.review=false;s.conflict=null;s.saveUnknown=null;pending.delete(id);s.attempt=value;s.message='已提交，内容只读；成绩由管理员复核后公布。';}
      else if(!s.dirty&&!s.saveUnknown&&!s.conflict){s.answers=clone(value.answers||{});s.attempt=value;s.message=value.saved_at?'已保存 '+assessmentTime(value.saved_at):'尚未保存答案';}
      else if(s.attempt&&value.draft_version!==s.attempt.draft_version&&!same(value.answers,s.answers)){s.conflict=value;s.message='另一个窗口已保存不同答案。当前输入保留，请核对服务器草稿后再保存。';}
      else s.attempt=value;
    }else s.assessment=value;
    return s;
  }
  async function start(){
    if(actor?.role!=='student')return;const token=epoch,version=++reads;loading=true;render();
    try{const data=await request('/api/assessments');if(token!==epoch||version!==reads)return;rows=data.assessments||data;syncTime(data.server_now);loaded=true;error='';}
    catch(e){if(token===epoch&&version===reads){error=loaded?'测验暂时无法更新，已有信息可能不是最新。':'测验尚未载入，请恢复连接后重试。';fail(e,token);}}
    finally{if(token===epoch&&version===reads){loading=false;render();}}
  }
  async function openAssessment(id,{focus=true}={}){
    if(actor?.role!=='student'||writing)return;active=id;const token=epoch,version=++reads;loading=true;error='';render(true);
    try{const row=await request('/api/assessments/'+encodeURIComponent(id));if(token!==epoch||version!==reads||active!==id)return;const s=install(id,row);if(row.attempt?.id){const value=await request('/api/assessment-attempts/'+encodeURIComponent(row.attempt.id));if(token!==epoch||version!==reads||active!==id)return;install(id,value);}else if(s.attempt)await refreshAttempt();}
    catch(e){if(token===epoch&&version===reads){error=e.status===403?'当前账户不能访问这项测验。':'无法读取测验，已有答案已保留。';fail(e,token);}}
    finally{if(token===epoch&&version===reads){loading=false;render(true);if(focus)focusHost('.assessment-detail>h2');}}
  }
  async function refreshAttempt(){
    const s=selected(),id=active,token=epoch;if(!s?.attempt)return;try{const value=await request('/api/assessment-attempts/'+encodeURIComponent(s.attempt.id));if(token!==epoch||active!==id)return;install(id,value);if(s.saveUnknown&&same(value.answers,s.saveUnknown.answers)){s.saveUnknown=null;s.dirty=!same(value.answers,s.answers);s.message=s.dirty?'上次草稿已保存，后续修改尚未保存。':'服务器草稿已核实保存。';}else if(s.saveUnknown){s.conflict=value;s.message='草稿保存结果尚需核对，当前输入保留。';}render();}catch(e){if(token===epoch){s.message='无法核对服务器草稿，当前答案保留。';fail(e,token);render();}}
  }
  function answer(id,value){const s=selected();if(home||!s?.attempt||writing||pending.has(active)||s.conflict||expired(s)||s.attempt.status==='submitted')return;s.answers[id]=clone(value);s.dirty=true;s.revision++;s.review=false;s.message='有未保存答案';statusOnly();}
  function statusOnly(){root.querySelectorAll?.('[data-assessment-save-status]').forEach(node=>node.textContent=selected()?.message||'');clockRefresh();}
  async function begin(){
    const s=selected(),id=active;if(!s||writing||(s.attempt&&pending.get(id)?.kind!=='start'))return;
    const saved=pending.get(id),snapshot=saved||{kind:'start',body:{request_id:makeRequestId()}};pending.set(id,snapshot);const token=epoch,fromHome=home;let entered=false;writing=true;s.message='正在开考…';render();
    try{const value=await request('/api/assessments/'+encodeURIComponent(id)+'/attempts',{body:snapshot.body});if(token!==epoch)return;pending.delete(id);install(id,value);s.message=fromHome?'开考已记录，请进入考试页作答。':'开考已记录，请保存答案。';entered=true;onHomeChange();}
    catch(e){if(token!==epoch)return;if(knownError(e))pending.delete(id);s.message=knownError(e)?'暂时不能开考，请核对开放时间与权限。':'开考结果未知，请使用原请求核实，不会重新计时。';fail(e,token);}
    finally{if(token===epoch){writing=false;render(true);if(entered&&fromHome&&home&&active===id)onEnterExam(id);else if(s.attempt&&!home)focusHost('[data-answer]');}}
  }
  async function save(){
    const s=selected(),id=active;if(home||!s?.attempt||writing||pending.has(id)||expired(s)||s.conflict||s.saveUnknown||s.attempt.status==='submitted')return;
    const token=epoch,revision=s.revision,snapshot={expected_version:s.attempt.draft_version,answers:clone(s.answers)};writing=true;s.message='正在保存答案…';statusOnly();
    try{const value=await request('/api/assessment-attempts/'+encodeURIComponent(s.attempt.id)+'/draft',{body:snapshot});if(token!==epoch)return;s.attempt=value;syncTime(value.server_now);s.dirty=revision!==s.revision;s.message=s.dirty?'本次已保存，后续修改尚未保存。':'已保存 '+assessmentTime(value.saved_at);}
    catch(e){if(token!==epoch)return;s.message=e.status===409?'服务器草稿已更新，当前答案保留。请先核对。':knownError(e)?'保存未成功，当前答案保留；请核对截止时间。':'保存结果未知，当前答案保留；请核对服务器草稿。';if(e.status===409||!knownError(e))s.saveUnknown=snapshot;fail(e,token);}
    finally{if(token===epoch){writing=false;render();}}
  }
  function review(){const s=selected();if(home||!s?.attempt||writing||pending.has(active)||expired(s)||s.conflict||s.saveUnknown||s.attempt.status==='submitted')return;s.review=true;s.submissionDraft=clone(s.answers);render();root.querySelector?.('[data-assessment-review-title]')?.focus?.({preventScroll:true});root.querySelector?.('.assessment-review')?.scrollIntoView?.({block:'nearest',behavior:'instant'});}
  async function submit(){
    const s=selected(),id=active;if(home||!s?.attempt||writing)return;let snapshot=pending.get(id);const wasUnknown=!!snapshot;
    if(!snapshot){if(!s.review||expired(s)||s.conflict||s.saveUnknown||s.attempt.status==='submitted')return;snapshot={kind:'submit',body:{request_id:makeRequestId(),expected_version:s.attempt.draft_version,answers:clone(s.submissionDraft)}};pending.set(id,snapshot);}
    if(snapshot.kind!=='submit')return;const token=epoch;writing=true;s.message='正在提交…';render();
    try{const value=await request('/api/assessment-attempts/'+encodeURIComponent(s.attempt.id)+'/submissions',{body:snapshot.body});if(token!==epoch)return;install(id,value);s.message='已提交，内容只读；成绩由管理员复核后公布。';notify('测验已提交。');onHomeChange();}
    catch(e){if(token!==epoch)return;if(knownError(e)&&!(wasUnknown&&e.status===409))pending.delete(id);if(e.status===409&&!wasUnknown)s.saveUnknown={answers:clone(s.answers)};s.message=knownError(e)&&!(wasUnknown&&e.status===409)?'提交未成功，答案保留，请核对时间与版本。':'提交结果未知，请核实或重试原提交；截止后也不新建请求。';fail(e,token);}
    finally{if(token===epoch){writing=false;render(true);if(s.attempt.status==='submitted')focusHost('.assessment-result h3');}}
  }
  function reconcile(choice){const s=selected();if(!s?.conflict||writing||pending.has(active))return;const fresh=s.conflict;s.attempt=fresh;if(choice==='server'){s.answers=clone(fresh.answers);s.dirty=false;}else s.dirty=true;s.conflict=null;s.saveUnknown=null;s.review=false;s.message=choice==='server'?'已采用服务器草稿。':'已核对版本，当前答案尚未保存。';render(true);}
  function listHTML(){const ids=home&&homePlan?.query_result?.assessments?new Set(homePlan.query_result.assessments.map(r=>r.id)):null;const values=ids?rows.filter(r=>ids.has(r.id)):rows;return !loaded?`<p role="status">${esc(error||'正在读取本人测验…')}</p>`:values.length?values.map(row=>`<button class="assessment-row" data-action="assessment-open" data-id="${esc(row.id)}"><span>${icon('book')}</span><span><strong>${esc(row.title)}</strong><small>${esc(row.course_name)} · ${row.duration_minutes} 分钟 · ${esc(assessmentTime(row.close_at))} 截止</small></span><span class="badge" data-assessment-state>${esc(assessmentState(row.attempt))}</span>${icon('chevron')}</button>`).join(''):emptyState('book','该范围没有可参加的测验','这里仅显示本人获授权的测验与历史，不生成额外测验。');}
  function questionHTML(q,s,readonly=false){
    const value=s.answers[q.id],disabled=readonly||writing||pending.has(active)||!!s.conflict||!!s.saveUnknown||expired(s);
    const controls=q.type==='short'?`<textarea class="input" id="assessment-answer-${esc(q.id)}" data-answer="${esc(q.id)}" maxlength="12000" rows="5" ${disabled?'disabled':''}>${esc(value||'')}</textarea>`:(q.options||[]).map(o=>`<label class="assessment-option"><input data-answer="${esc(q.id)}" data-option="${esc(o.id)}" type="${q.type==='multiple'?'checkbox':'radio'}" name="assessment-${esc(q.id)}" value="${esc(o.id)}" ${(q.type==='multiple'?Array.isArray(value)&&value.includes(o.id):value===o.id)?'checked':''} ${disabled?'disabled':''}><span>${esc(o.text)}</span></label>`).join('');
    return `<fieldset class="assessment-question"><legend>${esc(q.prompt)} <span class="small">${q.points} 分 · ${{single:'单选',multiple:'多选（全对得分）',short:'简答'}[q.type]}</span></legend>${q.type==='short'?`<label class="sr-only" for="assessment-answer-${esc(q.id)}">${esc(q.prompt)}</label>`:''}${controls}</fieldset>`;
  }
  function attemptHTML(s){
    const a=s.attempt,p=pending.get(active),isExpired=expired(s),readonly=a.status==='submitted';
    return `<div class="assessment-attempt"><div class="assessment-attempt-meta"><span class="badge" data-assessment-state>${esc(assessmentState(isExpired&&!readonly?{...a,status:'expired'}:a))}</span><span data-assessment-clock>${readonly?'已提交':'正在核对时间'}</span><span>有效截止 ${esc(assessmentTime(a.effective_deadline))}</span></div><p data-assessment-timeout ${isExpired?'':'hidden'} class="assessment-warning">已到时，未自动交卷。最后服务器草稿保留；不能继续保存或新提交。</p><p role="status" data-assessment-save-status>${esc(s.message||'答案尚未修改')}</p><div class="assessment-recovery">${p?`<aside class="assessment-warning"><p>${p.kind==='submit'?'提交结果待核实，原提交快照已冻结。':'开考结果待核实。'}</p><button class="btn secondary" data-action="assessment-retry">重试原${p.kind==='submit'?'提交':'开考'}</button><button class="btn ghost" data-action="assessment-check">核对服务器结果</button></aside>`:''}${s.saveUnknown&&!s.conflict?'<button class="text-link" data-action="assessment-check">核对服务器草稿</button>':''}${s.conflict?`<aside class="assessment-warning"><h3>核对服务器草稿</h3><pre>${esc(JSON.stringify(s.conflict.answers,null,2))}</pre><p>当前输入仍保留。明确选择后才允许保存，不会自动覆盖。</p><button class="btn secondary" data-action="assessment-keep">核对后保留当前答案</button><button class="btn ghost" data-action="assessment-server">采用服务器草稿</button></aside>`:''}</div><form class="assessment-answers">${a.questions.map(q=>questionHTML(q,s,readonly)).join('')}${!readonly?`<div class="assessment-footer"><button type="button" class="btn secondary" data-assessment-write data-action="assessment-save">保存答案</button><button type="button" class="btn primary" data-assessment-write data-action="assessment-review">核对最终提交</button><p>一次最终提交，提交后只读；到时不自动交卷。</p></div>`:''}</form>${s.review&&!p?`<section class="assessment-review"><h3 tabindex="-1" data-assessment-review-title>核对最终提交</h3><p>共 ${a.questions.length} 题，已填写 ${Object.values(s.submissionDraft||{}).filter(v=>Array.isArray(v)?v.length:String(v).trim()).length} 题。未答客观题按 0 分。请核对上方本人答案，确认后不可修改。</p><button class="btn primary" data-action="assessment-submit" data-assessment-write>确认提交本次测验</button><button class="btn ghost" data-action="assessment-edit">返回作答</button></section>`:''}${readonly?`<section class="assessment-result"><h3 tabindex="-1">${a.review_status==='published'?'已公布结果':'已提交 · 等待评阅'}</h3><p>提交时间 ${esc(assessmentTime(a.submitted_at))} · 内容只读</p>${a.result?`<strong>${a.result.total_score} / ${a.result.max_score} 分</strong>${Object.entries(a.result.feedback||{}).map(([id,text])=>`<p>${esc(a.questions.find(q=>q.id===id)?.prompt||id)}：${esc(text)}</p>`).join('')}<p>合成演示测验，不是学校正式成绩。</p>`:'<p>参考评分未作为最终成绩；管理员复核并公布后在此查看。</p>'}</section>`:''}</div>`;
  }
  function homeAttemptHTML(s){
    const a=s.attempt,isExpired=expired(s),unknown=pending.has(active)||!!s.saveUnknown;
    return `<section class="assessment-attempt"><div class="assessment-attempt-meta"><span class="badge" data-assessment-state>${esc(assessmentState(isExpired?{...a,status:'expired'}:a))}</span><span data-assessment-clock>正在核对时间</span><span>有效截止 ${esc(assessmentTime(a.effective_deadline))}</span></div><p role="status" data-assessment-save-status>${esc(s.message||'尚未保存答案')}</p><p data-assessment-home-note>${unknown?'上次操作结果待核实。原请求和答案快照已保留，请进入考试页核对。':isExpired?'已到时，未自动交卷。可进入考试页查看最后草稿，不能新保存或提交。':'测验已开始，请进入独立考试页继续作答。计时、草稿和有效截止保持不变。'}</p><button class="btn primary" data-action="assessment-enter" data-id="${esc(active)}">${unknown?'进入考试页核对':isExpired?'查看考试草稿':'继续考试'}</button></section>`;
  }
  function enterExam(id=active){if(actor?.role!=='student'||writing||id!==active||!selected()?.attempt)return;onEnterExam(id);}
  function bodyHTML(overview=false){const s=selected();if(!active)return listHTML();if(!s)return `<p role="status">${esc(error||'正在读取测验…')}</p>`;const a=s.assessment||s.attempt;return `<div class="assessment-detail"><button class="text-link" data-action="assessment-list">${icon('back')} 返回我的测验</button><h2 tabindex="-1">${esc(a?.title||'测验')}</h2><p>${esc(a?.course_name)} · ${a?.duration_minutes||s.assessment?.duration_minutes||''} 分钟</p>${s.attempt?(overview&&s.attempt.status!=='submitted'?homeAttemptHTML(s):attemptHTML(s)):`<p>${esc(a?.description)}</p><p>共 ${Object.values(a?.question_counts||{}).reduce((sum,v)=>sum+Number(v),0)} 题 · 满分 ${a?.max_score||0} 分</p><p>开放 ${esc(assessmentTime(a?.open_at))} · 截止 ${esc(assessmentTime(a?.close_at))}</p><p>明确开考后开始计时，有效截止为限时与发布截止中较早者。首轮一次提交，不自动交卷、不重考。</p><button class="btn primary" data-action="assessment-begin" ${writing?'disabled':''}>${pending.get(active)?'核实原开考请求':'确认开考'}</button><p role="status">${esc(s.message)}</p>`}</div>`;}
  function pageHTML(){return `<div class="assessment-shell assessment-page"><div class="page-heading"><div><h1>课堂测验</h1><p>认真作答，保存自己的思考。</p></div><a class="text-link" href="#learning">${icon('back')} 返回学习</a></div><section class="surface assessment-panel" aria-busy="${loading}"><p role="alert">${esc(error)}</p>${actor?.role==='student'?bodyHTML():'<p>请使用学生账户查看本人测验。</p>'}</section></div>`;}
  function homeHTML(){return `<div class="assessment-shell assessment-home"><p role="alert">${esc(error)}</p>${homePlan?.messages?.length?`<p class="small">${esc(homePlan.messages.join(' '))}</p>`:''}${bodyHTML(true)}</div>`;}
  async function openHome({plan,id}={}){home=true;homePlan=plan||null;if(['invalid_input','out_of_scope'].includes(plan?.status)){active=null;homePlan={...plan,query_result:{assessments:[]}};loaded=true;render();return;}const target=id||plan?.fields?.assessment_id;if(target)await openAssessment(target,{focus:false});else{active=null;await start();}render();}
  function leaveHome(){home=false;reads++;stopClock();}
  function setIdentity(next,forget=false){if(!forget&&owner(next)===owner(actor)&&next?.role===actor?.role)return;epoch++;reads++;stopClock();actor=next;sessions.clear();pending.clear();active=null;rows=[];loaded=false;loading=false;writing=false;error='';home=false;homePlan=null;serverBase=null;}
  root.addEventListener?.('input',event=>{const q=event.target?.dataset?.answer;if(q&&event.target.type==='textarea')answer(q,event.target.value);});
  root.addEventListener?.('change',event=>{const target=event.target,q=target?.dataset?.answer;if(!q)return;if(target.type==='checkbox'){const values=[...(selected()?.answers[q]||[])].filter(v=>v!==target.value);if(target.checked)values.push(target.value);answer(q,values.sort());}else answer(q,target.value);});
  root.addEventListener?.('click',event=>{const b=event.target.closest?.('[data-action^="assessment-"]');if(!b)return;const action=b.dataset.action;if(action==='assessment-open')openAssessment(b.dataset.id);else if(action==='assessment-enter')enterExam(b.dataset.id);else if(action==='assessment-list'){active=null;reads++;render(true);start();}else if(action==='assessment-begin')begin();else if(action==='assessment-save')save();else if(action==='assessment-review')review();else if(action==='assessment-submit')submit();else if(action==='assessment-retry')pending.get(active)?.kind==='start'?begin():submit();else if(action==='assessment-check')refreshAttempt();else if(action==='assessment-keep')reconcile('keep');else if(action==='assessment-server')reconcile('server');else if(action==='assessment-edit'){if(!pending.has(active)){selected().review=false;render();}}});
  view?.addEventListener?.('online',()=>{if(visible())start();});view?.addEventListener?.('focus',()=>{if(visible()){if(selected()?.attempt)refreshAttempt();else start();}});
  return {setIdentity,start,mount:async()=>{home=false;await start();queueClock();},pageHTML,openHome,homeHTML,leaveHome,openAssessment,begin,enterExam,answer,save,review,submit,refreshAttempt,reconcile,clockRefresh,hasPending:()=>writing||pending.size>0||[...sessions.values()].some(s=>s.saveUnknown),isBusy:()=>writing,isWriting:()=>writing,hasDraft:()=>!!selected()?.dirty,editVersion:()=>selected()?.revision||0,homeStatus:()=>({stage:pending.has(active)?'unknown':selected()?.attempt?.status==='submitted'?'success':writing?'submitting':selected()?.review?'review':selected()?.attempt?'editing':'query',message:selected()?.message||'',title:'课堂测验'}),getRecords:()=>rows.filter(r=>r.attempt).map(r=>({...r,attempt:sessions.get(r.id)?.attempt||r.attempt})),list:()=>rows};
}
