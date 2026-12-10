import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { PageCtx } from '../main';
import type { Cleanup } from '../fx';

export function initCv({ field }: PageCtx): Cleanup {
  const dataEl = document.getElementById('map-data');
  const data = dataEl ? JSON.parse(dataEl.textContent || '{}') : null;
  if (!data) return () => {};
  const head = document.querySelector('[data-head-stage]');
  const mapStage = document.querySelector('[data-map-stage]');
  const layout = document.querySelector('[data-cv-layout]');
  const main = document.querySelector('[data-cv-main]');
  const cityEl = document.querySelector<HTMLElement>('[data-map-city]');
  const yearsEl = document.querySelector<HTMLElement>('[data-map-years]');
  const mq = window.matchMedia('(max-width: 900px)');
  const cityIndex = (key: string) => data.cities.findIndex((c: { key: string }) => c.key === key);

  field.setData('map', data);
  field.setStage(head);
  field.show('map');
  field.setActive(cityIndex(data.cities[data.journey[0]].key));
  field.setProgress(0);

  // The map moves from the header into a pinned stage beside the CV (wide screens)
  // or behind it (narrow screens, where the canvas is faded so the text stays readable).
  const canvas = document.getElementById('field');
  let mix = 0;
  const updateStage = () => {
    field.setStage(head, mapStage, mix);
    canvas?.classList.toggle('is-dim', mq.matches && mix > 0.5);
  };
  if (layout) {
    ScrollTrigger.create({
      trigger: layout,
      start: 'top 85%',
      end: 'top 5%',
      onUpdate: (self) => {
        mix = self.progress;
        updateStage();
      },
    });
  }
  if (main) {
    ScrollTrigger.create({
      trigger: main,
      start: 'top 70%',
      end: 'bottom bottom',
      onUpdate: (self) => field.setProgress(self.progress),
    });
  }

  const items = Array.from(document.querySelectorAll<HTMLElement>('.tl-item[data-city]'));
  const setActive = (el: HTMLElement) => {
    items.forEach((it) => it.classList.toggle('is-active', it === el));
    const k = cityIndex(el.dataset.city || '');
    if (k < 0) return;
    field.setActive(k);
    if (cityEl) cityEl.textContent = data.cities[k].name;
    if (yearsEl) yearsEl.textContent = el.dataset.period || data.cities[k].years;
  };
  items.forEach((it) =>
    ScrollTrigger.create({
      trigger: it,
      start: 'top 62%',
      end: 'bottom 62%',
      onToggle: (self) => self.isActive && setActive(it),
    }),
  );

  document.querySelectorAll<HTMLElement>('.timeline').forEach((tl) => {
    const bar = tl.querySelector('.timeline__progress');
    if (!bar) return;
    gsap.fromTo(bar, { scaleY: 0 }, { scaleY: 1, ease: 'none', scrollTrigger: { trigger: tl, start: 'top 62%', end: 'bottom 62%', scrub: true } });
  });

  const onMq = () => updateStage();
  mq.addEventListener('change', onMq);
  return () => {
    mq.removeEventListener('change', onMq);
    canvas?.classList.remove('is-dim');
  };
}
