/* ==========================================================================
   Particle field engine
   One persistent canvas; a few thousand particles spring towards the target
   points of a "shape". Shapes can be blended (scroll-driven morphs) and the
   region they occupy (the "stage") can be any element on the page.
   ========================================================================== */

export type Frame = { x: number; y: number; w: number; h: number };

export interface Ctx {
  n: number;
  t: number; // ms, global clock
  age: number; // ms since this shape became the primary shape
  seed: Float32Array;
  seed2: Float32Array;
  seed3: Float32Array;
  level: number; // 0..1 (microphone / excitement)
  progress: number; // 0..1, shape specific (e.g. journey drawn on the map)
  active: number; // shape specific index (e.g. active city)
  mx: number; // mouse in shape space
  my: number;
  mouseOn: boolean;
  data: any;
  reduced: boolean;
}

export interface Palette {
  night: boolean;
  text: string;
  dim: string;
  warm: string;
  cool: string;
}

export interface Mapper {
  ox: number;
  oy: number;
  sx: number;
  sy: number;
}

export interface Shape {
  /** design-space aspect (width / height); y spans 0..1 */
  aspect: number;
  /** contain = keep proportions inside the stage; fill = x,y in 0..1 stretched to the stage */
  fit?: 'contain' | 'fill';
  ready?: boolean;
  prepare?: (field: Field) => Promise<void> | void;
  /** write x, y, size, heat (0..1), alpha (0..1) into o */
  point(i: number, c: Ctx, o: Float32Array): void;
  decor?(g: CanvasRenderingContext2D, m: Mapper, c: Ctx, p: Palette, alpha: number): void;
}

