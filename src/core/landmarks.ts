import type { Detection } from './detector';
import { linearLight } from './pixels';
import type { Face, Point } from './types';

export const MESH_SIZE = 256;

/** The square, tilted patch of the photo that is given to the landmark model. */
export interface Patch {
  cx: number;
  cy: number;
  size: number;
  angle: number;
}

/** 478 face points in photo pixels. */
export type Mesh = Point[];

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function patchFromDetection(d: Detection): Patch {
  const [l, r] = d.points as [Point, Point];
  return {
    cx: d.x + d.width / 2,
    cy: d.y + d.height / 2,
    size: 1.5 * Math.max(d.width, d.height),
    angle: Math.atan2(r.y - l.y, r.x - l.x),
  };
}

/** A tighter patch from a first set of points, so every face is measured at the same scale and upright. */
export function patchFromMesh(mesh: Mesh): Patch {
  const angle = eyeTilt(mesh);
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of mesh) {
    const x = p.x * cos - p.y * sin;
    const y = p.x * sin + p.y * cos;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return {
    cx: mx * cos + my * sin,
    cy: -mx * sin + my * cos,
    size: 1.5 * Math.max(x1 - x0, y1 - y0),
    angle,
  };
}

export function meshFromOutput(raw: Float32Array, patch: Patch): Mesh {
  const mesh: Mesh = [];
  const k = patch.size / MESH_SIZE;
  const cos = Math.cos(patch.angle);
  const sin = Math.sin(patch.angle);
  for (let i = 0; i < 478; i++) {
    const x = (raw[i * 3]! - MESH_SIZE / 2) * k;
    const y = (raw[i * 3 + 1]! - MESH_SIZE / 2) * k;
    mesh.push({ x: patch.cx + x * cos - y * sin, y: patch.cy + x * sin + y * cos });
  }
  return mesh;
}

// Point numbers in the landmark model. Left and right are as seen in the picture.
const EYE_L = { outer: 33, inner: 133, iris: 468 };
const EYE_R = { outer: 263, inner: 362, iris: 473 };
const FOREHEAD = 10;
const CHIN = 152;
const CHEEK_L = 234;
const CHEEK_R = 454;
const NOSE = 1;
const OUTLINE = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150,
  136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

export function eyeTilt(m: Mesh): number {
  const l = mid(m[EYE_L.outer]!, m[EYE_L.inner]!);
  const r = mid(m[EYE_R.outer]!, m[EYE_R.inner]!);
  return Math.atan2(r.y - l.y, r.x - l.x);
}

/** Hairline-to-chin height of an average face divided by its width. Lets width steady the height reading. */
export const HEIGHT_PER_WIDTH = 1.25;
/** Top of hair to chin, compared with the hairline-to-chin height the model gives. */
export const HAIR_ALLOWANCE = 1.27;

export function measureFace(m: Mesh): Face {
  const eyeL = mid(m[EYE_L.outer]!, m[EYE_L.inner]!);
  const eyeR = mid(m[EYE_R.outer]!, m[EYE_R.inner]!);
  const eyes = mid(eyeL, eyeR);
  const cheeks = mid(m[CHEEK_L]!, m[CHEEK_R]!);
  const height = dist(m[FOREHEAD]!, m[CHIN]!);
  const width = dist(m[CHEEK_L]!, m[CHEEK_R]!) * HEIGHT_PER_WIDTH;
  return {
    eyes,
    centreX: mid(eyes, cheeks),
    tilt: eyeTilt(m),
    headHeight: Math.pow(height, 0.7) * Math.pow(width, 0.3) * HAIR_ALLOWANCE,
    hairAbove: null,
    hairCut: false,
    outline: OUTLINE.map((i) => m[i]!),
  };
}

/** How far the nose sits off the middle of the face, as a share of face width. */
export function turnAmount(m: Mesh): number {
  const l = dist(m[NOSE]!, m[CHEEK_L]!);
  const r = dist(m[NOSE]!, m[CHEEK_R]!);
  return Math.abs(l - r) / (l + r);
}

/** The 146 points the expression model reads. */
export const EXPRESSION_POINTS = [
  0, 1, 4, 5, 6, 7, 8, 10, 13, 14, 17, 21, 33, 37, 39, 40, 46, 52, 53, 54, 55, 58, 61, 63, 65, 66, 67, 70, 78, 80, 81,
  82, 84, 87, 88, 91, 93, 95, 103, 105, 107, 109, 127, 132, 133, 136, 144, 145, 146, 148, 149, 150, 152, 153, 154, 155,
  157, 158, 159, 160, 161, 162, 163, 168, 172, 173, 176, 178, 181, 185, 191, 195, 197, 234, 246, 249, 251, 263, 267,
  269, 270, 276, 282, 283, 284, 285, 288, 291, 293, 295, 296, 297, 300, 308, 310, 311, 312, 314, 317, 318, 321, 323,
  324, 332, 334, 336, 338, 356, 361, 362, 365, 373, 374, 375, 377, 378, 379, 380, 381, 382, 384, 385, 386, 387, 388,
  389, 390, 397, 398, 400, 402, 405, 409, 415, 454, 466, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477,
];
export const BLINK_LEFT = 9;
export const BLINK_RIGHT = 10;

/** Height of the eye opening divided by eye width, for the more closed eye. */
export function eyeOpening(m: Mesh): number {
  const open = (top: number[], bottom: number[], a: number, b: number) =>
    top.reduce((s, t, i) => s + dist(m[t]!, m[bottom[i]!]!), 0) / top.length / dist(m[a]!, m[b]!);
  return Math.min(open([159, 158, 160], [145, 153, 144], 33, 133), open([386, 385, 387], [374, 380, 373], 362, 263));
}

/**
 * Light coming from the darker part of the pupils, compared with the cheeks, for the worse eye.
 * An eye that can be seen has a pupil far darker than the skin. Glare on glasses hides it.
 * `points` are pixels of the upright face patch.
 */
export function irisLight(rgba: Uint8ClampedArray, size: number, points: Point[]) {
  const around = (c: Point, r: number, q: number) => {
    const v: number[] = [];
    for (let y = Math.floor(c.y - r); y <= c.y + r; y++) {
      for (let x = Math.floor(c.x - r); x <= c.x + r; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size || Math.hypot(x - c.x, y - c.y) > r) continue;
        const i = (y * size + x) * 4;
        v.push(linearLight(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!));
      }
    }
    return v.sort((a, b) => a - b)[Math.floor(q * (v.length - 1))] ?? 0;
  };
  const eye = (iris: number, cheek: number) => {
    const r = [1, 2, 3, 4].reduce((s, n) => s + dist(points[iris]!, points[iris + n]!), 0) / 4;
    return around(points[iris]!, r * 0.8, 0.25) / Math.max(0.01, around(points[cheek]!, r, 0.5));
  };
  const left = eye(EYE_L.iris, 50), right = eye(EYE_R.iris, 280);
  return { irisLight: Math.max(left, right), darkerIris: Math.min(left, right) };
}
