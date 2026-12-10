/* ==========================================================================
   Shapes: the forms the particles take.
   Each point() writes [x, y, size, heat, alpha] for particle i.
   Design space: y in 0..1, x in 0..aspect (or 0..1 for fit: 'fill').
   ========================================================================== */
import type { Shape, Ctx, Mapper, Palette } from './engine';

const TAU = Math.PI * 2;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const gauss = (x: number, mu: number, s: number) => Math.exp(-((x - mu) * (x - mu)) / (2 * s * s));
const frac = (x: number) => x - Math.floor(x);
const hash = (n: number) => frac(Math.sin(n * 127.1 + 311.7) * 43758.5453);
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const GOLD = 0.6180339887;
function vnoise(x: number) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash(i), hash(i + 1), u);
}
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function set(o: Float32Array, x: number, y: number, s: number, h: number, a: number) {
  o[0] = x;
  o[1] = y;
  o[2] = s;
  o[3] = h;
  o[4] = a;
}

/* ---------- decor helpers ---------- */
const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const SANS = '"IBM Plex Sans Variable", "Segoe UI", system-ui, sans-serif';
const SERIF = '"Fraunces Variable", Georgia, serif';
const fs = (m: Mapper, k: number, lo = 9, hi = 15) => Math.max(lo, Math.min(hi, m.sy * k));
function txt(
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  color: string,
  size: number,
  font = MONO,
  align: CanvasTextAlign = 'left',
  alpha = 1,
  weight = 400,
) {
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
}
function seg(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, alpha: number, dash?: number[]) {
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.lineWidth = 1;
  g.setLineDash(dash ?? []);
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  g.setLineDash([]);
}
const X = (m: Mapper, x: number) => m.ox + x * m.sx;
const Y = (m: Mapper, y: number) => m.oy + y * m.sy;

/* ---------- text → point clouds ---------- */
type Cloud = { pts: Float32Array; m: number; w: number; top: number; bottom: number };

function fallbackCloud(): Cloud {
  const m = 500;
  const pts = new Float32Array(m * 2);
  const r = rng(3);
  for (let k = 0; k < m; k++) {
    const a = r() * TAU;
    const d = Math.sqrt(r()) * 0.35;
    pts[k * 2] = Math.cos(a) * d;
    pts[k * 2 + 1] = Math.sin(a) * d;
  }
  return { pts, m, w: 0.7, top: -0.35, bottom: 0.35 };
}

/** Render text and sample its ink. Coordinates are in em, x centred on the ink,
 *  y measured from a shared reference line (baseline - 0.32em) so several words align. */
