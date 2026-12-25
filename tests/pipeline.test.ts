import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { bmpSize } from '../src/core/bmp';
import type { Picked } from '../src/core/files';
import { cropHeight, frameFace } from '../src/core/framing';
import type { Processor } from '../src/core/processor';
import { groupOf, Session, type Item } from '../src/core/session';
import { SCHOOL_PRESET as S } from '../src/core/settings';
import { canvas, LocalProcessor, loadAnalyser, openPhoto } from './support/node';

// These run the real face models on made-up faces.
const fixture = (name: string, folder = '', as = name): Picked => ({
  file: new File([readFileSync(new URL(`fixtures/${name}`, import.meta.url))], as),
  folder,
});
const urls = { createObjectURL: () => `blob:${Math.random()}`, revokeObjectURL() {} };
let local: LocalProcessor;
beforeAll(async () => {
  local = new LocalProcessor(await loadAnalyser());
}, 30_000);

const open = (processor: Processor = local) => new Session(processor, { urls });
const latest = async (s: Session) => {
  await s.settled();
  await Promise.resolve();
  return s.get().items;
};
const named = (items: readonly Item[], name: string) => items.find((i) => i.name === name)!;

/** The DPI a saved BMP or JPG asks to be printed at, across and down. */
function printSize(file: Uint8Array) {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (v.getUint16(0) === 0x424d) return [38, 42].map((at) => Math.round(v.getInt32(at, true) * 0.0254));
  expect([v.getUint16(2), v.getUint32(6), v.getUint8(13)]).toEqual([0xffe0, 0x4a464946, 1]);
  return [14, 16].map((at) => v.getUint16(at));
}

/** Measures a finished card from scratch. */
async function measure(item: Item) {
  const card = await openPhoto(new Uint8Array(await item.jpeg!.arrayBuffer()));
  const { face } = await local.analyser.analyse(card);
  return {
    size: [card.width, card.height], eyes: face!.eyes.y / card.height, centre: face!.centreX.x / card.width,
    head: face!.headHeight / card.height, tilt: face!.tilt,
  };
}

describe('a batch of photos', () => {
  test('lines up every face, including sideways and iPhone photos', async () => {
    const s = open();
    s.add(['portrait-1.jpg', 'portrait-2.jpg', 'portrait-3.jpg', 'phone-sideways.jpg', 'iphone.heic', 'sideways-no-tag.heic'].map((n) => fixture(n, '5-D')));
    for (const item of await latest(s)) {
      const m = await measure(item);
      expect(m.size).toEqual([413, 531]);
      expect(Math.abs(m.eyes - S.eyeLine), item.name).toBeLessThan(0.01);
      expect(Math.abs(m.centre - 0.5), item.name).toBeLessThan(0.01);
      expect(m.head, item.name).toBeLessThan(S.headSize + 0.02);
      expect(Math.abs(m.tilt), item.name).toBeLessThan(0.02);
    }
  }, 30_000);

  test('sets aside what can’t be cropped and keeps going', async () => {
    const s = open();
    s.add([
      fixture('board.png', '5-F'), { file: new File(['not a photo'], 'broken.jpg'), folder: '5-F' },
      { file: new File(['x'], 'marks.xlsx'), folder: '5-F' }, { file: new File(['x'], '.DS_Store'), folder: '5-F' },
      fixture('portrait-1.jpg', '5-F'),
    ]);
    const items = await latest(s);
    expect(items).toHaveLength(3);
    expect(s.get().skipped).toEqual(['marks.xlsx']);
    expect(named(items, 'board.png').flags).toEqual(['no-face']);
    expect(named(items, 'broken.jpg').flags).toEqual(['unreadable']);
    expect(named(items, 'broken.jpg').state).toBe('failed');
    expect(named(items, 'portrait-1.jpg').jpeg).not.toBeNull();
  });

  test('redraws for new settings but keeps frames placed by hand', async () => {
    const s = open();
    s.add([fixture('portrait-1.jpg'), fixture('portrait-3.jpg')]);
    const [auto, hand] = await latest(s);
    const placed = { ...hand!.crop!, cx: hand!.crop!.cx + 12 };
    s.setCrop(hand!.id, placed);
    s.update({ headSize: 0.5, evenBrightness: false });
    const [auto2, hand2] = await latest(s);
    expect(hand2!.crop).toEqual(placed);
    expect(hand2!.byHand).toBe(true);
    expect(auto2!.crop).toEqual(frameFace(auto!.analysis!.face!, { ...S, headSize: 0.5 }));
    expect(Math.abs((await measure(auto2!)).head - 0.5)).toBeLessThan(0.02);
    s.setCrop(hand!.id, null);
    expect((await latest(s))[1]!.byHand).toBe(false);
  });

  test('a photo with no face can be framed by hand', async () => {
    const s = open();
    s.add([fixture('board.png')]);
    const [board] = await latest(s);
    s.setCrop(board!.id, { cx: 320, cy: 240, width: 200, angle: 0 });
    const [after] = await latest(s);
    expect(after!.jpeg).not.toBeNull();
    expect(groupOf(after!)).toBe('ready');
  });

  test('puts the right photos and the check list in the ZIP', async () => {
    const s = open();
    s.add([fixture('portrait-1.jpg', '5-D', 'Asha.jpg'), fixture('portrait-3.jpg', '5-E', 'Asha.jpg'), fixture('board.png', '5-E')]);
    const items = await latest(s);
    for (const i of items) if (groupOf(i) === 'check') s.approve(i.id);
    const { blob, count } = await s.zip('ready');
    const text = Buffer.from(await blob.arrayBuffer()).toString('latin1');
    expect(count).toBe(2);
    for (const name of ['5-D/Asha.jpg', '5-E/Asha.jpg', 'Photos to check.csv']) expect(text).toContain(name);
    expect(text).toContain('5-E,board.png,No face found,No');
    for (const name of ['A4 sheets/5-D_A4_sheet_1.jpg', 'A4 sheets/5-E_A4_sheet_1.jpg']) expect(text).toContain(name);
    s.update({ sheets: false });
    expect(Buffer.from(await (await s.zip('ready')).blob.arrayBuffer()).toString('latin1')).not.toContain('A4_sheet');
    s.leaveOut(items[0]!.id);
    expect((await s.zip('all')).count).toBe(1);
  });
});

