import { outputSize } from './settings';
import { setJpegDpi } from './render';
import type { CanvasFactory, CardSettings } from './types';

const A4 = { width: 210, height: 297 };
const MARGIN = 10;
const HEADING = 12;
const CAPTION = 6;
const GAP = { x: 4, y: 2 };
const FONT = "system-ui, 'Segoe UI', 'Noto Sans', 'Noto Sans Devanagari', sans-serif";

export interface SheetPhoto {
  image: CanvasImageSource;
  name: string;
}

export interface SheetText {
  /** Class or folder, shown in the heading. */
  title: string;
  page: number;
  pages: number;
}

/** How many photos fit on one A4 page. 35 x 45 mm gives 4 across and 5 down, as on the school's earlier sheets. */
export function sheetGrid(s: Pick<CardSettings, 'widthMm' | 'heightMm'>) {
  const fit = (space: number, size: number, gap: number) => Math.max(1, Math.floor((space + gap) / (size + gap)));
  const cols = Math.min(fit(A4.width - 2 * MARGIN, s.widthMm, GAP.x), 8);
  const rows = fit(A4.height - 2 * MARGIN - HEADING, s.heightMm + CAPTION, GAP.y);
  return { cols, rows, perPage: cols * rows };
}

/** Draws one printable A4 page. Photos are placed pixel for pixel, so they print at their true size. */
export async function renderSheet(photos: SheetPhoto[], text: SheetText, s: CardSettings, canvas: CanvasFactory): Promise<Uint8Array> {
  const px = (mm: number) => Math.round((mm / 25.4) * s.dpi);
  const { cols, rows } = sheetGrid(s);
  const photo = outputSize(s);
  const page = canvas(px(A4.width), px(A4.height));
  const ctx = page.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.fillStyle = '#111';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `600 ${px(4.5)}px ${FONT}`;
  const size = `${s.widthMm} × ${s.heightMm} mm`;
  ctx.fillText(`${text.title}  |  ${size} at ${s.dpi} DPI  |  Sheet ${text.page} of ${text.pages}`, page.width / 2, px(MARGIN + HEADING / 2 - 2), px(A4.width - 2 * MARGIN));

  // Spread the columns and rows over the page so there is room to cut between photos.
  const spareX = page.width - 2 * px(MARGIN) - cols * photo.width;
  const gapX = cols > 1 ? Math.min(px(14), Math.floor(spareX / (cols - 1))) : 0;
  const left = Math.round((page.width - cols * photo.width - (cols - 1) * gapX) / 2);
  const top = px(MARGIN + HEADING);
  const stepY = photo.height + px(CAPTION + GAP.y);

  const room = photo.width + gapX * 0.8;
  photos.slice(0, cols * rows).forEach((p, i) => {
    const x = left + (i % cols) * (photo.width + gapX);
    const y = top + Math.floor(i / cols) * stepY;
    ctx.drawImage(p.image, x, y, photo.width, photo.height);
    // Staff find a photo by this name, so it gets smaller before any of it is cut.
    let mm = 2.6;
    const width = (text: string) => {
      ctx.font = `${px(mm)}px ${FONT}`;
      return ctx.measureText(text).width;
    };
    while (mm > 1.8 && width(p.name) > room) mm -= 0.2;
    let caption = p.name;
    for (let max = [...p.name].length - 1; max > 14 && width(caption) > room; max--) caption = shorten(p.name, max);
    ctx.fillText(caption, x + photo.width / 2, y + photo.height + px(CAPTION / 2), room);
  });
  const blob = await page.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  return setJpegDpi(new Uint8Array(await blob.arrayBuffer()), s.dpi);
}

/** Keeps both ends of a long file name, since the number that matters is usually at the end. */
function shorten(name: string, max: number) {
  const chars = [...name];
  return chars.length <= max ? name : `${chars.slice(0, max - 11).join('')}…${chars.slice(-10).join('')}`;
}
