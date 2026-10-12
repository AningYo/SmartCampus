import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createUnifiedUI,homeGuidance} from '../dist/unify.js';
const account={account_id:'a',name:'甲',role:'student'};
const summary={now:'2026-10-11T00:00:00Z',records:[],assignments:[],today_sessions:[]};
function fixture({match,transitionGuidance}={}){
  const events={},calls=[],opens=[],notices=[],output={innerHTML:''};let pending=false,focused=false;
  const slots=Array.from({length:3},()=>({dataset:{},innerHTML:''}));
  const host={querySelectorAll:()=>slots},refresh={setAttribute(){},removeAttribute(){}};
  const nodes=new Map([['intent-result',output],['home-guidance-items',host],['home-guidance-refresh',refresh],['intent-input',{focus:()=>focused=true}]]);
  const root={getElementById:id=>nodes.get(id),querySelector:()=>null,addEventListener:(name,fn)=>events[name]=fn};
  const controllers=Object.fromEntries(['learning','booking','repair','material'].map(kind=>[kind,{hasPending:()=>pending&&kind==='learning',homeHTML:()=>'<form>kept draft</form>',leaveHome(){},openHome:async arg=>opens.push({kind,...arg})}]));
  const ui=createUnifiedUI({root,controllers,transitionGuidance,notify:t=>notices.push(t),request:async(path,options)=>{calls.push(path);return path.endsWith('summary')?summary:match?match(options):{intents:['learning'],request_version:options.body.request_version};}});
  ui.setIdentity(account);
  const click=action=>events.click({target:{closest:()=>({dataset:{action}})}});
  return{ui,click,output,slots,nodes,calls,opens,notices,hold:()=>pending=true,focused:()=>focused};
}
test('every group contains three distinct guides; refresh changes all three without a model or write',async()=>{
  for(let round=0;round<9;round++){
    const group=homeGuidance(summary,round);assert.equal(group.length,3);assert.equal(new Set(group.map(g=>g.label)).size,3);
    if(round)assert.ok(group.every(g=>!homeGuidance(summary,round-1).some(old=>old.label===g.label)));
  }
  const f=fixture();await f.click('unify-guidance-refresh');assert.equal(f.calls.length,0);assert.match(f.slots[1].innerHTML,/准备提交作业/);
  assert.equal(f.opens.length,0);assert.match(f.ui.homeHTML(),/换一组推荐/);
});
test('rapid refresh is serialized and a late swap cannot restore another account recommendations',async()=>{
  let release;const f=fixture({transitionGuidance:(_node,apply)=>new Promise(resolve=>release=()=>{apply();resolve();})});
  const first=f.click('unify-guidance-refresh');await f.click('unify-guidance-refresh');
  f.ui.setIdentity({...account,account_id:'b'});release();await first;
  assert.match(f.ui.homeHTML(),/看看本周课表/);assert.doesNotMatch(f.ui.homeHTML(),/准备提交作业/);
});
test('all six shared business cards have independent close and full page controls',async()=>{
  for(const kind of ['learning','assignment','booking','repair','material','progress']){
    const f=fixture();await f.ui.openCard(kind);assert.match(f.output.innerHTML,/unify-close/);assert.match(f.output.innerHTML,/完整(页面|事务)/);
    await f.click('unify-close');assert.equal(f.output.innerHTML,'');assert.equal(f.ui.cardActive(),false);assert.equal(f.ui.detailOwner(),null);assert.equal(f.focused(),true);
    await f.ui.start();assert.equal(f.output.innerHTML,'');assert.equal(f.opens.length,kind==='progress'?0:1);
  }
});
test('close during recognition retains original text, unlocks input, and discards the late response',async()=>{
  let release;const f=fixture({match:options=>new Promise(resolve=>release=()=>resolve({intents:['repair'],request_version:options.body.request_version}))});
  const waiting=f.ui.runQuery('保留我的原文');assert.match(f.output.innerHTML,/unify-close/);await f.click('unify-close');
  assert.equal(f.ui.isBusy(),false);release();await waiting;assert.equal(f.opens.length,0);assert.equal(f.output.innerHTML,'');assert.match(f.ui.homeHTML(),/保留我的原文/);
});
test('close hides unknown submission but keeps recovery ownership and prevents a new business write',async()=>{
  const f=fixture();await f.ui.openCard('assignment');f.hold();await f.click('unify-close');
  await f.ui.start();assert.doesNotMatch(f.output.innerHTML,/id="home-card"/);assert.match(f.output.innerHTML,/unify-recover/);
  await f.ui.openCard('booking');assert.doesNotMatch(f.output.innerHTML,/id="home-card"/);assert.match(f.notices.join(''),/原提交/);
  await f.click('unify-recover');assert.equal(f.opens.at(-1).mode,'assignment');assert.equal(f.ui.cardActive(),true);
  assert.ok(f.calls.every(path=>path.endsWith('summary')));
  await f.click('unify-close');f.ui.setIdentity({...account,account_id:'b'});
  await f.click('unify-recover');assert.doesNotMatch(f.ui.homeHTML(),/unify-recover/);assert.equal(f.ui.cardActive(),false);
});
test('failure, multiple/unsupported choices and controller-free results can all close',async()=>{
  for(const intents of [[],['repair','booking']]){
    const f=fixture({match:options=>({intents,request_version:options.body.request_version})});await f.ui.runQuery('描述');assert.match(f.output.innerHTML,/unify-close/);await f.click('unify-close');assert.equal(f.output.innerHTML,'');
  }
  const f=fixture({match:()=>{throw Error('private');}});await f.ui.runQuery('失败原文');assert.match(f.output.innerHTML,/unify-close/);await f.click('unify-close');assert.match(f.ui.homeHTML(),/失败原文/);
});
test('closing an inline record restores a live matching control after progress replaced its opener',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  const source=app.slice(app.indexOf('function closeDialog() {'),app.indexOf('\nfunction refreshHomeSummary'));
  const makeClose=new Function('$','route','unifiedUI','learningUI','bookingUI','repairPilot','administrationUI','dialogOpener',source+';return closeDialog;');
  for(const mode of ['connected','replacement','fallback','body']){
    let focused,scrolled,cleared=false,invalidated=0;
    const control=(name,dataset,isConnected=false)=>({dataset,isConnected,focus:()=>focused=name,scrollIntoView:()=>scrolled=name});
    const opener=control('opener',{action:'unify-record',id:'BK-1'},mode==='connected');
    if(mode==='body'){opener.isConnected=true;opener.tagName='BODY';opener.dataset={};}
    const disabled=control('disabled',{action:'booking-detail',id:'BK-1'});disabled.disabled=true;
    const matching=control('matching',{action:'booking-detail',id:'BK-1'});
    const body={hidden:true,querySelectorAll:()=>mode==='fallback'?[disabled]:[disabled,control('other',{id:'BK-2'}),matching]};
    const close=control('close',{}),input=control('input',{});
    const nodes={'#home-card-detail':{replaceChildren:()=>cleared=true},'#home-card-body':body,'#home-card .home-card-close':close,'#intent-input':input};
    const controller={invalidateDetail:()=>invalidated++};
    makeClose(selector=>nodes[selector],'home',{cardActive:()=>true},controller,controller,controller,controller,opener)();
    assert.equal(cleared,true);assert.equal(body.hidden,false);assert.equal(invalidated,4);
    const expected={connected:'opener',replacement:'matching',fallback:'close',body:'close'}[mode];
    assert.equal(focused,expected);assert.equal(scrolled,expected);
  }
});