type Style = 'night' | 'paper';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.trim().replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makeSprite(rgb: [number, number, number], style: Style, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  const [R, G, B] = rgb;
  if (style === 'night') {
    grad.addColorStop(0, `rgba(255,250,240,1)`);
    grad.addColorStop(0.16, `rgba(${R},${G},${B},1)`);
    grad.addColorStop(0.38, `rgba(${R},${G},${B},0.5)`);
    grad.addColorStop(0.66, `rgba(${R},${G},${B},0.12)`);
    grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  } else {
    grad.addColorStop(0, `rgba(${R},${G},${B},1)`);
    grad.addColorStop(0.5, `rgba(${R},${G},${B},0.95)`);
    grad.addColorStop(0.72, `rgba(${R},${G},${B},0.35)`);
    grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export class Field {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  dpr = 1;
  W = 0;
  H = 0;
  n: number;

  px: Float32Array;
  py: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  sz: Float32Array;
  ht: Float32Array;
  al: Float32Array;
  seed: Float32Array;
  seed2: Float32Array;
  seed3: Float32Array;

  shapes: Record<string, Shape>;
  a = 'scatter';
  b: string | null = null;
  mix = 0;
  aSince = 0;

  stage: Element | null = null;
  stageB: Element | null = null;
  stageMix = 0;
  frame: Frame = { x: 0, y: 0, w: 0, h: 0 };
  frameReady = false;
  rebase = false;
  delta: Frame = { x: 0, y: 0, w: 0, h: 0 };

  style: Style = 'night';
  ink = 0;
  intensity = 0;
  intensityT = 1;
  level = 0;
  levelT = 0;
  progress = 0;
  active = -1;
  data: Record<string, any> = {};

  mouse = { x: -9999, y: -9999, on: false };
  sprites: Record<Style, HTMLCanvasElement[]> = { night: [], paper: [] };
  palette: Record<Style, [number, number, number][]> = { night: [], paper: [] };
  reduced: boolean;
  running = false;
  last = 0;
  clock = 0;
  lastDraw = 0;

  private o = new Float32Array(5);
  private ob = new Float32Array(5);

  constructor(canvas: HTMLCanvasElement, shapes: Record<string, Shape>) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: true })!;
    this.shapes = shapes;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const area = window.innerWidth * window.innerHeight;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.n = Math.round(Math.min(coarse ? 1200 : 2600, Math.max(coarse ? 900 : 1400, area / 520)));

    const n = this.n;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.sz = new Float32Array(n).fill(1);
    this.ht = new Float32Array(n).fill(0.3);
    this.al = new Float32Array(n).fill(0);
    this.seed = new Float32Array(n);
    this.seed2 = new Float32Array(n);
    this.seed3 = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.seed[i] = Math.random();
      this.seed2[i] = Math.random();
      this.seed3[i] = Math.random();
      this.px[i] = Math.random() * window.innerWidth;
      this.py[i] = Math.random() * window.innerHeight;
    }

    this.readPalette();
    this.resize();
    window.addEventListener('resize', () => this.resize(), { passive: true });
    window.addEventListener(
      'pointermove',
      (e) => {
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        this.mouse.on = e.pointerType === 'mouse';
      },
      { passive: true },
    );
    document.addEventListener('pointerleave', () => (this.mouse.on = false));
    window.addEventListener('blur', () => (this.mouse.on = false));
  }

  readPalette() {
    const cs = getComputedStyle(document.documentElement);
    (['night', 'paper'] as Style[]).forEach((s) => {
      const raw = cs.getPropertyValue(`--field-${s}`);
      const cols = raw
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .map(hexToRgb);
      this.palette[s] = cols.length ? cols : [[200, 200, 255]];
      this.sprites[s] = this.palette[s].map((rgb) => makeSprite(rgb, s, 32));
    });
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    Object.values(this.shapes).forEach((s: any) => s.onResize?.(this));
  }

  /* ---------------- public API ---------------- */
  start() {
    if (this.running) return;
    this.running = true;
    const loop = (now: number) => {
      if (!this.running) return;
      this.tick(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private pending: Record<string, Promise<void>> = {};
  ensure(name: string): Promise<void> {
    const s = this.shapes[name];
    if (!s || !s.prepare || s.ready) return Promise.resolve();
    if (!this.pending[name]) {
      this.pending[name] = Promise.resolve(s.prepare(this))
        .catch((e) => console.warn('[field] could not prepare', name, e))
        .then(() => {
          s.ready = true;
        });
    }
    return this.pending[name];
  }

  show(name: string) {
    if (!this.shapes[name]) return;
    this.ensure(name);
    if (this.a !== name || this.b) this.aSince = this.clock;
    this.a = name;
    this.b = null;
    this.mix = 0;
  }

  blend(a: string, b: string | null, m: number) {
    if (a !== this.a) {
      this.aSince = this.clock;
      this.ensure(a);
    }
    if (b) this.ensure(b);
    this.a = a;
    this.b = b;
    this.mix = clamp01(m);
  }

  setStage(el: Element | null, elB: Element | null = null, k = 0) {
    if (el !== this.stage || elB !== this.stageB) this.rebase = true;
    this.stage = el;
    this.stageB = elB;
    this.stageMix = clamp01(k);
  }

  setStyle(s: Style) {
    this.style = s;
  }
  setIntensity(v: number) {
    this.intensityT = v;
  }
  setLevel(v: number) {
    this.levelT = v;
  }
  setProgress(p: number) {
    this.progress = clamp01(p);
  }
  setActive(k: number) {
    this.active = k;
  }
  setData(key: string, value: any) {
    this.data[key] = value;
  }
  /** a little burst: push particles outwards from a point */
  burst(x: number, y: number, power = 14) {
    for (let i = 0; i < this.n; i++) {
      const dx = this.px[i] - x;
      const dy = this.py[i] - y;
      const d = Math.sqrt(dx * dx + dy * dy) + 1;
      const f = (power * (0.4 + this.seed2[i])) / Math.max(1, d / 120);
      this.vx[i] += (dx / d) * f;
      this.vy[i] += (dy / d) * f;
    }
  }

  /* ---------------- internals ---------------- */
  private rectOf(el: Element | null): Frame {
    if (!el || !el.isConnected) return { x: 0, y: 0, w: this.W, h: this.H };
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return { x: 0, y: 0, w: this.W, h: this.H };
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  private mapper(s: Shape, f: Frame): Mapper {
    if (s.fit === 'fill') return { ox: f.x, oy: f.y, sx: f.w, sy: f.h };
    const A = s.aspect;
    const sc = Math.min(f.w / A, f.h);
    return { ox: f.x + (f.w - A * sc) / 2, oy: f.y + (f.h - sc) / 2, sx: sc, sy: sc };
  }

  private ctx(m: Mapper, age: number): Ctx {
    return {
      n: this.n,
      t: this.reduced ? 0 : this.clock,
      age: this.reduced ? 1e9 : age,
      seed: this.seed,
      seed2: this.seed2,
      seed3: this.seed3,
      level: this.level,
      progress: this.progress,
      active: this.active,
      mx: (this.mouse.x - m.ox) / m.sx,
      my: (this.mouse.y - m.oy) / m.sy,
      mouseOn: this.mouse.on && !this.reduced,
      data: this.data,
      reduced: this.reduced,
    };
  }

  private palFor(style: Style): Palette {
    const night = style === 'night';
    return night
      ? { night, text: 'rgba(238,232,220,0.78)', dim: 'rgba(238,232,220,0.42)', warm: '#ffd27a', cool: '#8e88ff' }
      : { night, text: 'rgba(18,24,41,0.78)', dim: 'rgba(18,24,41,0.42)', warm: '#8f520a', cool: '#4a42d6' };
  }

  private tick(now: number) {
    const raw = this.last ? now - this.last : 16.7;
    this.last = now;
    const dt = Math.min(raw, 50);
    this.clock += dt;
    const f = dt / 16.667;

    if (this.reduced && now - this.lastDraw < 90) return;
    this.lastDraw = now;

    // smoothed scalars
    const ease = (k: number) => 1 - Math.pow(1 - k, f);
    this.level = lerp(this.level, this.levelT, ease(0.18));
    this.intensity = lerp(this.intensity, this.intensityT, ease(this.reduced ? 1 : 0.06));
    this.ink = lerp(this.ink, this.style === 'paper' ? 1 : 0, ease(this.reduced ? 1 : 0.08));
    if (Math.abs(this.ink - Math.round(this.ink)) < 0.002) this.ink = Math.round(this.ink);

    // stage frame: follows its element exactly while scrolling; when the
    // stage element changes, the old frame glides into the new one.
    if (this.stage && !this.stage.isConnected) {
      this.stage = null;
      this.rebase = true;
    }
    if (this.stageB && !this.stageB.isConnected) {
      this.stageB = null;
      this.rebase = true;
    }
    let target = this.rectOf(this.stage);
    if (this.stageB && this.stageMix > 0) {
      const b = this.rectOf(this.stageB);
      const k = smooth(this.stageMix);
      target = { x: lerp(target.x, b.x, k), y: lerp(target.y, b.y, k), w: lerp(target.w, b.w, k), h: lerp(target.h, b.h, k) };
    }
    if (!this.frameReady) {
      this.frame = target;
      this.frameReady = true;
      this.rebase = false;
    }
    if (this.rebase) {
      this.rebase = false;
      if (!this.reduced) {
        this.delta = { x: this.frame.x - target.x, y: this.frame.y - target.y, w: this.frame.w - target.w, h: this.frame.h - target.h };
      }
    }
    const kd = this.reduced ? 0 : Math.pow(0.91, f);
    const d = this.delta;
    d.x *= kd;
    d.y *= kd;
    d.w *= kd;
    d.h *= kd;
    const nf = { x: target.x + d.x, y: target.y + d.y, w: target.w + d.w, h: target.h + d.h };
    // carry the particles along with the frame (scrolling), so shapes never smear
    const fdx = nf.x - this.frame.x;
    const fdy = nf.y - this.frame.y;
    this.frame = nf;
    if ((fdx !== 0 || fdy !== 0) && Math.abs(fdx) < this.W && Math.abs(fdy) < this.H * 2) {
      for (let i = 0; i < this.n; i++) {
        this.px[i] += fdx;
        this.py[i] += fdy;
      }
    }

    const shapeA = this.pick(this.a);
    const shapeB = this.b ? this.pick(this.b) : null;
    const mA = this.mapper(shapeA, this.frame);
    const mB = shapeB ? this.mapper(shapeB, this.frame) : mA;
    const cA = this.ctx(mA, this.clock - this.aSince);
    const cB = shapeB ? this.ctx(mB, this.clock) : cA;

    const n = this.n;
    const o = this.o;
    const ob = this.ob;
    const mix = this.mix;
    const damp = Math.pow(0.8, f);
    const R = 110;
    const mouseOn = this.mouse.on && !this.reduced;
    const mxp = this.mouse.x;
    const myp = this.mouse.y;

    for (let i = 0; i < n; i++) {
      shapeA.point(i, cA, o);
      let tx = mA.ox + o[0] * mA.sx;
      let ty = mA.oy + o[1] * mA.sy;
      let ts = o[2];
      let th = o[3];
      let ta = o[4];
      if (shapeB && mix > 0) {
        shapeB.point(i, cB, ob);
        // staggered morph: particles leave in waves
        const s = this.seed[i] * 0.4;
        const mi = smooth(clamp01((mix - s) / 0.6));
        // curved flight: lift particles mid-morph
        const arc = Math.sin(mi * Math.PI) * (this.seed3[i] - 0.5) * 0.25 * this.frame.h;
        tx = lerp(tx, mB.ox + ob[0] * mB.sx, mi);
        ty = lerp(ty, mB.oy + ob[1] * mB.sy, mi) + arc;
        ts = lerp(ts, ob[2], mi);
        th = lerp(th, ob[3], mi);
        ta = lerp(ta, ob[4], mi);
      }

      if (this.reduced) {
        this.px[i] = tx;
        this.py[i] = ty;
      } else {
        const k = (0.035 + this.seed2[i] * 0.05) * f;
        this.vx[i] = (this.vx[i] + (tx - this.px[i]) * k) * damp;
        this.vy[i] = (this.vy[i] + (ty - this.py[i]) * k) * damp;
        if (mouseOn) {
          const dx = this.px[i] - mxp;
          const dy = this.py[i] - myp;
          const d2 = dx * dx + dy * dy;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) + 0.001;
            const push = (1 - d / R) * (1 - d / R) * 2.4 * f;
            this.vx[i] += (dx / d) * push;
            this.vy[i] += (dy / d) * push;
          }
        }
        this.px[i] += this.vx[i] * f;
        this.py[i] += this.vy[i] * f;
      }
      const kk = this.reduced ? 1 : 0.12 * f;
      this.sz[i] += (ts - this.sz[i]) * Math.min(1, kk);
      this.ht[i] += (th - this.ht[i]) * Math.min(1, kk);
      this.al[i] += (ta - this.al[i]) * Math.min(1, kk);
    }

    this.draw(shapeA, shapeB, mA, mB, cA, cB);
  }

  private pick(name: string): Shape {
    const s = this.shapes[name];
    if (!s || s.ready === false) return this.shapes.scatter;
    return s;
  }

  private draw(sA: Shape, sB: Shape | null, mA: Mapper, mB: Mapper, cA: Ctx, cB: Ctx) {
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    if (this.intensity < 0.005) return;

    const passes: [Style, number][] = [];
    if (this.ink < 1) passes.push(['night', 1 - this.ink]);
    if (this.ink > 0) passes.push(['paper', this.ink]);

    const n = this.n;
    const H = this.H;
    const W = this.W;
    for (const [style, pa] of passes) {
      const sprites = this.sprites[style];
      const last = sprites.length - 1;
      const night = style === 'night';
      g.globalCompositeOperation = night ? 'lighter' : 'source-over';
      const base = night ? 4 : 2;
      const amul = pa * this.intensity * (night ? 0.9 : 0.78);
      for (let i = 0; i < n; i++) {
        const x = this.px[i];
        const y = this.py[i];
        if (y < -20 || y > H + 20 || x < -20 || x > W + 20) continue;
        const a = this.al[i] * amul;
        if (a < 0.01) continue;
        const r = base * this.sz[i];
        const h = this.ht[i];
        const idx = h <= 0 ? 0 : h >= 1 ? last : Math.round(h * last);
        g.globalAlpha = a > 1 ? 1 : a;
        g.drawImage(sprites[idx], x - r, y - r, r * 2, r * 2);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    const style: Style = this.ink > 0.5 ? 'paper' : 'night';
    const pal = this.palFor(style);
    const mixed = sB ? smooth(clamp01((this.mix - 0.45) / 0.5)) : 0;
    if (sA.decor) {
      const al = (sB ? 1 - smooth(clamp01(this.mix / 0.5)) : 1) * this.intensity;
      if (al > 0.01) sA.decor(g, mA, cA, pal, al);
    }
    if (sB && sB.decor && mixed > 0.01) sB.decor(g, mB, cB, pal, mixed * this.intensity);
  }
}
