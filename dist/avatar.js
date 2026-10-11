import { escapeHTML as esc } from './components.js';

export const genderLabels = Object.freeze({male:'男',female:'女',undisclosed:'不愿透露'});
export function avatarImage(avatar, name='', size=48) {
  const raw=avatar?.url||'', allowed=/^\/(?:assets\/avatars\/[a-z0-9-]+\.png|api\/profile\/avatar\/[a-zA-Z0-9-]+)$/.test(raw);
  // A fixed presentation version reloads original presets after the approved
  // asset replacement; validate the server path before adding any query.
  const src=allowed&&raw.startsWith('/assets/avatars/')?`${raw}?v=original-v1`:raw;
  return allowed ? `<img class="account-avatar ${avatar?.type==='upload'?'account-avatar-upload':''}" src="${esc(src)}" alt="${esc(name?`${name}的头像`:'头像')}" width="${size}" height="${size}">` : `<span class="account-avatar account-avatar-fallback" style="width:${Number(size)}px;height:${Number(size)}px" aria-hidden="true">${esc(String(name||'同学').slice(0,1))}</span>`;
}
export function avatarChoices(items, selected, scope='profile') {
  return `<div class="avatar-choices" role="group" aria-label="选择头像">${items.map(item=>`<button type="button" class="avatar-choice ${item.id===selected?'selected':''}" data-action="${scope}-avatar" data-id="${esc(item.id)}" aria-pressed="${item.id===selected}">${avatarImage({url:item.url,type:'preset'},'',64)}<span>${esc(item.name)}</span></button>`).join('')}</div>`;
}
export function validateAvatarFile(file) {
  if(!['image/png','image/jpeg','image/webp'].includes(file?.type))return '请选择 PNG、JPEG 或 WebP 图片。';
  if(file.size>2*1024*1024)return '图片不能超过 2 MiB，请选择较小的图片。';
  if(!file.size)return '图片为空，请重新选择。';
  return '';
}
export function cropRectangle(width,height,zoom=1,horizontal=.5,vertical=.5) {
  const side=Math.min(width,height)/Math.max(1,Number(zoom));
  return {x:(width-side)*Math.max(0,Math.min(1,Number(horizontal)))/width,y:(height-side)*Math.max(0,Math.min(1,Number(vertical)))/height,size:side/Math.min(width,height)};
}
