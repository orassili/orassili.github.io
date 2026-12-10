import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { PageCtx } from '../main';
import type { Cleanup } from '../fx';

/**
 * The research page has two scroll-driven sections (projects, then methods).
 * Each has its own sticky stage and label; the particle field takes the shape
 * of whichever item is in view and lives on that section's stage.
 */
export function initResearch({ field }: PageCtx): Cleanup {
  const head = document.querySelector('[data-head-stage]');
  const mq = window.matchMedia('(max-width: 900px)');
  const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-research-layout]')).map((layout) => ({
    layout,
    stage: layout.querySelector('[data-research-stage]'),
    items: Array.from(layout.querySelectorAll<HTMLElement>('.project')),
    num: layout.querySelector<HTMLElement>('[data-label-num]'),
    name: layout.querySelector<HTMLElement>('[data-label-name]'),
  }));
  ['root', 'wordorder'].forEach((s) => field.ensure(s));
  field.setStage(head);
  field.show('spectrogram');

  let cur: { g: number; k: number } | null = null;
  let mix = 0; // header → first section's stage
  const updateStage = () => {
    if (!cur) return field.setStage(head);
    const G = groups[cur.g];
    if (mq.matches) field.setStage(G.items[cur.k].querySelector('.project__visual') || head);
    else if (cur.g === 0) field.setStage(head, G.stage, mix);
    else field.setStage(G.stage);
  };
  const activate = (g: number, k: number) => {
    cur = k < 0 ? null : { g, k };
    if (!cur) {
      field.show('spectrogram');
      return updateStage();
    }
    const G = groups[g];
    const it = G.items[k];
    field.show(it.dataset.shape || 'scatter');
    if (G.num) G.num.textContent = `${String(k + 1).padStart(2, '0')} / ${String(G.items.length).padStart(2, '0')}`;
    if (G.name) G.name.textContent = it.dataset.name || '';
    updateStage();
  };

  if (groups[0]) {
    ScrollTrigger.create({
      trigger: groups[0].layout,
      start: 'top 85%',
      end: 'top 5%',
      onUpdate: (self) => {
        mix = self.progress;
        updateStage();
      },
    });
  }
  groups.forEach((G, g) =>
    G.items.forEach((it, k) =>
      ScrollTrigger.create({
        trigger: it,
        start: 'top 55%',
        end: 'bottom 55%',
        onToggle: (self) => {
          if (self.isActive) activate(g, k);
          else if (g === 0 && k === 0 && self.direction < 0) activate(0, -1);
        },
      }),
    ),
  );
  const onMq = () => updateStage();
  mq.addEventListener('change', onMq);
  return () => mq.removeEventListener('change', onMq);
}
