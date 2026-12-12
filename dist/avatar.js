import {t,copy,copyAttrs,copyBinding,dateCopy,formatDate,translateError,entityCopy,entityName} from './i18n.js';
import {copyId as studentCopyId} from './locales/student.js';
import { escapeHTML as esc } from './components.js';

export const genderLabels = Object.freeze({male:'男',female:'女'});
// A stable entity descriptor preserves the original name and refreshes only
// the translated alt attribute when interface language changes.
export function avatarImage(avatar, name='', size=48) {
  const descriptor=name&&typeof name==='object'?name.entity:null;
  const visibleName=descriptor?entityName(descriptor.id,descriptor.field,descriptor.original,descriptor.metadata||{}):String(name||'');
  const named=Boolean(descriptor?descriptor.original:name);
  const raw=avatar?.url||'', allowed=/^\/(?:assets\/avatars\/[a-z0-9-]+\.png|api\/profile\/avatar\/[a-zA-Z0-9-]+)$/.test(raw);
  // A fixed presentation version reloads original presets after the approved
  // asset replacement; validate the server path before adding any query.
  const src=allowed&&raw.startsWith('/assets/avatars/')?`${raw}?v=original-v1`:raw;
  return allowed ? `<img class="account-avatar ${avatar?.type==='upload'?'account-avatar-upload':''}" src="${esc(src)}" ${copyAttrs("alt",named?"student.avatar.named_alt":"student.avatar.avatar",named?{name}:{})} width="${size}" height="${size}">` : `<span class="account-avatar account-avatar-fallback" style="width:${Number(size)}px;height:${Number(size)}px" aria-hidden="true">${esc((visibleName||t("student.avatar.student")).slice(0,1))}</span>`;
}
export function avatarChoices(items, selected, scope='profile') {
  return `<div class="avatar-choices" role="group" ${copyAttrs("aria-label","student.avatar.choose_avatar")}>${items.map(item=>`<button type="button" class="avatar-choice ${item.id===selected?'selected':''}" data-action="${scope}-avatar" data-id="${esc(item.id)}" aria-pressed="${item.id===selected}">${avatarImage({url:item.url,type:'preset'},'',64)}<span>${entityCopy(item.id,"name",item.name)}</span></button>`).join('')}</div>`;
}
export function validateAvatarFile(file) {
  if(!['image/png','image/jpeg','image/webp'].includes(file?.type))return t("student.avatar.choose_a_png_jpeg_or_webp_image");
  if(file.size>2*1024*1024)return t("student.avatar.the_image_exceeds_2_mib_choose_a_smaller_file");
  if(!file.size)return t("student.avatar.the_image_is_empty_choose_another");
  return '';
}
export function cropRectangle(width,height,zoom=1,horizontal=.5,vertical=.5) {
  const side=Math.min(width,height)/Math.max(1,Number(zoom));
  return {x:(width-side)*Math.max(0,Math.min(1,Number(horizontal)))/width,y:(height-side)*Math.max(0,Math.min(1,Number(vertical)))/height,size:side/Math.min(width,height)};
}

const systemHTML=value=>{const id=studentCopyId(value);return id?copy(id):esc(value);};
const systemAttr=(attribute,value)=>{const id=studentCopyId(value);return id?copyAttrs(attribute,id):`${attribute}="${esc(value)}"`;};

const rawHTML=value=>`<span data-i18n-preserve>${esc(value)}</span>`;

function setSystem(node,value){if(!node)return;node.textContent=String(value??"");node.innerHTML=systemHTML(value);}
