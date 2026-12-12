import {copy} from './i18n.js';
// Shared date signatures follow the campus calendar, independent of host TZ.
export const weekdayColors=Object.freeze(['#6C8F7B','#748BA4','#9981A0','#A18E67','#AD8581','#759AA0','#B69A76']);
const names=['周一','周二','周三','周四','周五','周六','周天'];
const digits=['010110010010111','111001111100111','111001111001111','101101111001001','111100111001111','111100111101111','111001010010010'];
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
export function weekdayMeta(value){
  if(typeof value!=='string'||!value.trim())return null;
  const parsed=new Date(value);if(!Number.isFinite(parsed.getTime()))return null;
  if(/^\d{4}-\d{2}-\d{2}$/.test(value)&&value!==parsed.toISOString().slice(0,10))return null;
  const parts=Object.fromEntries(formatter.formatToParts(parsed).map(p=>[p.type,p.value]));
  const date=`${parts.year}-${parts.month}-${parts.day}`,index=(new Date(`${date}T00:00:00Z`).getUTCDay()+6)%7;
  return {date,dateLabel:`${Number(parts.month)}/${Number(parts.day)}`,name:names[index],index,color:weekdayColors[index]};
}
export function weekdayIcon(index,className='weekday-icon'){
  if(!Number.isInteger(index)||index<0||index>6)return '';
  return `<svg class="weekday-icon ${className==='weekday-icon'?'':className}" viewBox="0 0 16 16" aria-hidden="true" focusable="false" shape-rendering="crispEdges"><path fill-rule="evenodd" d="M2 3h12v11H2ZM4 7h8v5H4ZM4 1h2v4H4Zm6 0h2v4h-2Z"/>${[...digits[index]].map((bit,i)=>bit==='1'?`<rect x="${6+i%3}" y="${7+Math.floor(i/3)}" width="1" height="1"/>`:'').join('')}</svg>`;
}
export function weekdaySignature(value){
  const day=weekdayMeta(value);if(!day)return `<span class="weekday-signature">${copy('common.date.verify')}</span>`;
  return `<span class="weekday-signature" style="--weekday-color:${day.color}">${weekdayIcon(day.index)}<span class="weekday-copy"><span class="weekday-date">${day.dateLabel}</span><span class="weekday-name">${copy('common.weekday.'+day.index)}</span></span></span>`;
}
