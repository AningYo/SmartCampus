// Local entry accents; the approved homepage backdrop keeps its own lifecycle.
export function createHomeEntryMotion(engine, doc=globalThis.document) {
  let media,arrowTween,observer,buttonObserver,visibilityHandler,enabled=false,swapCancel;
  function stop(){
    swapCancel?.();swapCancel=null;
    observer?.disconnect();buttonObserver?.disconnect();
    observer=buttonObserver=null;
    if(visibilityHandler)doc.removeEventListener('visibilitychange',visibilityHandler);
    visibilityHandler=null;media?.revert();media=null;arrowTween=null;enabled=false;
  }
  function start(staticPreview=false){
    stop();
    if(!engine||staticPreview)return;
    media=engine.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)',()=>{
      enabled=true;
      const arrow=doc.querySelector('.home-entry-arrow'),button=arrow?.closest('button');
      let visible=true;
      const playback=()=>{if(doc.hidden||!visible||button?.disabled)arrowTween?.pause();else arrowTween?.resume();};
      if(arrow){
        arrowTween=engine.fromTo(arrow,{x:-2},{x:2,duration:1.1,ease:'sine.inOut',repeat:-1,yoyo:true,overwrite:'auto'});
        visibilityHandler=playback;doc.addEventListener('visibilitychange',playback);
        const Observer=doc.defaultView?.IntersectionObserver;
        if(Observer){observer=new Observer(entries=>{visible=entries[0].isIntersecting;playback();});observer.observe(button);}
        const Mutation=doc.defaultView?.MutationObserver;
        if(Mutation){buttonObserver=new Mutation(playback);buttonObserver.observe(button,{attributes:true,attributeFilter:['disabled']});}
        playback();
      }
      return ()=>{enabled=false;swapCancel?.();observer?.disconnect();buttonObserver?.disconnect();doc.removeEventListener('visibilitychange',playback);};
    });
  }
  function swap(node,apply){
    swapCancel?.();
    if(!engine||!enabled){apply();return Promise.resolve();}
    return new Promise(resolve=>{
      let tween,settled=false;
      const finish=()=>{if(settled)return;settled=true;tween?.kill();engine.set(node,{clearProps:'transform,opacity'});swapCancel=null;resolve();};
      swapCancel=finish;
      tween=engine.to(node,{opacity:0,y:-3,duration:.16,ease:'power2.out',overwrite:'auto',onComplete:()=>{
        if(settled)return;
        apply();
        tween=engine.fromTo(node,{opacity:0,y:4},{opacity:1,y:0,duration:.22,ease:'power2.out',overwrite:'auto',onComplete:finish});
      }});
    });
  }
  return {start,stop,swap};
}
