/* Entry point: smooth scrolling, the persistent particle field, and a tiny
   page router that sets each page up after every navigation. */
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Field } from './field/engine';
import { createShapes } from './field/shapes';
import { initEmail, initNav, initReveal, initScramble, initTheme, initTilt, reduced, type Cleanup } from './fx';
import { initHome } from './pages/home';
import { initResearch } from './pages/research';
import { initPublications } from './pages/publications';
import { initCv } from './pages/cv';

gsap.registerPlugin(ScrollTrigger);

export interface PageCtx {
  field: Field;
  lenis: Lenis | null;
}

let lenis: Lenis | null = null;
if (!reduced()) {
  lenis = new Lenis({ lerp: 0.11, anchors: { offset: -80 }, autoRaf: false });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

const canvas = document.getElementById('field') as HTMLCanvasElement;
const field = new Field(canvas, createShapes());
field.start();

const pages: Record<string, (ctx: PageCtx) => Cleanup | void> = {
  home: initHome,
  research: initResearch,
  publications: initPublications,
  cv: initCv,
  beyond: ({ field }) => {
    field.setStage(document.querySelector('[data-head-stage]'));
    field.show('drift');
  },
  '404': ({ field }) => {
    field.setStage(document.querySelector('[data-nf-stage]'));
    field.show('text404');
  },
};

const styleFor = (page: string) => (page === 'home' || document.documentElement.dataset.theme === 'dark' ? 'night' : 'paper');

let cleanups: Cleanup[] = [];
let gctx: gsap.Context | null = null;

function onPageLoad() {
  document.documentElement.classList.remove('is-navigating');
  const page = document.body.dataset.page || 'home';
  field.setStyle(styleFor(page));
  field.setIntensity(1);
  field.setLevel(0);
  field.setActive(-1);
  field.setProgress(0);
  lenis?.start();
  lenis?.resize();

  gctx = gsap.context(() => {
    cleanups.push(initNav(lenis), initReveal(), initScramble(), initTilt(), initEmail(), initTheme(() => field.setStyle(styleFor(page))));
    const init = pages[page];
    const c = init?.({ field, lenis });
    if (c) cleanups.push(c);
  });
  requestAnimationFrame(() => ScrollTrigger.refresh());
}

function teardown() {
  cleanups.forEach((f) => {
    try {
      f();
    } catch (e) {
      console.warn(e);
    }
  });
  cleanups = [];
  gctx?.revert();
  gctx = null;
  ScrollTrigger.getAll().forEach((t) => t.kill());
}

document.addEventListener('astro:before-preparation', () => {
  document.documentElement.classList.add('is-navigating');
  lenis?.stop();
  // particles let go of the old page's shape and drift while the next page loads
  field.setStage(null);
  field.show('scatter');
});
document.addEventListener('astro:before-swap', teardown);
document.addEventListener('astro:page-load', onPageLoad);
