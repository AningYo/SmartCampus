import { escapeHTML as esc, icon, ai, button } from './components.js';

export const campusDirectory=Object.freeze([
  {title:'场地与空间',description:'羽毛球场与讨论室，查看时段并安排一段时间。',route:'booking',icon:'users',action:'预约场地'},
  {title:'材料与证明',description:'在读证明、成绩单与学生身份证明，核对用途后申请。',route:'materials',icon:'file',action:'办理材料'},
  {title:'寝室报修',description:'描述寝室设备故障，核对信息后提交并查看进度。',route:'repair',icon:'tool',action:'发起报修'}
]);
export const serviceBreadcrumb=title=>`<nav class="campus-breadcrumb" aria-label="面包屑"><a href="#admin">校园服务</a>${icon('chevron')}<span aria-current="page">${esc(title)}</span><a class="text-link campus-return" href="#admin">${icon('back')}返回校园服务</a></nav>`;
export function materialsPageHTML({heading,services,form=''}) {
  // Keep exactly the existing material form/actions and result host, on its
  // own sibling route. The directory does not own any business controls.
  return serviceBreadcrumb('材料与证明')+campusServicesHTML({heading,services,form,live:true,directory:false});
}

// Presentation only: preserve material actions, the result target and forms.
export function campusServicesHTML({heading,services,form='',bookingEnabled=false,live=false,directory=live}) {
  if(directory)return `<div class="campus-services-shell campus-directory">${heading}<div class="campus-directory-grid">${campusDirectory.map(s=>`<section class="surface campus-directory-card"><span class="service-icon">${icon(s.icon)}</span><h2>${esc(s.title)}</h2><p>${esc(s.description)}</p><a class="btn secondary" href="#${s.route}">${s.action} ${icon('arrow')}</a></section>`).join('')}</div></div>`;
  const spaces=bookingEnabled?`<section class="campus-section" aria-labelledby="campus-spaces-title"><div class="campus-section-heading"><span class="service-icon">${icon('users')}</span><div><h2 id="campus-spaces-title">场地与空间</h2><p>为运动和讨论，安排一段时间。</p></div></div><article class="surface campus-service-row"><div><h3>场地预约</h3><p>羽毛球场 · 讨论室</p></div><a class="btn secondary" href="#booking">预约场地 ${icon('arrow')}</a></article></section>`:'';
  return `<div class="campus-services-shell">${heading}<div class="campus-sections">${spaces}<section class="campus-section" aria-labelledby="campus-materials-title"><div class="campus-section-heading"><span class="service-icon">${icon('file')}</span><div><h2 id="campus-materials-title">材料与证明</h2><p>选择所需材料，或描述用途查找。</p></div></div><form class="surface admin-command campus-material-query" id="admin-query"><div class="campus-query-heading">${ai('材料匹配')}<span>仅匹配下方三类材料</span></div><div class="campus-query-controls"><input class="input" name="query" aria-label="描述材料或办事用途" placeholder="例如：实习需要一份在读证明" required maxlength="500"><button class="btn secondary" type="submit">匹配材料 ${icon('arrow')}</button></div></form><div class="result" id="admin-result" aria-live="polite">${form}</div><div class="campus-material-services surface">${services.map(s=>`<article class="campus-service-row"><div><h3>${esc(s.name)}</h3><p>${esc(s.description)}</p></div>${button('申请',live?'adm-choose':'service','secondary',`data-id="${esc(s.id)}"`)}</article>`).join('')}</div><p class="campus-material-note">${icon('info')}<span>${live?'申请保存于本机，由工作人员人工审核，不签发真实学校证明。':'材料申请沿用本地演示流程，最终由工作人员审核，不签发真实学校证明。'}</span></p></section></div></div>`;
}
