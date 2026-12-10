/* Small interface effects shared by every page. Each init returns a cleanup. */
import type Lenis from 'lenis';

export type Cleanup = () => void;
export const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const qa = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(sel) as NodeListOf<T>);

/* ---------- toast ---------- */
let toastTimer = 0;
export function toast(msg: string) {
  const el = document.querySelector<HTMLElement>('.toast');
  const text = el?.querySelector<HTMLElement>('[data-toast-text]');
  if (!el || !text) return;
  text.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('is-on'), 2200);
}

export async function copyText(value: string, msg: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast(msg);
  } catch {
    toast('Could not copy. Please select and copy by hand.');
  }
}

/* ---------- reveal on scroll ---------- */
export function initReveal(): Cleanup {
  const els = qa('[data-reveal]');
  if (reduced() || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-in'));
    return () => {};
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      });
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  els.forEach((el) => (inView(el) ? el.classList.add('is-in') : io.observe(el)));
  return () => io.disconnect();
}

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.top < window.innerHeight * 0.92 && r.bottom > 0 && r.width > 0;
};

/* ---------- headings that resolve from IPA "noise" ---------- */
const GLYPHS = 'ʃʒθðŋɲʁχħʕʔɣβɸæɛɔəɐɪʊʌɑøœɨʉɯɤɹɾɽɭʎʋɥɕʑçʝɦː';
const randGlyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

function prepScramble(el: HTMLElement) {
  if (el.dataset.scrReady) return;
  el.dataset.scrReady = '1';
  el.setAttribute('aria-label', (el.textContent || '').trim().replace(/\s+/g, ' '));
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  nodes.forEach((node) => {
    const frag = document.createDocumentFragment();
    (node.nodeValue || '').split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        frag.appendChild(document.createTextNode(part));
        return;
      }
      const word = document.createElement('span');
      word.className = 'scr-word';
      word.setAttribute('aria-hidden', 'true');
      for (const ch of part) {
        const c = document.createElement('span');
        c.className = 'scr-c';
        c.textContent = ch;
        c.dataset.g = randGlyph();
        word.appendChild(c);
      }
      frag.appendChild(word);
    });
    node.parentNode?.replaceChild(frag, node);
  });
}

function runScramble(el: HTMLElement) {
  const chars = qa<HTMLElement>('.scr-c', el);
  const n = chars.length;
  const span = Math.min(900, 300 + n * 14);
  const hold = 320;
  const start = performance.now();
  let last = 0;
  const step = (now: number) => {
    const t = now - start;
    const flip = now - last > 55;
    if (flip) last = now;
    let left = 0;
    for (let k = 0; k < n; k++) {
      const c = chars[k];
      if (!c.dataset.g) continue;
      const at = (k / Math.max(1, n - 1)) * span + hold;
      if (t >= at) delete c.dataset.g;
      else {
        left++;
        if (flip) c.dataset.g = randGlyph();
      }
    }
    if (left > 0) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function initScramble(): Cleanup {
  const els = qa('[data-scramble]');
  if (reduced()) return () => {};
  els.forEach(prepScramble);
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          io.unobserve(e.target);
          runScramble(e.target as HTMLElement);
        }
      });
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.2 },
  );
  els.forEach((el) => (inView(el) ? runScramble(el) : io.observe(el)));
  return () => io.disconnect();
}

/* ---------- navigation: surface colour, hide on scroll, mobile menu ---------- */
export function initNav(lenis: Lenis | null): Cleanup {
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const menuBtn = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const menu = document.querySelector<HTMLElement>('[data-mobile-menu]');
  if (!nav) return () => {};
  const nights = qa('.surface-night');
  const dawn = document.querySelector<HTMLElement>('.dawn');
  let lastY = window.scrollY;
  let raf = 0;
  const update = () => {
    raf = 0;
    const y = window.scrollY;
    const mid = nav.offsetHeight / 2;
    let night = nights.some((el) => {
      const r = el.getBoundingClientRect();
      return r.top <= mid && r.bottom >= mid;
    });
    if (!night && dawn) {
      const r = dawn.getBoundingClientRect();
      night = r.top <= mid && r.top + r.height * 0.55 >= mid;
    }
    nav.dataset.surface = night ? 'night' : 'paper';
    nav.classList.toggle('is-scrolled', y > 12);
    const goingDown = y > lastY + 4;
    const goingUp = y < lastY - 4;
    if (goingDown && y > 420 && !document.body.classList.contains('menu-open')) nav.classList.add('is-hidden');
    else if (goingUp || y < 420) nav.classList.remove('is-hidden');
    lastY = y;
  };
  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();

  const setMenu = (open: boolean) => {
    if (!menu || !menuBtn) return;
    menu.classList.toggle('is-open', open);
    document.body.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) lenis?.stop();
    else lenis?.start();
  };
  const onMenu = () => setMenu(!menu?.classList.contains('is-open'));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') setMenu(false);
  };
  menuBtn?.addEventListener('click', onMenu);
  document.addEventListener('keydown', onKey);
  const links = menu ? qa<HTMLAnchorElement>('a', menu) : [];
  const close = () => setMenu(false);
  links.forEach((a) => a.addEventListener('click', close));

  return () => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    menuBtn?.removeEventListener('click', onMenu);
    document.removeEventListener('keydown', onKey);
    links.forEach((a) => a.removeEventListener('click', close));
    document.body.classList.remove('menu-open');
    if (raf) cancelAnimationFrame(raf);
  };
}

/* ---------- theme ---------- */
export function initTheme(onChange: () => void): Cleanup {
  const btn = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  if (!btn) return () => {};
  const root = document.documentElement;
  const onClick = () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    const apply = () => {
      root.dataset.theme = next;
      try {
        localStorage.setItem('theme', next);
      } catch {
        /* private mode */
      }
      onChange();
    };
    const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (d.startViewTransition && !reduced()) d.startViewTransition(apply);
    else apply();
  };
  btn.addEventListener('click', onClick);
  return () => btn.removeEventListener('click', onClick);
}

/* ---------- gentle 3D tilt ---------- */
export function initTilt(): Cleanup {
  if (reduced() || window.matchMedia('(pointer: coarse)').matches) return () => {};
  const els = qa('[data-tilt]');
  const offs: Cleanup[] = els.map((el) => {
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', `${(x - 0.5) * 8}deg`);
      el.style.setProperty('--rx', `${(0.5 - y) * 8}deg`);
      el.style.setProperty('--gx', `${x * 100}%`);
      el.style.setProperty('--gy', `${y * 100}%`);
    };
    const leave = () => {
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  });
  return () => offs.forEach((f) => f());
}

/* ---------- email: assembled in the browser so bots don't harvest it ---------- */
export function initEmail(): Cleanup {
  const btns = qa<HTMLAnchorElement>('[data-email]');
  let address = '';
  btns.forEach((a) => {
    address = (a.dataset.email || '').split('').reverse().join('');
    a.href = `mailto:${address}`;
    const label = a.querySelector('[data-email-text]');
    if (label) label.textContent = address;
  });
  const copyBtns = qa<HTMLButtonElement>('[data-copy-email]');
  const onCopy = () => address && copyText(address, 'Email address copied');
  copyBtns.forEach((b) => b.addEventListener('click', onCopy));
  return () => copyBtns.forEach((b) => b.removeEventListener('click', onCopy));
}
