import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createRepairPilot } from '../dist/repair-pilot.js';

const originalFormData = globalThis.FormData;
globalThis.FormData = class { constructor(form) { return Object.entries(form.data)[Symbol.iterator](); } };
after(() => { globalThis.FormData = originalFormData; });
const deferred = () => { let resolve,reject; const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject}; };
function fixture() {
  const handlers={},calls=[],response=deferred(),nodes=new Map();
  let actor={id:'s1',role:'student'},view='#repair', entered='';
  const root={addEventListener:(type,fn)=>{handlers[type]=fn;},getElementById:id=>nodes.get(id),querySelector:()=>null};
  const request=async (path,options={})=>{calls.push({path,...options});if(path==='/api/repair-parses')return response.promise;if(path==='/api/auth/session')return actor;if(path==='/api/repairs')return options.body ? {id:'RP-test',...options.body,status:'pending'} : [];};
  const ui=createRepairPilot({student:{dorm:'南湖 3 栋 512',phone:'13800138000'},root,request,currentView:()=>view,render:()=>{},notify:()=>{},openDialog:()=>{},closeDialog:()=>{}});
  const click=action=>action==='pilot-ai' ? submit('pilot-describe',{description:entered}) : handlers.click({target:{closest:()=>({disabled:false,dataset:{action}})}});
  const input=(value,name='description',form=false)=>{if(!form)entered=value;handlers.input({target:{id:form?'repair-detail':'pilot-description',name,value,closest:()=>form?{}:null}});};
  const success=overrides=>response.resolve({device:'空调',description:'空调不制冷了',location:null,missing_fields:['location'],uncertain_fields:[],status:'needs_review',origin:'online_ai',provider:'deepseek',model:'deepseek-flash',request_version:calls.find(c=>c.path==='/api/repair-parses').body.request_version,...overrides});
  const submit=(id,data)=>handlers.submit({preventDefault(){},target:{id,data,querySelector:()=>({setAttribute(){},focus(){}})}});
  return {ui,calls,click,input,response,success,submit,nodes,setActor:a=>{actor=a;},setView:v=>{view=v;}};
}

test('next step parses with minimal request, hides diagnostics and writes only on explicit form submit',async()=>{
  const f=fixture();await f.ui.start();f.input('寝室空调不制冷了');const pending=f.click('pilot-ai');
  assert.match(f.ui.formHTML(),/正在整理/);assert.match(f.ui.formHTML(),/直接填写报修单/);
  f.success();await pending;
  assert.deepEqual(Object.keys(f.calls.find(c=>c.path==='/api/repair-parses').body).sort(),['request_version','text']);
  assert.doesNotMatch(f.ui.formHTML(),/在线 AI 从原文提取|用户资料补全|deepseek|规则模拟/);assert.match(f.ui.formHTML(),/name="location" value=""/);
  assert.match(f.ui.formHTML(),/请填写寝室地点/);assert.match(f.ui.formHTML(),/空调不制冷了/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
  f.input('用户修改后的故障描述','description',true);
  assert.match(f.ui.formHTML(),/用户修改后的故障描述/);
  await f.submit('pilot-repair-form',{device:'空调',location:'南湖 3 栋 512',description:'用户修改后的故障描述',phone:'13800138000'});
  assert.match(f.ui.formHTML(),/报修已提交/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,1);
});

for(const change of ['description','form','clear','role','route','rule'])test('late online result cannot overwrite '+change,async()=>{
  const f=fixture();await f.ui.start();f.input('寝室空调不制冷了');const pending=f.click('pilot-ai');
  if(change==='description')f.input('寝室灯泡一直闪烁');
  if(change==='clear')f.input('');
  if(change==='form'){await f.click('pilot-form');f.input('手工草稿优先','description',true);}
  if(change==='role'){f.setActor({id:'staff1',role:'staff'});await f.ui.start();}
  if(change==='route')f.setView('#home');
  if(change==='rule')f.ui.setDraft({device:'照明',description:'寝室灯不亮了'});
  f.success();await pending;
  assert.doesNotMatch(f.ui.formHTML(),/在线 AI 从原文提取/);
  if (['description','clear','route'].includes(change)) assert.doesNotMatch(f.ui.formHTML(),/id="pilot-repair-form"/);
  if(change==='description')assert.match(f.ui.formHTML(),/寝室灯泡一直闪烁/);
  if(change==='form')assert.match(f.ui.formHTML(),/手工草稿优先/);
  if(change==='rule'){assert.match(f.ui.formHTML(),/寝室灯不亮了/);assert.doesNotMatch(f.ui.formHTML(),/规则模拟/);}
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
});

test('network failure keeps text, permits manual and never falls back to Mock or rules',async()=>{
  const f=fixture();await f.ui.start();f.input('南湖 3 栋 512 寝室空调漏水');const pending=f.click('pilot-ai');f.response.reject(new Error('网络连接失败'));await pending;
  assert.match(f.ui.formHTML(),/暂时无法整理/);assert.match(f.ui.formHTML(),/南湖 3 栋 512 寝室空调漏水/);
  assert.match(f.ui.formHTML(),/原文已保留/);assert.doesNotMatch(f.ui.formHTML(),/id="pilot-repair-form"/);
  await f.click('pilot-form');assert.match(f.ui.formHTML(),/南湖 3 栋 512 寝室空调漏水/);
  assert.equal(f.calls.filter(c=>c.body).length,1);
});

test('unknown device stays empty instead of other; uncertain fields require editing',async()=>{
  const f=fixture();await f.ui.start();f.input('寝室有东西坏了');const pending=f.click('pilot-ai');
  f.success({device:null,description:null,uncertain_fields:['device'],missing_fields:['location','description']});await pending;
  assert.match(f.ui.formHTML(),/<option value="" selected[^>]*>请选择设备类别/);
  assert.doesNotMatch(f.ui.formHTML(),/<option selected>其他/);assert.match(f.ui.formHTML(),/本次工单只报修一种设备/);
  assert.match(f.ui.formHTML(),/原始描述/);assert.match(f.ui.formHTML(),/寝室有东西坏了/);
});

test('missing or uncertain extraction preserves original description for explicit user review',async()=>{
  for(const uncertain of [false,true]){
    const f=fixture();await f.ui.start();f.input('空调不太好一直震动，空气很差！4栋411');const pending=f.click('pilot-ai');
    f.success({description:null,location:'4栋411',missing_fields:uncertain?[]:['description'],uncertain_fields:uncertain?['description']:[]});await pending;
    assert.match(f.ui.formHTML(),/空调不太好一直震动，空气很差！4栋411/);assert.match(f.ui.formHTML(),/已保留你的原始描述/);
    assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
  }
});
test('literal dorm abbreviation is editable and explicitly asks to verify the full location',async()=>{
  const f=fixture();await f.ui.start();f.input('南4-203空调嗡嗡响个不停');const pending=f.click('pilot-ai');
  f.success({location:'南4栋203',description:'嗡嗡响个不停',missing_fields:[],field_sources:{location:'server_extraction'}});await pending;
  assert.match(f.ui.formHTML(),/name="location" value="南4栋203"/);assert.match(f.ui.formHTML(),/请核对完整寝室地点/);
});
test('server domain rejection is truthfully labelled and no stale version applied',async()=>{
  const f=fixture();await f.ui.start();f.input('教室空调不制冷了');const pending=f.click('pilot-ai');
  f.success({status:'out_of_scope',origin:'server_validation',model:null});await pending;
  assert.doesNotMatch(f.ui.formHTML(),/未调用在线模型|deepseek/);assert.match(f.ui.formHTML(),/教室空调不制冷了/);
  const g=fixture();await g.ui.start();g.input('寝室空调不制冷了');const other=g.click('pilot-ai');g.success({request_version:-1});await other;
  assert.doesNotMatch(g.ui.formHTML(),/id="pilot-repair-form"/);
});

test('blank and overlength text never transmitted; double click makes one request',async()=>{
  const f=fixture();await f.ui.start();await f.click('pilot-ai');f.input('字'.repeat(501));await f.click('pilot-ai');
  assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,0);
  f.input('寝室空调不制冷了');const pending=f.click('pilot-ai');await f.click('pilot-ai');f.success();await pending;
  assert.equal(f.calls.filter(c=>c.path==='/api/repair-parses').length,1);
});

