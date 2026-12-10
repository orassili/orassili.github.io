import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { PageCtx } from '../main';
import { reduced, toast, type Cleanup } from '../fx';

const ORDER = ['wave', 'spectrogram', 'syllables', 'root', 'lexicon', 'erp'];
const TIMES = [0, 40, 120, 220, 320, 420];
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};

export function initHome({ field }: PageCtx): Cleanup {
  const cleanups: Cleanup[] = [];
  const hero = document.querySelector('[data-hero-stage]');
  const storyStage = document.querySelector('[data-story-stage]');
  const story = document.querySelector<HTMLElement>('[data-story]');
  field.ensure('root');
  field.setStyle('night');
  field.setStage(hero);
  field.show('wave');

  /* ---- the scroll story: wave → spectrogram → stress → root → lexicon → ERP ---- */
  const rail = document.querySelector<HTMLElement>('[data-rail]');
  const fill = document.querySelector<HTMLElement>('[data-rail-fill]');
  const cursor = document.querySelector<HTMLElement>('[data-rail-cursor]');
  const time = document.querySelector<HTMLElement>('[data-rail-time]');
  const labels = Array.from(document.querySelectorAll<HTMLElement>('[data-rail-label]'));
  let lastLabel = -2;

  const update = (P: number) => {
    const s = P * 5;
    const k = Math.min(4, Math.floor(s));
    const f = s - k;
    field.blend(ORDER[k], ORDER[k + 1], smooth((f - 0.2) / 0.6));
    field.setStage(hero, storyStage, clamp01(s));
    rail?.classList.toggle('is-on', s > 0.6);
    const rp = clamp01((s - 1) / 4);
    if (fill) fill.style.transform = `scaleX(${rp})`;
    if (cursor) cursor.style.left = `${rp * 100}%`;
    if (time) {
      const kk = Math.min(4, Math.floor(s));
      const ms = TIMES[kk] + (TIMES[kk + 1] - TIMES[kk]) * (s - kk);
      time.textContent = `t = ${Math.round(ms)} ms`;
    }
    const active = s < 0.6 ? -1 : Math.max(0, Math.min(4, Math.round(s) - 1));
    if (active !== lastLabel) {
      labels.forEach((l, j) => l.classList.toggle('is-active', j === active));
      lastLabel = active;
    }
  };
  if (story) {
    ScrollTrigger.create({
      trigger: story,
      start: 'top bottom',
      end: 'bottom bottom',
      onUpdate: (self) => update(self.progress),
      onRefresh: (self) => update(self.progress),
    });
  }

  /* ---- greetings in the languages of my life ---- */
  const greet = document.querySelector<HTMLElement>('[data-greet]');
  const word = greet?.querySelector<HTMLElement>('[data-greet-word]');
  const lang = greet?.querySelector<HTMLElement>('[data-greet-lang]');
  if (greet && word && lang && !reduced()) {
    const list: { word: string; script?: string; lang: string }[] = JSON.parse(greet.dataset.greetings || '[]');
    let k = 0;
    const timer = window.setInterval(() => {
      k = (k + 1) % list.length;
      const g = list[k];
      word.classList.add('is-out');
      lang.classList.add('is-out');
      window.setTimeout(() => {
        const script = g.script || g.word;
        word.textContent = script;
        word.lang = g.lang === 'Arabic' || g.lang === 'Darija' ? 'ar' : '';
        word.classList.toggle('is-script-arabic', /[؀-ۿ]/.test(script));
        word.classList.toggle('is-script-tifinagh', /[ⴰ-⵿]/.test(script));
        // a greeting in Arabic script speaks for itself: no language name, no transliteration
        lang.textContent = g.script ? '' : g.lang;
        word.classList.remove('is-out');
        lang.classList.remove('is-out');
      }, 480);
    }, 2600);
    cleanups.push(() => clearInterval(timer));
  }

  /* ---- "speak to the wave": the microphone drives the waveform ---- */
  const mic = document.querySelector<HTMLButtonElement>('[data-mic]');
  const micLabel = mic?.querySelector<HTMLElement>('[data-mic-label]');
  let stream: MediaStream | null = null;
  let ac: AudioContext | null = null;
  let micRaf = 0;
  const stopMic = () => {
    cancelAnimationFrame(micRaf);
    stream?.getTracks().forEach((t) => t.stop());
    ac?.close().catch(() => {});
    stream = null;
    ac = null;
    field.setLevel(0);
    mic?.classList.remove('is-on');
    mic?.setAttribute('aria-pressed', 'false');
    if (micLabel) micLabel.textContent = 'Speak to the wave';
  };
  const startMic = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ac = new AudioContext();
      const an = ac.createAnalyser();
      an.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      mic?.classList.add('is-on');
      mic?.setAttribute('aria-pressed', 'true');
      if (micLabel) micLabel.textContent = 'Listening… click to stop';
      const loop = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        field.setLevel(Math.min(1.4, Math.sqrt(sum / buf.length) * 9));
        micRaf = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      stopMic();
      toast('The microphone is not available here.');
    }
  };
  const onMic = () => (stream ? stopMic() : startMic());
  mic?.addEventListener('click', onMic);
  cleanups.push(() => {
    mic?.removeEventListener('click', onMic);
    stopMic();
  });

  return () => cleanups.forEach((f) => f());
}
