/*
  Loads the zoom animation.

  js/main.js adds this file only when the animation is actually going to run.
  With motion off, "reduce motion" on, or a data-saver connection, this file
  is never requested, so Three.js and GSAP are never downloaded.

  It reports back through window.PORTFOLIO_JOURNEY, which main.js set up:
    ready({ pause, resume })   the first frame is on screen
    failed(reason)              'load', 'webgl', or 'slow'
*/
import { startScene } from './scene.js';

const GSAP = 'https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js';
const SCROLL = 'https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/ScrollTrigger.min.js';

// Fingerprints of those exact files. A file that arrives changed is refused
// and the page keeps the still drawings. The README says how to update them.
const FINGERPRINTS = {
  [GSAP]: 'sha384-3vCAhD+a3BOliP3QqjQINn6ZWiZxoqu0WFxX5ZQZgqekDZuSb1mJBrrLMmu94H8f',
  [SCROLL]: 'sha384-H2WL1iy/jKQQ7MTHU2hskZKNHTYWWD/KgKE1vCNnaWY8An2ESTh23KN/fTp8XS3j',
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.integrity = FINGERPRINTS[src];
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('load'));
    document.head.appendChild(script);
  });
}

const bridge = window.PORTFOLIO_JOURNEY;

try {
  if (!bridge || typeof bridge.ready !== 'function') throw new Error('load');
  await loadScript(GSAP);
  await loadScript(SCROLL);
  const gsap = window.gsap;
  const ScrollTrigger = window.ScrollTrigger;
  if (!gsap || !ScrollTrigger) throw new Error('load');
  gsap.registerPlugin(ScrollTrigger);

  const controls = startScene({
    gsap,
    ScrollTrigger,
    insist: !!bridge.insist,
    onFail(reason) {
      bridge.failed(reason);
    },
  });
  bridge.ready(controls);
} catch (error) {
  const reason = error && (error.message === 'webgl' || error.message === 'slow') ? error.message : 'load';
  if (bridge && typeof bridge.failed === 'function') bridge.failed(reason);
}