test('brightness changes the pictures on the cards, never the frame, the names or the warnings', async () => {
  const s = open();
  s.add([fixture('portrait-1.jpg', '5-D'), fixture('portrait-2.jpg', '5-D', 'IMG_2.JPG'), fixture('portrait-3.jpg', '5-D')]);
  const before = await latest(s);
  const bytes = async (items: readonly Item[]) => Promise.all(items.map(async (i) => Buffer.from(await i.jpeg!.arrayBuffer()).toString('base64')));
  const light = async (items: readonly Item[]) => Promise.all(items.map(async (i) => {
    const card = await openPhoto(new Uint8Array(await i.jpeg!.arrayBuffer()));
    const c = canvas(card.width, card.height).getContext('2d')!;
    c.drawImage(card.source, 0, 0);
    const px = c.getImageData(0, 0, card.width, card.height).data;
    return { mean: px.reduce((t, v, n) => (n % 4 === 3 ? t : t + v), 0) / (px.length * 0.75), edge: [px[0], px[1], px[2]] };
  }));
  const frames = (items: readonly Item[]) => items.map((i) => [i.name, i.crop, i.flags, i.gain, i.balance]);
  const [plain, first] = [await light(before), await bytes(before)];
  s.update({ brightness: 0.25 });
  const up = await latest(s);
  s.update({ brightness: -0.25 });
  const down = await latest(s);
  const [lighter, darker] = [await light(up), await light(down)];
  plain.forEach((p, n) => {
    expect(lighter[n]!.mean).toBeGreaterThan(p.mean + 10);
    expect(darker[n]!.mean).toBeLessThan(p.mean - 10);
    // The grey cutting line is not part of the photo.
    lighter[n]!.edge.forEach((v) => expect(Math.abs(v! - 200)).toBeLessThan(12));
  });
  expect(frames(up)).toEqual(frames(before));
  expect(frames(down)).toEqual(frames(before));
  // Photos added while brightness is set come out like the ones already there.
  const late = open();
  late.update({ brightness: 0.25 });
  late.add([fixture('portrait-1.jpg', '5-D'), fixture('portrait-2.jpg', '5-D', 'IMG_2.JPG'), fixture('portrait-3.jpg', '5-D')]);
  expect(await bytes(await latest(late))).toEqual(await bytes(up));
  s.update({ brightness: 0 });
  expect(await bytes(await latest(s))).toEqual(first);
}, 30_000);