export async function sampleText(text: string, family: string, weight = 400, size = 180, step = 3): Promise<Cloud> {
  try {
    await document.fonts.load(`${weight} ${size}px "${family}"`, text);
  } catch {
    /* fall back to whatever the browser has */
  }
  const W = Math.ceil(size * (text.length * 0.95 + 1.4));
  const H = Math.ceil(size * 2.2);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return fallbackCloud();
  const base = H * 0.64;
  g.font = `${weight} ${size}px "${family}", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#000';
  g.fillText(text, W / 2, base);
  const d = g.getImageData(0, 0, W, H).data;
  const xs: number[] = [];
  const ys: number[] = [];
  let x0 = W,
    x1 = 0,
    y0 = H,
    y1 = 0;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (d[(y * W + x) * 4 + 3] > 110) {
        xs.push(x);
        ys.push(y);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const m = xs.length;
  if (m < 20) return fallbackCloud();
  const cx = (x0 + x1) / 2;
  const cy = base - size * 0.32;
  const order = Array.from({ length: m }, (_, k) => k);
  const r = rng(m);
  for (let k = m - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [order[k], order[j]] = [order[j], order[k]];
  }
  const pts = new Float32Array(m * 2);
  for (let k = 0; k < m; k++) {
    pts[k * 2] = (xs[order[k]] - cx) / size;
    pts[k * 2 + 1] = (ys[order[k]] - cy) / size;
  }
  return { pts, m, w: (x1 - x0) / size, top: (y0 - cy) / size, bottom: (y1 - cy) / size };
}

/** Lay out clouds on one row. Returns the scale (design units per em) and each cloud's centre. */
function rowLayout(clouds: Cloud[], order: number[], width: number, height: number, gapEm: number, cx: number) {
  const total = order.reduce((s, k) => s + clouds[k].w, 0) + gapEm * (order.length - 1);
  const ext = Math.max(...clouds.map((c) => Math.max(-c.top, c.bottom))) * 2;
  const S = Math.min(width / total, height / ext);
  const centers: number[] = new Array(clouds.length).fill(cx);
  let x = cx - (total * S) / 2;
  for (const k of order) {
    centers[k] = x + (clouds[k].w * S) / 2;
    x += clouds[k].w * S + gapEm * S;
  }
  return { S, centers };
}

/* ==========================================================================
   scatter: a loose cloud (used between pages)
   ========================================================================== */
const scatter: Shape = {
  aspect: 1,
  fit: 'fill',
  point(i, c, o) {
    const t = c.t * 0.00006;
    set(
      o,
      c.seed[i] + Math.sin(t * 3 + c.seed3[i] * TAU) * 0.03,
      c.seed2[i] + Math.cos(t * 2 + c.seed[i] * TAU) * 0.03,
      0.45 + c.seed3[i] * 0.6,
      c.seed3[i],
      0.25 + 0.35 * c.seed2[i],
    );
  },
};

/* ==========================================================================
   wave: a speech waveform (hero). Mouse and microphone excite it.
   ========================================================================== */
const wave: Shape = {
  aspect: 1,
  fit: 'fill',
  point(i, c, o) {
    const u = (i + c.seed[i]) / c.n;
    const t = c.t * 0.001;
    const edge = Math.pow(Math.sin(Math.PI * u), 0.65);
    let env = 0.1 + 0.9 * Math.pow(vnoise(u * 8 - t * 0.45), 2.1) * (0.5 + 0.5 * vnoise(u * 21 + t * 0.8));
    env *= 1 + c.level * 2.4;
    if (c.mouseOn && c.my > -1.5 && c.my < 2.5) env += 0.6 * gauss(u, c.mx, 0.045);
    env = Math.min(env * edge, 1.15);
    if (c.seed3[i] < 0.66) {
      const w = 0.7 * Math.sin(TAU * u * 30 - t * 2.4) + 0.3 * Math.sin(TAU * u * 71 + t * 3.7);
      set(o, u, 0.5 - 0.5 * env * w, 0.7 + env * 0.55, 0.12 + env * 0.8, 0.5 + 0.5 * Math.min(1, env));
    } else {
      const v = c.seed2[i] * 2 - 1;
      set(o, u, 0.5 + 0.5 * env * v, 0.5, 0.08 + env * 0.6, 0.14 + 0.22 * Math.min(1, env));
    }
  },
};

/* ==========================================================================
   spectrogram: time × frequency, syllables drifting past
   ========================================================================== */
const VOWELS = [
  [0.19, 0.33, 0.65], // a
  [0.075, 0.575, 0.75], // i
  [0.09, 0.2, 0.6], // u
  [0.11, 0.5, 0.68], // e
  [0.125, 0.225, 0.62], // o
];
const spectrogram: Shape = {
  aspect: 1.3,
  point(i, c, o) {
    const A = 1.3;
    const cols = Math.max(24, Math.round(Math.sqrt(c.n * A * 0.97)));
    const rows = Math.floor((c.n * 0.97) / cols);
    if (i >= cols * rows) {
      set(o, c.seed[i] * A, c.seed2[i], 0.4, 0.05, 0.08);
      return;
    }
    const col = i % cols;
    const row = Math.floor(i / cols);
    const tx = col / (cols - 1);
    const fy = (row + 0.5) / rows;
    const tt = tx * 2.3 + c.t * 0.00017;
    const sIdx = Math.floor(tt);
    const p = tt - sIdx;
    const V = VOWELS[Math.floor(hash(sIdx * 1.7) * 5)];
    let e = 0;
    if (p < 0.1) {
      e = (fy > 0.22 ? 0.7 : 0.15) * hash(col * 13.1 + row * 7.7 + sIdx) * smooth(p / 0.02);
    } else if (p < 0.84) {
      const q = (p - 0.1) / 0.74;
      const env = smooth(q / 0.12) * smooth((1 - q) / 0.22);
      const F1 = lerp(0.05, V[0], smooth(q / 0.25));
      const F2 = lerp(0.36, V[1], smooth(q / 0.3));
      const harm = 0.68 + 0.32 * Math.cos(fy * TAU * 21);
      e =
        env *
        harm *
        (gauss(fy, F1, 0.042) + 0.85 * gauss(fy, F2, 0.045) + 0.6 * gauss(fy, V[2], 0.042) + 0.25 * gauss(fy, 0.86, 0.06) + 0.5 * gauss(fy, 0.015, 0.025));
    }
    e += 0.07 * hash(col * 3.3 + row * 1.7 + Math.floor(c.t * 0.004));
    e = clamp01(e);
    set(o, tx * A, 1 - fy, 0.55 + e * 1.1, clamp01(e * 1.15), clamp01(0.1 + e * 1.2));
  },
  decor(g, m, _c, p, a) {
    const s = fs(m, 0.035);
    seg(g, X(m, -0.035), Y(m, 0), X(m, -0.035), Y(m, 1), p.dim, a * 0.6);
    for (let k = 0; k <= 4; k++) {
      const y = Y(m, 1 - k / 4);
      seg(g, X(m, -0.05), y, X(m, -0.035), y, p.dim, a * 0.6);
      txt(g, k === 4 ? '4 kHz' : String(k), X(m, -0.06), y, p.dim, s, MONO, 'right', a);
    }
    txt(g, 'time →', X(m, 1.3), Y(m, 1) + s * 1.4, p.dim, s, MONO, 'right', a);
  },
};

/* ==========================================================================
   syllables: French "jury", stress moving between syllables, F0 above
   ========================================================================== */
const SYL_X = [0.5, 1.1];
const stressPhase = (c: Ctx) => (c.reduced ? 1 : 0.5 + 0.5 * Math.tanh(3.2 * Math.sin((c.t * TAU) / 8000)));
const syllables: Shape = {
  aspect: 1.6,
  point(i, c, o) {
    const s2 = stressPhase(c);
    if (c.seed3[i] < 0.7) {
      const k = i & 1;
      const w = k ? s2 : 1 - s2;
      const R = 0.16 * (0.8 + 0.5 * w);
      const ang = c.seed[i] * TAU + c.t * 0.00022 * (k ? 1 : -1);
      const rad = Math.sqrt(c.seed2[i]) * R;
      set(o, SYL_X[k] + Math.cos(ang) * rad * 1.15, 0.63 + Math.sin(ang) * rad * (0.85 + 0.3 * w), 0.65 + 0.55 * w, 0.12 + 0.88 * w, 0.4 + 0.55 * w);
    } else {
      const x = 0.14 + c.seed[i] * 1.32;
      const peak = lerp(SYL_X[0], SYL_X[1], s2);
      const b = gauss(x, peak, 0.15);
      set(o, x, 0.3 - 0.17 * b + 0.05 * (x - 0.8) + (c.seed2[i] - 0.5) * 0.008, 0.7 + 0.4 * b, 0.55 + 0.45 * b, 0.85);
    }
  },
  decor(g, m, c, p, a) {
    const s2 = stressPhase(c);
    const base = fs(m, 0.07, 14, 26);
    ['ʒy', 'ʁi'].forEach((sy, k) => {
      const w = k ? s2 : 1 - s2;
      txt(g, sy, X(m, SYL_X[k]), Y(m, 0.93), w > 0.5 ? p.warm : p.text, base * (0.85 + 0.35 * w), SANS, 'center', a * (0.55 + 0.45 * w), w > 0.5 ? 500 : 400);
    });
    txt(g, s2 > 0.5 ? '/ʒy.ˈʁi/' : '/ˈʒy.ʁi/', X(m, 0.04), Y(m, 0.06), p.text, fs(m, 0.045, 11, 16), SANS, 'left', a);
    txt(g, 'F0', X(m, 0.04), Y(m, 0.32), p.dim, fs(m, 0.035), MONO, 'left', a);
  },
};

/* ==========================================================================
   root: the Arabic root k-t-b, with its "pattern" circling it
   ========================================================================== */
let rootClouds: Cloud[] | null = null;
let rootLayout: { S: number; centers: number[] } | null = null;
const ROOT_A = 1.5;
const root: Shape = {
  aspect: ROOT_A,
  ready: false,
  async prepare() {
    rootClouds = await Promise.all(['ك', 'ت', 'ب'].map((ch) => sampleText(ch, 'Amiri', 400, 220, 3)));
    // right to left: ك on the right
    rootLayout = rowLayout(rootClouds, [2, 1, 0], 1.12, 0.6, 0.32, ROOT_A / 2);
  },
  point(i, c, o) {
    const clouds = rootClouds;
    const L = rootLayout;
    if (!clouds || !L) return scatter.point(i, c, o);
    const t = c.t;
    if (c.seed3[i] < 0.7) {
      const k = i % 3;
      const cl = clouds[k];
      const j = (Math.floor(i / 3) % cl.m) * 2;
      const bob = Math.sin(t * 0.0011 + k * 2.1) * 0.012;
      set(o, L.centers[k] + cl.pts[j] * L.S, 0.5 + cl.pts[j + 1] * L.S + bob, 0.85, 0.8 + 0.2 * c.seed2[i], 0.92);
    } else {
      const ang = c.seed[i] * TAU + t * 0.00022;
      const wob = 1 + 0.045 * Math.sin(ang * 3 - t * 0.0014);
      const glow = 0.5 + 0.5 * Math.sin(ang * 3 + t * 0.001);
      set(o, ROOT_A / 2 + Math.cos(ang) * 0.68 * wob, 0.48 + Math.sin(ang) * 0.4 * wob, 0.5 + 0.3 * glow, 0.15 + 0.3 * glow, 0.22 + 0.25 * glow);
    }
  },
  decor(g, m, _c, p, a) {
    const L = rootLayout;
    if (!L) return;
    const s = fs(m, 0.045, 11, 16);
    ['k', 't', 'b'].forEach((tr, k) => txt(g, tr, X(m, L.centers[k]), Y(m, 0.84), p.warm, s, MONO, 'center', a));
    txt(g, '√ k-t-b · “writing”', X(m, ROOT_A / 2), Y(m, 0.97), p.dim, fs(m, 0.035), MONO, 'center', a);
  },
};

/* ==========================================================================
   lexicon: activation of competing words over time (a cohort race)
   ========================================================================== */
const CANDS = [
  { w: 'captain', peak: 0.92, d: 9 },
  { w: 'captive', peak: 0.6, d: 0.74 },
  { w: 'capital', peak: 0.54, d: 0.52 },
  { w: 'cap', peak: 0.46, d: 0.42 },
  { w: 'capsule', peak: 0.4, d: 0.36 },
  { w: 'cat', peak: 0.32, d: 0.26 },
];
function activation(k: number, tau: number) {
  if (k === 0) return 0.04 + 0.4 * sig((tau - 0.18) / 0.05) + 0.48 * sig((tau - 0.55) / 0.07);
  const C = CANDS[k];
  return 0.04 + C.peak * sig((tau - 0.18) / 0.05) * (1 - sig((tau - C.d) / 0.045));
}
const LX0 = 0.12,
  LX1 = 1.38,
  LYT = 0.12,
  LYB = 0.86;
const sweepOf = (c: Ctx, period: number, until: number) => (c.reduced ? 1 : smooth(((c.t % period) / period) / until));
const lexicon: Shape = {
  aspect: 1.5,
  point(i, c, o) {
    const sweep = sweepOf(c, 7000, 0.72);
    const k = c.seed3[i] < 0.3 ? 0 : 1 + (i % 5);
    const tau = c.seed[i];
    const al = tau > sweep ? 0 : k === 0 ? 0.95 : 0.7;
    const act = activation(k, tau);
    const head = sweep - tau < 0.025 ? 1 : 0;
    set(
      o,
      LX0 + tau * (LX1 - LX0),
      LYB - act * (LYB - LYT) + (c.seed2[i] - 0.5) * 0.012,
      (k === 0 ? 1 : 0.7) + head * 0.5,
      k === 0 ? 1 : 0.08 + 0.07 * k,
      al,
    );
  },
  decor(g, m, c, p, a) {
    const sweep = sweepOf(c, 7000, 0.72);
    const s = fs(m, 0.035);
    seg(g, X(m, LX0), Y(m, LYB + 0.02), X(m, LX1), Y(m, LYB + 0.02), p.dim, a * 0.6);
    seg(g, X(m, LX0), Y(m, LYB + 0.02), X(m, LX0), Y(m, LYT - 0.04), p.dim, a * 0.6);
    txt(g, 'activation', X(m, LX0), Y(m, LYT - 0.08), p.dim, s, MONO, 'left', a);
    txt(g, 'time from word onset →', X(m, LX1), Y(m, LYB + 0.08), p.dim, s, MONO, 'right', a);
    const heard = 'captain'.slice(0, Math.max(1, Math.ceil(sweep * 7)));
    txt(g, `heard: “${heard}${sweep < 1 ? '…' : ''}”`, X(m, LX1), Y(m, LYT - 0.08), p.text, fs(m, 0.042, 10, 15), MONO, 'right', a);
    const edge = X(m, lexicon.aspect);
    CANDS.forEach((C, k) => {
      const act = activation(k, sweep);
      const head = X(m, LX0 + sweep * (LX1 - LX0));
      const y = Y(m, LYB - act * (LYB - LYT));
      const vis = clamp01(act * 3 - 0.2);
      const size = k === 0 ? s * 1.2 : s;
      const weight = k === 0 ? 500 : 400;
      g.font = `${weight} ${size}px ${MONO}`;
      // near the right edge (narrow screens), put the label above the curve instead
      const flip = head + 8 + g.measureText(C.w).width > edge;
      txt(g, C.w, flip ? head : head + 8, flip ? y - size * 1.1 : y, k === 0 ? p.warm : p.text, size, MONO, flip ? 'right' : 'left', a * vis * (k === 0 ? 1 : 0.75), weight);
    });
  },
};

/* ==========================================================================
   erp: standard vs deviant, the mismatch negativity between them
   ========================================================================== */
const erpStd = (ms: number) => -1.6 * gauss(ms, 100, 22) + 1.8 * gauss(ms, 190, 40) + 0.6 * gauss(ms, 330, 70);
const erpDev = (ms: number) => erpStd(ms) - 3.0 * gauss(ms, 175, 38) + 1.4 * gauss(ms, 300, 45);
const ex = (ms: number) => 0.12 + ((ms + 100) / 700) * 1.28;
const ey = (v: number) => 0.46 + v * 0.12;
const erp: Shape = {
  aspect: 1.5,
  point(i, c, o) {
    const sweep = -100 + 700 * sweepOf(c, 7500, 0.75);
    const r = c.seed3[i];
    const noise = c.reduced ? 0 : 0.006 * Math.sin(c.t * 0.011 + i * 1.3);
    if (r < 0.76) {
      const dev = r >= 0.38;
      const ms = -100 + c.seed[i] * 700;
      const al = ms > sweep ? 0 : dev ? 0.9 : 0.7;
      const v = dev ? erpDev(ms) : erpStd(ms);
      set(o, ex(ms), ey(v) + noise + (c.seed2[i] - 0.5) * 0.008, dev ? 0.95 : 0.75, dev ? 0.92 : 0.12, al);
    } else {
      const ms = 110 + c.seed[i] * 140;
      const vis = ms <= sweep ? 1 : 0;
      set(o, ex(ms), lerp(ey(erpStd(ms)), ey(erpDev(ms)), c.seed2[i]), 0.55, 0.6, 0.38 * vis);
    }
  },
  decor(g, m, _c, p, a) {
    const s = fs(m, 0.035);
    seg(g, X(m, ex(-100)), Y(m, ey(0)), X(m, ex(600)), Y(m, ey(0)), p.dim, a * 0.55);
    seg(g, X(m, ex(0)), Y(m, ey(-2.6)), X(m, ex(0)), Y(m, ey(2.6)), p.dim, a * 0.55);
    [0, 200, 400, 600].forEach((ms) => {
      seg(g, X(m, ex(ms)), Y(m, ey(0)) - 3, X(m, ex(ms)), Y(m, ey(0)) + 3, p.dim, a * 0.55);
      txt(g, ms === 600 ? '600 ms' : String(ms), X(m, ex(ms)), Y(m, ey(0)) + s * 1.3, p.dim, s, MONO, 'center', a);
    });
    txt(g, '−2 µV', X(m, ex(0)) - 6, Y(m, ey(-2)), p.dim, s, MONO, 'right', a);
    txt(g, 'MMN', X(m, ex(178)), Y(m, ey(erpDev(178)) - 0.08), p.warm, fs(m, 0.045, 11, 16), MONO, 'center', a, 500);
    const lx = X(m, ex(430));
    const ly = Y(m, 0.82);
    seg(g, lx, ly, lx + 18, ly, p.cool, a);
    txt(g, 'standard', lx + 24, ly, p.dim, s, MONO, 'left', a);
    seg(g, lx, ly + s * 1.6, lx + 18, ly + s * 1.6, p.warm, a);
    txt(g, 'deviant', lx + 24, ly + s * 1.6, p.dim, s, MONO, 'left', a);
  },
};

/* ==========================================================================
   staff: a melody on a stave, and the pitch contour it shares with speech
   ========================================================================== */
const MELODIES = [
  [2, 4, 5, 4, 7, 6, 4, 2, 3],
  [4, 5, 7, 9, 8, 6, 5, 4, 2],
  [1, 3, 2, 5, 4, 6, 7, 5, 4],
];
const noteX = (j: number) => 0.2 + j * 0.15;
const noteY = (pos: number) => 0.66 - pos * 0.04;
function melodyAt(c: Ctx) {
  return MELODIES[c.reduced ? 0 : Math.floor(c.t / 3400) % MELODIES.length];
}
function contourAt(mel: number[], x: number) {
  const f = clamp01((x - 0.2) / 1.2) * 8;
  const j = Math.min(7, Math.floor(f));
  const u = f - j;
  const w = (1 - Math.cos(Math.PI * u)) / 2;
  return lerp(noteY(mel[j]), noteY(mel[j + 1]), w) - 0.13;
}
const staff: Shape = {
  aspect: 1.6,
  point(i, c, o) {
    const mel = melodyAt(c);
    const r = c.seed3[i];
    if (r < 0.38) {
      const line = i % 5;
      set(o, 0.06 + c.seed[i] * 1.48, noteY(line * 2), 0.55, 0.08, 0.42);
    } else if (r < 0.7) {
      const j = i % 9;
      const ang = c.seed[i] * TAU;
      const rad = Math.sqrt(c.seed2[i]);
      const ux = Math.cos(ang) * rad * 0.034;
      const uy = Math.sin(ang) * rad * 0.023;
      const ca = Math.cos(-0.35);
      const sa = Math.sin(-0.35);
      set(o, noteX(j) + ux * ca - uy * sa, noteY(mel[j]) + ux * sa + uy * ca, 0.8, 0.45, 0.9);
    } else if (r < 0.79) {
      const j = i % 9;
      const up = mel[j] < 5;
      const sx = noteX(j) + (up ? 0.03 : -0.03);
      const y0 = noteY(mel[j]);
      set(o, sx, y0 + (up ? -1 : 1) * c.seed[i] * 0.22, 0.55, 0.35, 0.75);
    } else {
      const x = 0.16 + c.seed[i] * 1.28;
      set(o, x, contourAt(mel, x) + (c.seed2[i] - 0.5) * 0.008, 0.8, 0.95, 0.85);
    }
  },
  decor(g, m, c, p, a) {
    const mel = melodyAt(c);
    txt(g, 'pitch contour', X(m, 1.46), Y(m, contourAt(mel, 1.4)) - 14, p.warm, fs(m, 0.035), MONO, 'right', a);
  },
};

/* ==========================================================================
   stream: a continuous syllable stream; transitional probabilities reveal words
   ========================================================================== */
const SYL_WORDS = [
  ['tu', 'pi', 'ro'],
  ['go', 'la', 'bu'],
  ['bi', 'da', 'ku'],
  ['pa', 'do', 'ti'],
];
const STREAM = (() => {
  const r = rng(7);
  const out: { syl: string; word: number; pos: number }[] = [];
  let prev = -1;
  for (let k = 0; k < 90; k++) {
    let w;
    do w = Math.floor(r() * 4);
    while (w === prev);
    prev = w;
    for (let s = 0; s < 3; s++) out.push({ syl: SYL_WORDS[w][s], word: w, pos: s });
  }
  return out;
})();
const ST_A = 1.8;
const ST_GAP = 0.19;
const ST_SLOTS = 11;
const WORD_HEAT = [0.05, 0.4, 0.7, 0.98];
const stFade = (x: number) => smooth(x / 0.18) * smooth((ST_A - x) / 0.18);
function streamPos(c: Ctx) {
  return c.reduced ? 0 : c.t * 0.00042;
}
const stream: Shape = {
  aspect: ST_A,
  point(i, c, o) {
    const P = streamPos(c);
    const base = Math.floor(P);
    const fr = P - base;
    const sx = (k: number) => 0.06 + (k - fr) * ST_GAP;
    const L = STREAM.length;
    if (c.seed3[i] < 0.62) {
      const k = i % (ST_SLOTS + 1);
      const e = STREAM[(base + k) % L];
      const x = sx(k);
      const ang = c.seed[i] * TAU;
      const rad = Math.sqrt(c.seed2[i]) * 0.045;
      set(o, x + Math.cos(ang) * rad, 0.6 + Math.sin(ang) * rad, 0.75, WORD_HEAT[e.word], 0.85 * stFade(x));
    } else {
      const k = i % ST_SLOTS;
      const e0 = STREAM[(base + k) % L];
      const e1 = STREAM[(base + k + 1) % L];
      const within = e0.word === e1.word && e1.pos === e0.pos + 1;
      const u = c.seed[i];
      const x = lerp(sx(k) + 0.045, sx(k + 1) - 0.045, u);
      const h = within ? 0.17 : 0.045;
      set(o, x, 0.53 - h * Math.sin(Math.PI * u), within ? 0.65 : 0.45, within ? WORD_HEAT[e0.word] : 0, (within ? 0.75 : 0.14) * stFade(x));
    }
  },
  decor(g, m, c, p, a) {
    const P = streamPos(c);
    const base = Math.floor(P);
    const fr = P - base;
    const s = fs(m, 0.05, 11, 17);
    for (let k = 0; k <= ST_SLOTS; k++) {
      const x = 0.06 + (k - fr) * ST_GAP;
      const f = stFade(x);
      if (f < 0.02) continue;
      const e = STREAM[(base + k) % STREAM.length];
      txt(g, e.syl, X(m, x), Y(m, 0.78), p.text, s, MONO, 'center', a * f);
      if (k < ST_SLOTS) {
        const e1 = STREAM[(base + k + 1) % STREAM.length];
        const within = e0Within(e, e1);
        const mx = x + ST_GAP / 2;
        txt(g, within ? '1.0' : '.33', X(m, mx), Y(m, within ? 0.31 : 0.44), within ? p.warm : p.dim, fs(m, 0.03), MONO, 'center', a * stFade(mx) * (within ? 0.9 : 0.7));
      }
    }
    txt(g, 'transitional probability', X(m, 0.06), Y(m, 0.12), p.dim, fs(m, 0.032), MONO, 'left', a);
  },
};
function e0Within(e0: { word: number; pos: number }, e1: { word: number; pos: number }) {
  return e0.word === e1.word && e1.pos === e0.pos + 1;
}

/* ==========================================================================
   rhythm: a regular and an irregular sequence, lit by a moving cursor
   ========================================================================== */
const REG = Array.from({ length: 10 }, (_, k) => 0.18 + k * 0.135);
const IRR = (() => {
  const r = rng(11);
  const gaps = Array.from({ length: 9 }, () => 0.5 + r() * 1.0);
  const sum = gaps.reduce((s, x) => s + x, 0);
  const out = [0.18];
  gaps.forEach((gp) => out.push(out[out.length - 1] + (gp / sum) * (REG[9] - REG[0])));
  return out;
})();
const RY = [0.33, 0.72];
const cursorOf = (c: Ctx) => (c.reduced ? -1 : 0.05 + 1.55 * frac(c.t / 5200));
const rhythm: Shape = {
  aspect: 1.6,
  point(i, c, o) {
    const cx = cursorOf(c);
    if (c.seed3[i] < 0.8) {
      const e = i % 20;
      const row = e < 10 ? 0 : 1;
      const exx = row ? IRR[e - 10] : REG[e];
      const f = cx >= exx ? Math.exp(-(cx - exx) / 0.06) : 0;
      const h = 0.05 + 0.16 * f;
      set(o, exx + (c.seed[i] - 0.5) * 0.018, RY[row] + (c.seed2[i] - 0.5) * 2 * h, 0.7 + 0.6 * f, (row ? 0.08 : 0.3) + 0.7 * f, 0.45 + 0.5 * f);
    } else {
      const row = i & 1;
      set(o, 0.1 + c.seed[i] * 1.42, RY[row], 0.45, 0.05, 0.16);
    }
  },
  decor(g, m, c, p, a) {
    const s = fs(m, 0.035);
    txt(g, 'regular', X(m, 0.1), Y(m, RY[0] - 0.17), p.dim, s, MONO, 'left', a);
    txt(g, 'irregular', X(m, 0.1), Y(m, RY[1] - 0.17), p.dim, s, MONO, 'left', a);
    const cx = cursorOf(c);
    if (cx > 0 && cx < 1.55) seg(g, X(m, cx), Y(m, 0.14), X(m, cx), Y(m, 0.9), p.warm, a * 0.35, [3, 4]);
  },
};

/* ==========================================================================
   wordorder: Czech "chirurg varuje pacienta" ↔ "pacienta varuje chirurg";
   the case ending (-a, accusative) decides who does what, not the position
   ========================================================================== */
const WO_A = 2.6;
const WO_WORDS = ['chirurg', 'varuje', 'pacienta'];
// share of each word's width (from the right) that is its case ending
const WO_ENDING = [0, 0, 0.14];
let woClouds: Cloud[] | null = null;
let woA: { S: number; centers: number[] } | null = null;
let woB: { S: number; centers: number[] } | null = null;
function swapPhase(c: Ctx) {
  if (c.reduced) return 0;
  const ph = frac(c.t / 8000);
  if (ph < 0.4) return 0;
  if (ph < 0.5) return smooth((ph - 0.4) / 0.1);
  if (ph < 0.9) return 1;
  return 1 - smooth((ph - 0.9) / 0.1);
}
const wordorder: Shape = {
  aspect: WO_A,
  ready: false,
  async prepare() {
    woClouds = await Promise.all(WO_WORDS.map((w) => sampleText(w, 'Fraunces Variable', 400, 170, 3)));
    woA = rowLayout(woClouds, [0, 1, 2], 2.45, 0.42, 0.45, WO_A / 2);
    woB = rowLayout(woClouds, [2, 1, 0], 2.45, 0.42, 0.45, WO_A / 2);
  },
  point(i, c, o) {
    if (!woClouds || !woA || !woB) return scatter.point(i, c, o);
    const sp = swapPhase(c);
    const k = i % 3;
    const cl = woClouds[k];
    const j = (Math.floor(i / 3) % cl.m) * 2;
    const S = woA.S;
    const cx = lerp(woA.centers[k], woB.centers[k], sp);
    const lift = k === 0 ? -0.26 : k === 2 ? 0.26 : 0;
    const px = cl.pts[j];
    const ending = WO_ENDING[k] > 0 && px > cl.w / 2 - cl.w * WO_ENDING[k];
    set(
      o,
      cx + px * S,
      0.44 + cl.pts[j + 1] * S + lift * Math.sin(Math.PI * sp),
      ending ? 1.0 : 0.8,
      ending ? 1 : k === 1 ? 0.45 : 0.15,
      ending ? 0.98 : 0.8,
    );
  },
  decor(g, m, c, p, a) {
    if (!woClouds || !woA || !woB) return;
    const sp = swapPhase(c);
    const settled = 1 - Math.sin(Math.PI * sp);
    const s = fs(m, 0.045, 10, 14);
    [0, 2].forEach((k) => {
      const cl = woClouds![k];
      const cx = lerp(woA!.centers[k], woB!.centers[k], sp) + (k === 2 ? (cl.w / 2 - cl.w * 0.07) * woA!.S : 0);
      txt(g, k === 0 ? 'NOM' : 'ACC -a', X(m, cx), Y(m, 0.44 + cl.bottom * woA!.S + 0.1), p.warm, s, MONO, 'center', a * settled, 500);
    });
    txt(g, '“The surgeon warns the patient”, in either order', X(m, WO_A / 2), Y(m, 0.92), p.dim, s, MONO, 'center', a * settled);
  },
};

/* ==========================================================================
   map: dotted land, the path between cities, the current city glowing
   ========================================================================== */
type MapData = {
  aspect: number;
  dots: number[];
  cities: { key: string; name: string; years: string; x: number; y: number }[];
  journey: number[];
};
let mapRef: MapData | null = null;
let mapPath: { pts: [number, number][]; cum: number[]; total: number } | null = null;
function pathOf(M: MapData) {
  if (mapRef === M && mapPath) return mapPath;
  mapRef = M;
  const pts = M.journey.map((k) => [M.cities[k].x, M.cities[k].y] as [number, number]);
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  mapPath = { pts, cum, total: cum[cum.length - 1] || 1 };
  return mapPath;
}
function pathPoint(P: NonNullable<typeof mapPath>, u: number): [number, number] {
  const d = clamp01(u) * P.total;
  let k = 1;
  while (k < P.cum.length - 1 && P.cum[k] < d) k++;
  const a = P.pts[k - 1];
  const b = P.pts[k];
  const len = P.cum[k] - P.cum[k - 1] || 1;
  const v = clamp01((d - P.cum[k - 1]) / len);
  let nx = -(b[1] - a[1]) / len;
  let ny = (b[0] - a[0]) / len;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const bulge = Math.sin(Math.PI * v) * 0.16 * len;
  return [lerp(a[0], b[0], v) + nx * bulge, lerp(a[1], b[1], v) + ny * bulge];
}
const map: Shape = {
  aspect: 1.1,
  point(i, c, o) {
    const M: MapData | undefined = c.data.map;
    if (!M) return scatter.point(i, c, o);
    this.aspect = M.aspect;
    const t = c.t;
    const city = c.active >= 0 ? M.cities[c.active] : null;
    const r = c.seed3[i];
    if (r < 0.8) {
      const m = M.dots.length / 2;
      const j = Math.floor(frac(i * GOLD) * m) * 2;
      const x = M.dots[j];
      const y = M.dots[j + 1];
      let glow = 0;
      if (city) {
        const dx = x - city.x;
        const dy = y - city.y;
        glow = Math.exp(-(dx * dx + dy * dy) / (2 * 0.05 * 0.05));
      }
      const tw = c.reduced ? 0 : 0.12 * Math.sin(t * 0.0018 + c.seed[i] * TAU);
      set(o, x, y, 0.95 + 0.7 * glow, 0.1 + 0.85 * glow, 0.62 + tw + 0.38 * glow);
    } else if (r < 0.95) {
      const P = pathOf(M);
      const u = c.seed[i];
      const prog = c.progress;
      const [x, y] = pathPoint(P, Math.min(u, prog));
      set(o, x, y, u > prog ? 0.4 : 0.75, 0.75, u > prog ? 0 : 0.9);
    } else {
      if (!city) return set(o, c.seed[i] * M.aspect, c.seed2[i], 0.4, 0.1, 0);
      const ph = c.reduced ? 0.5 : frac(c.seed[i] + t * 0.0005);
      const rad = 0.015 + 0.075 * ph;
      const ang = c.seed2[i] * TAU;
      set(o, city.x + Math.cos(ang) * rad, city.y + Math.sin(ang) * rad, 0.7, 1, (1 - ph) * 0.9);
    }
  },
  decor(g, m, c, p, a) {
    const M: MapData | undefined = c.data.map;
    if (!M) return;
    const s = fs(m, 0.032, 10, 14);
    M.cities.forEach((city, k) => {
      const on = k === c.active;
      const x = X(m, city.x);
      const y = Y(m, city.y);
      g.globalAlpha = a * (on ? 1 : 0.8);
      g.fillStyle = on ? p.warm : p.text;
      g.beginPath();
      g.arc(x, y, on ? 4 : 2.5, 0, TAU);
      g.fill();
      const left = city.key === 'donostia';
      txt(g, city.name, x + (left ? -10 : 10), y - 1, on ? p.warm : p.text, on ? s * 1.15 : s, SANS, left ? 'right' : 'left', a * (on ? 1 : 0.75), on ? 600 : 400);
    });
  },
};

/* ==========================================================================
   drift: voices spreading as ripples (beyond the lab)
   ========================================================================== */
const SOURCES = [
  [0.36, 0.46],
  [1.02, 0.34],
  [0.74, 0.74],
];
const drift: Shape = {
  aspect: 1.4,
  point(i, c, o) {
    if (c.seed3[i] < 0.82) {
      const s = i % 3;
      const ph = frac(c.seed[i] + (c.reduced ? 0 : c.t * 0.00011 * (1 + s * 0.17)));
      const rad = 0.03 + ph * 0.44;
      const ang = c.seed2[i] * TAU + Math.sin(ph * 6 + s) * 0.05;
      set(o, SOURCES[s][0] + Math.cos(ang) * rad, SOURCES[s][1] + Math.sin(ang) * rad * 0.88, 0.55 + 0.4 * (1 - ph), s / 2, Math.pow(1 - ph, 1.3) * 0.85);
    } else {
      const t = c.reduced ? 0 : c.t * 0.00004;
      set(o, frac(c.seed[i] + t) * 1.4, c.seed2[i] + Math.sin(t * 20 + c.seed[i] * TAU) * 0.02, 0.45, c.seed3[i], 0.22);
    }
  },
};

/* ==========================================================================
   paper: a page of dotted text, read line by line (publications)
   ========================================================================== */
const PAPER_A = 0.8;
const PAPER = (() => {
  const r = rng(21);
  const segs: number[] = [];
  const addLine = (y: number, kind: number, start: number, width: number) => {
    let x = start;
    const end = start + width;
    while (x < end - 0.02) {
      const w = Math.min(end - x, 0.025 + r() * 0.085);
      segs.push(x, x + w, y, kind);
      x += w + 0.017;
    }
  };
  addLine(0.12, 0, 0.1, 0.6);
  addLine(0.175, 0, 0.1, 0.38);
  addLine(0.245, 1, 0.1, 0.44);
  for (let k = 0; k < 6; k++) addLine(0.33 + k * 0.042, 2, 0.1, k === 5 ? 0.32 : 0.6);
  for (let k = 0; k < 7; k++) addLine(0.63 + k * 0.042, 2, 0.1, k === 6 ? 0.16 : 0.27);
  const cum: number[] = [];
  let tot = 0;
  for (let k = 0; k < segs.length; k += 4) {
    tot += segs[k + 1] - segs[k];
    cum.push(tot);
  }
  return { segs, cum, tot };
})();
const paper: Shape = {
  aspect: PAPER_A,
  point(i, c, o) {
    const band = c.reduced ? -1 : 0.1 + frac(c.t / 9000) * 0.86;
    if (c.seed3[i] < 0.84) {
      const want = frac(i * GOLD) * PAPER.tot;
      let lo = 0;
      let hi = PAPER.cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (PAPER.cum[mid] < want) lo = mid + 1;
        else hi = mid;
      }
      const k = lo * 4;
      const [x0, x1, y, kind] = [PAPER.segs[k], PAPER.segs[k + 1], PAPER.segs[k + 2], PAPER.segs[k + 3]];
      const hl = gauss(y, band, 0.022);
      const float = c.reduced ? 0 : Math.sin(c.t * 0.0008 + y * 9) * 0.003;
      set(
        o,
        lerp(x0, x1, c.seed[i]),
        y + float + (c.seed2[i] - 0.5) * (kind === 0 ? 0.016 : 0.01),
        (kind === 0 ? 1.05 : 0.7) + hl * 0.35,
        (kind === 0 ? 1 : kind === 1 ? 0.55 : 0.12) + hl * 0.5,
        (kind === 0 ? 0.95 : 0.6) + hl * 0.3,
      );
    } else {
      const u = c.seed[i];
      const x = 0.44 + u * 0.24;
      const v = -Math.sin(u * TAU * 1.1) * Math.exp(-u * 1.6);
      set(o, x, 0.79 + v * 0.07 + (c.seed2[i] - 0.5) * 0.006, 0.75, 0.75, 0.9);
    }
  },
  decor(g, m, _c, p, a) {
    g.globalAlpha = a * 0.35;
    g.strokeStyle = p.dim;
    g.lineWidth = 1;
    g.strokeRect(X(m, 0.03), Y(m, 0.03), 0.74 * m.sx, 0.94 * m.sy);
    g.strokeRect(X(m, 0.42), Y(m, 0.64), 0.28 * m.sx, 0.28 * m.sy);
  },
};

/* ==========================================================================
   text404: a nonword that keeps glitching
   ========================================================================== */
let nfCloud: Cloud | null = null;
const text404: Shape = {
  aspect: 1.8,
  ready: false,
  async prepare() {
    nfCloud = await sampleText('404', 'Fraunces Variable', 340, 240, 3);
  },
  point(i, c, o) {
    if (!nfCloud) return scatter.point(i, c, o);
    const cl = nfCloud;
    const j = (i % cl.m) * 2;
    const S = Math.min(1.5 / cl.w, 0.8 / (cl.bottom - cl.top));
    const ph = c.reduced ? 0 : frac(c.t / 2600);
    const glitch = ph > 0.86 ? Math.sin(((ph - 0.86) / 0.14) * Math.PI) : 0;
    const gx = glitch * (hash(i * 3.1 + Math.floor(c.t / 70)) - 0.5) * 0.25;
    const gy = glitch * (hash(i * 1.7 + Math.floor(c.t / 90)) - 0.5) * 0.1;
    const x = 0.9 + cl.pts[j] * S;
    set(o, x + gx, 0.62 + cl.pts[j + 1] * S + gy, 0.8 + glitch * 0.4, clamp01(x / 1.8 + glitch * 0.5), 0.9);
  },
};

export function createShapes(): Record<string, Shape> {
  return { scatter, wave, spectrogram, syllables, root, lexicon, erp, staff, stream, rhythm, wordorder, map, drift, paper, text404 };
}
