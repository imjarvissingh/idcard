import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Picked } from '../src/core/files';
import { frameFace } from '../src/core/framing';
import type { Processor } from '../src/core/processor';
import { groupOf, Session, type Item } from '../src/core/session';
import { SCHOOL_PRESET as S } from '../src/core/settings';
import { LocalProcessor, loadAnalyser, openPhoto } from './support/node';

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
      expect(Math.abs(m.head - S.headSize), item.name).toBeLessThan(0.02);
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

test('one photo that fails to redraw doesn’t stop the others or stay in the ZIP', async () => {
  const s = open({
    lanes: 2,
    process: (f, c) => local.process(f, c),
    preview: (f) => local.preview(f),
    sheet: (p, t, c) => local.sheet(p, t, c),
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
