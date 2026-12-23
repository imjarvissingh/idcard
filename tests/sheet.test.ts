import { expect, test } from 'vitest';
import { SCHOOL_PRESET as S } from '../src/core/settings';
import { renderSheet, sheetGrid } from '../src/core/sheet';
import { canvas, openPhoto } from './support/node';

test('an A4 page holds 4 x 5 school photos, like the earlier sheets', () => {
  expect(sheetGrid(S)).toEqual({ cols: 4, rows: 5, perPage: 20 });
});

test.each([[35, 45], [25, 35], [51, 51], [120, 120], [15, 15]])('%i x %i mm photos stay on the page', async (widthMm, heightMm) => {
  const s = { ...S, widthMm, heightMm, dpi: 150 };
  const red = canvas(10, 10);
  const ctx = red.getContext('2d')!;
  ctx.fillStyle = '#f00';
  ctx.fillRect(0, 0, 10, 10);
  const photos = Array.from({ length: sheetGrid(s).perPage }, (_, i) => ({ image: red, name: `IMG_${i}.jpg` }));
  const page = await openPhoto(await renderSheet(photos, { title: '5-F', page: 1, pages: 1 }, s, canvas));
  expect([page.width, page.height]).toEqual([1240, 1754]);
  const look = canvas(page.width, page.height).getContext('2d')!;
  look.drawImage(page.source, 0, 0);
  const edge = (x: number, y: number, w: number, h: number) => look.getImageData(x, y, w, h).data.every((v) => v > 240);
  expect(edge(0, 0, 20, 1754) && edge(1220, 0, 20, 1754) && edge(0, 1734, 1240, 20)).toBe(true);
});

async function captions(names: string[], s = S) {
  const drawn: { text: string; width: number; room: number }[] = [];
  const watched = ((w: number, h: number) => {
    const c = canvas(w, h);
    const ctx = c.getContext('2d')!;
    const fill = ctx.fillText.bind(ctx);
    ctx.fillText = (text: string, x: number, y: number, room?: number) => {
      drawn.push({ text, width: ctx.measureText(text).width, room: room! });
      fill(text, x, y, room!);
    };
    return Object.assign(c, { getContext: () => ctx });
  }) as unknown as typeof canvas;
  const image = canvas(10, 10);
  await renderSheet(names.map((name) => ({ image, name })), { title: '5-E', page: 1, pages: 1 }, s, watched);
  return drawn.slice(1);
}

test('phone file names are printed whole and fit under their photos', async () => {
  const names = ['IMG_20261126_094242126_HDR.jpg', 'IMG_5094.jpg', '7 Made-up Student Name (2).jpg'];
  const drawn = await captions(names);
  expect(drawn.map((d) => d.text)).toEqual(names);
  for (const d of drawn) expect(d.width).toBeLessThanOrEqual(d.room);
});

test('a name too long for any size keeps its start and its end', async () => {
  const [d] = await captions(['A'.repeat(60) + '_1234567.jpg']);
  expect(d!.text).toMatch(/^A+….*4567\.jpg$/);
  expect(d!.width).toBeLessThanOrEqual(d!.room);
});