test('brightness for one photo adds to the brightness for all, and leaves the other photos alone', async () => {
  const s = open();
  s.add([fixture('portrait-1.jpg', '5-D'), fixture('portrait-2.jpg', '5-D'), fixture('portrait-3.jpg', '5-D')]);
  const bytes = async () => Promise.all((await latest(s)).map(async (i) => Buffer.from(await i.jpeg!.arrayBuffer()).toString('base64')));
  const rest = (i: Item) => [i.name, i.crop, i.flags, i.gain, i.balance, i.byHand, i.approved];
  const before = (await latest(s)).map(rest);
  const id = s.get().items[1]!.id;
  const plain = await bytes();
  s.update({ brightness: 0.2 });
  const all = await bytes();
  s.update({ brightness: 0 });
  await latest(s);
  s.adjust(id, { brightness: 0.2 });
  expect(await bytes()).toEqual([plain[0], all[1], plain[2]]);
  expect(s.get().items.map(rest)).toEqual(before);
  // Both sliders add up.
  s.update({ brightness: 0.2 });
  s.adjust(id, { brightness: -0.2 });
  expect(await bytes()).toEqual([all[0], plain[1], all[2]]);
  // Never past the ends of the slider.
  s.adjust(id, { brightness: 9 });
  expect((await latest(s))[1]!.brightness).toBe(0.5);
  s.update({ brightness: 0 });
  s.adjust(id, { brightness: 0 });
  expect(await bytes()).toEqual(plain);
  // A retake is a new photo in new light.
  s.adjust(id, { brightness: 0.3 });
  s.replace(id, fixture('portrait-2.jpg').file);
  expect((await latest(s)).find((i) => i.id === id)!.brightness).toBe(0);
  expect(await bytes()).toEqual(plain);
}, 30_000);

test('BMP cards are the same pictures as the JPEGs, at 24 bits and true print size', async () => {
  const s = open();
  s.add([fixture('portrait-1.jpg', '5-D', 'IMG_1.JPG'), fixture('iphone.heic', '5-D')]);
  const items = await latest(s);
  for (const i of items) {
    const bmp = await local.convert(i.jpeg!, { ...S, fileType: 'bmp' });
    const head = new DataView(bmp.buffer, bmp.byteOffset);
    expect(bmp.length).toBe(bmpSize(413, 531));
    expect([String.fromCharCode(bmp[0]!, bmp[1]!), head.getUint32(2, true), head.getInt32(18, true), head.getInt32(22, true), head.getUint16(28, true), head.getInt32(38, true)])
      .toEqual(['BM', bmp.length, 413, 531, 24, 11811]);
    const pixels = async (data: Uint8Array) => {
      const p = await openPhoto(data);
      const c = canvas(p.width, p.height).getContext('2d')!;
      c.drawImage(p.source, 0, 0);
      return Buffer.from(c.getImageData(0, 0, p.width, p.height).data);
    };
    expect((await pixels(bmp)).equals(await pixels(new Uint8Array(await i.jpeg!.arrayBuffer())))).toBe(true);
  }
  s.update({ fileType: 'bmp' });
  // Choosing a file type must not redraw anything.
  expect((await latest(s)).map((i) => i.jpeg)).toEqual(items.map((i) => i.jpeg));
  const done: number[] = [];
  const { blob } = await s.zip('all', (n) => done.push(n));
  expect(done).toEqual([1, 2]);
  const text = Buffer.from(await blob.arrayBuffer()).toString('latin1');
  for (const name of ['5-D/IMG_1.bmp', '5-D/iphone.bmp', 'A4 sheets/5-D_A4_sheet_1.jpg']) expect(text).toContain(name);
  expect(text).not.toContain('5-D/IMG_1.JPG');
}, 30_000);

