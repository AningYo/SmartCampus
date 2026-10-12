import test from 'node:test';
import assert from 'node:assert/strict';
import {createMotionLifecycle} from '../dist/motion-tokens.js';
function fixture(){let disabled=false;const made=[],restored=[];const gsap={killTweensOf(){},set:(el)=>restored.push(el),fromTo:(target,_a,vars)=>{const tween={kill:()=>tween.killed=true,vars};made.push(tween);return tween;},to:(target,vars)=>{const tween={kill:()=>tween.killed=true,vars};made.push(tween);return tween;},context(fn){fn();return{revert:()=>restored.push('context')};}};return{motion:createMotionLifecycle(gsap,{disabled:()=>disabled}),made,restored,disable:()=>disabled=true};}
test('route cleanup kills owned tweens and invalidates old close callbacks without global completion',()=>{
 const f=fixture(),target={isConnected:true};let closed=0;f.motion.page(target);f.motion.exit(target,()=>closed++);f.motion.cleanup();for(const tween of f.made)tween.vars.onComplete?.();assert.equal(closed,0);assert.ok(f.made.every(t=>t.killed));assert.ok(f.restored.includes(target));assert.ok(f.restored.includes('context'));
 f.motion.exit(target,()=>closed++);f.made.at(-1).vars.onComplete();assert.equal(closed,1);
});
test('reduced or explicit off skips entry transforms and closes immediately',()=>{const f=fixture();f.disable();let closed=false;f.motion.enter({});f.motion.page({});f.motion.exit({},()=>closed=true);assert.equal(f.made.length,0);assert.equal(closed,true);});
