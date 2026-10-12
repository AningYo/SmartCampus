import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnifiedUI,isAssignmentRequest} from '../dist/unify.js';
const account={account_id:'student-a',role:'student',name:'甲同学'};
const data={now:'2026-10-11T01:00:00Z',records:[],assignments:[],today_sessions:[]};
function fixture({kind='repair',match,open}={}){
  const listeners={},calls=[],opened=[],notices=[],output={innerHTML:'',contains:()=>false};
  const nodes=new Map([['intent-result',output]]);
  let held=false,left=0;
  const c={homeHTML:()=>'<form>shared original form</form>',openHome:async value=>{opened.push(value);await open?.(value);},leaveHome:()=>left++,hasPending:()=>held,isBusy:()=>false};
  const root={getElementById:id=>nodes.get(id),querySelector:()=>null,addEventListener:(name,fn)=>listeners[name]=fn};
  const ui=createUnifiedUI({root,controllers:{learning:c,booking:c,repair:c,material:c},notify:t=>notices.push(t),openModule:()=>{throw Error('must stay on home');},request:async(path,options)=>{calls.push({path,options});return path.endsWith('summary')?data:match?match(options):{intents:[kind],booking:{resource_id:'discussion-1',date:'2026-10-12'},request_version:options.body.request_version};}});
  ui.setIdentity(account);return {ui,calls,opened,notices,output,listeners,nodes,hold:v=>held=v,left:()=>left};
}
test('six card presentations auto-open authenticated shared controllers, without business writes or forced navigation',async()=>{
  for(const kind of ['learning','booking','repair','material','progress']){
    const f=fixture({kind});await f.ui.runQuery(kind==='learning'?'今天课表':'原始需求');
    assert.match(f.output.innerHTML,/id="home-card"/);
    assert.equal(f.calls.filter(c=>c.path==='/api/unify/matches').length,1);
    assert.ok(f.calls.every(c=>['/api/unify/matches','/api/unify/summary'].includes(c.path)));
    assert.equal(f.ui.detailOwner(),kind);
    if(kind!=='progress'){assert.equal(f.opened.length,1);assert.equal(f.opened[0].text,kind==='learning'?'今天课表':'原始需求');}
    if(kind==='booking')assert.equal(f.opened[0].booking.resource_id,'discussion-1');
  }
  const f=fixture({kind:'learning'});await f.ui.runQuery('我要提交关系模型练习作业');assert.equal(f.opened[0].mode,'assignment');assert.equal(f.ui.detailOwner(),'learning');
  assert.equal(isAssignmentRequest('还有什么作业没提交？'),false);
  assert.equal(isAssignmentRequest('我要交作业'),true);
});
test('a stable card appears synchronously before recognition; editing invalidates late recognition without mounting a controller',async()=>{
  let release;const f=fixture({match:options=>new Promise(resolve=>release=()=>resolve({intents:['repair'],request_version:options.body.request_version}))});
  const reading=f.ui.runQuery('原文');assert.match(f.output.innerHTML,/id="home-card".*正在识别需求/s);
  f.listeners.input({target:{id:'intent-input',value:'修改原文'}});release();await reading;
  assert.equal(f.opened.length,0);assert.equal(f.ui.isBusy(),false);
});
test('summary refresh and entry text editing preserve an active form; they never parse it again',async()=>{
  const f=fixture();await f.ui.runQuery('寝室空调坏了');const html=f.output.innerHTML;
  f.listeners.input({target:{id:'intent-input',value:'另一需求'}});await f.ui.start();
  assert.equal(f.output.innerHTML,html);assert.equal(f.opened.length,1);assert.equal(f.calls.filter(c=>c.path.endsWith('/matches')).length,1);
});

