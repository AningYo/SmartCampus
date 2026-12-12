import * as common from './locales/common.js';
import * as work from './locales/work-learning.js';
import * as student from './locales/student.js';
import * as booking from './locales/booking.js';
import * as app from './locales/app.js';
import * as errors from './locales/errors.js';
import {EN} from './i18n-en.js';
import {seedEntities} from './locales/seed-data.js';
import {icon} from './components.js';
const KEY='smartcampus-ui-language-v1';
let language='zh';
try{language=globalThis.localStorage?.getItem(KEY)==='en'?'en':'zh';}catch{}
export const catalogs={zh:{},en:{}};
for(const module of [common,work,student,booking,app,errors]){
  for(const locale of ['zh','en'])for(const [id,text]of Object.entries(module[locale]||{})){
    if(Object.hasOwn(catalogs[locale],id))throw new Error('Duplicate copy ID: '+id);
    catalogs[locale][id]=text;
  }
}
export const getLanguage=()=>language;
export const hasCopy=id=>typeof id==='string'&&Object.hasOwn(catalogs.zh,id)&&Object.hasOwn(catalogs.en,id);
const safe=()=>catalogs[language]['common.error.unavailable'];
const diagnostics=new Set();
function unknown(id,reason='unknown ID'){
  const key=/^[a-z][a-z0-9_.-]*$/.test(String(id))?String(id):'invalid-id';
  if(globalThis.SMARTCAMPUS_I18N_STRICT)throw new Error(`i18n ${reason}: ${key} (module ${key.split('.')[0]})`);
  if(!diagnostics.has(key)){diagnostics.add(key);globalThis.console?.warn?.(`[i18n] ${reason}: ${key}`);}
  return safe();
}
export function t(id,params={}){
  if(!hasCopy(id))return unknown(id);
  const entry=catalogs[language][id];
  const text=typeof entry==='string'?entry:entry[new Intl.PluralRules(language==='en'?'en':'zh').select(Number(params.count))]||entry.other;
  const missing=[...text.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map(m=>m[1]).filter(key=>!Object.hasOwn(params,key));
  if(missing.length)return unknown(id,'missing parameter '+missing.join(','));
  return text.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g,(_,key)=>{
    const value=params[key];if(value&&typeof value==='object'){
      if(value.copy)return t(value.copy,value.params||{});
      if(value.date)return formatDate(value.date,value.kind||'datetime');
      if(Object.hasOwn(value,'number'))return formatNumber(value.number);
      if(value.entity)return entityName(value.entity.id,value.entity.field,value.entity.original,value.entity.metadata||{});
    }return String(value);
  });
}
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const encode=parameters=>escape(JSON.stringify(parameters));
export function copy(id,params={},tag='span'){
  if(id&&typeof id==='object'){params=id.params||{};id=id.id;}
  if(id==='')return '';
  if(!['span','strong','small','p','h1','h2','h3','label'].includes(tag))throw new Error('Unsupported copy tag');
  return `<${tag} data-copy-id="${escape(id)}" data-copy-params="${encode(params)}">${escape(t(id,params))}</${tag}>`;
}
export function copyBinding(id,params={}){return `data-copy-id="${escape(id)}" data-copy-params="${encode(params)}"`;}
export function bindCopy(node,id,params={}){if(!node)return;if(id&&typeof id==='object'){params=id.params||{};id=id.id;}if(!id){node.removeAttribute?.('data-copy-id');node.removeAttribute?.('data-copy-params');node.textContent='';return;}node.setAttribute?.('data-copy-id',id);node.setAttribute?.('data-copy-params',JSON.stringify(params));node.textContent=t(id,params);}
export function copyAttrs(attribute,id,params={}){
  if(!['aria-label','title','placeholder','alt'].includes(attribute))throw new Error('Unsupported copy attribute');
  return `${attribute}="${escape(t(id,params))}" data-copy-${attribute}-id="${escape(id)}" data-copy-${attribute}-params="${encode(params)}"`;
}
const locale=()=>language==='en'?'en-GB':'zh-CN';
const options={date:{year:'numeric',month:'short',day:'numeric'},longdate:{month:'long',day:'numeric',weekday:'long'},time:{hour:'2-digit',minute:'2-digit',hourCycle:'h23'},datetime:{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'},shortdate:{month:'numeric',day:'numeric',weekday:'short'},shortdatetime:{month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}};
export function formatDate(value,kind='date'){
  const date=new Date(value);if(!Number.isFinite(date.getTime()))return '';
  const formatted=new Intl.DateTimeFormat(locale(),{...options[kind]||options.date,timeZone:'Asia/Shanghai'}).format(date);
  return language==='zh'?formatted.replace('周日','周天'):formatted;
}
export const formatTime=value=>formatDate(value,'time');
export const formatDateTime=value=>formatDate(value,'datetime');
export const formatNumber=value=>new Intl.NumberFormat(locale()).format(Number(value));
export function dateCopy(value,kind='datetime'){return `<time data-copy-date="${escape(value)}" data-copy-date-kind="${escape(kind)}">${escape(formatDate(value,kind))}</time>`;}
const errorIds={AUTH_REQUIRED:'common.error.session',AUTH_EXPIRED:'common.error.session',PERMISSION_DENIED:'common.error.permission',FORBIDDEN:'common.error.permission',VALIDATION_FAILED:'common.error.validation',VERSION_CONFLICT:'common.error.conflict',TIME_CONFLICT:'common.error.conflict',
  'auth.session_expired':'common.error.session','auth.invalid_credentials':'common.error.session','auth.capability_denied':'common.error.permission','auth.account_disabled':'common.error.permission',
  'auth.https_required':'common.error.unavailable','auth.origin_rejected':'common.error.permission','auth.csrf_invalid':'common.error.session',
  'accounts.last_admin':'work.accounts.last_admin','accounts.version_conflict':'common.error.conflict','accounts.username_taken':'common.error.validation',
  'request.key_conflict':'common.error.conflict','request.storage_unavailable':'common.error.unavailable','request.unknown':'common.error.unavailable','request.too_large':'common.error.validation','request.json_required':'common.error.validation','request.invalid':'common.error.validation','request.rate_limited':'common.error.unavailable','request.unavailable':'common.error.unavailable',
  'booking.started':'common.error.conflict','booking.occupied':'common.error.conflict','booking.window':'common.error.validation','booking.fixed_slot':'common.error.validation',
  'http.forbidden':'common.error.permission','http.not_found':'common.error.unavailable','http.conflict':'common.error.conflict',room_unverified:'common.error.unavailable',resource_unverified:'common.error.unavailable',resource_paused:'common.error.unavailable',version_conflict:'common.error.conflict'};
export function translateError(error,fallback='common.error.unavailable'){
  const code=error?.code||error?.detail?.code;
  const id=hasCopy('error.'+code)?'error.'+code:hasCopy(code)?code:errorIds[code]||fallback;
  return t(hasCopy(id)?id:'common.error.unavailable',error?.params||error?.detail?.params||{});
}
export function codeCopies(messages,fallback='app.plan.review'){
  return (messages||[]).map(message=>copy(hasCopy(message?.code)?message.code:fallback,message?.params||{})).join(' ');
}
export function compatText(text){
  const original=String(text??'');
  return language==='en'?(EN[original]||safe()):original;
}
// Kept only for old, explicitly marked prototype surfaces during migration.
export const systemTranslation=compatText;
export function demoEnglishName(){return null;}
export function entityName(id,field,original,metadata={}){
  const seed=seedEntities[id]?.[field];
  const en=seed&&seed.zh===original?seed.en:typeof metadata.en==='string'&&metadata.en.trim()&&id?metadata.en:null;
  return language==='en'&&en?en:String(original??'');
}
export function entityCopy(id,field,original,metadata={}){
  const seed=seedEntities[id]?.[field];
  const en=seed&&seed.zh===original?seed.en:typeof metadata.en==='string'&&metadata.en.trim()&&id?metadata.en:null;
  if(!en)return `<span data-i18n-preserve>${escape(original)}</span>`;
  return `<span data-entity-id="${escape(id)}" data-entity-field="${escape(field)}" data-entity-original="${escape(original)}" data-entity-en="${escape(en)}">${escape(language==='en'?en:original)}</span>`;
}
export function entityAttrs(id,field,original,metadata={}){
  const seed=seedEntities[id]?.[field];
  const en=seed&&seed.zh===original?seed.en:typeof metadata.en==='string'&&metadata.en.trim()&&id?metadata.en:null;
  return en?`data-entity-id="${escape(id)}" data-entity-field="${escape(field)}" data-entity-original="${escape(original)}" data-entity-en="${escape(en)}"`:'data-i18n-preserve';
}
function paramsFor(element,attribute){try{return JSON.parse(element.getAttribute(attribute)||'{}');}catch{return {};}}
export function translateSurface(root=globalThis.document?.body){
  if(!root||!globalThis.document)return;
  for(const button of root.querySelectorAll('button[data-ui-language]')){
    const id=language==='zh'?'common.language.switch_en':'common.language.switch_zh';
    if(button.getAttribute('data-language')!==language){button.setAttribute('data-language',language);button.innerHTML=icon(language==='zh'?'language-zh':'language-en');}
    for(const attr of ['aria-label','title']){button.setAttribute('data-copy-'+attr+'-id',id);button.setAttribute(attr,t(id));}
  }
  for(const option of root.querySelectorAll('option:not([value])'))option.setAttribute('value',option.value);
  for(const element of root.querySelectorAll('[data-copy-id]')){
    if(element.matches?.('input,textarea,[contenteditable]'))continue;
    const text=t(element.getAttribute('data-copy-id'),paramsFor(element,'data-copy-params'));
    if(element.textContent!==text)element.textContent=text;
  }
  for(const attr of ['aria-label','title','placeholder','alt'])for(const element of root.querySelectorAll('[data-copy-'+attr+'-id]')){
    const value=t(element.getAttribute('data-copy-'+attr+'-id'),paramsFor(element,'data-copy-'+attr+'-params'));
    if(element.getAttribute(attr)!==value)element.setAttribute(attr,value);
  }
  for(const element of root.querySelectorAll('[data-copy-date]')){
    const value=formatDate(element.getAttribute('data-copy-date'),element.getAttribute('data-copy-date-kind'));
    if(element.textContent!==value)element.textContent=value;
  }
  for(const element of root.querySelectorAll('[data-entity-id]')){
    const text=language==='en'?element.getAttribute('data-entity-en'):element.getAttribute('data-entity-original');
    if(element.textContent!==text)element.textContent=text;
  }
  for(const element of root.querySelectorAll('[data-copy-legacy]')){
    if(element.matches?.('pre,input,textarea,[contenteditable]')||element.closest('[data-i18n-preserve]'))continue;
    const original=element.getAttribute('data-copy-legacy');element.textContent=compatText(original);
  }
  document.documentElement.lang=language==='en'?'en':'zh-CN';
}
export function setLanguage(value){
  if(!['zh','en'].includes(value))return;
  language=value;try{globalThis.localStorage?.setItem(KEY,value);}catch{}
  translateSurface();
  globalThis.dispatchEvent?.(new CustomEvent('smartcampus:languagechange',{detail:{language}}));
}
let observer,initialized=false;
const validationMessages=new WeakMap();
export function nativeValidationId(validity){
  if(validity?.valueMissing)return 'common.validation.required';
  if(validity?.typeMismatch||validity?.patternMismatch)return 'common.validation.format';
  if(validity?.rangeUnderflow||validity?.rangeOverflow||validity?.stepMismatch)return 'common.validation.range';
  if(validity?.tooLong||validity?.tooShort)return 'common.validation.length';
  if(validity?.badInput)return 'common.validation.format';
  return null;
}
export function initializeI18n(){
  if(!globalThis.document)return;
  translateSurface();observer?.disconnect();
  observer=new MutationObserver(()=>{observer.disconnect();translateSurface();observer.observe(document.body,{subtree:true,childList:true});});
  observer.observe(document.body,{subtree:true,childList:true});
  if(!initialized){
    document.addEventListener('click',event=>{const button=event.target.closest?.('button[data-ui-language]');if(button&&!button.disabled)setLanguage(language==='zh'?'en':'zh');});
    document.addEventListener('invalid',event=>{
      const control=event.target;if(!control?.setCustomValidity)return;
      const ours=validationMessages.get(control);
      if(control.validity?.customError&&!ours)return;
      if(ours&&control.validationMessage!==ours.text){validationMessages.delete(control);return;}
      const id=ours?.id||nativeValidationId(control.validity);if(!id)return;
      const text=t(id);control.setCustomValidity(text);validationMessages.set(control,{id,text});
    },true);
    const clearValidation=event=>{const control=event.target,ours=validationMessages.get(control);if(ours){if(control.validationMessage===ours.text)control.setCustomValidity('');validationMessages.delete(control);}};
    document.addEventListener('input',clearValidation,true);document.addEventListener('change',clearValidation,true);
    globalThis.addEventListener?.('smartcampus:languagechange',()=>{for(const control of document.querySelectorAll?.('input,textarea,select')||[]){const ours=validationMessages.get(control);if(!ours)continue;if(control.validationMessage!==ours.text){validationMessages.delete(control);continue;}const text=t(ours.id);control.setCustomValidity(text);validationMessages.set(control,{id:ours.id,text});}});
  }
  initialized=true;
}
export function languageControl(){const id=language==='zh'?'common.language.switch_en':'common.language.switch_zh';return `<button type="button" class="ui-language-button" data-ui-language data-language="${language}" ${copyAttrs('aria-label',id)} ${copyAttrs('title',id)}>${icon(language==='zh'?'language-zh':'language-en')}</button>`;}
