import test from 'node:test';
import assert from 'node:assert/strict';
import {createHomeEntryMotion} from '../dist/home-entry-motion.js';
function fixture({reduced=false}={}){
  let cleanup,visible,changed,mediaCount=0;const calls=[],events={},button={disabled:false},arrow={closest:()=>button};
  class Observer{constructor(fn){visible=fn;}observe(){}disconnect(){calls.push('disconnect');}}
  class Mutation{constructor(fn){changed=fn;}observe(){}disconnect(){calls.push('disconnect');}}
  const tween=()=>({kill:()=>calls.push('kill'),pause:()=>calls.push('pause'),resume:()=>calls.push('resume')});
  const doc={hidden:false,querySelector:()=>arrow,defaultView:{IntersectionObserver:Observer,MutationObserver:Mutation},addEventListener:(name,fn)=>events[name]=fn,removeEventListener:name=>delete events[name]};
  const engine={matchMedia:()=>{mediaCount++;return{add:(_query,fn)=>{if(!reduced)cleanup=fn();},revert:()=>cleanup?.()};},fromTo:(node,from,to)=>{calls.push({node,from,to});return tween();},to:(node,to)=>{calls.push({node,to});return tween();},set:(node,to)=>calls.push({node,to})};
  const motion=createHomeEntryMotion(engine,doc);
  return{motion,calls,doc,button,events,visible:value=>visible([{isIntersecting:value}]),changed:()=>changed(),mediaCount:()=>mediaCount};
}
test('entry arrow uses small transform only, pauses offscreen/background/disabled, and cleans on exit',()=>{
  const f=fixture();f.motion.start();const first=f.calls.find(c=>c.to);assert.equal(first.from.x,-2);assert.equal(first.to.x,2);assert.equal(first.to.repeat,-1);assert.equal(first.to.yoyo,true);
  f.visible(false);assert.equal(f.calls.at(-1),'pause');f.visible(true);assert.equal(f.calls.at(-1),'resume');
  f.doc.hidden=true;f.events.visibilitychange();assert.equal(f.calls.at(-1),'pause');f.doc.hidden=false;f.button.disabled=true;f.changed();assert.equal(f.calls.at(-1),'pause');
  f.motion.stop();assert.equal(f.events.visibilitychange,undefined);assert.ok(f.calls.includes('disconnect'));
});
test('motion off and reduced motion are static, including immediate recommendation changes',async()=>{
  for(const reduced of [false,true]){const f=fixture({reduced});f.motion.start(!reduced);let applied=0;await f.motion.swap({},()=>applied++);assert.equal(applied,1);assert.equal(f.calls.filter(c=>c.to).length,0);}
});
test('recommendation swap preserves dimensions and cancelling a route transition settles its promise without changing content',async()=>{
  const f=fixture();f.motion.start();let applied=false;const node={};const swap=f.motion.swap(node,()=>applied=true);
  const exit=f.calls.at(-1);assert.deepEqual(Object.keys(exit.to).sort(),['duration','ease','onComplete','opacity','overwrite','y'].sort());
  f.motion.stop();await swap;exit.to.onComplete();assert.equal(applied,false);assert.ok(f.calls.some(c=>c.to?.clearProps==='transform,opacity'));
});
