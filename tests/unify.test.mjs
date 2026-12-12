import test from 'node:test';
import assert from 'node:assert/strict';
import {getLanguage,setLanguage} from '../dist/i18n.js';
import {createUnifiedUI,beijingTime,repairHandoffHTML} from '../dist/unify.js';
const account={account_id:'a',id:'a',name:'真实同学',role:'student'};
test('existing repair draft handoff preserves escaped raw text and blocks replacement of unknown writes',()=>{
  assert.match(repairHandoffHTML('新描述<script>',true),/新描述&lt;script&gt;/);
  assert.match(repairHandoffHTML('新描述',true),/unify-use-repair-text/);
  assert.doesNotMatch(repairHandoffHTML('新描述',false),/unify-use-repair-text/);
  assert.match(repairHandoffHTML('新描述',false),/先核实当前提交结果/);
});
const summary={now:'2026-10-11T16:10:00Z',today:'2026-10-12',today_sessions:[],next_session:null,courses:[],assignments:[{id:'x',title:'模型练习',course_name:'数据库',due_at:'2026-10-13T01:00:00Z',status:'pending',urgent:true}],records:[{id:'p',kind:'material',title:'在读证明',status:'review',updated_at:'2026-10-11T16:00:00Z'}]};
function setup(handler){
  const events={},calls=[],opened=[],nodes=new Map();let ui;
  const root={addEventListener:(k,f)=>events[k]=f,getElementById:k=>nodes.get(k),querySelector:()=>null};
  ui=createUnifiedUI({root,notify:()=>{},onUnauthorized:()=>ui.setIdentity(null),openModule:(...args)=>opened.push(args),openRecord:(...args)=>opened.push(args),request:async(path,options={})=>{calls.push({path,...options});const r=await handler?.(path,options);return r??(path.endsWith('/summary')?summary:{intents:['material'],status:'ready',request_version:options.body.request_version});}});
  const click=async(action,data={})=>events.click({target:{closest:()=>({dataset:{action,...data}})}});
  ui.setIdentity(account);return {ui,events,calls,opened,nodes,click};
}
test('home/progress read current account data, never fake grades, Mock or keys',async()=>{
  const f=setup();assert.doesNotMatch(f.ui.homeHTML(),/暂无办理/);await f.ui.start();
  assert.match(f.ui.homeHTML(),/真实同学/);assert.match(f.ui.homeHTML(),/模型练习/);assert.match(f.ui.progressHTML(),/在读证明/);
  assert.doesNotMatch(f.ui.homeHTML(),/当前成绩|58|Mock|林同学|10 月 9/);assert.equal(f.calls.filter(c=>c.body).length,0);
  assert.match(beijingTime(summary.now),/12/);
});

test('English activity names use immutable booking display metadata and fixed material types, preserving user titles',async()=>{
  const previous=getLanguage();
  try{
    setLanguage('en');
    const records=[{id:'b',kind:'booking',title:'旧场地名称',resource_id:'venue-1',resource_name_en:'Historic court',resource_code:'NH-01',status:'confirmed',updated_at:summary.now},
      {id:'m',kind:'material',title:'在读证明',status:'review',updated_at:summary.now},
      {id:'u',kind:'repair',title:'用户故障原文在读证明',status:'pending',updated_at:summary.now}];
    const f=setup(path=>path.endsWith('/summary')?{...summary,records}:undefined);
    await f.ui.start();
    const html=f.ui.progressHTML();
    assert.match(html,/Historic court/);assert.match(html,/NH-01/);assert.doesNotMatch(html,/Beijing time/);
    assert.match(html,/Enrolment certificate/);assert.match(html,/用户故障原文在读证明/);
    assert.doesNotMatch(html,/>旧场地名称<|>在读证明</);
  }finally{setLanguage(previous);}
});
test('failed refresh retains records and recovery clears warning',async()=>{
  let fail=false;const f=setup(()=>{if(fail)throw Error('private service details');});await f.ui.start();fail=true;await f.ui.start();
  assert.match(f.ui.progressHTML(),/在读证明/);assert.match(f.ui.progressHTML(),/不是最新/);assert.doesNotMatch(f.ui.progressHTML(),/private/);
  fail=false;await f.ui.start();assert.doesNotMatch(f.ui.progressHTML(),/不是最新/);
});
test('account switch and out-of-order reads cannot restore old records',async()=>{
  let release;const f=setup(path=>path.endsWith('/summary')?new Promise(r=>release=r):undefined);const reading=f.ui.start();f.ui.setIdentity({...account,account_id:'b',name:'另一同学'});release(summary);await reading;
  assert.doesNotMatch(f.ui.progressHTML(),/在读证明/);assert.match(f.ui.homeHTML(),/另一同学/);
});
test('parsing only returns choices; explicit module navigation carries text, no business write',async()=>{
  const f=setup();await f.ui.runQuery('申请在读证明');assert.equal(f.opened.length,0);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/unify/matches');await f.click('unify-open',{kind:'material'});
  assert.equal(f.opened[0][0],'material');assert.equal(f.opened[0][1].text,'申请在读证明');
});
test('editing cancels late result, double submit guarded, new query after settlement works',async()=>{
  let release;const f=setup((path,options)=>path.endsWith('/matches')?new Promise(r=>release=()=>r({intents:['material'],status:'ready',request_version:options.body.request_version})):undefined);
  const pending=f.ui.runQuery('原需求');await f.ui.runQuery('双击');assert.equal(f.calls.length,1);
  f.events.input({target:{id:'intent-input',value:'改后的需求'}});release();await pending;
  assert.doesNotMatch(f.ui.homeHTML(),/将原文带入材料匹配/);assert.match(f.ui.homeHTML(),/改后的需求/);assert.equal(f.ui.isBusy(),false);
});
test('multi intent needs user choice and AI failure exposes real direct modules',async()=>{
  const f=setup((path,options)=>path.endsWith('/matches')?{intents:['learning','booking'],status:'needs_review',request_version:options.body.request_version}:undefined);
  await f.ui.runQuery('查询作业并预约');assert.match(f.ui.homeHTML(),/先办理哪一项/);assert.equal(f.opened.length,0);
  const bad=setup(()=>{throw Error('secret');});await bad.ui.runQuery('需求');assert.match(bad.ui.homeHTML(),/原文已保留/);assert.doesNotMatch(bad.ui.homeHTML(),/secret|Mock/);
});
