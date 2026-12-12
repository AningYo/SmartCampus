import { student, services, courses, states, loadState, persist, initialState, createRecord, updateRecord, courseRisk, precheck, STORAGE_KEY } from './model.js';
import { recognize, devices } from './intent.js';
import { createHomepageMotion } from './homepage-motion.js';
import { createHomeEntryMotion } from './home-entry-motion.js';
import { MOTION, createMotionLifecycle } from './motion-tokens.js';
import { escapeHTML as escape, icon, ai, button, statusBadge, aiIdentity, filterTabs, taskRow, emptyState as empty } from './components.js';
import { createRepairPilot } from './repair-pilot.js?visual=m03-static-art';
import { createAccountUI } from './auth.js';
import { createBookingUI } from './booking.js';
import { campusServicesHTML, materialsPageHTML, serviceBreadcrumb } from './campus-services.js';
import { createLearningUI } from './learning.js';
import { createAdministrationUI } from './administration.js';
import { createUnifiedUI, repairHandoffHTML } from './unify.js';
import { createRegistrationUI } from './registration.js';
import { createProfileUI } from './profile.js';
import { createAcademicAdminUI } from './academic-admin.js';
import { avatarImage } from './avatar.js';
import { createAssessmentUI } from './assessment.js';
import { createAssessmentAdminUI } from './assessment-admin.js';
import { createTransactionsUI } from './transactions.js';
import { createWorkspaceUI } from './workspace.js';
import { createResourceAdminUI } from './resource-admin.js';
import { createAssignmentAdminUI } from './assignment-admin.js';
import { createAccountAdminUI } from './account-admin.js';
import { t as tr, copy, entityCopy, languageControl, initializeI18n } from './i18n.js';

