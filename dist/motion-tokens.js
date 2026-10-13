// Seconds and pixel distances extracted from the approved homepage behavior.
export const MOTION = Object.freeze({
  panel:.22, panelExit:.16, page:.22, success:.34, toastExit:.18,
  enterY:8, pageY:7, successY:4, successScale:.97,
  enterEase:'power2.out', successEase:'back.out(1.3)',
  pixelIn:.12, pixelOut:.26, pixelStagger:.012, pixelExitAt:.13
});

// Own only this application's transient UI animations. Cancelling never runs a
// stale business callback, unlike advancing the global timeline to its end.
export function createMotionLifecycle(gsap,{disabled=()=>false}={}){
  let epoch=0;const tweens=new Map(),contexts=new Set();
  function cleanup(){
    epoch++;
    for(const [tween,target] of tweens){tween?.kill?.();if(target?.isConnected!==false)gsap?.set?.(target,{clearProps:'transform,opacity,visibility'});}
    tweens.clear();for(const context of contexts)context?.revert?.();contexts.clear();
  }
  function enter(target,success=false){
    if(!target||disabled()||!gsap)return;
    gsap.killTweensOf(target);
    const tween=gsap.fromTo(target,{autoAlpha:0,y:success?MOTION.successY:MOTION.enterY,scale:success?MOTION.successScale:1},{autoAlpha:1,y:0,scale:1,duration:success?MOTION.success:MOTION.panel,ease:success?MOTION.successEase:MOTION.enterEase,clearProps:'transform,opacity,visibility'});
    tweens.set(tween,target);
  }
  function exit(target,complete,{y=-4,duration=MOTION.panelExit}={}){
    if(!target||disabled()||!gsap){complete();return;}
    const ticket=epoch;gsap.killTweensOf(target);
    let tween;tween=gsap.to(target,{autoAlpha:0,y,duration,ease:'power2.in',onComplete:()=>{tweens.delete(tween);if(ticket===epoch)complete();}});tweens.set(tween,target);
  }
  function page(target){
    if(!target||disabled()||!gsap)return;
    const context=gsap.context(()=>enter(target),target);contexts.add(context);
  }
  return {enter,exit,page,cleanup};
}
