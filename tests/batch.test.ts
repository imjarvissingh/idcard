import { expect, test } from 'vitest';
import { Session } from '../src/core/session';
import type { Processor } from '../src/core/processor';

test('2000 cards export in order with bounded sheet work and release preview URLs', async () => {
  let pending = 0, peak = 0, urls = 0;
  const bytes = new Uint8Array(32000);
  const processor: Processor = {
    lanes: 2,
    async process() {
      return { jpeg: bytes, analysis: {
        width: 1000, height: 1400, faceCount: 1, backdrop: null, quality: null,
        face: { eyes: { x: 500, y: 600 }, centreX: { x: 500, y: 640 }, tilt: 0,
          headHeight: 400, hairAbove: null, hairCut: false, outline: [] },
      } };
    },
    async sheet(photos, text) {
      peak = Math.max(peak, ++pending);
      expect(photos[0]!.name).toBe((text.page - 1) * 20 + '.jpg');
      await Promise.resolve();
      pending--;
      return bytes;
    },
    async render() { return bytes; },
    async convert() { return bytes; },
    async preview() { throw Error(); },
  };
  const session = new Session(processor, { urls: {
    createObjectURL: () => 'blob:' + ++urls, revokeObjectURL: () => { urls--; },
  } });
  const start = performance.now();
  session.add(Array.from({ length: 2000 }, (_, i) => ({ file: new File([], i + '.jpg'), folder: 'class' })));
  await session.settled();
  const ready = performance.now();
  const { count, blob } = await session.zip('all');
  if (process.env.BENCH) console.log({ queue: ready - start, zip: performance.now() - ready, peak, bytes: blob.size });
  expect(count).toBe(2000);
  session.clear();
  expect(urls).toBe(0);
  expect(peak).toBeLessThanOrEqual(processor.lanes);
});

test('an export cannot mark a replacement batch downloaded or include its warnings', async () => {
  const session = new Session({
    lanes: 1,
    async process() { throw Error('broken'); },
    async render() { throw Error(); },
    async sheet() { throw Error(); },
    async convert() { throw Error(); },
    async preview() { throw Error(); },
  });
  session.add([{ file: new File([], 'old.jpg'), folder: '' }]);
  await session.settled();
  const zip = session.zip('all');
  await Promise.resolve();
  session.clear();
  session.add([{ file: new File([], 'next.jpg'), folder: '' }]);
  const { blob } = await zip;
  const contents = await blob.text();
  expect(contents).toContain('old.jpg');
  expect(contents).not.toContain('next.jpg');
  expect(session.get().downloaded).toBe(false);
});

test('finishing a new class does not measure earlier walls again', async () => {
  let reads = 0;
  const session = new Session({
    lanes: 1,
    async process() {
      return { jpeg: null, analysis: {
        width: 1000, height: 1400, face: null, faceCount: 0, quality: null,
        get backdrop() { reads++; return null; },
      } };
    },
    async render() { throw Error(); },
    async sheet() { throw Error(); },
    async convert() { throw Error(); },
    async preview() { throw Error(); },
  });
  session.add(Array.from({ length: 50 }, (_, i) => ({ file: new File([], 'photo.jpg'), folder: String(i) })));
  await session.settled();
  expect(reads).toBeLessThanOrEqual(100);
});
