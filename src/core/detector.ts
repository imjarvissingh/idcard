import type { Point } from './types';

export interface Detection {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  /** Eye on the left of the picture, eye on the right, nose, mouth left, mouth right. */
  points: Point[];
}

export const STRIDES = [8, 16, 32] as const;

/** RGBA pixels to the detector's input: planar blue, green, red, 0..255. */
export function toDetectorInput(rgba: Uint8ClampedArray, size: number): Float32Array {
  const n = size;
  const out = new Float32Array(n * 3);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[i] = rgba[p + 2]!;
    out[n + i] = rgba[p + 1]!;
    out[2 * n + i] = rgba[p]!;
  }
  return out;
}

export type RawOutput = Record<string, Float32Array>;

/** Turns the detector's raw grids into faces, in input pixels. */
export function decodeDetections(raw: RawOutput, width: number, height: number, minScore: number): Detection[] {
  const found: Detection[] = [];
  for (const stride of STRIDES) {
    const cls = raw[`cls_${stride}`]!;
    const obj = raw[`obj_${stride}`]!;
    const box = raw[`bbox_${stride}`]!;
    const kps = raw[`kps_${stride}`]!;
    const cols = width / stride;
    const rows = height / stride;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(Math.max(0, cls[i]!) * Math.max(0, obj[i]!));
        if (score < minScore) continue;
        const w = Math.exp(box[i * 4 + 2]!) * stride;
        const h = Math.exp(box[i * 4 + 3]!) * stride;
        const points: Point[] = [];
        for (let k = 0; k < 5; k++) {
          points.push({ x: (kps[i * 10 + k * 2]! + c) * stride, y: (kps[i * 10 + k * 2 + 1]! + r) * stride });
        }
        found.push({
          x: (c + box[i * 4]!) * stride - w / 2,
          y: (r + box[i * 4 + 1]!) * stride - h / 2,
          width: w,
          height: h,
          score,
          points,
        });
      }
    }
  }
  return found;
}

function overlap(a: Detection, b: Detection): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inner = w * h;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  // A small box inside a big one is the same face seen at another scale.
  return Math.max(inner / (areaA + areaB - inner), (0.6 * inner) / Math.min(areaA, areaB));
}

/** Keeps the best box for each face. */
export function mergeDetections(all: Detection[], maxOverlap = 0.35): Detection[] {
  const sorted = [...all].sort((a, b) => b.score - a.score);
  const kept: Detection[] = [];
  for (const d of sorted) if (kept.every((k) => overlap(k, d) < maxOverlap)) kept.push(d);
  return kept;
}
