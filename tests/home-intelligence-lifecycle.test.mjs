import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnifiedUI} from '../dist/unify.js';

test('a late availability apply cannot label or modify the next account card',async()=>{
  const output={innerHTML:'',contains:()=>false},advice={innerHTML:''},status={innerHTML:''};
  const nodes=new Map([['intent-result',output],['home-card-advice',advice],['home-card-status',status]]);
  const root={getElementById:id=>nodes.get(id),querySelector:()=>null,addEventListener:()=>{}};
  let resolveApply,entered,opened=false;
  const applying=new Promise(resolve=>entered=resolve);
  const booking={homeHTML:()=>'<form>booking draft</form>',openHome:async()=>{opened=true;},leaveHome:()=>{},hasPending:()=>false,isBusy:()=>false,hasDraft:()=>opened,editVersion:()=>1,semanticContext:()=>({intent:'booking',fields:{resource_id:'demo-nanhu-3',date:'2026-10-27',start_at:'2026-10-27T10:00:00Z'}}),applyPlan:()=>{entered();return new Promise(resolve=>resolveApply=()=>resolve(false));}};
  const material={homeHTML:()=>'<form>new account material</form>',openHome:async()=>{},leaveHome:()=>{},hasPending:()=>false,isBusy:()=>false,hasDraft:()=>true};
  const ui=createUnifiedUI({root,controllers:{booking,material},notify:()=>{},request:async(path,options)=>({intents:['booking'],plans:[{intent:'booking',action:'correct',status:'ready',fields:{start_at:'2026-10-27T11:00:00Z'}}],request_version:options.body.request_version,origin:'online_ai',assistant_reply:{code:'app.home.review',params:{}}})});
  ui.setIdentity({account_id:'qa-a',role:'student'});await ui.openCard('booking',{text:''});
  const old=ui.runQuery('晚一个小时');await applying;
  ui.setIdentity({account_id:'qa-b',role:'student'});await ui.openCard('material',{text:''});
  const before={html:output.innerHTML,advice:advice.innerHTML,status:status.innerHTML};resolveApply();await old;
  assert.equal(ui.detailOwner(),'material');assert.deepEqual({html:output.innerHTML,advice:advice.innerHTML,status:status.innerHTML},before);
  assert.doesNotMatch(ui.homeHTML(),/data-copy-id="(?:app.home.review|home.ai.online)"/);
});