test('60 × 70 pixels is cut fresh from the raw photo in its own shape, and everything else stays', async () => {
  const s = open();
  s.add([fixture('portrait-1.jpg', '5-D', 'IMG_1.JPG'), fixture('portrait-3.jpg', '5-D'), fixture('iphone.heic', '5-D')]);
  const before = await latest(s);
  const bytes = async (items: readonly Item[]) => Promise.all(items.map(async (i) => Buffer.from(await i.jpeg!.arrayBuffer()).toString('base64')));
  const large = await bytes(before);
  const hand = before[1]!;
  const placed = { ...hand.crop!, cx: hand.crop!.cx + 9, width: hand.crop!.width * 1.02 };
  s.setCrop(hand.id, placed);
  const heights = (await latest(s)).map((i) => cropHeight(i.crop!, S));
  const wide = { ...S, pixels: { width: 60, height: 70 } };
  s.update({ pixels: wide.pixels });
  const small = await latest(s);
  small.forEach((i, n) => {
    // The same height of the student, and more wall at the sides.
    expect(cropHeight(i.crop!, wide)).toBeCloseTo(heights[n]!, 6);
    expect(i.crop!.width / heights[n]!).toBeCloseTo(6 / 7, 6);
    expect(i.crop!.width).toBeGreaterThan(n === 1 ? placed.width : before[n]!.crop!.width);
    expect([i.name, i.gain, i.byHand]).toEqual([before[n]!.name, before[n]!.gain, n === 1]);
  });
  const seen = await openPhoto(new Uint8Array(await small[0]!.jpeg!.arrayBuffer()));
  expect([seen.width, seen.height]).toEqual([360, 420]);
  const found = (await local.analyser.analyse(seen)).face!;
  expect(Math.abs(found.eyes.y / 420 - S.eyeLine)).toBeLessThan(0.012);
  expect(Math.abs(found.headHeight / 420 - S.headSize)).toBeLessThan(0.02);
  for (const fileType of ['raw', 'bmp'] as const) {
    const file = await local.convert(small[0]!.jpeg!, { ...wide, fileType });
    const card = await openPhoto(file);
    expect([card.width, card.height]).toEqual([60, 70]);
    expect(String.fromCharCode(file[0]!, file[1]!) === 'BM').toBe(fileType === 'bmp');
    if (fileType === 'bmp') expect(file.length).toBe(bmpSize(60, 70));
    // 96 DPI, so ID card software shows it at the size of its photo box. Other sizes keep theirs.
    expect(printSize(file)).toEqual([96, 96]);
    expect(printSize(await local.convert(before[0]!.jpeg!, { ...S, fileType }))).toEqual([300, 300]);
  }
  const text = Buffer.from(await (await s.zip('all')).blob.arrayBuffer()).toString('latin1');
  for (const name of ['5-D/IMG_1.JPG', '5-D/iphone.jpg']) expect(text).toContain(name);
  expect(text).not.toContain('A4_sheet');
  // No grey cutting line at this size, whatever the setting says.
  const bordered = await bytes(small);
  s.update({ border: false });
  expect(await bytes(await latest(s))).toEqual(bordered);
  s.update({ border: true, pixels: null });
  const back = await latest(s);
  expect(back[1]!.crop!.width).toBeCloseTo(placed.width, 6);
  s.setCrop(hand.id, null);
  expect(await bytes(await latest(s))).toEqual(large);
}, 30_000);

test('a card approved at one size is checked again when another size brings a new problem', async () => {
  const s = open();
  s.add([fixture('portrait-1.jpg')]);
  const [item] = await latest(s);
  const a = item!.analysis!;
  // A frame against the left edge of the photo fits, until it gets wider.
  s.setCrop(item!.id, { cx: a.width / 4, cy: a.height / 2, width: a.width / 2, angle: 0 });
  const [narrow] = await latest(s);
  expect(narrow!.flags).not.toContain('no-room');
  expect(groupOf(narrow!)).toBe('ready');
  s.update({ pixels: { width: 60, height: 70 } });
  const [wide] = await latest(s);
  expect(wide!.flags).toContain('no-room');
  expect(groupOf(wide!)).toBe('check');
}, 30_000);

test('one photo that fails to redraw doesn’t stop the others or stay in the ZIP', async () => {
  const s = open({
    lanes: 2,
    process: (f, c) => local.process(f, c),
    preview: (f) => local.preview(f),
    sheet: (p, t, c) => local.sheet(p, t, c),
    convert: (j, t) => local.convert(j, t),
    render: async (f, o) => {
      if (f.name === 'bad.jpg') throw new Error('out of memory');
      return local.render(f, o);
    },
  });
  s.add([fixture('portrait-1.jpg', '', 'good.jpg'), fixture('portrait-3.jpg', '', 'bad.jpg')]);
  await latest(s);
  s.update({ headSize: 0.5 });
  const items = await latest(s);
  expect(named(items, 'bad.jpg').state).toBe('failed');
  s.update({ headSize: 0.55 });
  await latest(s);
  for (const i of s.get().items) s.approve(i.id);
  expect((await s.zip('all')).count).toBe(1);
}, 20_000);
