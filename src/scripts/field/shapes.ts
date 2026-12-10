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

/** Render a right-to-left word in one piece, so the font chooses the real joined
 *  letter forms and dot positions, then split its ink into one cloud per letter
 *  (logical order). Each letter's points are relative to that letter's own ink centre;
 *  `offsets` gives each letter's centre relative to the word's centre (em).
 *  A pixel belongs to the first letter whose prefix (drawn with a tatweel after it,
 *  so that letter keeps its joining form) also inks it. */
export async function sampleWordLetters(word: string, family: string, weight = 400, size = 220, step = 3) {
  const chars = Array.from(word);
  const n = chars.length;
  try {
    await document.fonts.load(`${weight} ${size}px "${family}"`, word);
  } catch {
    /* fall back to whatever the browser has */
  }
  const W = Math.ceil(size * (n * 0.9 + 2));
  const H = Math.ceil(size * 2.2);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const base = H * 0.64;
  const R = W - size * 0.6;
  g.font = `${weight} ${size}px "${family}", serif`;
  g.direction = 'rtl';
  g.textAlign = 'right';
  g.textBaseline = 'alphabetic';
  const ink = (text: string) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#000';
    g.fillText(text, R, base);
    const d = g.getImageData(0, 0, W, H).data;
    const mk = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) mk[p] = d[p * 4 + 3] > 110 ? 1 : 0;
    return mk;
  };
  const TATWEEL = 'ـ';
  const tw = g.measureText(TATWEEL).width;
  const full = ink(word);
  const pre: Uint8Array[] = [];
  const edge: number[] = []; // left edge of each prefix's letters (the tatweel lies beyond it)
  for (let k = 1; k < n; k++) {
    const s = chars.slice(0, k).join('') + TATWEEL;
    pre.push(ink(s));
    edge.push(R - (g.measureText(s).width - tw) - size * 0.02);
  }
  const xs: number[][] = chars.map(() => []);
  const ys: number[][] = chars.map(() => []);
  let x0 = W,
    x1 = 0,
    y0 = H,
    y1 = 0;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      const p = y * W + x;
      if (!full[p]) continue;
      let j = n - 1;
      for (let k = 0; k < n - 1; k++) {
        if (pre[k][p] && x >= edge[k]) {
          j = k;
          break;
        }
      }
      xs[j].push(x);
      ys[j].push(y);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (xs.some((a) => a.length < 10)) return null;
  const wcx = (x0 + x1) / 2;
  const cy = base - size * 0.32;
  const letters: Cloud[] = [];
  const offsets: number[] = [];
  chars.forEach((_, j) => {
    const lx = xs[j],
      ly = ys[j];
    const m = lx.length;
    const lcx = (Math.min(...lx) + Math.max(...lx)) / 2;
    const order = Array.from({ length: m }, (_, k) => k);
    const r = rng(m + j * 7);
    for (let k = m - 1; k > 0; k--) {
      const q = Math.floor(r() * (k + 1));
      [order[k], order[q]] = [order[q], order[k]];
    }
    const pts = new Float32Array(m * 2);
    for (let k = 0; k < m; k++) {
      pts[k * 2] = (lx[order[k]] - lcx) / size;
      pts[k * 2 + 1] = (ly[order[k]] - cy) / size;
    }
    letters.push({ pts, m, w: (Math.max(...lx) - Math.min(...lx)) / size, top: (Math.min(...ly) - cy) / size, bottom: (Math.max(...ly) - cy) / size });
    offsets.push((lcx - wcx) / size);
  });
  return { letters, offsets, w: (x1 - x0) / size, top: (y0 - cy) / size, bottom: (y1 - cy) / size };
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
   root: the Arabic root k-t-b on its own, the pattern ma-_-_-a-_-a circling it;
   then the pattern lands on the root and the word maktaba (مكتبة, “library”)
   grows around it, with the root letters still glowing at its centre.
   ========================================================================== */
