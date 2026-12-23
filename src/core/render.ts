import { cropHeight, toPhoto } from './framing';
import { applyCurve, gainCurve } from './pixels';
import { outputSize } from './settings';
import type { CanvasFactory, CardSettings, Crop, Photo } from './types';

const JPEG_QUALITY = 0.92;
const BORDER_COLOUR = '#c8c8c8';

export interface RenderOptions {
  crop: Crop;
  settings: CardSettings;
  /** Brightness step for the whole picture. 1 leaves it as shot. */
  gain: number;
  /** Colour used where the photo has run out. */
  fill: [number, number, number];
}

/**
 * Halves a much larger photo first, so fine texture doesn't turn into speckle when it is scaled down.
 * Only the part under the card frame is touched.
 */
function shrink(photo: Photo, o: RenderOptions, scale: number, canvas: CanvasFactory) {
  const corners = [0, 1].flatMap((x) => [0, 1].map((y) => toPhoto({ x, y }, o.crop, o.settings)));
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.x)) - 4));
  const y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.y)) - 4));
  const x1 = Math.min(photo.width, Math.ceil(Math.max(...corners.map((p) => p.x)) + 4));
  const y1 = Math.min(photo.height, Math.ceil(Math.max(...corners.map((p) => p.y)) + 4));
  if (x1 <= x0 || y1 <= y0) return null;
  const k = Math.min(1, scale * 2);
  const w = Math.max(1, Math.round((x1 - x0) * k));
  const h = Math.max(1, Math.round((y1 - y0) * k));
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo.source, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
  return { image: c, x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Draws one card photo: crop, turn, resize and, if asked, one brightness step. Nothing else is changed. */
export function drawCard(photo: Photo, o: RenderOptions, canvas: CanvasFactory): OffscreenCanvas {
  const { width, height } = outputSize(o.settings);
  const card = canvas(width, height);
  const ctx = card.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = `rgb(${o.fill.join(',')})`;
  ctx.fillRect(0, 0, width, height);

  const scale = width / o.crop.width;
  const part = shrink(photo, o, scale, canvas);
  if (part) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, height / cropHeight(o.crop, o.settings));
    ctx.rotate(-o.crop.angle);
    ctx.translate(-o.crop.cx, -o.crop.cy);
    ctx.drawImage(part.image, part.x, part.y, part.width, part.height);
    ctx.restore();
  }

  if (o.gain !== 1) {
    const data = ctx.getImageData(0, 0, width, height);
    applyCurve(data.data as Uint8ClampedArray, gainCurve(o.gain));
    ctx.putImageData(data, 0, 0);
  }
  if (o.settings.border) {
    ctx.strokeStyle = BORDER_COLOUR;
    ctx.lineWidth = Math.max(1, Math.round(o.settings.dpi / 300));
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth);
  }
  return card;
}

/** Canvas JPEGs carry no print size. This writes the DPI in, so the photo opens at its true size in mm. */
export function setJpegDpi(jpeg: Uint8Array, dpi: number): Uint8Array {
  const density = [dpi >> 8, dpi & 255];
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Not a JPEG');
  const isJfif = jpeg[2] === 0xff && jpeg[3] === 0xe0 && String.fromCharCode(...jpeg.slice(6, 10)) === 'JFIF';
  if (isJfif) {
    const out = jpeg.slice();
    out.set([1, ...density, ...density], 13);
    return out;
  }
  const app0 = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, ...density, ...density, 0, 0];
  const out = new Uint8Array(jpeg.length + app0.length);
  out.set(jpeg.subarray(0, 2));
  out.set(app0, 2);
  out.set(jpeg.subarray(2), 2 + app0.length);
  return out;
}

export async function renderCard(photo: Photo, o: RenderOptions, canvas: CanvasFactory): Promise<Uint8Array> {
  const card = drawCard(photo, o, canvas);
  const blob = await card.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  return setJpegDpi(new Uint8Array(await blob.arrayBuffer()), o.settings.dpi);
}