const $ = (q, node = document) => node.querySelector(q);
const badge = status => statusBadge(status, states);
let storage;
try { storage = window.localStorage; } catch { storage = { getItem:() => null, setItem:() => { throw new Error('Local storage unavailable'); } }; }
let state = loadState(storage);
const backendPilot = document.querySelector('meta[name="smartcampus-backend"]')?.content === 'auth' || new URLSearchParams(location.search).get('backend') === 'pilot';
let account = null, accountReady = false;
let unifiedNavigation = null;
let repairEntryText = null;
const WORK_PERMISSIONS={'academic-admin':'academic_admin','assessment-admin':'academic_admin','assignment-admin':'academic_admin','resource-admin':'resource_admin','account-admin':'account_admin','staff-repair':'repair_staff','staff-admin':'material_staff'};
const workRoute=id=>id==='workspace'||Object.hasOwn(WORK_PERMISSIONS,id);
const routeAllowed=id=>id==='workspace'?(account?.role==='staff'||account?.permissions?.length>0):WORK_PERMISSIONS[id]?account?.permissions?.includes(WORK_PERMISSIONS[id]):account?.role!=='staff'||['profile','login','register'].includes(id);
function accountChanged(next, forget = false) {
  const restoring = !accountReady;
  if (next !== undefined) account = next;
  if (repairEntryText?.owner !== account?.account_id) repairEntryText=null;
  bookingUI?.setIdentity(account);
  learningUI?.setIdentity(account,forget);
  administrationUI?.setIdentity(account,forget);
  unifiedUI?.setIdentity(account);
  profileUI?.setIdentity(account);
  academicAdminUI?.setIdentity(account);
  assessmentUI?.setIdentity(account);
  assessmentAdminUI?.setIdentity(account);
  transactionsUI?.setIdentity(account);
  registrationUI?.setIdentity(account);
  workspaceUI?.setIdentity(account);
  resourceAdminUI?.setIdentity(account);
  assignmentAdminUI?.setIdentity(account);
  workAccountUI?.setIdentity(account);
  accountReady = true;
  if (!account) { repairPilot?.signOut(forget); route = location.hash === '#register' ? 'register' : 'login'; }
  else if (restoring) {
    const requested = location.hash.slice(1);
    const known=['profile','home','learning','repair','admin','materials','progress','booking','assessment',...Object.keys(WORK_PERMISSIONS),'workspace'];
    route = known.includes(requested)&&routeAllowed(requested)?requested:account.role==='staff'?'workspace':'home';
  } else if (['login','register'].includes(route) || !routeAllowed(route)) {
    route = account.role === 'staff' ? 'workspace' : 'home';
    if (location.hash !== '#' + route) location.hash = route;
  }
  render(false);
  if (account && ['repair','staff-repair'].includes(route)) repairPilot.start();
  if (account && route === 'booking') bookingUI.start();
  if (account && route === 'learning') learningUI.start();
  if (account && route === 'assessment') assessmentUI.mount();
  if (account && ['materials','staff-admin'].includes(route)) administrationUI.start();
  if (account && ['home','progress'].includes(route)) unifiedUI.start();
  mountAccountPages();
}
const repairPilot = backendPilot ? createRepairPilot({ render, onHomeUpdate:patchRepairCard, onHomeChange:refreshHomeSummary, notify:toast, openDialog:content => openDomainDialog('repair',content), closeDialog, student, navigate, onIdentity:next => {
  if (!next && account) { account = null; route = 'login'; }
  else if (next) account = next;
  bookingUI?.setIdentity(account);
  if (typeof learningUI !== 'undefined') learningUI?.setIdentity(account);
  if (typeof administrationUI !== 'undefined') administrationUI?.setIdentity(account);
  if (typeof unifiedUI !== 'undefined') unifiedUI?.setIdentity(account);
  if (typeof assessmentUI !== 'undefined') assessmentUI?.setIdentity(account);
  if (typeof transactionsUI !== 'undefined') transactionsUI?.setIdentity(account);
  if (typeof assessmentAdminUI !== 'undefined') assessmentAdminUI?.setIdentity(account);
} }) : null;
const bookingUI = backendPilot ? createBookingUI({render,onHomeChange:refreshHomeSummary,onPlanning:planning=>unifiedUI?.updateBookingPlanning(planning),notify:toast,openDialog:content => openDomainDialog('booking',content),closeDialog,onUnauthorized:()=>accountChanged(null)}) : null;
const learningUI = backendPilot ? createLearningUI({onHomeChange:refreshHomeSummary,notify:toast,openDialog:content => openDomainDialog('learning',content),onUnauthorized:()=>accountChanged(null)}) : null;
const administrationUI = backendPilot ? createAdministrationUI({onHomeChange:refreshHomeSummary,notify:toast,openDialog:content=>openDomainDialog('material',content),closeDialog,navigate,onUnauthorized:()=>accountChanged(null)}) : null;
const assessmentUI = backendPilot ? createAssessmentUI({notify:toast,onUnauthorized:()=>accountChanged(null),onHomeChange:refreshHomeSummary,onEnterExam:id=>openUnifiedModule('assessment',{id})}) : null;
const transactionsUI = backendPilot ? createTransactionsUI({notify:toast,onUnauthorized:()=>accountChanged(null),openRecord:openTransactionRecord}) : null;
const unifiedUI = backendPilot ? createUnifiedUI({controllers:{learning:learningUI,booking:bookingUI,repair:repairPilot,material:administrationUI,assessment:assessmentUI,progress:transactionsUI},transitionGuidance:(node,apply)=>homeEntryMotion.swap(node,apply),notify:toast,onUnauthorized:()=>accountChanged(null),openModule:openUnifiedModule,openRecord:openUnifiedRecord}) : null;
const registrationUI = backendPilot ? createRegistrationUI({navigate,notify:toast}) : null;
const profileUI = backendPilot ? createProfileUI({notify:toast,onUpdated:profile=>{account={...account,name:profile.name,profile};repairPilot?.updateProfile(profile);header();unifiedUI?.setIdentity(account);}}) : null;
const academicAdminUI = backendPilot ? createAcademicAdminUI({notify:toast,openRelated:async(kind,id)=>{
  const target=kind==='assignment'?'assignment-admin':'assessment-admin';
  navigate(target);await wait(0);
  if(kind==='assignment')await assignmentAdminUI.select(id);else await assessmentAdminUI.select(id);
}}) : null;
const assessmentAdminUI = backendPilot ? createAssessmentAdminUI({notify:toast,onUnauthorized:()=>accountChanged(null)}) : null;
const workspaceUI = backendPilot ? createWorkspaceUI({navigate,notify:toast}) : null;
const resourceAdminUI = backendPilot ? createResourceAdminUI({notify:toast,onUnauthorized:()=>accountChanged(null)}) : null;
const assignmentAdminUI = backendPilot ? createAssignmentAdminUI({notify:toast,onUnauthorized:()=>accountChanged(null)}) : null;
const workAccountUI = backendPilot ? createAccountAdminUI({notify:toast,onUnauthorized:()=>accountChanged(null)}) : null;
const managedPages={workspace:workspaceUI,'resource-admin':resourceAdminUI,'assignment-admin':assignmentAdminUI,'account-admin':workAccountUI};
const accountUI = backendPilot ? createAccountUI({ onIdentity:accountChanged, navigate, notify:toast, isBusy:() => repairPilot.isBusy() || bookingUI.isBusy() || learningUI.isBusy() || administrationUI.isBusy() || assessmentUI.hasPending() || assessmentAdminUI.hasPending() || unifiedUI.isBusy() || profileUI.hasPending() || academicAdminUI.hasPending() || registrationUI.hasPending() || Object.values(managedPages).some(ui=>ui?.isBusy?.()||ui?.hasPending?.()) }) : null;
function mountAccountPages(){
  if(route==='register')registrationUI?.mount();
  if(route==='profile')profileUI?.mount();
  if(route==='academic-admin')academicAdminUI?.mount();
  if(route==='assessment-admin')assessmentAdminUI?.mount();
  if(route==='progress')transactionsUI?.mount();
  managedPages[route]?.mount?.();
}
let route = 'home';
let queryText = '', intentResult = null, repairDraft = null, adminDraft = null;
let taskFilter = 'pending', recordFilter = 'all', recordSearch = '', staffStatus = 'all';
let failNext = false, queryVersion = 0, submitting = false, dialogOpener;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const homeMotion = createHomepageMotion(window.gsap);
const homeEntryMotion = createHomeEntryMotion(window.gsap);
const homeLook = 'b'; // Approved visual direction; legacy ?look=a links also render B.
const homeStatic = new URLSearchParams(location.search).get('motion') === 'off';
document.documentElement.dataset.motion=homeStatic?'off':'normal';
const motionScope=createMotionLifecycle(window.gsap,{disabled:()=>reduced.matches||homeStatic});
let dialogCloseVersion=0;
let lastPixelDetail = -Infinity;
let pageContext;
let routeFocusVersion=0;
const pixelEffects = new Set();
let pixelMotionAllowed = false;
function clearPixelEffects() {
  for (const effect of pixelEffects) { effect.timeline.kill(); effect.layer.remove(); }
  pixelEffects.clear();
}
// One-shot accents only. Media-query cleanup also removes an in-flight effect.
window.gsap?.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
  pixelMotionAllowed = true;
  return () => { pixelMotionAllowed = false; clearPixelEffects(); };
});
function pixelFeedback(anchor, mode = 'recognize') {
  clearPixelEffects();
  if (!anchor || !pixelMotionAllowed || reduced.matches || !window.gsap || (route === 'home' && homeStatic)) return;
  const layer = document.createElement('span');
  layer.className = 'pixel-feedback ' + mode;
  layer.setAttribute('aria-hidden', 'true');
  const offsets = [[-13,-10],[12,-13],[17,2],[7,14],[-12,11]];
  layer.innerHTML = offsets.map(() => '<i></i>').join('');
  anchor.append(layer);
  const dots = [...layer.children];
  const effect = { layer, timeline:null };
  effect.timeline = gsap.timeline({ defaults:{ ease:'power2.out' }, onComplete:() => { layer.remove(); pixelEffects.delete(effect); } });
  const cluster = mode === 'recognize';
  effect.timeline.fromTo(dots, { x:i => cluster ? offsets[i][0] : offsets[i][0] * .35, y:i => cluster ? offsets[i][1] : offsets[i][1] * .35, autoAlpha:0, scale:.6 },
    { autoAlpha:.65, scale:1, duration:MOTION.pixelIn, stagger:MOTION.pixelStagger }, 0);
  effect.timeline.to(dots, { x:i => offsets[i][0] * (cluster ? .4 : 1.9), y:i => offsets[i][1] * (cluster ? .4 : 1.9), autoAlpha:0, scale:.65, duration:MOTION.pixelOut, stagger:MOTION.pixelStagger }, MOTION.pixelExitAt);
  pixelEffects.add(effect);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const serviceById = id => services.find(s => s.id === id);
const courseById = id => courses.find(c => c.id === id);
function save() {
  if (!persist(state, storage)) toast('浏览器无法保存数据；当前演示仍可继续，刷新后可能丢失。', true);
}
function motionEnter(element, success = false) {
  motionScope.enter(element,success);
}
function animatePage() {
  motionScope.page($('#main'));
}
reduced.addEventListener('change', () => {motionScope.cleanup();clearPixelEffects();homeMotion.stop();homeEntryMotion.stop();if(route==='home'&&!reduced.matches){homeMotion.start(homeLook,homeStatic);homeEntryMotion.start(homeStatic);}});
function toast(message, error = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' error' : '');
  el.innerHTML = icon(error ? 'alert' : 'check') + '<span>' + escape(message) + '</span>';
  $('#toast-region').append(el); motionEnter(el);
  setTimeout(() => {
    if(!el.isConnected)return;
    motionScope.exit(el,()=>el.remove(),{y:5,duration:MOTION.toastExit});
  }, 3600);
}
function pageTitle(eyebrow, title, subtitle, actions = '') {
  return '<div class="page-heading"><div><span class="eyebrow">' + eyebrow + '</span><h1>' + title + '</h1><p>' + subtitle + '</p></div><div class="page-actions">' + actions + '</div></div>';
}
function header() {
  const menuArrow=$('#profile-button > svg');if(menuArrow)menuArrow.outerHTML=icon('down');
  const staff=backendPilot?account?.role==='staff':route.startsWith('staff');
  $('#navigation').dataset.mode=staff?'work':'student';
  const nav=staff?[['workspace','app.nav.workspace'],['academic-admin','app.nav.teaching'],['resource-admin','app.nav.resources'],['staff-repair','app.nav.repairs'],['staff-admin','app.nav.materials'],['account-admin','app.nav.accounts']].filter(([id])=>!backendPilot||routeAllowed(id)):[['home','app.nav.home'],['learning','app.nav.learning'],['admin','app.nav.services'],['progress','app.nav.activities']];
  const activeRoute=['booking','materials','repair'].includes(route)?'admin':route==='assessment'?'learning':route;
  $('#navigation').innerHTML=nav.map(([id,label])=>'<a class="nav-link '+(activeRoute===id?'active':'')+'" href="#'+id+'"'+(activeRoute===id?' aria-current="page"':'')+'>'+copy(label)+'</a>').join('');
  const languageSlot=$('.demo-label');if(languageSlot)languageSlot.innerHTML=languageControl();
  $('#profile-button').setAttribute('data-copy-aria-label-id','app.account.label');
  $('#profile-button').setAttribute('aria-label',tr('app.account.label'));
  $('#navigation').setAttribute('data-copy-aria-label-id','app.nav.label');$('#navigation').setAttribute('aria-label',tr('app.nav.label'));
  const skip=document.querySelector('.skip-link');if(skip)skip.innerHTML=copy('app.skip');
  const footer=document.querySelector('footer');if(footer){const last=footer.lastElementChild;if(last)last.innerHTML=copy('app.footer.demo');}
  if(backendPilot){
    $('#avatar').innerHTML=account?.profile?avatarImage(account.profile.avatar,{entity:{id:'demo_account.'+account.username,field:'name',original:account.name}},32):escape(account?.name?.slice(0,1)||'·');
    $('#user-label').innerHTML=account?entityCopy('demo_account.'+account.username,'name',account.name):copy('app.account.signed_out');
    delete $('#user-label').dataset.i18nPreserve;delete $('#user-label').dataset.i18nEn;
    $('#profile-menu').innerHTML=account?'<div class="menu-person"><strong>'+entityCopy('demo_account.'+account.username,'name',account.name)+'</strong><p>'+copy(staff?'app.account.staff':'app.account.student')+'</p></div><a class="menu-item" href="#profile">'+icon('users')+copy('app.account.profile')+'</a>'+(staff?'<a class="menu-item" href="#workspace">'+icon('users')+copy('app.nav.workspace')+'</a>':'')+(account.permissions?.includes('academic_admin')?'<a class="menu-item" href="#academic-admin">'+icon('book')+copy('app.account.teaching')+'</a><a class="menu-item" href="#assessment-admin">'+icon('book')+copy('app.account.quizzes')+'</a>':'')+'<button class="menu-item" data-action="account-switch">'+icon('arrow')+copy('app.account.switch')+'</button><button class="menu-item" data-action="account-logout">'+icon('arrow')+copy('app.account.logout')+'</button>':'<a class="menu-item" href="#login">'+copy('app.account.login')+'</a>';
    if(!account)$('#navigation').innerHTML='';
  } else {
    $('#avatar').textContent=staff?'工':'林';$('#user-label').textContent=staff?'工作人员':'林同学';
    $('#profile-menu').innerHTML='<div data-copy-legacy="mock-prototype"><div class="menu-person"><strong>'+(staff?'工作人员 · 演示角色':student.name+' · 演示学生')+'</strong><p>'+(staff?'维修处理与材料审核 · 无真实权限系统':student.major+'<br>'+student.number)+'</p></div><button class="menu-item" data-action="role">'+icon('users')+(staff?'切换到学生端':'切换到工作人员演示')+'</button><button class="menu-item" data-action="about">'+icon('info')+'支持范围与演示说明</button><button class="menu-item" data-action="failure">'+icon('alert')+(failNext?'已启用：下次提交失败（点击关闭）':'演示一次提交失败')+'</button><button class="menu-item danger" data-action="reset">'+icon('refresh')+'重置演示数据</button></div>';
  }
}
function navigate(next) { if (location.hash.slice(1) === next) render(); else location.hash = next; }
function taskRows(tasks, compact = false, variant = 'default') {
  if (!tasks.length) return empty('check', '当前没有未完成任务', '可以查看全部任务或课程状态。');
  return tasks.map(t => taskRow(t, courseById(t.course), { compact, variant })).join('');
}
function reveal(element) {
  motionEnter(element);
  if (element) element.scrollIntoView({ block:'start', behavior:reduced.matches||homeStatic ? 'instant' : 'smooth' });
}
function dismiss(element, complete) {
  motionScope.exit(element,complete);
}
function home() {
  if (backendPilot) return unifiedUI.homeHTML();
  const first = state.tasks.find(t => !t.done);
  const active = state.records.filter(r => !['done','approved'].includes(r.status) && (!backendPilot || r.kind !== 'repair')).slice(0,2);
  return '<section class="home-intro"><div class="greeting">' + icon('sun') + '<span>早上好，林同学</span><span>·</span><span>10 月 9 日，周五</span></div><h1>今天有什么需要处理的？</h1><p>' + copy('home.tell_smartcampus_what_you_need_to_make_campus_tasks_simpler') + '</p></section>' +
    '<section class="intent-area" aria-label="智能校园入口"><form class="command" id="intent-form"><div class="command-top">' + aiIdentity() + '</div><textarea id="intent-input" name="query" maxlength="500" rows="2" aria-label="描述你的校园需求" placeholder="例如：我们寝室空调不制冷了…" required>' + escape(queryText) + '</textarea><div class="command-bottom"><div class="command-scope">' + icon('shield') + '<span>学习 · 寝室报修 · 校园材料</span><kbd class="kbd">Ctrl K</kbd></div><button class="btn primary" type="submit">开始办理 ' + icon('arrow') + '</button></div></form>' +
    '<div class="suggestions"><button class="suggestion" data-action="prompt" data-query="我还有什么作业没交？">' + icon('book') + '查看未交作业</button><button class="suggestion" data-action="prompt" data-query="寝室空调不制冷了">' + icon('tool') + '寝室报修</button><button class="suggestion" data-action="prompt" data-query="我要申请在读证明">' + icon('file') + '申请在读证明</button></div>' +
    '<p class="intent-footnote">AI 功能由预设规则模拟 · 所有提交均由你确认</p><div id="intent-result" class="result" aria-live="polite">' + resultView() + '</div></section>' +
    '<div class="home-bottom"><section><div class="section-head"><h2>需要留意</h2><a class="text-link" href="#learning">全部任务 ' + icon('chevron') + '</a></div><div class="surface attention-list">' +
    (first ? '<button class="attention-row" data-action="task" data-id="' + first.id + '"><span class="date-tile amber"><small>OCT</small>' + (first.id === 't1' ? '10' : '12') + '</span><span class="row-copy"><span class="row-title">' + courseById(first.course).name + ' · ' + first.title + '</span><span class="row-subtitle" style="display:block">' + first.relative + '，建议提前完成</span></span>' + icon('chevron') + '</button>' : '<div class="attention-row">' + icon('check') + '<span class="row-copy"><span class="row-title">近期任务已全部完成</span><span class="row-subtitle" style="display:block">可以稍微放松一下。</span></span></div>') +
    '<button class="attention-row" data-action="course" data-id="db"><span class="date-tile">' + icon('book') + '</span><span class="row-copy"><span class="row-title">数据库系统 · 留意课程进展</span><span class="row-subtitle" style="display:block">当前成绩 58 · 基于演示规则的提醒</span></span>' + icon('chevron') + '</button></div></section>' +
    '<section><div class="section-head"><h2>正在办理</h2><a class="text-link" href="#progress">我的事务 ' + icon('chevron') + '</a></div><div class="surface activity-list">' +
    (active.length ? active.map(r => '<button class="activity-row" data-action="record" data-id="' + r.id + '"><span class="service-icon">' + icon(r.kind === 'repair' ? 'tool' : 'file') + '</span><span class="row-copy"><span class="row-title">' + escape(r.title) + '</span><span class="row-subtitle" style="display:block">' + r.id + ' · ' + escape(r.history.at(-1).note.length > 24 ? r.history.at(-1).note.slice(0,24) + '…' : r.history.at(-1).note) + '</span></span>' + badge(r.status) + '</button>').join('') : empty('inbox','暂无办理中的事务','有需要时，一句话开始。')) +
    '</div></section></div>';
}
function courseRows(filterId, variant = 'default') {
  return courses.filter(c => !filterId || c.id === filterId).map(c => {
    const risk = courseRisk(c, state.tasks);
    const accent = variant === 'learning' ? '<span class="course-state">' + (risk.risk ? '<span class="badge amber">需关注</span>' : '<span class="badge">状态稳定</span>') + '</span>' : '';
    return '<div class="course-item"><button class="course-toggle" data-action="expand-course" data-id="' + c.id + '" aria-expanded="false" aria-controls="course-detail-' + c.id + '"><span class="course-symbol">' + c.code.slice(0,2) + '</span><span class="row-copy"><span class="row-title">' + c.name + accent + '</span><span class="row-subtitle" style="display:block">' + c.code + ' · ' + c.schedule + '</span></span><span class="course-score">' + c.score + '<small>当前成绩</small></span>' + (variant === 'learning' ? '<span class="course-chevron">' + icon('chevron') + '</span>' : '') + '</button><div class="course-detail" id="course-detail-' + c.id + '" hidden><p>' + (risk.risk ? '<span class="badge amber">需关注</span> ' : '<span class="badge green">状态稳定</span> ') + '最近测验：' + c.quiz.join(' / ') + ' 分</p><p>' + c.advice + '</p><p class="small">未完成任务：' + state.tasks.filter(t => t.course === c.id && !t.done).length + ' 项 · 数据仅用于演示</p></div></div>';
  }).join('');
}
function learning() {
  if (backendPilot) return learningUI.pageHTML();
  const remaining = state.tasks.filter(t => !t.done).length;
  const tasks = state.tasks.filter(t => taskFilter === 'all' || (taskFilter === 'pending' ? !t.done : t.done));
  return '<div class="learning-shell">' + pageTitle('Learning / 01','学习，保持自己的节奏。','查看任务与课程进展；风险提示基于明确规则，不是 AI 预测。') +
    '<button class="learning-ai-entry" data-action="prompt" data-query="数据库系统最近情况怎么样？" aria-label="智能查询：数据库系统最近情况怎么样？"><span class="learning-ai-identity">' + aiIdentity() + '</span><span class="learning-ai-copy"><strong>数据库系统最近怎么样？</strong><small>让校园助手整理课程状态 · 预设规则模拟</small></span><span class="learning-ai-arrow">' + icon('arrow') + '</span></button>' +
    '<div class="two-col"><section class="surface panel-pad"><div class="panel-head"><div><h2>近期任务</h2><p>第 6 周 · 演示学期</p></div><span class="badge">' + remaining + ' 项未完成</span></div>' + filterTabs([['pending','未完成'],['all','全部'],['done','已完成']],taskFilter,'task-filter','任务筛选') +
    '<div id="task-list">' + taskRows(tasks,false,'learning') + '</div><p class="learning-list-note">点击任务查看详情 · 完成状态仅用于演示</p></section><section class="surface panel-pad"><div class="panel-head"><div><h2>课程状态</h2><p>点击课程展开建议与测验记录</p></div></div>' + courseRows(undefined,'learning') + '<div class="rule-note">' + icon('info') + '<strong>提醒规则</strong><br>成绩低于 60 分时提醒关注。48 小时内截止且未完成的任务标记临期，不涉及自动预测。</div></section></div></div>';
}
function repairPage() {
  if (backendPilot) return repairPilot.pageHTML(false);
  return pageTitle('Dormitory / 02','把故障交给我们。','一句描述，整理成一张工单。确认之后才会提交。', '<span class="badge">寝室设施</span>') +
    '<div class="flow-layout"><section class="flow-main"><div class="steps"><div class="step current"><span>1</span><span>描述故障</span></div><span class="step-line"></span><div class="step ' + (repairDraft ? 'current' : '') + '"><span>2</span><span>确认信息</span></div><span class="step-line"></span><div class="step"><span>3</span><span>查看进度</span></div></div>' +
    (repairDraft ? repairForm() : '<form class="surface flow-intro" id="repair-describe"><div class="form-heading"><span class="service-icon">' + icon('tool') + '</span><div><h2>哪里需要维修？</h2><p>' + ai('信息提取') + ' 使用预设规则识别设备与故障</p></div></div><label class="field" for="repair-description-input"><span>描述设备和故障</span><textarea class="input" id="repair-description-input" name="description" maxlength="500" required placeholder="例如：南湖 3 栋 512 寝室的空调不制冷了"></textarea></label><div class="info-note">' + icon('info') + '<p>默认带入你的寝室 <strong>' + student.dorm + '</strong>，提交前仍可修改。</p></div><button class="btn primary" type="submit">' + icon('spark') + '整理报修信息</button><div class="field-message" id="repair-describe-error" role="alert"></div></form>') +
    '</section><aside class="context-aside"><h3>简单，也有边界</h3><div class="aside-item">' + icon('shield') + '<div><strong>你确认，才提交</strong><p>智能入口只整理信息，不代替你执行操作。</p></div></div><div class="aside-item">' + icon('tool') + '<div><strong>支持寝室设施</strong><p>空调、照明、水电、网络及其他寝室故障。暂不支持教室、实验室报修。</p></div></div><div class="aside-item">' + icon('clock') + '<div><strong>进度随时可见</strong><p>工作人员在演示工作台更新状态后，这里会同步显示。</p><a class="text-link" href="#progress">查看已有工单 ' + icon('chevron') + '</a></div></div></aside></div>';
}
function repairForm() {
  if (backendPilot) return '<div class="m04-shell">' + repairPilot.formHTML() + '</div>';
  const d = repairDraft;
  return '<form class="surface" id="repair-form"><div class="form-section"><div class="form-heading"><span class="service-icon">' + icon('tool') + '</span><div><h2>确认报修信息</h2><p>' + ai('信息提取') + ' 已提取字段，请核对并补充</p></div></div><div class="field-grid"><div class="field"><label for="repair-device">故障设备</label><select class="input" id="repair-device" name="device">' + devices.map(v => '<option' + (v === d.device ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></div><div class="field"><label for="repair-location">寝室地点 <span class="badge">可编辑</span></label><input class="input" id="repair-location" name="location" value="' + escape(d.location) + '" maxlength="60" required></div><div class="field full"><label for="repair-detail">故障描述</label><textarea class="input" id="repair-detail" name="description" maxlength="500" required placeholder="请补充具体的故障现象">' + escape(d.description) + '</textarea></div><div class="field full"><label for="repair-phone">联系电话</label><input class="input" id="repair-phone" name="phone" value="' + escape(d.phone) + '" inputmode="tel" maxlength="20" required><small>仅使用演示联系方式，不会发送短信或联系真实人员。</small></div></div><div class="field-message" id="repair-error" role="alert"></div></div><div class="form-foot"><span>提交后生成本地 Mock 工单</span><div class="form-buttons">' + button('取消','cancel-repair','ghost','type="button"') + '<button class="btn primary" type="submit" ' + (submitting ? 'disabled' : '') + '>' + (submitting ? '<span class="spinner"></span>' : '') + '确认报修</button></div></div></form>';
}
function adminPage() {
  if (backendPilot) return campusServicesHTML({heading:pageTitle('Campus services',copy('app.services.title'),copy('app.services.subtitle')),services,bookingEnabled:true,live:true});
  return campusServicesHTML({heading:pageTitle('Campus services / 03','校园服务，一处就好。','预约一段场地时间，或办理一份校园材料。'),services,form:adminDraft?adminForm():'',bookingEnabled:backendPilot});
}
function materialsPage() {
  return materialsPageHTML({heading:pageTitle('',copy('app.title.materials'),copy('app.materials.subtitle')),services,form:administrationUI.workspaceHTML()}) + administrationUI.listHTML();
}
function adminForm() {
  const d = adminDraft, s = serviceById(d.service);
  return '<form class="surface" id="admin-form"><div class="form-section"><div class="form-heading"><span class="service-icon">' + icon('file') + '</span><div><h2>' + s.name + '申请</h2><p>' + ai('服务匹配') + ' 已找到对应服务，由你确认申请</p></div></div><div class="student-info"><span>申请人<strong>' + student.name + '</strong></span><span>学号<strong>' + student.number + '</strong></span><span>专业<strong>' + student.major + '</strong></span></div><div class="field-grid"><div class="field"><label for="admin-service">材料类型</label><select class="input" id="admin-service" name="service">' + services.map(s => '<option value="' + s.id + '"' + (s.id === d.service ? ' selected' : '') + '>' + s.name + '</option>').join('') + '</select></div><div class="field"><label for="admin-language">材料语言</label><select class="input" id="admin-language" name="language"><option' + (d.language === '中文' ? ' selected' : '') + '>中文</option><option' + (d.language === '英文' ? ' selected' : '') + '>英文</option></select></div><div class="field full"><label for="admin-purpose">申请用途</label><input class="input" id="admin-purpose" name="purpose" value="' + escape(d.purpose) + '" placeholder="例如：实习申请" maxlength="100" required><small>请说明用途，以便工作人员核对材料。</small></div></div><div class="info-note">' + ai('辅助预审') + '<p>提交前检查必填信息。审批仍由工作人员手动完成。</p></div><div class="field-message" id="admin-error" role="alert"></div></div><div class="form-foot"><span>不会签发真实学校证明</span><div class="form-buttons">' + button('取消','cancel-admin','ghost','type="button"') + '<button class="btn primary" type="submit" ' + (submitting ? 'disabled' : '') + '>' + (submitting ? '<span class="spinner"></span>' : '') + (d.resubmitId ? '补充并重新提交' : '确认申请') + '</button></div></div></form>';
}
function recordRows(records) {
  if (!records.length) return empty('inbox','没有符合条件的事务','换一个筛选条件，或回到首页开始办理。');
  return records.map(r => '<button class="record-row" data-action="record" data-id="' + r.id + '"><span class="service-icon">' + icon(r.kind === 'repair' ? 'tool' : 'file') + '</span><span class="row-copy"><span class="row-title">' + escape(r.title) + '</span><span class="row-subtitle" style="display:block">' + r.id + ' · ' + escape(r.kind === 'repair' ? r.location : r.purpose) + '</span></span><span class="record-meta">' + badge(r.status) + '<small>' + escape(r.created) + '</small></span>' + icon('chevron') + '</button>').join('');
}
function filteredRecords(staff = false) {
  const kind = staff ? (route === 'staff-repair' ? 'repair' : 'admin') : recordFilter;
  return state.records.filter(r => (kind === 'all' || r.kind === kind) && (!staff || staffStatus === 'all' || r.status === staffStatus) && (!recordSearch || (r.id + r.title + (r.purpose || '')).toLowerCase().includes(recordSearch.toLowerCase())));
}
function progressPage() {
  if (backendPilot) return unifiedUI.progressHTML();
  return pageTitle('My activity / 04','每一件事，都有进展。','报修与材料申请集中在这里，点击事务查看详情和处理记录。',button(icon('refresh') + '刷新','refresh','secondary sm')) +
    '<div class="toolbar"><div class="tabs" aria-label="事务筛选">' + [['all','全部'],['repair','维修工单'],['admin','行政申请']].map(([id,label]) => '<button class="tab ' + (recordFilter === id ? 'active' : '') + '" data-action="record-filter" data-value="' + id + '" aria-pressed="' + (recordFilter === id) + '">' + label + '</button>').join('') + '</div><label class="search-box">' + icon('search') + '<input id="record-search" aria-label="搜索事务" placeholder="搜索编号或材料名称" value="' + escape(recordSearch) + '"></label></div><div class="surface records" id="record-list">' + recordRows(filteredRecords()) + '</div>';
}
function staffPage() {
  if (backendPilot && route === 'staff-repair') return repairPilot.pageHTML(true);
  if (backendPilot && route === 'staff-admin') return pageTitle(copy('app.nav.workspace'),copy('app.nav.materials'),copy('app.review.subtitle')) + administrationUI.listHTML(true);
  const repair = route === 'staff-repair';
  const options = repair ? ['pending','working','done'] : ['review','returned','approved'];
  return pageTitle('Staff workspace',repair ? '维修工单' : '行政申请','统一工作人员演示 · 所有变更都会同步到学生端。',button(icon('users') + '返回学生端','role','secondary sm')) +
    '<div class="staff-hint"><div class="staff-label">' + icon('shield') + (repair ? '受理、维修、完成，每一步都有记录。' : '预审只是建议，审批由你决定。') + '</div><p>仅处理模拟记录，无真实派单或审批</p></div><div class="toolbar"><div class="tabs" aria-label="状态筛选"><button class="tab ' + (staffStatus === 'all' ? 'active' : '') + '" data-action="staff-filter" data-value="all" aria-pressed="' + (staffStatus === 'all') + '">全部</button>' + options.map(id => '<button class="tab ' + (staffStatus === id ? 'active' : '') + '" data-action="staff-filter" data-value="' + id + '" aria-pressed="' + (staffStatus === id) + '">' + states[id] + '<span class="tab-count"> ' + state.records.filter(r => r.kind === (repair ? 'repair' : 'admin') && r.status === id).length + '</span></button>').join('') + '</div><label class="search-box">' + icon('search') + '<input id="record-search" aria-label="搜索工单或申请" placeholder="搜索编号或名称" value="' + escape(recordSearch) + '"></label></div><div class="surface records" id="record-list">' + recordRows(filteredRecords(true)) + '</div>';
}
function resultFrame(label, content) {
  return '<div class="result-header">' + ai() + '<span>' + label + '</span><button class="icon-button close-result" data-action="close-result" aria-label="关闭智能结果">' + icon('close') + '</button></div>' + content;
}
function successView(record) {
  return '<section class="surface success-card"><div class="success-mark">' + icon('check') + '</div><h2>' + (record.kind === 'repair' ? '报修已提交' : '申请已提交') + '</h2><p>' + (record.kind === 'repair' ? '工作人员受理后，你可以在这里查看进展。' : '信息已确认，等待工作人员审核。') + '</p><p class="success-id">' + record.id + ' · 本地模拟记录</p>' + button('查看' + (record.kind === 'repair' ? '工单' : '申请') + '进度 ' + icon('arrow'),'record','primary','data-id="' + record.id + '"') + '</section>';
}
function resultView() {
  const r = intentResult;
  if (!r) return '';
  if (r.type === 'loading') return '<div class="surface loader" role="status"><span class="spinner"></span><div class="loader-copy">正在匹配校园服务…<div class="skeleton"></div></div></div>';
  if (r.type === 'success') return resultFrame('操作已完成', successView(state.records.find(x => x.id === r.id)));
  if (r.type === 'repair') return resultFrame('识别到寝室报修 · 请核对提取的信息', repairForm());
  if (r.type === 'admin') return resultFrame('识别到材料申请 · 已匹配服务', adminForm());
  if (r.type === 'tasks') {
    const tasks = state.tasks.filter(t => r.filter === 'all' || !t.done);
    return resultFrame('识别到学习任务查询', '<section class="surface query-result"><h2>' + (r.filter === 'pending' ? '这些任务还没完成。' : '你的近期学习任务') + '</h2><p>共 ' + tasks.length + ' 项 · 基于当前演示任务记录</p><div style="margin-top:12px">' + taskRows(tasks,true) + '</div><a href="#learning" class="text-link">前往学习页 ' + icon('arrow') + '</a></section>');
  }
  if (r.type === 'course') return resultFrame('识别到课程状态查询', '<section class="surface query-result"><h2>' + (r.course ? courseById(r.course).name : '课程状态概览') + '</h2><p>基于模拟成绩和明确规则整理，不是 AI 预测。</p><div style="margin-top:20px">' + courseRows(r.course) + '</div><a class="text-link" href="#learning">查看全部学习任务 ' + icon('arrow') + '</a></section>');
  if (r.type === 'repairStatus' || r.type === 'adminStatus') {
    if (backendPilot && r.type === 'repairStatus') return resultFrame('服务端报修进度',repairPilot.progressHTML());
    const records = state.records.filter(x => x.kind === (r.type === 'repairStatus' ? 'repair' : 'admin'));
    return resultFrame('识别到事务进度查询', '<section class="surface records">' + recordRows(records) + '</section>');
  }
  if (r.type === 'clarifyRepair') return resultFrame('识别到报修意图 · 需要补充信息', '<section class="surface query-result"><h2>需要报修什么设备？</h2><p>选择设备后，补充故障描述。地点会默认带入你的寝室。</p><div class="result-options">' + devices.map(d => button(d,'choose-device','secondary','data-value="' + d + '"')).join('') + '</div></section>');
  if (['clarifyAdmin','services','recommend'].includes(r.type)) {
    const list = r.type === 'recommend' ? services.filter(s => r.services.includes(s.id)) : services;
    return resultFrame('校园材料服务匹配', '<section class="surface query-result"><h2>' + (r.type === 'recommend' ? '可以先了解这两类材料。' : r.type === 'clarifyAdmin' ? '你需要哪一种校园材料？' : '目前可以办理三类材料。') + '</h2><p>' + (r.type === 'recommend' ? '签证用途通常会涉及在读证明和成绩单。这只是预设演示建议，请以接收机构的要求为准。' : '选定材料后，填写用途并确认申请。') + '</p><div class="result-options">' + list.map(s => button(s.name + icon('arrow'),'service','secondary','data-id="' + s.id + '"')).join('') + '</div></section>');
  }
  return resultFrame('当前能力范围', '<section class="surface query-result"><h2>这件事，还不在当前支持范围内。</h2><p>' + escape(r.reason || '现在可以查询学习任务与课程状态、提交寝室报修，以及办理三类校园材料。不会处理选课、缴费、论文写作或自动审批。') + '</p><div class="result-options">' + button('查看学习任务','prompt','secondary','data-query="近期有哪些任务？"') + button('寝室报修','prompt','secondary','data-query="东西坏了"') + button('可办材料','prompt','secondary','data-query="有哪些可办理的行政服务？"') + '</div></section>');
}
function render(animate = true) {
  if(backendPilot&&route==='home'&&unifiedUI?.cardActive()&&$('#home-card')){patchRepairCard();return;}
  if (backendPilot && !account && route !== 'register') route = 'login';
  clearPixelEffects();
  motionScope.cleanup();dialogCloseVersion++;
  homeMotion.stop();
  homeEntryMotion.stop();
  document.body.dataset.page = route;
  document.body.dataset.homeLook = homeLook;
  $('#homepage-sky').hidden = route !== 'home';
  header();
  $('#main').innerHTML = backendPilot&&managedPages[route] ? managedPages[route].html() : backendPilot&&route==='assessment' ? assessmentUI.pageHTML() : backendPilot&&route==='assessment-admin' ? assessmentAdminUI.html() : route === 'register' && backendPilot ? registrationUI.html() : route === 'profile' && backendPilot ? profileUI.html() : route === 'academic-admin' && backendPilot ? academicAdminUI.html() : route === 'login' && backendPilot ? accountUI.loginHTML() : route === 'booking' && backendPilot ? bookingUI.pageHTML() : route === 'home' ? home() : route === 'learning' ? learning() : route === 'repair' ? (backendPilot?serviceBreadcrumb('寝室报修'):'')+repairPage() : route === 'admin' ? adminPage() : route === 'materials' && backendPilot ? materialsPage() : route === 'progress' ? progressPage() : staffPage();
  updateBrowserTitle();
  if (animate) animatePage();
  if (route === 'home') { homeMotion.start(homeLook, homeStatic); homeEntryMotion.start(homeStatic); }
}
function readRoute() {
  const focusVersion=++routeFocusVersion;
  if(backendPilot&&route==='progress')transactionsUI.leave();
  if(backendPilot)Object.values(managedPages).forEach(ui=>ui?.leave?.());
  if(backendPilot)unifiedUI.leaveHome();
  const next = location.hash.slice(1);
  route = ['login','register','profile','academic-admin','assessment','assessment-admin','home','learning','repair','admin','materials','progress','booking','staff-repair','staff-admin',...Object.keys(managedPages)].includes(next) ? next : 'home';
  if (!backendPilot && ['booking','materials','assessment','assessment-admin'].includes(route)) route = 'home';
  if (!backendPilot && route === 'login') route = 'home';
  if (backendPilot && accountReady) {
    if (!account) route = route === 'register' ? route : 'login';
    else if (!routeAllowed(route)) route = account.role==='staff'?'workspace':'home';
    else if (route === 'login') route = 'home';
  }
  closeMenu();
  if ($('#dialog').open) $('#dialog').close();
  recordSearch = ''; staffStatus = 'all';
  render();
  if (backendPilot && account && ['repair','staff-repair'].includes(route) && !repairPilot.isBusy() && unifiedNavigation !== route) repairPilot.start();
  if (backendPilot && account && route === 'booking' && unifiedNavigation !== route) bookingUI.start();
  if (backendPilot && account && route === 'learning') learningUI.start();
  if (backendPilot && account && route === 'assessment') assessmentUI.mount();
  if (backendPilot && account && ['materials','staff-admin'].includes(route)) administrationUI.start();
  if (backendPilot && account && ['home','progress'].includes(route)) unifiedUI.start();
  mountAccountPages();
  const heading=$('#main h1');if(heading){
    heading.tabIndex=-1;heading.focus({preventScroll:true});
    // GSAP temporarily hides the entering page. Restore route focus only if
    // the user has not already moved to another control during that entrance.
    if(!homeStatic&&!reduced.matches&&window.gsap)setTimeout(()=>{
      if(focusVersion===routeFocusVersion&&document.activeElement===document.body){
        const currentHeading=$('#main h1');if(currentHeading){currentHeading.tabIndex=-1;currentHeading.focus({preventScroll:true});}
      }
    },MOTION.page*1000+20);
  }
  window.scrollTo({ top:0, behavior:'instant' });
}
function newRepair(result) {
  if (backendPilot) { repairPilot.setDraft(result); return; }
  repairDraft = { device:result.device || '空调', location:result.location || student.dorm, description:result.description || '', phone:student.phone };
}
function newAdmin(service, purpose = '') { adminDraft = {service, purpose, language:'中文'}; }
async function runQuery(text, target = 'home') {
  if (backendPilot) {
    if (target === 'admin') return administrationUI.match(text);
    return unifiedUI.runQuery(text);
  }
  if (backendPilot && repairPilot.isBusy()) { toast('正在处理报修请求，请稍候。'); return; }
  if (submitting) { toast('正在提交已确认的信息，请稍候再查询。'); return; }
  const token = ++queryVersion;
  const result = recognize(text);
  if (result.type === 'empty') { toast('请先描述你的需求。', true); return; }
  queryText = text;
  intentResult = {type:'loading'};
  const container = target === 'admin' ? $('#admin-result') : $('#intent-result');
  if (!container) { navigate('home'); await wait(0); }
  const output = target === 'admin' ? $('#admin-result') : $('#intent-result');
  clearPixelEffects();
  output.innerHTML = resultView(); output.setAttribute('aria-busy','true');
  const submit = target === 'admin' ? $('#admin-query button') : $('#intent-form button');
  if (submit) submit.disabled = true;
  if (target === 'home') pixelFeedback($('.intent-signature'));
  await wait(480);
  if (token !== queryVersion) return;
  intentResult = result;
  if (result.type === 'repair') newRepair(result);
  if (result.type === 'admin') newAdmin(result.service,result.purpose);
  const liveOutput = route === 'admin' && target === 'admin' ? $('#admin-result') : route === 'home' && target === 'home' ? $('#intent-result') : null;
  if (liveOutput) {
    liveOutput.innerHTML = resultView(); liveOutput.removeAttribute('aria-busy');
    motionEnter(liveOutput);
    if (result.type !== 'unsupported') pixelFeedback($('.result-header .ai-badge', liveOutput));
    const liveSubmit = target === 'admin' ? $('#admin-query button') : $('#intent-form button');
    if (liveSubmit) liveSubmit.disabled = false;
  }
}
// Entry adapters navigate and fill existing controls only; all module writes
// still require their existing explicit confirmation and server validation.
async function openUnifiedModule(kind, data={}) {
  const owner=account?.account_id;
  if (!owner || account.role !== 'student') return;
  const target={learning:'learning',assessment:'assessment',booking:'booking',repair:'repair',material:'materials',progress:'progress'}[kind];
  if (!target) return;
  // Await the real route event: a zero-delay timer can run before hashchange.
  // The entry adapter owns the initial module read during this navigation.
  unifiedNavigation=target;
  const mounted=location.hash.slice(1)===target?Promise.resolve():new Promise(resolve=>window.addEventListener('hashchange',resolve,{once:true}));
  navigate(target); await mounted;
  unifiedNavigation=null;
  if(account?.account_id!==owner||route!==target)return;
  if(kind==='assessment') {
    if(data.id)await assessmentUI.openAssessment(data.id);
  } else if(kind==='material') {
    const input=$('#admin-query input');if(input)input.value=data.text||'';
    if(data.text)await administrationUI.match(data.text);
  } else if(kind==='repair') {
    await repairPilot.start();
    if(account?.account_id!==owner||route!==target)return;
    // The existing description input owns cancellation and draft versions.
    const input=$('#pilot-description');
    if(input&&data.text){input.value=data.text;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus({preventScroll:true});}
    else if(data.text) {
      const back=$('[data-action="pilot-describe-mode"]');
      const fresh=$('[data-action="pilot-new"]');
      if(fresh&&!fresh.disabled){fresh.click();const field=$('#pilot-description');if(field){field.value=data.text;field.dispatchEvent(new Event('input',{bubbles:true}));field.focus({preventScroll:true});}}
      else {
        repairEntryText={owner,text:data.text};
        $('.unify-repair-handoff')?.remove();
        $('.m04-shell .flow-main')?.insertAdjacentHTML('afterbegin',repairHandoffHTML(data.text,!!back&&!back.disabled));
      }
    }
  } else if(kind==='booking') {
    await bookingUI.start();
    if(account?.account_id!==owner||route!==target)return;
    const resource=data.booking?.resource_id,date=data.booking?.date;
    if(resource){const control=[...document.querySelectorAll('[data-action="booking-resource"]')].find(c=>c.dataset.id===resource);control?.click();}
    if(date){const control=[...document.querySelectorAll('[data-action="booking-date"]')].find(c=>c.dataset.date===date);control?.click();}
  }
}
async function openUnifiedRecord(kind,id) {
  if(kind==='material')return administrationUI.openDetail(id);
  if(kind==='booking')return openUnifiedModule('booking');
  if(kind==='repair'){
    const owner=account?.account_id;await openUnifiedModule('repair');
    if(owner!==account?.account_id||route!=='repair')return;
    [...document.querySelectorAll('[data-action="pilot-detail"]')].find(c=>c.dataset.id===id)?.click();
  }
}
function openTransactionRecord(kind,id){
  if(route==='home')return unifiedUI.openCard(kind==='assignment'?'assignment':kind,{id,mode:'detail',text:''});
  if(kind==='booking')return bookingUI.openDetail(id);
  if(kind==='repair')return repairPilot.openRecord(id);
  if(kind==='material')return administrationUI.openDetail(id);
  if(kind==='assignment')return learningUI.openAssignment(id);
  if(kind==='assessment')return openUnifiedModule('assessment',{id});
}
function openDomainDialog(kind,content) {
  const pages={learning:['learning','progress'],booking:['booking','progress'],repair:['repair','staff-repair','progress'],material:['materials','staff-admin','progress']};
  if(route==='home' ? unifiedUI?.detailOwner()!==kind : !pages[kind]?.includes(route))return;
  closeMenu();openDialog(content);
}
function openDialog(content) {
  const focusTicket=++dialogCloseVersion;
  window.gsap?.killTweensOf($('#dialog'));
  window.gsap?.set($('#dialog'),{clearProps:'transform,opacity,visibility'});
  const inline=route==='home'&&unifiedUI?.cardActive()?$('#home-card-detail'):null;
  if(inline){
    if(!inline.children.length)dialogOpener=document.activeElement;
    inline.innerHTML=content;
    const heading=inline.querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    inline.scrollIntoView({block:'start',behavior:'instant'});
    return;
  }
  const dialog = $('#dialog');
  // Keep the original page control through loading, detail and confirmation.
  // A control inside the replaced dialog cannot serve as its return target.
  if (!dialog.open) dialogOpener = document.activeElement;
  $('#dialog-body').innerHTML = content;
  if (!dialog.open) dialog.showModal();
  motionEnter(dialog);
  setTimeout(() => {
    if(focusTicket===dialogCloseVersion&&dialog.open)
      ($('[autofocus]',dialog) || $('.icon-button',dialog))?.focus({preventScroll:true});
  }, 0);
}
function dialogHeading(eyebrow, title) {
  return '<div class="dialog-heading"><div><span class="eyebrow">' + escape(eyebrow) + '</span><h2 id="dialog-title">' + escape(title) + '</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭详情">' + icon('close') + '</button></div>';
}
function closeDialog() {
  bookingUI?.cancelGoalRead?.();
  for(const controller of [learningUI,bookingUI,repairPilot,administrationUI])controller?.invalidateDetail?.();
  const inline=route==='home'&&unifiedUI?.cardActive()?$('#home-card-detail'):null;
  if(inline){
    inline.replaceChildren();const body=$('#home-card-body');if(body)body.hidden=false;
    // Opening a record from progress can replace its original button. Restore
    // the same record in the current card instead of leaving focus on BODY.
    const controls=[...(body?.querySelectorAll('[data-action]')||[])].filter(el=>!el.disabled);
    const id=dialogOpener?.dataset?.id,action=dialogOpener?.dataset?.action;
    const replacement=id&&(controls.find(el=>el.dataset.id===id&&el.dataset.action===action)||controls.find(el=>el.dataset.id===id));
    const liveOpener=dialogOpener?.isConnected&&!['BODY','HTML'].includes(dialogOpener.tagName);
    const target=liveOpener?dialogOpener:replacement||$('#home-card .home-card-close')||$('#intent-input');
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest',behavior:'instant'});return;
  }
  const dialog = $('#dialog');
  const ticket=++dialogCloseVersion;
  motionScope.exit(dialog,()=>{if(ticket!==dialogCloseVersion)return;dialog.close();window.gsap?.set(dialog,{clearProps:'transform,opacity,visibility'});},{y:5});
}
function refreshHomeSummary(){if(account&&route==='home')unifiedUI.start();if(account&&route==='progress')transactionsUI.start();}
function patchRepairCard(){
  const host=$('#home-card-body');if(!host||!repairPilot?.homeActive())return;
  const fragment=document.createElement('div');fragment.innerHTML=repairPilot.homeHTML();
  // Reconcile existing fields rather than replacing focused input nodes. The
  // controller has already recorded edits and invalidated late parse results.
  function patch(oldNode,newNode){
    if(oldNode.nodeType!==newNode.nodeType||oldNode.nodeName!==newNode.nodeName||oldNode.id!==newNode.id){oldNode.replaceWith(newNode.cloneNode(true));return;}
    if(oldNode.nodeType===3){if(oldNode.textContent!==newNode.textContent)oldNode.textContent=newNode.textContent;return;}
    if(oldNode.nodeType!==1)return;
    for(const attr of [...oldNode.attributes])if(!newNode.hasAttribute(attr.name))oldNode.removeAttribute(attr.name);
    for(const attr of [...newNode.attributes])if(oldNode.getAttribute(attr.name)!==attr.value)oldNode.setAttribute(attr.name,attr.value);
    if(oldNode.nodeName==='TEXTAREA'){if(oldNode!==document.activeElement)oldNode.value=newNode.value;return;}
    const olds=[...oldNode.childNodes],news=[...newNode.childNodes];
    for(let i=0;i<Math.max(olds.length,news.length);i++){if(!news[i])olds[i].remove();else if(!olds[i])oldNode.append(news[i].cloneNode(true));else patch(olds[i],news[i]);}
    // Apply selection after its options exist; updating it beforehand can leave
    // the browser on a removed option. Focused fields retain the user's value.
    if(['INPUT','SELECT'].includes(oldNode.nodeName)&&oldNode!==document.activeElement)oldNode.value=newNode.value;
  }
  // Semantic notes and resource candidates may precede the business body.
  // Reconcile the repair controller's own root instead of replacing a note and
  // leaving its old sign-in/receipt/form sibling visible.
  const current=host.querySelector(':scope > .m04-home-card');
  if(current)patch(current,fragment.firstElementChild);else host.append(fragment.firstElementChild);
}
$('#dialog').addEventListener('close', () => {
  dialogCloseVersion++;
  const transactionReplacement=dialogOpener?.dataset?.id&&
    [...document.querySelectorAll('.transactions-shell [data-action]')].find(el=>
      !el.disabled&&el.dataset.id===dialogOpener.dataset.id&&el.dataset.action===dialogOpener.dataset.action&&el.dataset.kind===dialogOpener.dataset.kind);
  const replacement = $('#dialog .m04-dialog') && dialogOpener?.dataset?.action === 'pilot-detail'
    ? [...document.querySelectorAll('[data-action="pilot-detail"]')].find(el => el.dataset.id === dialogOpener.dataset.id) : null;
  if (dialogOpener?.isConnected&&!['BODY','HTML'].includes(dialogOpener.tagName)) dialogOpener.focus({preventScroll:true});
  else if(transactionReplacement) transactionReplacement.focus({preventScroll:true});
  else if (replacement) replacement.focus();
  else if ($('#dialog .booking-dialog') && dialogOpener?.dataset?.action) {
    const target = [...document.querySelectorAll('.booking-shell [data-action]')].find(el => el.dataset.action === dialogOpener.dataset.action && el.dataset.id === dialogOpener.dataset.id);
    (target || $('#main')).focus({preventScroll:true});
  }
  else if ($('#dialog .m04-dialog') && dialogOpener?.id && document.getElementById(dialogOpener.id)) document.getElementById(dialogOpener.id).focus();
  else if ($('#dialog .learning-dialog')) {
    const target = [...document.querySelectorAll('.learning-live-shell [data-action]')].find(el => el.dataset.action === dialogOpener?.dataset?.action && el.dataset.id === dialogOpener?.dataset?.id);
    (target || $('.learning-live-shell [data-action="learn-refresh"]'))?.focus({preventScroll:true});
  }
  else $('#main').focus({preventScroll:true});
});
$('#dialog').addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
$('#dialog').addEventListener('click', event => {
  if (event.target !== $('#dialog')) return;
  const rect = $('#dialog').getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeDialog();
});
function taskDetail(id) {
  const t = state.tasks.find(x => x.id === id), c = courseById(t.course);
  openDialog(dialogHeading(c.name + ' / ' + c.code,t.title) + '<div class="dialog-content"><dl class="detail-meta"><div><dt>截止时间</dt><dd>' + t.deadline + '</dd></div><div><dt>任务状态</dt><dd>' + (t.done ? '<span class="badge green">已完成</span>' : '<span class="badge amber">未完成</span>') + '</dd></div></dl><p class="detail-description">' + t.description + '</p><div class="info-note">' + icon('info') + '<p>原型只模拟完成状态，不上传作业，也不会向教务系统提交文件。</p></div></div><div class="dialog-actions">' + button(t.done ? '标记为未完成' : '标记演示任务已完成','toggle-task','primary','data-id="' + id + '"') + '</div>');
}
function courseDetail(id) {
  const c = courseById(id), risk = courseRisk(c,state.tasks);
  openDialog(dialogHeading('课程状态 · 规则提醒',c.name) + '<div class="dialog-content"><dl class="detail-meta"><div><dt>当前成绩</dt><dd>' + c.score + ' 分</dd></div><div><dt>最近测验</dt><dd>' + c.quiz.join(' / ') + ' 分</dd></div></dl><p class="detail-description">' + c.advice + '</p><div class="info-note ' + (risk.risk ? 'warning' : '') + '">' + icon('info') + '<p>' + risk.rule + '</p></div>' + taskRows(state.tasks.filter(t => t.course === id),true) + '</div>');
}
function recordDetail(id) {
  const r = state.records.find(x => x.id === id);
  if (backendPilot && r?.kind === 'repair') { toast('Backend Pilot 只通过服务端查看与处理工单，请前往报修页。',true); return; }
  if (!r) { toast('未找到这条演示记录。',true); return; }
  const staff = route.startsWith('staff');
  const repair = r.kind === 'repair';
  const pre = !repair ? precheck(r) : null;
  const timeline = '<ol class="timeline" aria-label="状态历史">' + r.history.map(h => '<li><span class="timeline-dot">' + icon('check') + '</span><strong>' + escape(h.label) + '</strong><p>' + escape(h.note) + '</p><time>' + escape(h.time) + '</time></li>').join('') + '</ol>';
  const details = '<dl class="detail-meta"><div><dt>申请人</dt><dd>' + student.name + '</dd></div><div><dt>当前状态</dt><dd>' + badge(r.status) + '</dd></div><div><dt>' + (repair ? '寝室地点' : '申请用途') + '</dt><dd>' + escape(repair ? r.location : r.purpose) + '</dd></div><div><dt>' + (repair ? '联系电话' : '材料语言') + '</dt><dd>' + escape(repair ? r.phone : r.language) + '</dd></div></dl>';
  let actionForm = '';
  if (staff && !['done','approved','returned'].includes(r.status)) {
    actionForm = '<form id="staff-form" data-id="' + r.id + '"><div class="field"><label for="staff-note">' + (repair ? '维修备注' : '审批意见 / 退回原因') + '</label><textarea id="staff-note" name="note" class="input" required maxlength="500" placeholder="' + (repair ? '说明本次处理情况，例如：已受理，正在检查设备。' : '填写核验结论；退回时请说明需要补充什么。') + '"></textarea></div><div class="field-message" id="staff-error" role="alert"></div><div class="result-options">' +
      (repair ? '<button class="btn primary" type="submit" name="action" value="' + (r.status === 'pending' ? 'working' : 'done') + '">' + (r.status === 'pending' ? '受理并开始维修' : '标记维修完成') + '</button>' : '<button class="btn primary" type="submit" name="action" value="approved">手动批准</button><button class="btn secondary" type="submit" name="action" value="returned">退回补充</button>') +
      '</div></form>';
  }
  const final = !staff && r.status === 'returned' ? button('补充信息并重新提交','resubmit','primary','data-id="' + r.id + '"') : !staff && r.status === 'approved' ? button(icon('file') + '查看模拟材料结果','material','secondary','data-id="' + r.id + '"') : button('关闭','close-dialog','secondary');
  openDialog(dialogHeading(r.id + ' · 本地模拟记录',r.title) + '<div class="dialog-content">' + details + (repair ? '<p class="detail-description">' + escape(r.description) + '</p>' : (staff ? '<div class="info-note">' + ai('辅助预审') + '<p><strong>' + (pre.ok ? '必填核对通过' : '需要核对') + '</strong><br>' + pre.text + '<br>预设规则模拟；不会自动批准。</p></div>' : '')) + timeline + actionForm + '</div><div class="dialog-actions">' + final + '</div>');
}
function closeMenu() { $('#profile-menu').hidden = true; $('#profile-button').setAttribute('aria-expanded','false'); }
$('#profile-button').addEventListener('click', () => {
  const menu = $('#profile-menu');
  menu.hidden = !menu.hidden;
  $('#profile-button').setAttribute('aria-expanded',String(!menu.hidden));
  if (!menu.hidden) motionEnter(menu);
});
document.addEventListener('click', event => { if (!event.target.closest('.profile-menu,.profile-button')) closeMenu(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#profile-menu').hidden) { closeMenu(); $('#profile-button').focus(); }
  else if(event.key==='Escape'&&route==='home'&&$('#home-card-detail')?.children.length){event.preventDefault();closeDialog();}
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); if (route !== 'home') { navigate('home'); setTimeout(() => $('#intent-input')?.focus(),0); } else $('#intent-input')?.focus(); }
  if (event.key === 'Enter' && !event.shiftKey && event.target.id === 'intent-input' && !event.isComposing) { event.preventDefault(); $('#intent-form').requestSubmit(); }
});
document.addEventListener('input', event => {
  const el = event.target;
  if (el.id === 'intent-input') queryText = el.value;
  if (el.closest('#repair-form') && repairDraft && el.name) repairDraft[el.name] = el.value;
  if (el.closest('#admin-form') && adminDraft && el.name) adminDraft[el.name] = el.value;
  if (el.id === 'record-search') {
    recordSearch = el.value;
    $('#record-list').innerHTML = recordRows(filteredRecords(route.startsWith('staff')));
  }
  if (el.closest('form')) { const err = $('.field-message',el.closest('form')); if (err) err.textContent = ''; el.removeAttribute('aria-invalid'); }
});
function homeDetailFeedback(event) {
  if (route !== 'home' || homeStatic || reduced.matches) return;
  const target = event.target.closest('#intent-input,.suggestion,.intent-signature');
  if (!target || (event.relatedTarget && target.contains(event.relatedTarget))) return;
  if (performance.now() - lastPixelDetail < 4000) return;
  lastPixelDetail = performance.now();
  pixelFeedback($('.intent-signature'));
}
document.addEventListener('focusin', homeDetailFeedback);
document.addEventListener('pointerover', homeDetailFeedback);
document.addEventListener('change', event => {
  const el = event.target;
  if (el.id === 'admin-service') { adminDraft.service = el.value; const heading = $('h2',el.closest('form')); if (heading) heading.textContent = serviceById(el.value).name + '申请'; }
  if (el.id === 'admin-language') adminDraft.language = el.value;
  if (el.id === 'repair-device') repairDraft.device = el.value;
});
document.addEventListener('click', async event => {
  const el = event.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const action = el.dataset.action, id = el.dataset.id;
  if(action==='unify-keep-repair-draft'){$('.unify-repair-handoff')?.remove();repairEntryText=null;return;}
  if(action==='unify-use-repair-text'){
    const held=repairEntryText,back=$('[data-action="pilot-describe-mode"]');
    if(!held||held.owner!==account?.account_id||route!=='repair'||!back||back.disabled||repairPilot.isBusy())return;
    back.click();const field=$('#pilot-description');
    if(field){field.value=held.text;field.dispatchEvent(new Event('input',{bubbles:true}));field.focus({preventScroll:true});repairEntryText=null;}
    return;
  }
  if (action === 'prompt') {
    const text = el.dataset.query;
    if (route !== 'home') { navigate('home'); await wait(0); }
    queryText = text; $('#intent-input').value = text;
    runQuery(text);
  } else if (action === 'role' && !backendPilot) { closeMenu(); navigate(route.startsWith('staff') ? 'home' : 'staff-repair'); toast('已切换演示角色，使用同一套本地模拟数据。'); }
  else if (action === 'task') taskDetail(id);
  else if (action === 'course') courseDetail(id);
  else if (action === 'toggle-task') { const t = state.tasks.find(x => x.id === id); t.done = !t.done; save(); closeDialog(); render(false); toast(t.done ? '演示任务已标记完成。' : '已恢复未完成状态。'); if (route === 'learning' && t.done) pixelFeedback($('.toast:last-child'), 'success'); }
  else if (action === 'record') recordDetail(id);
  else if (action === 'task-filter') { taskFilter = el.dataset.value; render(false); }
  else if (action === 'record-filter') { recordFilter = el.dataset.value; render(false); }
  else if (action === 'staff-filter') { staffStatus = el.dataset.value; render(false); }
  else if (action === 'expand-course') {
    const target = $('#course-detail-' + id);
    const opening = target.hidden;
    el.setAttribute('aria-expanded',String(opening));
    if (opening) { target.hidden = false; motionEnter(target); }
    else if (reduced.matches || !window.gsap) target.hidden = true;
    else gsap.to(target,{autoAlpha:0,y:-3,duration:MOTION.panelExit,onComplete:()=>{target.hidden=true;gsap.set(target,{clearProps:'all'});}});
  } else if (action === 'service') {
    newAdmin(id); intentResult = {type:'admin',service:id};
    const target = route === 'admin' ? $('#admin-result') : $('#intent-result');
    if (target) { target.innerHTML = route === 'admin' ? adminForm() : resultView(); reveal(target); $('#admin-purpose')?.focus({preventScroll:true}); }
  } else if (action === 'choose-device') {
    newRepair({device:el.dataset.value}); intentResult = {type:'repair'};
    const output = route === 'admin' ? $('#admin-result') : $('#intent-result');
    output.innerHTML = resultView(); motionEnter(output); $('#repair-detail')?.focus({preventScroll:true});
  } else if (action === 'close-result') { ++queryVersion; dismiss(el.closest('.result'),()=>{ intentResult = null; if (route === 'admin') adminDraft = null; render(false); $('#intent-input')?.focus({preventScroll:true}); }); }
  else if (action === 'cancel-repair') { dismiss(el.closest('form'),()=>{ repairDraft = null; intentResult = null; render(false); toast('已取消，没有提交工单。'); }); }
  else if (action === 'cancel-admin') { dismiss(el.closest('form'),()=>{ adminDraft = null; intentResult = null; render(false); toast('已取消，没有提交申请。'); }); }
  else if (action === 'close-dialog') closeDialog();
  else if (action === 'refresh') { state = loadState(storage); render(false); toast('已同步当前本地模拟状态。'); }
  else if (action === 'resubmit') {
    const record = state.records.find(r => r.id === id);
    adminDraft = {service:record.service,purpose:record.purpose,language:record.language,resubmitId:id};
    intentResult = {type:'admin'}; closeDialog(); navigate('admin');
  } else if (action === 'material') {
    const record = state.records.find(r => r.id === id);
    openDialog(dialogHeading(id + ' · 演示结果',record.title + '审核已通过') + '<div class="dialog-content"><div class="info-note">' + icon('shield') + '<p><strong>此处不签发有效学校材料。</strong><br>这是经过 Staff 手动审核的本地模拟结果。正式产品可在此接入经过授权的材料生成与下载服务。</p></div><p class="detail-description">申请人：' + student.name + '<br>申请用途：' + escape(record.purpose) + '<br>材料语言：' + escape(record.language) + '</p></div><div class="dialog-actions">' + button('知道了','close-dialog','primary') + '</div>');
  } else if (action === 'failure') { failNext = !failNext; closeMenu(); header(); toast(failNext ? '下一次学生提交会失败，不会创建记录；可随后重试。' : '已关闭失败演示。'); }
  else if (action === 'about') {
    closeMenu(); openDialog(dialogHeading('Phase 1 · 演示说明','少一点界面，多一点意图。') + '<div class="dialog-content"><p class="detail-description">' + copy('app.demo.about') + '</p><div class="info-note">' + ai('模拟') + '<p>有限关键词匹配与预设数据，不使用真实语言模型。数据仅存于本浏览器；不同角色共享状态。演示日期固定为 2026 年 10 月 9 日。</p></div><p class="detail-description">提交前需确认；维修状态由工作人员更新；预审只检查必填信息，行政审批由工作人员手动执行。不接入真实教务系统。</p></div><div class="dialog-actions">' + button('开始体验','close-dialog','primary') + '</div>');
  } else if (action === 'reset') {
    closeMenu(); openDialog(dialogHeading('演示设置','重置模拟数据？') + '<div class="dialog-content"><p class="detail-description">将清除这一版原型中的模拟工单、申请和任务变更，恢复初始演示数据。旧版原型的存储不会被删除。</p></div><div class="dialog-actions">' + button('取消','close-dialog','secondary') + button('重置演示','confirm-reset','primary') + '</div>');
  } else if (action === 'confirm-reset') { state = initialState(); save(); repairDraft = null; adminDraft = null; intentResult = null; queryText = ''; failNext = false; closeDialog(); navigate('home'); if (route === 'home') render(false); toast('已恢复初始演示数据。'); }
});
function fieldError(form, message, name) {
  const el = $('.field-message',form);
  if (el) el.textContent = message; else toast(message,true);
  if (name) { const input = $('[name="' + name + '"]',form); input?.setAttribute('aria-invalid','true'); input?.focus(); }
}
async function submitStudent(form, kind) {
  if (backendPilot) { toast('正式业务仅通过服务端确认表单提交。',true); return; }
  if (submitting) return;
  const values = Object.fromEntries(new FormData(form));
  Object.keys(values).forEach(k => values[k] = values[k].trim());
  if (kind === 'repair') {
    if (!values.location || !/\d+\s*栋.*\d{3,4}/.test(values.location)) { fieldError(form,'请填写寝室楼栋与房间号，例如：南湖 3 栋 512。','location'); return; }
    if (/教室|实验室|办公室|图书馆/.test(values.location)) { fieldError(form,'当前仅支持寝室设施报修，请核对地点。','location'); return; }
    if (values.description.length < 4) { fieldError(form,'请补充至少 4 个字的具体故障现象。','description'); return; }
    if (!/^1\d{10}$/.test(values.phone.replace(/\s/g,''))) { fieldError(form,'请使用 11 位演示手机号，例如 13800138000。','phone'); return; }
    if (state.records.some(r => r.kind === 'repair' && !['done'].includes(r.status) && r.device === values.device && r.location === values.location && r.description === values.description)) { fieldError(form,'同样的故障已有处理中工单，请在“我的事务”查看，避免重复提交。'); return; }
  } else {
    if (values.purpose.length < 2) { fieldError(form,'请补充申请用途，至少 2 个字。','purpose'); return; }
    if (!serviceById(values.service)) { fieldError(form,'请从支持的三类校园材料中选择。','service'); return; }
    if (!adminDraft?.resubmitId && state.records.some(r => r.kind === 'admin' && ['review','returned'].includes(r.status) && r.service === values.service && r.purpose === values.purpose && r.language === values.language)) { fieldError(form,'相同材料和用途已有待处理申请，请在“我的事务”查看。'); return; }
  }
  const resubmitId = kind === 'admin' ? adminDraft?.resubmitId : null;
  submitting = true;
  const submit = $('button[type="submit"]',form), original = submit.innerHTML;
  form.setAttribute('aria-busy','true');
  form.querySelectorAll('input,select,textarea,button').forEach(control => { control.disabled = true; });
  submit.innerHTML = '<span class="spinner"></span>提交中…';
  await wait(650);
  if (failNext) {
    failNext = false; submitting = false; header(); form.removeAttribute('aria-busy');
    form.querySelectorAll('input,select,textarea,button').forEach(control => { control.disabled = false; });
    submit.innerHTML = original;
    fieldError(form,'模拟提交失败，信息已保留，未创建记录。请再次点击确认重试。'); toast('提交未完成，可使用原信息重试。',true); return;
  }
  let record;
  if (resubmitId) {
    record = state.records.find(r => r.id === resubmitId);
    Object.assign(record,values,{title:serviceById(values.service).name});
    updateRecord(record,'review','学生已补充申请信息，重新提交等待审核。');
  } else record = createRecord(state,kind,{...values,title:kind === 'repair' ? values.device + ' · ' + values.description.slice(0,26) : serviceById(values.service).name});
  save(); submitting = false;
  intentResult = {type:'success',id:record.id};
  if (kind === 'repair') repairDraft = null; else adminDraft = null;
  if (route === 'home') { render(false); motionEnter($('.success-card'),true); }
  else if (route === 'repair') { $('.flow-main').innerHTML = successView(record); motionEnter($('.success-card'),true); }
  else if (route === 'admin') { $('#admin-result').innerHTML = successView(record); motionEnter($('.success-card'),true); }
  else render(false);
  pixelFeedback($('.success-mark'), 'success');
  toast(kind === 'repair' ? '已创建模拟维修工单。' : '已提交模拟材料申请，等待人工审核。');
}
document.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'intent-form') runQuery(new FormData(form).get('query'));
  else if (form.id === 'admin-query') runQuery(new FormData(form).get('query'),'admin');
  else if (form.id === 'repair-describe') {
    const text = new FormData(form).get('description');
    const r = recognize(text);
    if (r.type === 'unsupported' || !['repair','clarifyRepair'].includes(r.type)) { fieldError(form,'请描述寝室设备的具体故障。当前不支持其他业务地点。'); return; }
    if (r.type === 'clarifyRepair') { intentResult = r; queryText = text; navigate('home'); return; }
    newRepair(r); render(false); reveal($('#repair-form'));
  } else if (form.id === 'repair-form') submitStudent(form,'repair');
  else if (form.id === 'admin-form') submitStudent(form,'admin');
  else if (form.id === 'staff-form') {
    const record = state.records.find(r => r.id === form.dataset.id);
    if (backendPilot && record?.kind === 'repair') { fieldError(form,'后端试点禁止处理旧 Mock 工单。'); return; }
    const note = new FormData(form).get('note').trim(), action = event.submitter?.value;
    try {
      updateRecord(record,action,note); save(); closeDialog(); render(false); toast('已更新模拟状态：' + states[action] + '。学生端已同步。');
    } catch (error) { fieldError(form,error.message,'note'); }
  }
});
window.addEventListener('hashchange',readRoute);
window.addEventListener('storage', event => { if (event.key === STORAGE_KEY) { state = loadState(storage); if ($('#dialog').open) $('#dialog').close(); render(false); toast('已同步另一窗口的模拟状态。'); } });
window.addEventListener('smartcampus:session-expired',()=>{if(backendPilot&&account)accountChanged(null,true);});
window.addEventListener('smartcampus:languagechange',()=>{
  updateBrowserTitle();
});
initializeI18n();
function updateBrowserTitle(){
  const key={workspace:'app.nav.workspace','resource-admin':'app.nav.resources','assignment-admin':'app.title.assignments','account-admin':'app.nav.accounts',register:'app.title.register',profile:'app.title.profile','academic-admin':'app.title.teaching','assessment-admin':'app.title.quiz_admin',assessment:'app.title.quiz',login:'app.title.login',home:'app.title.home',learning:'app.nav.learning',repair:'app.title.repair',admin:'app.nav.services',materials:'app.title.materials',progress:'app.nav.activities',booking:'app.title.booking','staff-repair':'app.title.repairs','staff-admin':'app.title.review'}[route];
  const name=tr('app.brand.name');
  document.title = key ? name + ' · ' + tr(key) : name;
  const description=document.querySelector('meta[name="description"]');
  if(description)description.content=tr('app.meta.description');
}
readRoute();
if (backendPilot) accountUI.refresh();
