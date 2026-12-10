import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { PageCtx } from '../main';
import { copyText, type Cleanup } from '../fx';

export function initPublications({ field }: PageCtx): Cleanup {
  field.setStage(document.querySelector('[data-head-stage]'));
  field.show('paper');

  const pubs = Array.from(document.querySelectorAll<HTMLElement>('.pub'));
  const groups = Array.from(document.querySelectorAll<HTMLElement>('.year-group'));
  const typeBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter-type]'));
  const topicBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter-topic]'));
  const search = document.querySelector<HTMLInputElement>('[data-search]');
  const count = document.querySelector<HTMLElement>('[data-count]');
  const empty = document.querySelector<HTMLElement>('[data-empty]');
  const state = { type: 'all', topic: 'all', q: '' };

  const apply = () => {
    let shown = 0;
    pubs.forEach((p) => {
      const okType = state.type === 'all' || p.dataset.type === state.type;
      const okTopic = state.topic === 'all' || (p.dataset.topics || '').split(' ').includes(state.topic);
      const okQ = !state.q || (p.dataset.text || '').includes(state.q);
      const ok = okType && okTopic && okQ;
      p.hidden = !ok;
      if (ok) shown++;
    });
    groups.forEach((g) => (g.hidden = !g.querySelector('.pub:not([hidden])')));
    if (count) count.textContent = `${shown} of ${pubs.length}`;
    if (empty) empty.hidden = shown > 0;
    ScrollTrigger.refresh();
  };
  const press = (btns: HTMLButtonElement[], on: HTMLButtonElement) => btns.forEach((b) => b.setAttribute('aria-pressed', String(b === on)));

  const offs: Cleanup[] = [];
  const on = (el: EventTarget, ev: string, fn: EventListener) => {
    el.addEventListener(ev, fn);
    offs.push(() => el.removeEventListener(ev, fn));
  };
  typeBtns.forEach((b) =>
    on(b, 'click', () => {
      state.type = b.dataset.filterType || 'all';
      press(typeBtns, b);
      apply();
    }),
  );
  topicBtns.forEach((b) =>
    on(b, 'click', () => {
      state.topic = b.dataset.filterTopic || 'all';
      press(topicBtns, b);
      apply();
    }),
  );
  if (search)
    on(search, 'input', () => {
      state.q = search.value.trim().toLowerCase();
      apply();
    });

  document.querySelectorAll<HTMLButtonElement>('[data-abstract-toggle]').forEach((b) =>
    on(b, 'click', () => {
      const pub = b.closest('.pub');
      const open = !pub?.classList.contains('is-open');
      pub?.classList.toggle('is-open', open);
      b.setAttribute('aria-expanded', String(open));
      window.setTimeout(() => ScrollTrigger.refresh(), 750);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) =>
    on(b, 'click', () => copyText(b.dataset.copy || '', `${b.dataset.copyLabel || 'Citation'} copied`)),
  );

  // open a publication linked by #id
  const id = decodeURIComponent(location.hash.slice(1));
  const target = id ? document.getElementById(id) : null;
  if (target?.classList.contains('pub')) target.classList.add('is-open');

  return () => offs.forEach((f) => f());
}
