import { describe, expect, test } from 'vitest';
import { applyCurves, evenColours, evenGains, gainCurve, linearLight, photoCurves, readBackdrop, type Rgb, reduce } from '../src/core/pixels';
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
    applyCurves(px, photoCurves(1));
    expect([...px]).toEqual([10, 100, 200, 77]);
  });
});

describe('the brightness staff choose', () => {
  const at = (brightness: number, gain = 1) => [...gainCurve(gain, brightness)];
  test('changes nothing at 0', () => {
    for (const gain of [0.85, 1, 1.4]) expect(at(0, gain)).toEqual([...gainCurve(gain)]);
    expect(at(0)).toEqual(Array.from({ length: 256 }, (_, v) => v));
  });
  test('every step up is lighter and every step down is darker, with no jump at the first step', () => {
    const steps = Array.from({ length: 21 }, (_, n) => at((n - 10) / 20));
    steps.forEach((c, n) => {
      expect(c.every((v, i) => i === 0 || v >= c[i - 1]!)).toBe(true);
      if (n) expect(c.every((v, i) => v >= steps[n - 1]![i]!)).toBe(true);
      if (n) expect(c[128]!).toBeGreaterThan(steps[n - 1]![128]!);
    });
    expect(at(0.05)[128]! - 128).toBeLessThan(8);
  });
  test('white stays white when photos are made lighter', () => {
    expect(at(0.05)[255]).toBe(255);
    expect(at(0.5)[255]).toBe(255);
    expect(at(-0.5)[255]).toBeLessThan(200);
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

describe('evening out colour', () => {
  const cream: [number, number, number] = [220, 212, 194];
  const orange: [number, number, number] = [209, 185, 147];
  const classWith = (...odd: [number, number, number][]) => [...Array(6).fill(cream), ...odd].map((c) => wall(0.6, c));
  const shown = (c: [number, number, number], balance: Rgb) => {
    const px = new Uint8ClampedArray([...c, 255]);
    applyCurves(px, photoCurves(1, balance));
    return [...px].slice(0, 3) as [number, number, number];
  };

  test('brings an orange shot close to its class without darkening the wall', () => {
    const balance = evenColours(classWith(orange)).at(-1)!;
    const after = shown(orange, balance);
    expect(after[2] / after[0]).toBeGreaterThan(0.82);
    expect(after[2] / after[0]).toBeLessThan(cream[2] / cream[0]);
    expect(linearLight(...after)).toBeCloseTo(linearLight(...orange), 1);
  });
  test('leaves the ordinary photos of the class alone, whatever shade the wall is', () => {
    expect(evenColours(classWith(orange)).slice(0, 6)).toEqual(Array(6).fill(undefined));
    expect(evenColours(Array(8).fill(wall(0.6, orange)))).toEqual(Array(8).fill(undefined));
  });
  test('grows smoothly, so two nearly equal walls never end up apart', () => {
    const ratios = [194, 190, 186, 182, 178, 174].map((b) => {
      const c: [number, number, number] = [220, 208, b];
      const balance = evenColours(classWith(c)).at(-1);
      const after = balance ? shown(c, balance) : c;
      return after[2] / after[0];
    });
    ratios.slice(1).forEach((r, n) => expect(Math.abs(r - ratios[n]!)).toBeLessThan(0.025));
  });
  test('does nothing for a different wall, a busy background or a handful of photos', () => {
    expect(evenColours(classWith([230, 200, 90])).at(-1)).toBeUndefined();
    expect(evenColours([...classWith(), wall(0.6, orange, false), null]).slice(-2)).toEqual([undefined, undefined]);
    expect(evenColours([wall(0.6, cream), wall(0.6, cream), wall(0.6, orange)])).toEqual([undefined, undefined, undefined]);
  });
});

test('a small size in pixels keeps flat colours, sharp edges and mirror symmetry', () => {
  const flat = reduce(new Uint8ClampedArray(60 * 30 * 4).fill(140), 60, 30, 10, 5);
  expect(flat.length).toBe(10 * 5 * 4);
  expect(flat.every((v, n) => v === (n % 4 === 3 ? 255 : 140))).toBe(true);
  // Dark grey beside light grey, with the edge through the middle of a small pixel.
  const edge = (dark: (x: number) => boolean) => {
    const px = new Uint8ClampedArray(60 * 30 * 4).fill(255);
    for (let y = 0; y < 30; y++) for (let x = 0; x < 60; x++) px.set(Array(3).fill(dark(x) ? 60 : 200), (y * 60 + x) * 4);
    const out = reduce(px, 60, 30, 10, 5);
    return Array.from({ length: 10 }, (_, x) => out[(2 * 10 + x) * 4]!);
  };
  const left = edge((x) => x < 27);
  expect(left[0]).toBe(60);
  expect(left[9]).toBe(200);
  expect(left[4]).toBe(130);
  // Crisper than a plain average: the pixels beside the edge go a little past it.
  expect(left[3]).toBeLessThan(60);
  expect(left[5]).toBeGreaterThan(200);
  expect(edge((x) => x >= 33)).toEqual([...left].reverse());
  expect(() => reduce(new Uint8ClampedArray(12 * 6 * 4), 12, 6, 5, 2)).toThrow();
});
