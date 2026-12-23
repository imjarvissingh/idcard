import { describe, expect, test } from 'vitest';
import { applyCurve, evenGains, gainCurve, readBackdrop } from '../src/core/pixels';
import { setJpegDpi } from '../src/core/render';
import type { Backdrop } from '../src/core/types';

const wall = (level: number, colour: [number, number, number] = [220, 210, 190], plain = true): Backdrop => ({ level, colour, plain });

describe('evening out brightness', () => {
  test('brings a dark and a bright shot of the same wall towards the class', () => {
    const g = evenGains([wall(0.5), wall(0.5), wall(0.4), wall(0.55)]);
    expect(g[0]).toBe(1);
    expect(g[2]).toBeCloseTo(1.25);
    expect(g[3]).toBeCloseTo(0.5 / 0.55);
  });
  test('never goes beyond its limits, and leaves another place alone', () => {
    const g = evenGains([wall(0.5), wall(0.5), wall(0.5), wall(0.3), wall(0.05), wall(0.35, [120, 170, 230])]);
    expect(g.slice(3)).toEqual([1.4, 1, 1]);
  });
  test('does nothing without enough photos of one wall', () => {
    expect(evenGains([wall(0.5), wall(0.3), null])).toEqual([1, 1, 1]);
    expect(evenGains([wall(0.5), wall(0.5, [90, 150, 220]), wall(0.4, [220, 120, 90]), wall(0.6, [120, 200, 90])])).toEqual([1, 1, 1, 1]);
  });
  test('uses one rising curve, so lighter always stays lighter than darker', () => {
    for (const gain of [0.85, 1, 1.4]) {
      const c = gainCurve(gain);
      expect([...c].every((v, i) => i === 0 || v >= c[i - 1]!)).toBe(true);
    }
    const px = new Uint8ClampedArray([10, 100, 200, 77]);
    applyCurve(px, gainCurve(1));
    expect([...px]).toEqual([10, 100, 200, 77]);
  });
});

test('a busy background is not treated as a wall', () => {
  const busy = new Uint8ClampedArray(24 * 24 * 4).map((_, i) => ((i >> 2) % 7 < 3 ? 30 : 230));
  expect(readBackdrop([[busy], [busy]])?.plain).toBe(false);
  expect(readBackdrop([[new Uint8ClampedArray(24 * 24 * 4).fill(200)], [busy]])?.plain).toBe(true);
});

test('a shadow on one side of the student doesn’t change the wall reading', () => {
  const patch = (v: number) => new Uint8ClampedArray(24 * 24 * 4).fill(v);
  const lit = readBackdrop([[patch(220), patch(218)], [patch(219)]])!;
  const shaded = readBackdrop([[patch(220), patch(218)], [patch(120)]])!;
  expect(shaded.plain).toBe(true);
  expect(shaded.level).toBeCloseTo(lit.level, 2);
});

test('print size is written into the JPEG with or without a header block', () => {
  const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xdb]);
  expect([...setJpegDpi(jfif, 300).slice(13, 18)]).toEqual([1, 1, 44, 1, 44]);
  const bare = setJpegDpi(new Uint8Array([0xff, 0xd8, 0xff, 0xdb]), 300);
  expect(bare.length).toBe(22);
  expect([...bare.slice(13, 18)]).toEqual([1, 1, 44, 1, 44]);
});

test('only consistent warm walls reduce the cast, without boosting any channel', () => {
  const patch = (r: number, g: number, b: number) => new Uint8ClampedArray([r, g, b, 255]);
  const warm = patch(240, 200, 160);
  const neutral = patch(220, 214, 210);
  const balance = readBackdrop([[warm], [warm]])!.balance!;
  expect(balance[0]).toBeCloseTo(0.85);
  const px = new Uint8ClampedArray([...warm, 85, 56, 38, 90]);
  applyCurve(px, gainCurve(1), balance);
  expect([...px]).toEqual([204, 182, 160, 255, 72, 51, 38, 90]);
  for (const other of [neutral, patch(226, 214, 188), patch(255, 210, 140), patch(240, 150, 50)]) {
    expect(readBackdrop([[other], [other]])?.balance).toBeUndefined();
    expect(readBackdrop([[warm], [other]])?.balance).toBeUndefined();
  }
  expect(readBackdrop([[warm]])?.balance).toBeUndefined();
});
