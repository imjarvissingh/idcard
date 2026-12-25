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
  return { level: mean(lit), colour: clearest.colour, plain: calm.length > 0 && agree };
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
export function tint([r, g, b]: Rgb) {
  const sum = r + g + b || 1;
  return { r: r / sum, g: g / sum };
}

/**
 * The brightness staff choose for every photo. Lighter opens up the shadows and skin most and keeps white as white,
 * so shirts and walls never turn grey or burn out. Darker brings everything down together.
 */
function brighten(light: number, brightness: number) {
  const step = 8 ** brightness;
  return brightness > 0 ? (light * step) / (1 + light * (step - 1)) : light * step;
}

/** One curve for the whole picture, with a soft shoulder so bright shirts don't burn out. */
export function gainCurve(gain: number, brightness = 0): Uint8ClampedArray {
  const knee = 0.8;
  return Uint8ClampedArray.from({ length: 256 }, (_, v) => {
    const z = LINEAR[v]! * gain;
    const l = gain <= 1 || z <= knee ? z : knee + (1 - knee) * (1 - Math.exp(-(z - knee) / (1 - knee)));
    return toSrgb(brighten(l, brightness));
  });
}

export type Rgb = [number, number, number];

/** Applies one curve per colour channel. All three are the same unless the light was warm. */
export function applyCurves(rgba: Uint8ClampedArray, curves: readonly Uint8ClampedArray[]): void {
  const [r, g, b] = curves as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r[rgba[i]!]!;
    rgba[i + 1] = g[rgba[i + 1]!]!;
    rgba[i + 2] = b[rgba[i + 2]!]!;
  }
}

/** The curves for one photo: its brightness step, times its colour step in each channel, then the brightness staff chose. */
export const photoCurves = (gain: number, balance: Rgb = [1, 1, 1], brightness = 0) =>
  balance.map((c) => gainCurve(gain * c, brightness));

export const COLOUR = {
  /** Share of the class that may be warmer than the shade taken as the real wall. */
  usual: 0.7,
  /** Blue compared with red may be this much below the class before anything is changed. */
  slack: 0.02,
  /** The most that blue is lifted compared with red. */
  most: 1.5,
  /** Walls further apart than this in tint are two different walls. */
  sameWall: 0.06,
} as const;

/**
 * One colour step per photo for shots that came out warmer than the rest of the class in front of the same wall.
 * The wall keeps its brightness and its own shade of cream: photos are matched to each other, not to white.
 * Like the brightness step, it only looks at the wall, never the face.
 */
export function evenColours(backdrops: (Backdrop | null)[]): (Rgb | undefined)[] {
  const none = backdrops.map(() => undefined);
  const walls = backdrops.filter((b): b is Backdrop => !!b?.plain && b.colour[0] >= b.colour[2]);
  const blue = (b: Backdrop) => b.colour[2] / b.colour[0];
  const green = (b: Backdrop) => b.colour[1] / b.colour[0];
  if (walls.length < 5) return none;
  const usual = walls.map(blue).sort((a, b) => a - b)[Math.floor(COLOUR.usual * (walls.length - 1))]!;
  const like = walls.filter((b) => Math.abs(blue(b) - usual) <= 0.03);
  // One or two odd photos can't say what the wall looks like.
  if (like.length < 3) return none;
  const wall = { blue: usual - COLOUR.slack, green: median(like.map(green)) };
  const wallTint = tint([1, wall.green, usual]);

  return backdrops.map((b) => {
    if (!b?.plain || blue(b) >= wall.blue) return undefined;
    const t = tint(b.colour);
    if (Math.hypot(t.r - wallTint.r, t.g - wallTint.g) > COLOUR.sameWall) return undefined;
    const [r, g, bl] = b.colour.map((v) => LINEAR[v]!) as Rgb;
    const goal = (share: number) => LINEAR[Math.round(b.colour[0] * share)]! / r;
    const lift = goal(wall.blue) / (bl / r);
    const limit = Math.min(1, Math.log(COLOUR.most) / Math.log(lift));
    // Warm light takes about twice as much from blue as from green, so green never moves by more than that.
    const greenLift = Math.min(Math.sqrt(lift), Math.max(1, goal(wall.green) / (g / r)));
    const step: Rgb = [1, greenLift ** limit, lift ** limit];
    const light = (c: Rgb) => 0.2126 * r * c[0] + 0.7152 * g * c[1] + 0.0722 * bl * c[2];
    const keep = light([1, 1, 1]) / light(step);
    return step.map((c) => c * keep) as Rgb;
  });
}

/**
 * Makes a drawn card into a small one, with the Lanczos filter photo editors use: a plain average of each block turns
 * a 60 pixel face soft. The larger size has to be a whole number of times the smaller one.
 */
export function reduce(rgba: Uint8ClampedArray, width: number, height: number, toWidth: number, toHeight: number): Uint8ClampedArray {
  const k = width / toWidth;
  if (!Number.isInteger(k) || k !== height / toHeight) throw new Error(`Can’t reduce ${width} × ${height} to ${toWidth} × ${toHeight}`);
  const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  // Every small pixel sits at the middle of its block, so all of them share one row of weights.
  const reach = 3 * k;
  const first = Math.ceil(k / 2 - 0.5 - reach);
  const weights = Array.from({ length: Math.floor(k / 2 - 0.5 + reach) - first + 1 }, (_, n) => {
    const x = (first + n - (k / 2 - 0.5)) / k;
    return Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const at = (n: number, size: number) => Math.min(size - 1, Math.max(0, n));

  const rows = new Float32Array(toWidth * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < toWidth; x++) for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (let n = 0; n < weights.length; n++) sum += weights[n]! * rgba[(y * width + at(x * k + first + n, width)) * 4 + c]!;
    rows[(y * toWidth + x) * 3 + c] = sum / total;
  }
  const out = new Uint8ClampedArray(toWidth * toHeight * 4).fill(255);
  for (let y = 0; y < toHeight; y++) for (let x = 0; x < toWidth; x++) for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (let n = 0; n < weights.length; n++) sum += weights[n]! * rows[(at(y * k + first + n, height) * toWidth + x) * 3 + c]!;
    out[(y * toWidth + x) * 4 + c] = sum / total;
  }
  return out;
}
