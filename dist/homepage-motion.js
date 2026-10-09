// Homepage-only exploration. Finite timelines, no repeating ambient wallpaper.
export function homeMotionPlan(variant = 'a', staticPreview = false, reduced = false) {
  return {
    enabled:!staticPreview && !reduced,
    drift:variant === 'b' ? 10 : 4,
    duration:variant === 'b' ? 12 : 10,
    repeat:0,
    idleAt:2.2,
    grainOpacity:variant === 'b' ? .19 : .10
  };
}

export function createHomepageMotion(engine, doc = document) {
  let media, timeline, observer, visibilityHandler;
  const stop = () => {
    observer?.disconnect(); observer = null;
    if (visibilityHandler) doc.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
    media?.revert(); media = null;
    timeline = null;
  };
  const start = (variant, staticPreview = false) => {
    stop();
    if (!engine || staticPreview || !doc.querySelector('.home-intro')) return;
    media = engine.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const plan = homeMotionPlan(variant);
      const cloud = doc.querySelector('.sky-cloud');
      const grain = doc.querySelectorAll('.sky-grain i');
      const signature = doc.querySelector('.intent-signature .signature-grain');
      timeline = engine.timeline({ defaults:{ ease:'sine.inOut' } });
      if (cloud) timeline.fromTo(cloud, { x:-plan.drift / 2 }, { x:plan.drift / 2, duration:plan.duration }, 0);
      if (grain.length) {
        timeline.to(grain, { y:-3, opacity:plan.grainOpacity, duration:4, stagger:.2 }, 1);
        timeline.to(grain, { y:0, opacity:.04, duration:5, stagger:.2 }, 5.6);
      }
      if (signature) {
        timeline.to(signature, { autoAlpha:.75, duration:.8 }, plan.idleAt);
        timeline.to(signature, { autoAlpha:.25, duration:1.1 }, plan.idleAt + .8);
      }
      let visible = true;
      const updatePlayback = () => {
        if (doc.hidden || !visible) timeline?.pause(); else timeline?.resume();
      };
      visibilityHandler = updatePlayback;
      doc.addEventListener('visibilitychange', visibilityHandler);
      observer = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; updatePlayback(); });
      observer.observe(doc.querySelector('.home-intro'));
      updatePlayback();
      return () => { observer?.disconnect(); if (visibilityHandler) doc.removeEventListener('visibilitychange', visibilityHandler); };
    });
  };
  return { start, stop };
}
