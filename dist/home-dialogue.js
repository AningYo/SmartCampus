// Bounded draft metadata, never a transcript or an authority to write.
const sources = new Set(['text','profile','manual','missing','server_lookup','recommendation']);
const fields = new Set(['resource_id','resource_kind','date','start_at','requested_start_at','day_part','device','description','location','phone','service','purpose','language','course_id','assignment_id','answer','floor','capacity']);
export function boundedHomeContext(context, history = []) {
  if (!context) return null;
  return {...context,
    field_sources:Object.fromEntries(Object.entries(context.field_sources || {}).filter(([field,source])=>fields.has(field)&&sources.has(source))),
    history:history.slice(-4).map(item=>({intent:item.intent,action:item.action,changed_fields:item.changed_fields.filter(field=>fields.has(field)).slice(0,15)}))};
}
export function rememberHomeChange(history,plan) {
  if (!plan?.intent || !plan?.action) return;
  history.push({intent:plan.intent,action:plan.action,changed_fields:Object.keys(plan.fields || {}).filter(field=>fields.has(field)).slice(0,15)});
  if (history.length > 4) history.splice(0,history.length-4);
}

const historyLimit=6, messageLimit=320;
const boundedText=value=>typeof value==='string'?[...value.trim()].slice(0,messageLimit).join(''):'';
export function officialCampusURL(value) {
  if(typeof value!=='string'||value.length>1024)return '';
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
      (url.hostname==='ccnu.edu.cn'||url.hostname.endsWith('.ccnu.edu.cn'))?url.href:'';
  }catch{return '';}
}

// Keep display-only affordances out of the request history. No browser storage.
export function homeReply(reply) {
  if(!reply||typeof reply!=='object')return null;
  const text=boundedText(reply.text),code=typeof reply.code==='string'?reply.code:'';
  if(!text&&!code)return null;
  const sources=(Array.isArray(reply.sources)?reply.sources:[]).slice(0,3).flatMap(source=>{
    const url=officialCampusURL(source?.url),title=boundedText(source?.title);
    return url&&title?[{url,title}]:[];
  });
  const suggestions=(Array.isArray(reply.suggestions)?reply.suggestions:[]).slice(0,3).flatMap(suggestion=>{
    const label=boundedText(suggestion?.label),text=boundedText(suggestion?.text);
    return label&&text?[{label,text}]:[];
  });
  return {text,code,params:reply.params||{},sources,suggestions};
}
export function recordHomeDialogue(turns,user,reply,summary='') {
  const text=boundedText(user);
  if(!text)return;
  turns.push({role:'user',text});
  const safe=homeReply(reply);
  if(safe)turns.push({role:'assistant',text:safe.text||boundedText(summary),reply:safe});
  if(turns.length>historyLimit)turns.splice(0,turns.length-historyLimit);
  if(turns[0]?.role==='assistant')turns.shift();
}
export const homeDialogueRequest=turns=>turns.slice(-historyLimit)
  .filter(turn=>(turn.role==='user'||turn.role==='assistant')&&turn.text)
  .map(({role,text})=>({role,text:boundedText(text)}));
