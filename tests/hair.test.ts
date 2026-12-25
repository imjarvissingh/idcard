import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, test } from 'vitest';
import { findFlags } from '../src/core/flags';
import { frameFace } from '../src/core/framing';
import { findHairTop, HAIR_VIEW } from '../src/core/hair';
import { drawCard } from '../src/core/render';
import { SCHOOL_PRESET as S } from '../src/core/settings';
import type { Analysis, Face, Photo, Quality } from '../src/core/types';
import { canvas } from './support/node';

const HEAD = HAIR_VIEW.pixelsPerHead;
const W = Math.round(HAIR_VIEW.width * HEAD);
const H = Math.round(HAIR_VIEW.height * HEAD);
const WALL = 'rgb(225,215,195)';

/** A dark round head in front of a wall. `top` is the row where the hair starts, `edge` where the photo ends. */
function scene({ top = 30, edge = 0, wall = WALL, extra = (_: ReturnType<ReturnType<typeof createCanvas>['getContext']>) => {} } = {}) {
  const ctx = createCanvas(W, H).getContext('2d');
  ctx.fillStyle = wall;
  ctx.fillRect(0, edge, W, H);
  extra(ctx as never);
  ctx.fillStyle = 'rgb(35,28,25)';
  ctx.beginPath();
  ctx.ellipse(W / 2, top + 45, 28, 45, 0, 0, 7);
  ctx.fill();
  if (edge) ctx.clearRect(0, 0, W, edge);
  return findHairTop(ctx.getImageData(0, 0, W, H).data as Uint8ClampedArray, W, H, HEAD);
}

describe('finding the top of the hair', () => {
  test.each([20, 30, 40])('against a plain wall, hair starting at row %i', (top) => {
    const found = scene({ top })!;
    expect(Math.abs(H - top - found.above)).toBeLessThanOrEqual(3);
    expect(found.cut).toBe(false);
  });
  test('a loose strand or a shadow doesn’t count as hair', () => {
    const found = scene({
      extra: (c: any) => {
        c.fillStyle = 'rgb(30,30,30)';
        c.fillRect(W / 2, 5, 2, 40);
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.fillRect(W * 0.7, 0, W, H);
      },
    })!;
    expect(Math.abs(H - 30 - found.above)).toBeLessThanOrEqual(3);
  });
  test('says so when the photo ends at the hair', () => {
    expect(scene({ top: 15, edge: 24 })!.cut).toBe(true);
  });
  test('gives no answer in front of a busy background', () => {
    expect(scene({ extra: (c: any) => { for (let y = 0; y < H; y += 6) { c.fillStyle = y % 12 ? 'rgb(30,90,40)' : 'rgb(200,220,120)'; c.fillRect(0, y, W, 6); } } })).toBeNull();
  });
});

const face: Face = { eyes: { x: 500, y: 600 }, centreX: { x: 500, y: 640 }, tilt: 0, headHeight: 400, hairAbove: 220, hairCut: false, outline: [] };
const quality: Quality = { sharpness: 200, eyeOpening: 0.3, blink: 0.1, irisLight: 0.08, turned: 0 };
const analysis = (f: Partial<Face> = {}, q: Partial<Quality> = {}): Analysis => ({
  width: 1000, height: 1400, faceCount: 1, face: { ...face, ...f }, quality: { ...quality, ...q },
  backdrop: { level: 0.6, colour: [225, 215, 195], plain: true },
});
const flags = (a: Analysis) => findFlags(a, frameFace(a.face!, S), S);

describe('warnings from real classes', () => {
  test('glare on glasses is told apart from shut eyes', () => {
    expect(flags(analysis())).toEqual([]);
    expect(flags(analysis({}, { eyeOpening: 0.18, blink: 0.4, irisLight: 0.4 }))).toEqual(['glare']);
    expect(flags(analysis({}, { eyeOpening: 0.05, blink: 0.8, irisLight: 0.4 }))).toEqual(['eyes-closed']);
  });
  test('hair that runs out of the photo is flagged once', () => {
    expect(flags(analysis({ hairCut: true, eyes: { x: 500, y: 220 } }))).toEqual(['hair-cut']);
  });
  test('a little missing wall above whole hair needs no retake, missing shoulders do', () => {
    expect(flags(analysis({ eyes: { x: 500, y: 245 } }))).toEqual([]);
    expect(flags(analysis({ eyes: { x: 180, y: 600 }, centreX: { x: 180, y: 640 } }))).toEqual(['no-room']);
  });
});

test('missing wall above the head is carried on without a seam, and hair is not smeared', () => {
  const c = createCanvas(1000, 1400);
  const ctx = c.getContext('2d');
  const shade = ctx.createLinearGradient(0, 0, 1000, 0);
  shade.addColorStop(0, 'rgb(230,220,200)');
  shade.addColorStop(1, 'rgb(190,180,160)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 1000, 1400);
  ctx.fillStyle = 'rgb(30,25,22)';
  ctx.fillRect(400, 0, 200, 700);
  const photo: Photo = { source: c as unknown as CanvasImageSource, width: 1000, height: 1400, close() {} };
  const crop = { cx: 500, cy: 550, width: 1000, angle: 0 };
  const card = drawCard(photo, { crop, settings: { ...S, border: false }, gain: 1, fill: [215, 205, 185] }, canvas);
  const at = (x: number, y: number) => (card.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(x, y, 1, 1).data[0]!;
  const seam = Math.round((-(550 - 1000 * (531 / 413) / 2) / (1000 * (531 / 413))) * 531);
  expect(seam).toBeGreaterThan(8);
  for (const x of [20, 100, 320, 400]) expect(Math.abs(at(x, seam - 4) - at(x, seam + 4)), `x ${x}`).toBeLessThan(8);
  expect(at(206, seam - 4)).toBeGreaterThan(180);
});

test('wall balance covers the whole card including fill, before the border', () => {
  const source = canvas(413, 531);
  const ctx = source.getContext('2d')!;
  ctx.fillStyle = 'rgb(240,200,160)';
  ctx.fillRect(0, 0, 413, 531);
  const photo = { source, width: 413, height: 531, close() {} };
  const crop = { cx: 206.5, cy: 245, width: 413, angle: 0 };
  const card = drawCard(photo, { crop, settings: S, gain: 1, fill: [240, 200, 160], balance: [0.9, 1, 1.2] }, canvas);
  for (const y of [5, 250]) {
    expect([...card.getContext('2d')!.getImageData(200, y, 1, 1).data]).toEqual([229, 200, 174, 255]);
  }
});

test('narrow lids with two hidden pupils merit review even with possible glare', () => {
  const narrow = { eyeOpening: 0.18, blink: 0.32, irisLight: 0.7 };
  expect(flags(analysis({}, { ...narrow, darkerIris: 0.5 }))).toEqual(['glare', 'eyes-closed']);
  expect(flags(analysis({}, { ...narrow, darkerIris: 0.08 }))).toEqual(['glare']);
  expect(flags(analysis({}, { ...narrow, darkerIris: 0.5, eyeOpening: 0.3 }))).toEqual(['glare']);
  expect(flags(analysis({}, { eyeOpening: 0.16, blink: 0.39, irisLight: 0.03 }))).toEqual([]);
});

test('a head turn and shut eyes can both require a check', () => {
  expect(flags(analysis({}, { turned: 0.32 }))).toEqual([]);
  expect(flags(analysis({}, { turned: 0.34, eyeOpening: 0.06 }))).toEqual(['eyes-closed', 'turned']);
});
