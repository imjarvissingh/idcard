import { describe, expect, test } from 'vitest';
import { centredCrop, emptyShare, frameFace, HAIR_MARGIN, MAX_ZOOM_OUT, toCard, toPhoto } from '../src/core/framing';
import { cleanSettings, dropOldPreset, outputSize, SCHOOL_PRESET as S } from '../src/core/settings';
import type { Face } from '../src/core/types';

const face = (over: Partial<Face> = {}): Face => ({
  eyes: { x: 700, y: 900 }, centreX: { x: 700, y: 950 }, tilt: 0, headHeight: 600, hairAbove: null, hairCut: false, outline: [], ...over,
});

/** The same head, turned about its eyes. */
const turned = (tilt: number): Face =>
  face({ tilt, centreX: { x: 700 - 50 * Math.sin(tilt), y: 900 + 50 * Math.cos(tilt) } });

describe('card size', () => {
  test('35 x 45 mm at 300 DPI is the size of the school’s earlier crops', () => {
    expect(outputSize(S)).toEqual({ width: 413, height: 531 });
  });
  test('bad saved settings fall back to safe ones', () => {
    expect(cleanSettings({ widthMm: NaN, headSize: 9, dpi: -5, border: 'yes' as never })).toEqual({ ...S, headSize: 0.85, dpi: 150 });
    expect(cleanSettings(null)).toEqual(S);
  });
});

test('settings saved by the first version move to the new preset, but staff choices stay', () => {
  expect(cleanSettings({ pixels: { width: 60, height: 70 } }).pixels).toEqual({ width: 60, height: 70 });
  for (const pixels of [{ width: 60 }, { width: 6, height: 7 }, { width: 60.5, height: 70 }, '60x70', 5]) expect(cleanSettings({ pixels: pixels as never }).pixels).toBeNull();
  expect(cleanSettings({ brightness: 7, fileType: 'gif' as never })).toEqual({ ...S, brightness: 0.5 });
  expect(cleanSettings(dropOldPreset({ ...S, headSize: 0.61, eyeLine: 0.38, border: false }))).toEqual({ ...S, border: false });
  expect(dropOldPreset({ headSize: 0.7, eyeLine: 0.38 })).toEqual({ headSize: 0.7, eyeLine: 0.38 });
  expect(dropOldPreset(null)).toBeNull();
});

describe('placing the frame', () => {
  test.each([0, 0.2, -0.35, Math.PI / 2, Math.PI])('puts eyes and centre in the same place at a tilt of %f', (tilt) => {
    const f = turned(tilt);
    const crop = frameFace(f, S);
    const eyes = toCard(f.eyes, crop, S);
    expect(eyes.x).toBeCloseTo(0.5, 6);
    expect(eyes.y).toBeCloseTo(S.eyeLine, 6);
    expect(toCard(f.centreX, crop, S).x).toBeCloseTo(0.5, 6);
  });
  test('gives near and far students the same head size', () => {
    for (const headHeight of [150, 600, 2400]) {
      const crop = frameFace(face({ headHeight }), S);
      const top = toCard({ x: 700, y: 900 }, crop, S);
      const bottom = toCard({ x: 700, y: 900 + headHeight }, crop, S);
      expect(bottom.y - top.y).toBeCloseTo(S.headSize, 6);
    }
  });
  test('makes room for tall hair without moving the eyes', () => {
    const f = face({ hairAbove: 450 });
    const crop = frameFace(f, S);
    expect(toCard({ x: 700, y: 900 - 450 }, crop, S).y).toBeCloseTo(HAIR_MARGIN, 6);
    expect(toCard(f.eyes, crop, S).y).toBeCloseTo(S.eyeLine, 6);
    expect(frameFace(face({ hairAbove: 320 }), S)).toEqual(frameFace(face(), S));
  });
  test('never shrinks the face beyond the limit', () => {
    expect(frameFace(face({ hairAbove: 5000 }), S).width).toBeCloseTo(frameFace(face(), S).width * MAX_ZOOM_OUT, 6);
  });
  test('leaves the tilt alone when straightening is off', () => {
    expect(frameFace(turned(0.3), { ...S, straighten: false }).angle).toBe(0);
  });
  test('card and photo positions convert both ways', () => {
    const crop = { cx: 300, cy: 500, width: 200, angle: 0.4 };
    const p = toCard(toPhoto({ x: 0.2, y: 0.9 }, crop, S), crop, S);
    expect(p.x).toBeCloseTo(0.2);
    expect(p.y).toBeCloseTo(0.9);
  });
});

describe('empty space', () => {
  test('is none for a frame inside the photo and measured when it hangs over', () => {
    const photo = { width: 1000, height: 2000 };
    expect(emptyShare(centredCrop(photo, S), photo, S)).toBe(0);
    expect(emptyShare({ cx: 0, cy: 1000, width: 400, angle: 0 }, photo, S)).toBeCloseTo(0.5, 1);
  });
});

test('rotated frames skip interior sampling only when all corners fit', () => {
  const crop = { cx: 500, cy: 500, width: 200, angle: Math.PI / 4 };
  const photo = { width: 1000, height: 1000 };
  expect(emptyShare(crop, photo, S)).toBe(0);
  expect(emptyShare({ ...crop, cx: 100 }, photo, S)).toBeGreaterThan(0);
});