test('deterministic original-text recovery has a truthful source and still needs confirmation',async()=>{
  const f=fixture();await f.ui.start();f.input('3栋512寝室空调不制冷了，灯也不亮了');const pending=f.click('pilot-ai');
  f.success({device:null,location:'3栋512',description:'空调不制冷了，灯也不亮了',missing_fields:[],uncertain_fields:['device'],field_sources:{device:'missing',location:'online_ai',description:'server_extraction'}});await pending;
  assert.doesNotMatch(f.ui.formHTML(),/系统按明确原文提取|字段来源/);
  assert.match(f.ui.formHTML(),/空调不制冷了，灯也不亮了/);
  assert.match(f.ui.formHTML(),/本次工单只报修一种设备/);
  assert.match(f.ui.formHTML(),/<option value="" selected[^>]*>请选择设备类别/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
});

test('explicit location recovered by server is not labelled AI or profile completion',async()=>{
  const f=fixture();await f.ui.start();f.input('3栋512寝室冷气一点都不凉了');const pending=f.click('pilot-ai');
  f.success({location:'3栋512',description:'冷气一点都不凉了',missing_fields:[],status:'ready',field_sources:{device:'online_ai',location:'server_extraction',description:'online_ai'}});await pending;
  assert.match(f.ui.formHTML(),/name="location" value="3栋512"/);assert.doesNotMatch(f.ui.formHTML(),/系统按明确原文提取|字段来源/);
  assert.doesNotMatch(f.ui.formHTML(),/寝室地点由用户资料补全/);
});

test('server rejects invalid input without creating an editable AI draft or work order',async()=>{
  const f=fixture();await f.ui.start();f.input('空调没有故障，不需要报修');const pending=f.click('pilot-ai');
  f.success({device:null,description:null,location:null,status:'invalid_input',origin:'server_validation',provider:null,model:null});await pending;
  assert.match(f.ui.formHTML(),/描述无法用于报修/);assert.doesNotMatch(f.ui.formHTML(),/未调用在线模型|字段来源/);
  assert.doesNotMatch(f.ui.formHTML(),/id="pilot-repair-form"/);
  await f.click('pilot-form');assert.match(f.ui.formHTML(),/id="pilot-repair-form"/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
});