test('an edited entry starts a new generation; settlement of old card activation cannot unlock the newer query',async()=>{
  let firstRelease,secondRelease,firstEntered;
  const entered=new Promise(resolve=>firstEntered=resolve);
  let activations=0;
  const f=fixture({open:()=>new Promise(resolve=>{
    if(++activations===1){firstRelease=resolve;firstEntered();}else secondRelease=resolve;
  })});
  const first=f.ui.runQuery('原描述');await entered;
  f.listeners.input({target:{id:'intent-input',value:'新描述'}});
  const second=f.ui.runQuery('新描述');
  while(!secondRelease)await Promise.resolve();
  firstRelease();await first;assert.equal(f.ui.isBusy(),true);
  secondRelease();await second;assert.equal(f.ui.isBusy(),false);
  assert.equal(f.opened.at(-1).text,'新描述');
});
test('unknown write snapshots block replacement/new queries and remain on the original card',async()=>{
  const f=fixture();await f.ui.runQuery('空调故障');const html=f.output.innerHTML,reads=f.calls.length;f.hold(true);
  await f.ui.runQuery('预约羽毛球场');await f.ui.openCard('booking',{text:'新需求'});
  assert.equal(f.calls.length,reads);assert.equal(f.output.innerHTML,html);assert.equal(f.opened.length,1);assert.match(f.notices.join(''),/核对当前提交结果/);
});

test('a user can switch cards during recognition; the late former read cannot replace the chosen card',async()=>{
  let release;const f=fixture({match:options=>new Promise(resolve=>release=()=>resolve({intents:['repair'],request_version:options.body.request_version}))});
  const reading=f.ui.runQuery('旧报修需求');
  await f.listeners.click({target:{closest:()=>({dataset:{action:'unify-guide',kind:'material',query:''}})}});
  assert.equal(f.ui.isBusy(),false);assert.equal(f.ui.detailOwner(),'material');const chosen=f.output.innerHTML;
  release();await reading;assert.equal(f.output.innerHTML,chosen);assert.equal(f.ui.detailOwner(),'material');
});

test('direct card entry also invalidates a late parser instead of restoring the former domain',async()=>{
  let release;const f=fixture({match:options=>new Promise(resolve=>release=()=>resolve({intents:['booking'],request_version:options.body.request_version}))});
  const reading=f.ui.runQuery('预约需求');await f.ui.openCard('material');const chosen=f.output.innerHTML;
  release();await reading;assert.equal(f.output.innerHTML,chosen);assert.equal(f.ui.detailOwner(),'material');assert.equal(f.ui.isBusy(),false);
});

test('record detail hosts do not expose an unrelated new repair or material form underneath the read',async()=>{
  for(const kind of ['repair','material']){
    const f=fixture();await f.ui.openCard(kind,{id:'owned-record',mode:'detail',text:''});
    assert.match(f.output.innerHTML,/id="home-card-body" hidden/);assert.equal(f.ui.detailOwner(),kind);
  }
});
test('multiple intents require a choice; a single explicit choice mounts only that shared workspace',async()=>{
  const f=fixture({match:options=>({intents:['repair','booking'],request_version:options.body.request_version})});
  await f.ui.runQuery('报修及预约');assert.equal(f.opened.length,0);assert.match(f.output.innerHTML,/这次先处理哪一件/);
  await f.listeners.click({target:{closest:()=>({dataset:{action:'unify-open',kind:'repair'}})}});
  assert.equal(f.opened.length,1);assert.equal(f.opened[0].text,'报修及预约');
});
test('leaving home and changing account invalidate old activation/status and never restore private cards',async()=>{
  let release;const f=fixture({match:options=>new Promise(resolve=>release=()=>resolve({intents:['material'],request_version:options.body.request_version}))});
  const reading=f.ui.runQuery('私有原文');f.ui.leaveHome();f.ui.setIdentity({...account,account_id:'b',name:'乙同学'});release();await reading;
  assert.equal(f.opened.length,0);assert.doesNotMatch(f.ui.homeHTML(),/私有原文|甲同学/);assert.equal(f.ui.cardActive(),false);assert.equal(f.ui.detailOwner(),null);
});