let rootIso: Cloud[] | null = null; // ك ت ب, isolated forms
let rootWord: Cloud[] | null = null; // the letters of مكتبة in their joined forms: ك ت ب, م, ة
let rootShare: [number, number] = [1 / 3, 2 / 3];
let rootLayout: { S: number; centers: number[] } | null = null;
let wordLayout: { S: number; centers: number[] } | null = null;
const ROOT_A = 1.5;
const ROOT_Y = 0.46;
/** 0 = the bare root, 1 = the full word */
function rootPhase(c: Ctx) {
  if (c.reduced) return 1;
  const ph = frac(c.t / 9000);
  if (ph < 0.32) return 0;
  if (ph < 0.47) return smooth((ph - 0.32) / 0.15);
  if (ph < 0.88) return 1;
  return 1 - smooth((ph - 0.88) / 0.12);
}
const root: Shape = {
  aspect: ROOT_A,
  ready: false,
  async prepare() {
    const [iso, ww] = await Promise.all([
      Promise.all(['ك', 'ت', 'ب'].map((ch) => sampleText(ch, 'Amiri', 400, 220, 3))),
      // the whole word drawn at once, so every letter has its true joined form
      sampleWordLetters('مكتبة', 'Amiri', 400, 220, 3),
    ]);
    if (!ww) return;
    rootIso = iso;
    // logical order م ك ت ب ة → indices used below: ك ت ب (root), م, ة (pattern)
    const pick = [1, 2, 3, 0, 4];
    rootWord = pick.map((j) => ww.letters[j]);
    // cumulative share of root particles per letter, by ink area (with a floor so small letters stay legible)
    const area = rootWord.slice(0, 3).map((l) => Math.max(l.m, 700));
    const tot = area[0] + area[1] + area[2];
    rootShare = [area[0] / tot, (area[0] + area[1]) / tot];
    // right to left: ك on the right
    rootLayout = rowLayout(iso, [2, 1, 0], 1.12, 0.6, 0.32, ROOT_A / 2);
    const ext = Math.max(-ww.top, ww.bottom) * 2;
    const S = Math.min(1.3 / ww.w, 0.62 / ext);
    wordLayout = { S, centers: pick.map((j) => ROOT_A / 2 + ww.offsets[j] * S) };
  },
  point(i, c, o) {
    const iso = rootIso;
    const word = rootWord;
    const L = rootLayout;
    const W = wordLayout;
    if (!iso || !word || !L || !W) return scatter.point(i, c, o);
    const t = c.t;
    const mp = rootPhase(c);
    const r = c.seed3[i];
    if (r < 0.58) {
      // the root letters: isolated forms → their joined forms inside the word
      // (particles shared out by the size of each joined letter, so density stays even)
      const u = r / 0.58;
      const k = u < rootShare[0] ? 0 : u < rootShare[1] ? 1 : 2;
      const a = iso[k];
      const b = word[k];
      const ja = (i % a.m) * 2;
      const jb = (i % b.m) * 2;
      const mi = smooth(clamp01((mp - c.seed[i] * 0.25) / 0.75));
      const bob = Math.sin(t * 0.0011 + k * 2.1) * 0.012 * (1 - mp);
      set(
        o,
        lerp(L.centers[k] + a.pts[ja] * L.S, W.centers[k] + b.pts[jb] * W.S, mi),
        lerp(0.5 + a.pts[ja + 1] * L.S + bob, ROOT_Y + b.pts[jb + 1] * W.S, mi),
        0.85 + 0.15 * mi,
        0.82 + 0.18 * c.seed2[i],
        0.92,
      );
    } else if (r < 0.84) {
      // the pattern: circles the root, then lands to become م‍ and ‍ة
      const k = 3 + (i & 1);
      const cl = word[k];
      const j = (Math.floor(i / 2) % cl.m) * 2;
      const ang = c.seed[i] * TAU + t * 0.00022;
      const wob = 1 + 0.045 * Math.sin(ang * 3 - t * 0.0014);
      const glow = 0.5 + 0.5 * Math.sin(ang * 3 + t * 0.001);
      const ox = ROOT_A / 2 + Math.cos(ang) * 0.68 * wob;
      const oy = 0.48 + Math.sin(ang) * 0.4 * wob;
      const mi = smooth(clamp01((mp - c.seed2[i] * 0.35) / 0.65));
      set(
        o,
        lerp(ox, W.centers[k] + cl.pts[j] * W.S, mi),
        lerp(oy, ROOT_Y + cl.pts[j + 1] * W.S, mi),
        lerp(0.5 + 0.3 * glow, 0.8, mi),
        lerp(0.15 + 0.3 * glow, 0.22, mi),
        lerp(0.22 + 0.25 * glow, 0.78, mi),
      );
    } else {
      // a faint halo that stays, shrinking around the finished word
      const ang = c.seed[i] * TAU - t * 0.00016;
      const R = lerp(0.68, 0.72, mp);
      set(o, ROOT_A / 2 + Math.cos(ang) * R, 0.48 + Math.sin(ang) * lerp(0.4, 0.42, mp), 0.45, 0.12, 0.16 * (1 - 0.5 * mp));
    }
  },
  decor(g, m, c, p, a) {
    const L = rootLayout;
    const W = wordLayout;
    if (!L || !W) return;
    const mp = rootPhase(c);
    const s = fs(m, 0.045, 11, 16);
    const small = fs(m, 0.035);
    // root transliteration follows the letters
    ['k', 't', 'b'].forEach((tr, k) =>
      txt(g, tr, X(m, lerp(L.centers[k], W.centers[k], mp)), Y(m, lerp(0.84, 0.78, mp)), p.warm, s, MONO, 'center', a),
    );
    // pattern sounds appear with the word: ma- on م, -a on ة
    // (a row lower than the root letters: the joined letters are too close for one row)
    txt(g, 'ma-', X(m, W.centers[3]), Y(m, 0.86), p.cool, s, MONO, 'center', a * mp);
    txt(g, '-a', X(m, W.centers[4]), Y(m, 0.86), p.cool, s, MONO, 'center', a * mp);
    txt(g, '√ k-t-b · “writing”: the root', X(m, ROOT_A / 2), Y(m, 0.97), p.dim, small, MONO, 'center', a * (1 - mp));
    txt(g, 'maktaba · “library”: root k-t-b in the pattern maCCaCa', X(m, ROOT_A / 2), Y(m, 0.97), p.dim, small, MONO, 'center', a * mp);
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

/* ==========================================================================
   Scientific methodology: one shape per method
   (behav, eeg, meg, fnirs, eyetrack). All share aspect M_A.
   ========================================================================== */
const M_A = 1.6;
/** a point on the outline of a rectangle, u in 0..1 */
function rectPerim(u: number, x0: number, y0: number, x1: number, y1: number): [number, number] {
  const w = x1 - x0;
  const h = y1 - y0;
  let d = frac(u) * 2 * (w + h);
  if (d < w) return [x0 + d, y0];
  d -= w;
  if (d < h) return [x1, y0 + d];
  d -= h;
  if (d < w) return [x1 - d, y1];
  d -= w;
  return [x0, y1 - d];
}
const inBox = (x: number, y: number, cx: number, cy: number, hw: number, hh: number) => Math.abs(x - cx) < hw && Math.abs(y - cy) < hh;

/* ---------- behav: a lexical-decision trial loop and the RT distribution it builds ---------- */
const BV_TRIAL = 1700;
const BV_ITEMS = [
  { w: 'kitāb', word: true },
  { w: 'tikāb', word: false },
  { w: 'kātib', word: true },
  { w: 'bākit', word: false },
  { w: 'maktab', word: true },
  { w: 'tabmak', word: false },
];
const BV_X0 = 0.84,
  BV_X1 = 1.54,
  BV_BASE = 0.8,
  BV_H = 0.6,
  BV_BINS = 28;
const rtOf = (u1: number, u2: number, u3: number) => {
  const z = Math.sqrt(-2 * Math.log(Math.max(1e-6, u1))) * Math.cos(TAU * u2);
  return Math.min(1180, Math.max(310, 420 + 55 * z - Math.log(Math.max(1e-6, 1 - u3)) * 150));
};
const rtX = (rt: number) => BV_X0 + ((rt - 300) / 900) * (BV_X1 - BV_X0);
let bvCache: { n: number; bin: Int16Array; rank: Float32Array; order: Float32Array } | null = null;
function bvPrep(c: Ctx) {
  if (bvCache && bvCache.n === c.n) return bvCache;
  const n = c.n;
  const bin = new Int16Array(n).fill(-1);
  const order = new Float32Array(n);
  const rank = new Float32Array(n);
  const members: number[][] = Array.from({ length: BV_BINS }, () => []);
  for (let i = 0; i < n; i++) {
    order[i] = frac(i * GOLD);
    if (c.seed3[i] < 0.3) continue;
    const rt = rtOf(c.seed[i], c.seed2[i], hash(i * 0.37 + 1));
    const b = Math.min(BV_BINS - 1, Math.floor(((rt - 300) / 900) * BV_BINS));
    bin[i] = b;
    members[b].push(i);
  }
  const max = Math.max(...members.map((m) => m.length), 1);
  members.forEach((m) => {
    m.sort((a, b) => order[a] - order[b]);
    m.forEach((i, r) => (rank[i] = (r + 0.5) / max));
  });
  bvCache = { n, bin, rank, order };
  return bvCache;
}
function bvTrial(c: Ctx) {
  const k = c.reduced ? 0 : Math.floor(c.t / BV_TRIAL);
  const ph = c.reduced ? 0.8 : frac(c.t / BV_TRIAL);
  const item = BV_ITEMS[k % BV_ITEMS.length];
  const rt = rtOf(hash(k * 1.3 + 0.2), hash(k * 2.9 + 0.7), hash(k * 4.1 + 0.3));
  const onset = 0.28;
  const press = onset + (rt / BV_TRIAL) * 0.9;
  return { item, rt, ph, onset, press };
}
const behav: Shape = {
  aspect: M_A,
  point(i, c, o) {
    const B = bvPrep(c);
    const T = bvTrial(c);
    const r = c.seed3[i];
    if (r < 0.16) {
      // the screen
      const [x, y] = rectPerim(c.seed[i], 0.08, 0.12, 0.7, 0.6);
      set(o, x, y, 0.6, 0.15, 0.55);
    } else if (r < 0.28) {
      // two response keys; the one pressed lights up
      const k = i & 1;
      const cx = k ? 0.55 : 0.23;
      const pressed = T.ph > T.press && T.ph < T.press + 0.22 && T.item.word === (k === 1);
      const [x, y] = rectPerim(c.seed[i], cx - 0.11, 0.72 - (pressed ? 0 : 0.01), cx + 0.11, 0.84);
      set(o, x, y + (pressed ? 0.012 : 0), pressed ? 1.05 : 0.6, pressed ? 1 : 0.15, pressed ? 0.95 : 0.5);
    } else if (B.bin[i] >= 0) {
      // trials piling up into the reaction-time distribution
      const fill = c.reduced ? 1 : smooth(frac(c.t / 16000) / 0.85);
      const live = clamp01((fill - B.order[i]) * 30);
      const bw = (BV_X1 - BV_X0) / BV_BINS;
      const x = BV_X0 + (B.bin[i] + 0.15 + 0.7 * c.seed[i]) * bw;
      const y = BV_BASE - B.rank[i] * BV_H;
      set(o, x, lerp(0.02, y, smooth(live)), 0.7, 0.25 + 0.7 * (1 - B.rank[i]), 0.85 * (live > 0 ? 1 : 0));
    } else {
      set(o, c.seed[i] * M_A, c.seed2[i], 0.4, 0.1, 0.06);
    }
  },
  decor(g, m, c, p, a) {
    const T = bvTrial(c);
    const s = fs(m, 0.035);
    const cx = X(m, 0.39);
    const cy = Y(m, 0.36);
    if (T.ph < T.onset) txt(g, '+', cx, cy, p.text, fs(m, 0.09, 16, 34), SANS, 'center', a);
    else if (T.ph < T.press + 0.22) txt(g, T.item.w, cx, cy, p.text, fs(m, 0.085, 15, 32), SERIF, 'center', a);
    if (T.ph > T.press) txt(g, `RT ${Math.round(T.rt)} ms`, X(m, 0.66), Y(m, 0.17), p.warm, s, MONO, 'right', a);
    txt(g, 'nonword', X(m, 0.23), Y(m, 0.78), p.dim, s, MONO, 'center', a);
    txt(g, 'word', X(m, 0.55), Y(m, 0.78), p.dim, s, MONO, 'center', a);
    seg(g, X(m, BV_X0), Y(m, BV_BASE + 0.02), X(m, BV_X1), Y(m, BV_BASE + 0.02), p.dim, a * 0.6);
    [400, 800, 1200].forEach((ms) => txt(g, ms === 1200 ? '1200 ms' : String(ms), X(m, rtX(ms)), Y(m, BV_BASE + 0.07), p.dim, s, MONO, 'center', a));
    txt(g, 'reaction times', X(m, BV_X0), Y(m, BV_BASE - BV_H - 0.06), p.dim, s, MONO, 'left', a);
  },
};

/* ---------- eeg: a 10-20 cap, electrodes pulsing with the signals they record ---------- */
const E1020: [string, number, number][] = [
  ['Fp1', -0.31, -0.95], ['Fp2', 0.31, -0.95], ['F7', -0.81, -0.59], ['F3', -0.4, -0.52], ['Fz', 0, -0.47],
  ['F4', 0.4, -0.52], ['F8', 0.81, -0.59], ['T7', -0.97, 0], ['C3', -0.48, 0], ['Cz', 0, 0],
  ['C4', 0.48, 0], ['T8', 0.97, 0], ['P7', -0.81, 0.59], ['P3', -0.4, 0.52], ['Pz', 0, 0.47],
  ['P4', 0.4, 0.52], ['P8', 0.81, 0.59], ['O1', -0.31, 0.95], ['O2', 0.31, 0.95],
];
const EEG_HX = 0.44,
  EEG_HY = 0.53,
  EEG_R = 0.37;
const EEG_TR = [4, 9, 14, 17, 18]; // Fz Cz Pz O1 O2
const EEG_TX0 = 1.0,
  EEG_TX1 = 1.56;
const eegPos = (k: number): [number, number] => [EEG_HX + E1020[k][1] * EEG_R * 0.84, EEG_HY + E1020[k][2] * EEG_R * 0.84];
const eegTraceY = (r: number) => 0.2 + r * 0.155;
/** a plausible scalp signal for electrode k at time tau (s): alpha that waxes and wanes, plus slower and faster activity */
function eegSig(k: number, tau: number) {
  const post = clamp01(0.5 + 0.5 * E1020[k][2]);
  const alpha = (0.35 + 0.65 * post) * Math.sin(TAU * 10 * tau + k * 1.3) * (0.35 + 0.65 * vnoise(tau * 1.4 + k * 7.1));
  const slow = 0.3 * Math.sin(TAU * 3.1 * tau + k * 0.7);
  const fast = 0.35 * (vnoise(tau * 40 + k * 13.7) - 0.5) * 2;
  return alpha + slow + fast;
}
function eegHover(c: Ctx) {
  if (!c.mouseOn) return -1;
  let best = -1;
  let bd = 0.006;
  for (let k = 0; k < E1020.length; k++) {
    const [x, y] = eegPos(k);
    const d = (x - c.mx) ** 2 + (y - c.my) ** 2;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}
const eeg: Shape = {
  aspect: M_A,
  point(i, c, o) {
    const now = c.reduced ? 0.4 : c.t / 1000;
    const hov = eegHover(c);
    const r = c.seed3[i];
    if (r < 0.12) {
      // head from above: outline, nose, ears
      const u = c.seed[i];
      let x: number, y: number;
      if (u < 0.78) {
        const ang = (u / 0.78) * TAU;
        x = EEG_HX + Math.cos(ang) * EEG_R;
        y = EEG_HY + Math.sin(ang) * EEG_R;
      } else if (u < 0.9) {
        const v = (u - 0.78) / 0.12;
        const side = v < 0.5 ? -1 : 1;
        const w = (v < 0.5 ? v : v - 0.5) * 2;
        x = EEG_HX + side * 0.07 * (1 - w);
        y = EEG_HY - EEG_R + 0.012 - w * 0.07 + (1 - w) * 0.0;
      } else {
        const v = (u - 0.9) / 0.1;
        const side = v < 0.5 ? -1 : 1;
        const ang = ((v < 0.5 ? v : v - 0.5) * 2 - 0.5) * 2.2;
        x = EEG_HX + side * (EEG_R + 0.035 * Math.cos(ang));
        y = EEG_HY + 0.09 * Math.sin(ang);
      }
      set(o, x, y, 0.6, 0.15, 0.6);
    } else if (r < 0.5) {
      // electrodes, brightness following their own signal
      const k = i % E1020.length;
      const [ex2, ey2] = eegPos(k);
      const v = clamp01(0.5 + 0.4 * eegSig(k, now));
      const h = k === hov ? 1 : 0;
      const ang = c.seed[i] * TAU;
      const rad = Math.sqrt(c.seed2[i]) * (0.022 + 0.01 * h);
      set(o, ex2 + Math.cos(ang) * rad, ey2 + Math.sin(ang) * rad, 0.6 + 0.5 * v + 0.3 * h, Math.max(v, h), 0.35 + 0.6 * Math.max(v, h));
    } else {
      // five channels scrolling, newest sample on the right
      const row = i % EEG_TR.length;
      const k = EEG_TR[row];
      const u = c.seed[i];
      const tau = now - (1 - u) * 1.2;
      const v = eegSig(k, tau);
      const h = hov === k ? 1 : hov >= 0 ? 0.35 : 0.7;
      set(o, EEG_TX0 + u * (EEG_TX1 - EEG_TX0), eegTraceY(row) - v * 0.06, 0.55 + 0.25 * h, 0.2 + 0.75 * clamp01(u * u * h), (0.35 + 0.6 * u) * (0.5 + 0.5 * h));
    }
  },
  decor(g, m, c, p, a) {
    const s = fs(m, 0.032);
    const hov = eegHover(c);
    EEG_TR.forEach((k, row) => {
      txt(g, E1020[k][0], X(m, EEG_TX0 - 0.03), Y(m, eegTraceY(row)), k === hov ? p.warm : p.dim, s, MONO, 'right', a);
      const [ex2, ey2] = eegPos(k);
      txt(g, E1020[k][0], X(m, ex2), Y(m, ey2 + 0.048), k === hov ? p.warm : p.dim, s * 0.85, MONO, 'center', a * 0.8);
    });
    if (hov >= 0 && !EEG_TR.includes(hov)) {
      const [ex2, ey2] = eegPos(hov);
      txt(g, E1020[hov][0], X(m, ex2), Y(m, ey2 + 0.048), p.warm, s * 0.85, MONO, 'center', a);
    }
    const y = Y(m, 0.93);
    seg(g, X(m, EEG_TX1 - (0.2 / 1.2) * (EEG_TX1 - EEG_TX0)), y, X(m, EEG_TX1), y, p.dim, a * 0.8);
    txt(g, '200 ms', X(m, EEG_TX1), y + s * 1.2, p.dim, s, MONO, 'right', a);
    txt(g, 'hover an electrode', X(m, EEG_HX), Y(m, 0.04), p.dim, s, MONO, 'center', a * 0.8);
  },
};

/* ---------- meg: a current dipole in cortex and the magnetic field the sensors pick up ---------- */
const MEG_CX = 0.8,
  MEG_CY = 0.6,
  MEG_R = 0.26,
  MEG_SR = 0.4,
  MEG_NS = 28;
const MEG_LINES = [0.07, 0.12, 0.18, 0.25, 0.33, 0.42];
const megSensor = (k: number): [number, number, number] => {
  const ang = -Math.PI + 0.22 + (k / (MEG_NS - 1)) * (Math.PI - 0.44);
  return [Math.cos(ang), Math.sin(ang), ang];
};
function megSource(c: Ctx) {
  const dx = MEG_CX + 0.04;
  const dy = MEG_CY - 0.06;
  let phi = c.reduced ? 0.3 : c.t * 0.00035;
  if (c.mouseOn && c.mx > -0.2 && c.mx < M_A + 0.2 && c.my > -0.2 && c.my < 1.2) phi = Math.atan2(c.my - dy, c.mx - dx);
  const str = c.reduced ? 1 : 0.8 + 0.2 * Math.sin(c.t * 0.004);
  return { dx, dy, phi, str };
}
const meg: Shape = {
  aspect: M_A,
  point(i, c, o) {
    const S = megSource(c);
    const mxv = Math.cos(S.phi);
    const myv = Math.sin(S.phi);
    const r = c.seed3[i];
    if (r < 0.12) {
      // head in profile: skull outline and nose, facing right
      const u = c.seed[i];
      if (u < 0.86) {
        const ang = (u / 0.86) * TAU;
        set(o, MEG_CX + Math.cos(ang) * MEG_R, MEG_CY + Math.sin(ang) * MEG_R * 1.05, 0.55, 0.15, 0.55);
      } else {
        const v = (u - 0.86) / 0.14;
        const tri = v < 0.5 ? v * 2 : (1 - v) * 2;
        set(o, MEG_CX + MEG_R * 0.97 + tri * 0.05, MEG_CY + 0.02 + v * 0.1, 0.55, 0.15, 0.55);
      }
    } else if (r < 0.32) {
      // the helmet of sensors; each lights with the radial field it measures
      const k = i % MEG_NS;
      const [ux, uy] = megSensor(k);
      const along = c.seed[i];
      const sx = MEG_CX + ux * (MEG_SR - 0.025 + along * 0.05);
      const sy = MEG_CY + uy * (MEG_SR - 0.025 + along * 0.05);
      const rx = sx - S.dx;
      const ry = sy - S.dy;
      const rr = Math.hypot(rx, ry);
      const hx = rx / rr;
      const hy = ry / rr;
      const md = mxv * hx + myv * hy;
      const bx = (3 * md * hx - mxv) / (rr * rr * rr);
      const by = (3 * md * hy - myv) / (rr * rr * rr);
      const br = Math.tanh((bx * ux + by * uy) * 0.012 * S.str);
      set(o, sx + (c.seed2[i] - 0.5) * 0.012, sy + (c.seed2[i] - 0.5) * 0.012, 0.6 + 0.6 * Math.abs(br), 0.5 + 0.5 * br, 0.3 + 0.65 * Math.abs(br));
    } else {
      // field lines r = L sin²θ, particles flowing along them
      const li = i % MEG_LINES.length;
      const L = MEG_LINES[li] * (0.85 + 0.15 * S.str);
      const side = (i >> 3) & 1 ? 1 : -1;
      const th = frac(c.seed[i] + (c.reduced ? 0 : c.t * 0.00009 / (0.4 + L))) * Math.PI;
      const rad = L * Math.sin(th) ** 2;
      const al = rad * Math.cos(th);
      const pe = rad * Math.sin(th) * side;
      const x = S.dx + al * mxv - pe * myv;
      const y = S.dy + al * myv + pe * mxv;
      set(o, x, y, 0.5, 0.35 + 0.15 * side, (0.6 - li * 0.07) * Math.sin(th) ** 0.5);
    }
  },
  decor(g, m, c, p, a) {
    const S = megSource(c);
    const s = fs(m, 0.032);
    const x0 = X(m, S.dx - Math.cos(S.phi) * 0.05);
    const y0 = Y(m, S.dy - Math.sin(S.phi) * 0.05);
    const x1 = X(m, S.dx + Math.cos(S.phi) * 0.05);
    const y1 = Y(m, S.dy + Math.sin(S.phi) * 0.05);
    g.globalAlpha = a;
    g.strokeStyle = p.warm;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    g.fillStyle = p.warm;
    g.beginPath();
    g.arc(x1, y1, 3, 0, TAU);
    g.fill();
    g.lineWidth = 1;
    const [ux, uy] = megSensor(0);
    txt(g, 'sensors', X(m, MEG_CX + ux * (MEG_SR + 0.05)), Y(m, MEG_CY + uy * (MEG_SR + 0.05)), p.dim, s, MONO, 'right', a);
    txt(g, 'neural current', X(m, S.dx), Y(m, MEG_CY + MEG_R + 0.07), p.dim, s, MONO, 'center', a);
    const lx = X(m, 0.06);
    txt(g, 'field out', lx + 14, Y(m, 0.08), p.dim, s, MONO, 'left', a);
    txt(g, 'field in', lx + 14, Y(m, 0.08) + s * 1.7, p.dim, s, MONO, 'left', a);
    g.globalAlpha = a;
    g.fillStyle = p.warm;
    g.beginPath();
    g.arc(lx + 4, Y(m, 0.08), 3.5, 0, TAU);
    g.fill();
    g.fillStyle = p.cool;
    g.beginPath();
    g.arc(lx + 4, Y(m, 0.08) + s * 1.7, 3.5, 0, TAU);
    g.fill();
    txt(g, 'move the cursor to turn the source', X(m, M_A - 0.04), Y(m, 0.97), p.dim, s, MONO, 'right', a * 0.8);
  },
};

/* ---------- fnirs: near-infrared light through the head, and the haemodynamic response ---------- */
const FN_SX = 0.2,
  FN_DX = 0.72,
  FN_TOP = 0.22;
const FN_LAYERS = [0.22, 0.33, 0.42];
const FN_X0 = 1.0,
  FN_X1 = 1.55,
  FN_BASE = 0.66,
  FN_AMP = 0.38;
const gam = (s: number, pk: number) => (s <= 0 ? 0 : Math.pow(s / pk, pk) * Math.exp(pk - s));
const hrf = (s: number) => gam(s, 5) - 0.16 * gam(s, 13);
const fnX = (s: number) => FN_X0 + (s / 20) * (FN_X1 - FN_X0);
const fnSweep = (c: Ctx) => 20 * sweepOf(c, 9000, 0.8);
const fnirs: Shape = {
  aspect: M_A,
  point(i, c, o) {
    const sNow = fnSweep(c);
    const act = clamp01(hrf(sNow));
    const r = c.seed3[i];
    if (r < 0.12) {
      // tissue layers: scalp, skull, CSF
      const k = i % 3;
      set(o, 0.06 + c.seed[i] * 0.82, FN_LAYERS[k] + (c.seed2[i] - 0.5) * 0.006, 0.5, 0.12, 0.4 - k * 0.08);
    } else if (r < 0.4) {
      // folded cortex, warming where the light probes it as blood oxygen rises
      const x = 0.06 + c.seed[i] * 0.82;
      const surf = 0.5 + 0.035 * Math.sin(x * 22);
      const y = surf + c.seed2[i] * 0.22;
      const hot = act * gauss(x, (FN_SX + FN_DX) / 2, 0.11) * (1 - c.seed2[i] * 0.7);
      set(o, x, y, 0.5 + 0.6 * hot, 0.12 + 0.85 * hot, 0.22 + 0.6 * hot);
    } else if (r < 0.7) {
      // photons on the banana-shaped path from source to detector
      const u = frac(c.seed[i] + (c.reduced ? 0 : c.t * 0.00021));
      const bulge = Math.sin(Math.PI * u);
      const x = lerp(FN_SX, FN_DX, u) + (c.seed2[i] - 0.5) * 0.06 * bulge;
      const y = FN_TOP + 0.27 * bulge + (hash(i * 1.9) - 0.5) * 0.08 * bulge;
      set(o, x, y, 0.55, 0.72, 0.25 + 0.5 * bulge);
    } else {
      // HbO rises, HbR dips a little later
      const hb = (i & 1) === 0;
      const s = c.seed[i] * 20;
      const v = hb ? hrf(s) : -0.32 * hrf(s - 1);
      set(o, fnX(s), FN_BASE - v * FN_AMP + (c.seed2[i] - 0.5) * 0.008, hb ? 0.9 : 0.75, hb ? 0.95 : 0.1, s > sNow ? 0 : 0.85);
    }
  },
  decor(g, m, c, p, a) {
    const s = fs(m, 0.032);
    ['scalp', 'skull', 'cortex'].forEach((w, k) => txt(g, w, X(m, 0.02), Y(m, k === 2 ? 0.62 : (FN_LAYERS[k] + FN_LAYERS[k + 1]) / 2), p.dim, s, MONO, 'left', a));
    g.globalAlpha = a;
    g.fillStyle = p.warm;
    g.beginPath();
    g.arc(X(m, FN_SX), Y(m, FN_TOP) - 6, 5, 0, TAU);
    g.fill();
    g.strokeStyle = p.text;
    g.beginPath();
    g.arc(X(m, FN_DX), Y(m, FN_TOP) - 6, 5, 0, TAU);
    g.stroke();
    txt(g, 'light source', X(m, FN_SX), Y(m, FN_TOP) - 20, p.dim, s, MONO, 'center', a);
    txt(g, 'detector', X(m, FN_DX), Y(m, FN_TOP) - 20, p.dim, s, MONO, 'center', a);
    // stimulus period and axis
    g.globalAlpha = a * 0.12;
    g.fillStyle = p.text;
    g.fillRect(X(m, fnX(0)), Y(m, FN_BASE - FN_AMP - 0.05), fnX(5) * m.sx - fnX(0) * m.sx, (FN_AMP + 0.1) * m.sy);
    txt(g, 'stimulus', X(m, fnX(2.5)), Y(m, FN_BASE - FN_AMP - 0.08), p.dim, s, MONO, 'center', a);
    seg(g, X(m, FN_X0), Y(m, FN_BASE), X(m, FN_X1), Y(m, FN_BASE), p.dim, a * 0.6);
    [0, 10, 20].forEach((sec) => txt(g, sec === 20 ? '20 s' : String(sec), X(m, fnX(sec)), Y(m, FN_BASE + 0.2), p.dim, s, MONO, 'center', a));
    txt(g, 'HbO', X(m, fnX(7.5)), Y(m, FN_BASE - FN_AMP * 0.92), p.warm, s, MONO, 'left', a, 500);
    txt(g, 'HbR', X(m, fnX(8)), Y(m, FN_BASE + 0.15), p.cool, s, MONO, 'left', a, 500);
  },
};

/* ---------- eyetrack: the visual-world paradigm; looks follow the unfolding word ---------- */
const ET_BOX = [
  { w: 'beaker', x: 0.27, y: 0.28 },
  { w: 'beetle', x: 0.73, y: 0.28 },
  { w: 'speaker', x: 0.27, y: 0.74 },
  { w: 'carriage', x: 0.73, y: 0.74 },
];
const ET_HW = 0.17,
  ET_HH = 0.16;
const ET_X0 = 1.06,
  ET_X1 = 1.56,
  ET_BASE = 0.84,
  ET_H = 0.62;
const etPhase = (c: Ctx) => (c.reduced ? 0.8 : frac(c.t / 7600));
const etMs = (ph: number) => clamp01((ph - 0.12) / 0.72) * 1000;
const etTarget = (ms: number) => 0.06 + 0.74 * sig((ms - 520) / 70);
const etComp = (ms: number) => 0.06 + 0.38 * sig((ms - 330) / 50) * (1 - sig((ms - 600) / 60));
function etGaze(c: Ctx): [number, number] {
  if (c.mouseOn && c.mx > 0 && c.mx < 1 && c.my > 0 && c.my < 1) return [c.mx, c.my];
  const ph = etPhase(c);
  const stops: [number, number, number][] = [
    [0, 0.5, 0.51],
    // land just below each word so the gaze does not hide it
    [0.3, ET_BOX[1].x, ET_BOX[1].y + 0.075],
    [0.5, ET_BOX[0].x, ET_BOX[0].y + 0.075],
    [0.92, 0.5, 0.51],
  ];
  let k = stops.length - 1;
  while (k > 0 && ph < stops[k][0]) k--;
  const prev = stops[(k + stops.length - 1) % stops.length];
  const cur = stops[k];
  const tr = smooth((ph - cur[0]) / 0.035);
  // small fixational jitter
  const jx = c.reduced ? 0 : (vnoise(c.t * 0.004) - 0.5) * 0.012;
  const jy = c.reduced ? 0 : (vnoise(c.t * 0.004 + 9) - 0.5) * 0.012;
  return [lerp(prev[1], cur[1], tr) + jx, lerp(prev[2], cur[2], tr) + jy];
}
const eyetrack: Shape = {
  aspect: M_A,
  point(i, c, o) {
    const [gx, gy] = etGaze(c);
    const r = c.seed3[i];
    if (r < 0.15) {
      // the gaze: a bright dot inside a soft ring
      const ang = c.seed[i] * TAU + (c.reduced ? 0 : c.t * 0.002);
      const rad = c.seed2[i] < 0.55 ? Math.sqrt(c.seed2[i] / 0.55) * 0.022 : 0.045 + (c.seed2[i] - 0.55) * 0.02;
      set(o, gx + Math.cos(ang) * rad, gy + Math.sin(ang) * rad, c.seed2[i] < 0.55 ? 1.0 : 0.6, 1, c.seed2[i] < 0.55 ? 0.95 : 0.5);
    } else if (r < 0.4) {
      // four pictures; the one being looked at lights up
      const k = i & 3;
      const B = ET_BOX[k];
      const look = inBox(gx, gy, B.x, B.y, ET_HW, ET_HH) ? 1 : 0;
      const [x, y] = rectPerim(c.seed[i], B.x - ET_HW, B.y - ET_HH, B.x + ET_HW, B.y + ET_HH);
      set(o, x, y, 0.55 + 0.35 * look, 0.15 + 0.8 * look, 0.4 + 0.5 * look);
    } else {
      // proportion of looks over time: target, competitor, unrelated
      const ms = c.seed[i] * 1000;
      const now = etMs(etPhase(c));
      const g = c.seed2[i];
      const kind = g < 0.45 ? 0 : g < 0.8 ? 1 : 2;
      const v = kind === 0 ? etTarget(ms) : kind === 1 ? etComp(ms) : 0.06;
      set(
        o,
        ET_X0 + (ms / 1000) * (ET_X1 - ET_X0),
        ET_BASE - v * ET_H + (hash(i * 3.3) - 0.5) * 0.008,
        kind === 0 ? 0.9 : 0.7,
        kind === 0 ? 1 : kind === 1 ? 0.45 : 0.08,
        ms > now ? 0 : kind === 2 ? 0.45 : 0.85,
      );
    }
  },
  decor(g, m, c, p, a) {
    const s = fs(m, 0.032);
    const [gx, gy] = etGaze(c);
    const ph = etPhase(c);
    ET_BOX.forEach((B) => {
      const look = inBox(gx, gy, B.x, B.y, ET_HW, ET_HH);
      txt(g, B.w, X(m, B.x), Y(m, B.y), look ? p.warm : p.text, fs(m, 0.05, 11, 19), SERIF, 'center', a * (look ? 1 : 0.7));
    });
    if (ph < 0.12) txt(g, '+', X(m, 0.5), Y(m, 0.51), p.text, fs(m, 0.05, 12, 20), SANS, 'center', a);
    const ms = etMs(ph);
    const heard = ph < 0.12 ? '…' : 'beaker'.slice(0, Math.max(1, Math.ceil((ms / 520) * 6)));
    txt(g, `“Click on the ${heard}${ms < 520 && ph >= 0.12 ? '…' : ''}”`, X(m, 0.5), Y(m, 0.98), p.dim, s, MONO, 'center', a);
    seg(g, X(m, ET_X0), Y(m, ET_BASE + 0.02), X(m, ET_X1), Y(m, ET_BASE + 0.02), p.dim, a * 0.6);
    seg(g, X(m, ET_X0), Y(m, ET_BASE + 0.02), X(m, ET_X0), Y(m, ET_BASE - ET_H - 0.04), p.dim, a * 0.6);
    txt(g, 'looks to…', X(m, ET_X0), Y(m, ET_BASE - ET_H - 0.08), p.dim, s, MONO, 'left', a);
    txt(g, '1000 ms', X(m, ET_X1), Y(m, ET_BASE + 0.08), p.dim, s, MONO, 'right', a);
    txt(g, 'target', X(m, ET_X1), Y(m, ET_BASE - etTarget(1000) * ET_H - 0.05), p.warm, s, MONO, 'right', a * clamp01(ms / 700));
    txt(g, 'competitor', X(m, lerp(ET_X0, ET_X1, 0.5)), Y(m, ET_BASE - etComp(480) * ET_H - 0.05), p.text, s, MONO, 'center', a * clamp01((ms - 300) / 200));
    txt(g, 'move the cursor over the pictures', X(m, 0.5), Y(m, 0.03), p.dim, s, MONO, 'center', a * 0.8);
  },
};

export function createShapes(): Record<string, Shape> {
  return { scatter, wave, spectrogram, syllables, root, lexicon, erp, staff, stream, rhythm, wordorder, map, drift, paper, text404, behav, eeg, meg, fnirs, eyetrack };
}
