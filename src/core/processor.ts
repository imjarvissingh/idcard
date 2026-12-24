import type { Analyser } from './analyser';
import { encodeBmp } from './bmp';
import { autoCrop } from './framing';
import { renderCard, type RenderOptions } from './render';
import type { SheetText } from './sheet';
import type { Analysis, CanvasFactory, CardSettings, Photo } from './types';

export interface Processed {
  analysis: Analysis;
  /** The finished JPEG, or null when there was no face to crop around. */
  jpeg: Uint8Array | null;
}

export interface Preview {
  image: ImageBitmap;
  /** Preview pixels per photo pixel. */
  scale: number;
}

/** Everything the screens need done to a photo. The app runs it in workers, the tests run it directly. */
export interface Processor {
  process(file: File, settings: CardSettings): Promise<Processed>;
  render(file: File, options: RenderOptions): Promise<Uint8Array>;
  preview(file: File): Promise<Preview>;
  /** One A4 page of finished crops. */
  sheet(photos: { jpeg: Blob; name: string }[], text: SheetText, settings: CardSettings): Promise<Uint8Array>;
  /** A finished crop as a BMP, pixel for pixel the same picture. */
  bmp(jpeg: Blob, dpi: number): Promise<Uint8Array>;
  /** How many photos can be worked on at once. */
  readonly lanes: number;
}

export const DEFAULT_FILL: [number, number, number] = [235, 235, 235];

export async function processPhoto(photo: Photo, settings: CardSettings, analyser: Analyser, canvas: CanvasFactory): Promise<Processed> {
  const analysis = await analyser.analyse(photo);
  const crop = autoCrop(analysis, settings);
  const fill = analysis.backdrop?.colour ?? DEFAULT_FILL;
  const jpeg = crop ? await renderCard(photo, { crop, settings, gain: 1, fill }, canvas) : null;
  return { analysis, jpeg };
}

export function toBmp(card: { image: CanvasImageSource; width: number; height: number }, dpi: number, canvas: CanvasFactory): Uint8Array {
  const c = canvas(card.width, card.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(card.image, 0, 0);
  return encodeBmp(ctx.getImageData(0, 0, card.width, card.height).data as Uint8ClampedArray, card.width, card.height, dpi);
}
