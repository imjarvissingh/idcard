import type { Backdrop } from './types';

const LINEAR = Float32Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});
const toSrgb = (l: number) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055);

export const linearLight = (r: number, g: number, b: number) =>
  0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!;

/**
 * Sharpness of a face patch at a fixed size: fine detail compared with overall contrast,
 * so a soft light or a darker skin tone doesn't read as blur.
 */
export function sharpness(rgba: Uint8ClampedArray, size: number): number {
  const from = Math.round(size * 0.25);
  const to = Math.round(size * 0.75);
  const grey = new Float32Array(size * size);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  }
  let detail = 0, sum = 0, sq = 0, n = 0;
  for (let y = from; y < to; y++) {
    for (let x = from; x < to; x++) {
      const i = y * size + x;
      const v = grey[i]!;
      const lap = 4 * v - grey[i - 1]! - grey[i + 1]! - grey[i - size]! - grey[i + size]!;
      detail += lap * lap;
      sum += v; sq += v * v; n++;
    }
  }
  const variance = sq / n - (sum / n) ** 2;
  return (1000 * detail) / n / (variance + 25);
}

interface Patch {
  level: number;
  spread: number;
  colour: [number, number, number];
}

function readPatch(rgba: Uint8ClampedArray): Patch {
  const n = rgba.length / 4;
  const levels = new Float32Array(n);
  const rgb = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)] as const;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4]!, g = rgba[i * 4 + 1]!, b = rgba[i * 4 + 2]!;
    rgb[0][i] = r; rgb[1][i] = g; rgb[2][i] = b;
    levels[i] = linearLight(r, g, b);
  }
  levels.sort();
  const at = (q: number) => levels[Math.floor(q * (n - 1))]!;
  const middle = (c: Uint8Array) => c.sort()[n >> 1]!;
  return { level: at(0.5), spread: at(0.9) - at(0.1), colour: [middle(rgb[0]), middle(rgb[1]), middle(rgb[2])] };
}

/**
 * Reads the wall from small patches on each side of the head. Busy patches (hair, windows, other people)
 * are ignored. A student casts a shadow on one side, so the brighter side is the one that shows
 * how the photo was exposed.
 */
export function readBackdrop(sides: Uint8ClampedArray[][]): Backdrop | null {
  const read = sides.map((patches) => patches.map(readPatch)).filter((p) => p.length);
  if (!read.length) return null;
  const isCalm = (p: Patch) => p.level > 0.08 && p.spread < 0.12 + 0.12 * p.level;
  const calm = read.map((p) => p.filter(isCalm)).filter((p) => p.length);
  const mean = (p: Patch[]) => p.reduce((s, q) => s + q.level, 0) / p.length;
  const lit = (calm.length ? calm : read).reduce((a, b) => (mean(b) > mean(a) ? b : a));
  const clearest = lit.reduce((a, b) => (b.spread < a.spread ? b : a));
  const levels = lit.map((p) => p.level);
  const agree = Math.max(...levels) - Math.min(...levels) < 0.35 * mean(lit);
  const wall: Backdrop = { level: mean(lit), colour: clearest.colour, plain: calm.length > 0 && agree };
  // Exposure can use one side in shadow. For colour require independent evidence on both sides.
  const [r, g, b] = wall.colour;
  if (wall.plain && calm.length === 2 && r < 250 && r > g && g > b && b / r < 0.82 && b / r >= 0.5 &&
      calm.flat().every(({ colour: [x, y, z], spread }) =>
        spread < 0.09 && x < 250 && Math.abs(y / x - g / r) < 0.04 && Math.abs(z / x - b / r) < 0.04)) {
    // Attenuation only. Scale both cuts together to preserve the direction of correction.
    const strength = Math.min(0.65, 0.15 / (1 - b / r));
    wall.balance = [1 - strength * (1 - b / r), 1 - strength * (1 - b / g)];
  }
  return wall;
}

/** Limits keep the change to what a camera exposure step would do. */
export const GAIN = { min: 0.85, max: 1.4 } as const;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * One brightness step per photo, so the same wall looks equally bright across a class.
 * Only the wall is compared. Faces are never measured, so no student's skin tone is pulled
 * towards anyone else's.
 */
export function evenGains(backdrops: (Backdrop | null)[]): number[] {
  const plain = backdrops.filter((b): b is Backdrop => !!b && b.plain);
  const none = backdrops.map(() => 1);
  if (plain.length < 3) return none;

  // Only the same wall can be compared, so first find the wall colour most of the class shares.
  const tints = plain.map((b) => tint(b.colour));
  const usual = { r: median(tints.map((t) => t.r)), g: median(tints.map((t) => t.g)) };
  const sameWall = (b: Backdrop | null): b is Backdrop => {
    if (!b?.plain) return false;
    const t = tint(b.colour);
    return Math.hypot(t.r - usual.r, t.g - usual.g) < SAME_TINT;
  };
  const peers = plain.filter(sameWall);
  if (peers.length < 3 || peers.length < plain.length * 0.6) return none;

  const target = median(peers.map((b) => b.level));
  return backdrops.map((b) => {
    if (!sameWall(b)) return 1;
    const gain = target / b.level;
    // This far apart is another place, not another exposure. Leave it alone.
    if (gain < 0.6 || gain > 1.8) return 1;
    const g = Math.min(GAIN.max, Math.max(GAIN.min, gain));
    return Math.abs(g - 1) < 0.03 ? 1 : g;
  });
}

const SAME_TINT = 0.035;
export function tint([r, g, b]: [number, number, number]) {
  const sum = r + g + b || 1;
  return { r: r / sum, g: g / sum };
}

/** One curve for the whole picture, with a soft shoulder so bright shirts don't burn out. */
export function gainCurve(gain: number): Uint8ClampedArray {
  const knee = 0.8;
  return Uint8ClampedArray.from({ length: 256 }, (_, v) => {
    const z = LINEAR[v]! * gain;
    const l = gain <= 1 || z <= knee ? z : knee + (1 - knee) * (1 - Math.exp(-(z - knee) / (1 - knee)));
    return toSrgb(l);
  });
}

export function applyCurve(rgba: Uint8ClampedArray, curve: Uint8ClampedArray, balance?: [number, number]): void {
  const red = balance ? curve.map(v => v * balance[0]) : curve;
  const green = balance ? curve.map(v => v * balance[1]) : curve;
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = red[rgba[i]!]!;
    rgba[i + 1] = green[rgba[i + 1]!]!;
    rgba[i + 2] = curve[rgba[i + 2]!]!;
  }
}
