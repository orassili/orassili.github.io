/* Build-time: turn Natural Earth land outlines into a grid of dots covering
   Morocco and Europe, in Mercator, plus the cities of the CV. */
import { feature } from 'topojson-client';
import land50 from 'world-atlas/land-50m.json';
import cv from '../data/cv.yaml';

const LON0 = -11.5;
const LON1 = 21.5;
const LAT0 = 30.2;
const LAT1 = 54.6;
const ROWS = 52;

const rad = (d: number) => (d * Math.PI) / 180;
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2));
const invMerc = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

type Ring = { xs: Float64Array; ys: Float64Array; x0: number; x1: number; y0: number; y1: number };

let cache: ReturnType<typeof compute> | null = null;
export function getMapData() {
  if (!cache) cache = compute();
  return cache;
}

function compute() {
  const geo: any = feature(land50 as any, (land50 as any).objects.land);
  const polys: number[][][][] = [];
  const push = (g: any) => {
    if (!g) return;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p: number[][][]) => polys.push(p));
    else if (g.type === 'GeometryCollection') g.geometries.forEach(push);
  };
  if (geo.type === 'FeatureCollection') geo.features.forEach((f: any) => push(f.geometry));
  else push(geo.geometry);

  const rings: Ring[] = [];
  for (const poly of polys) {
    for (const ring of poly) {
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      for (const [x, y] of ring) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      if (x1 < LON0 - 1 || x0 > LON1 + 1 || y1 < LAT0 - 1 || y0 > LAT1 + 1) continue;
      rings.push({ xs: Float64Array.from(ring.map((p) => p[0])), ys: Float64Array.from(ring.map((p) => p[1])), x0, x1, y0, y1 });
    }
  }
  const inside = (lon: number, lat: number) => {
    let c = false;
    for (const r of rings) {
      if (lon < r.x0 || lon > r.x1 || lat < r.y0 || lat > r.y1) continue;
      const { xs, ys } = r;
      for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
        if (ys[i] > lat !== ys[j] > lat && lon < ((xs[j] - xs[i]) * (lat - ys[i])) / (ys[j] - ys[i]) + xs[i]) c = !c;
      }
    }
    return c;
  };

  const X0 = rad(LON0);
  const X1 = rad(LON1);
  const Y0 = merc(LAT0);
  const Y1 = merc(LAT1);
  const H = Y1 - Y0;
  const step = H / ROWS;
  const cols = Math.round((X1 - X0) / step);
  const dots: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < cols; c++) {
      const off = r % 2 ? 0.5 : 0;
      const px = X0 + (c + 0.25 + off) * step;
      const py = Y1 - (r + 0.5) * step;
      if (inside((px * 180) / Math.PI, invMerc(py))) {
        dots.push(+((px - X0) / H).toFixed(4), +((Y1 - py) / H).toFixed(4));
      }
    }
  }
  const project = (lon: number, lat: number) => ({ x: +((rad(lon) - X0) / H).toFixed(4), y: +((Y1 - merc(lat)) / H).toFixed(4) });
  const cities = cv.cities.map((c: any) => ({ key: c.key, name: c.name, years: c.years, ...project(c.lon, c.lat) }));
  const idx = (k: string) => cities.findIndex((c: { key: string }) => c.key === k);
  // newest first, to follow the CV timeline as it is read top to bottom
  const journey = [...cv.journey].reverse().map(idx).filter((k: number) => k >= 0);
  return { aspect: +((X1 - X0) / H).toFixed(4), dots, cities, journey };
}
