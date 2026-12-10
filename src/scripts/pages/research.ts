import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { PageCtx } from '../main';
import type { Cleanup } from '../fx';

export function initResearch({ field }: PageCtx): Cleanup {
  const head = document.querySelector('[data-head-stage]');
  const stage = document.querySelector('[data-research-stage]');
  const layout = document.querySelector('[data-research-layout]');
  const projects = Array.from(document.querySelectorAll<HTMLElement>('.project'));
  const num = document.querySelector<HTMLElement>('[data-label-num]');
  const name = document.querySelector<HTMLElement>('[data-label-name]');
  const mq = window.matchMedia('(max-width: 900px)');
  field.ensure('root');
  field.ensure('wordorder');
  field.setStage(head);
  field.show('spectrogram');

  let current = -1;
  let mix = 0;
  const updateStage = () => {
    if (mq.matches) {
      const vis = current >= 0 ? projects[current].querySelector('.project__visual') : null;
      field.setStage(vis || head);
    } else field.setStage(head, stage, mix);
  };
  const activate = (k: number) => {
    current = k;
    const p = projects[k];
    field.show(k >= 0 ? p.dataset.shape || 'scatter' : 'spectrogram');
    if (k >= 0) {
      if (num) num.textContent = `${String(k + 1).padStart(2, '0')} / ${String(projects.length).padStart(2, '0')}`;
      if (name) name.textContent = p.dataset.name || '';
    }
    updateStage();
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
  projects.forEach((p, k) => {
    ScrollTrigger.create({
      trigger: p,
      start: 'top 55%',
      end: 'bottom 55%',
      onToggle: (self) => {
        if (self.isActive) activate(k);
        else if (k === 0 && self.direction < 0) activate(-1);
      },
    });
  });
  const onMq = () => updateStage();
  mq.addEventListener('change', onMq);
  return () => mq.removeEventListener('change', onMq);
}
