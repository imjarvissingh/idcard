import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Analyser } from '../../src/core/analyser';
import type { Picked } from '../../src/core/files';
import { processPhoto, convertCard, type Preview, type Processor } from '../../src/core/processor';
import { renderCard, type RenderOptions } from '../../src/core/render';
import { renderSheet, type SheetText } from '../../src/core/sheet';
import type { CanvasFactory, CardSettings, Photo } from '../../src/core/types';
import { isHeif, openHeif } from '../../src/worker/open-photo';

const read = (p: string) => new Uint8Array(readFileSync(join(process.cwd(), p)));

/** Node stand-in for OffscreenCanvas. Uses Skia, the drawing engine Chrome uses. */
export const canvas = ((w: number, h: number) => {
  const c = createCanvas(w, h);
  return Object.assign(c, {
    convertToBlob: async (o: { quality: number }) => new Blob([new Uint8Array(await c.encode('jpeg', o.quality * 100))]),
  });
}) as unknown as CanvasFactory;

export const loadAnalyser = () =>
  Analyser.create(
    {
      runtime: read('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'),
      detector: read('public/models/face-detector.onnx'),
      landmarks: read('public/models/face-landmarks.onnx'),
      expression: read('public/models/face-expression.onnx'),
    },
    canvas,
  );

export async function openPhoto(data: string | Uint8Array): Promise<Photo> {
  const img = await loadImage(data instanceof Uint8Array ? Buffer.from(data) : data);
  return { source: img as unknown as CanvasImageSource, width: img.width, height: img.height, close() {} };
}

const heif = () => read('node_modules/libheif-js/libheif-wasm/libheif.wasm');

/** EXIF rotation tag. Browsers apply it by themselves, Node's image loader may not. */
function orientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 2; at + 4 < b.length && b[at] === 0xff; at += 2 + v.getUint16(at + 2)) {
    if (b[at + 1] !== 0xe1 || v.getUint32(at + 4) !== 0x45786966) continue;
    const t = at + 10;
    const le = v.getUint16(t) === 0x4949;
    const dir = t + v.getUint32(t + 4, le);
    for (let i = 0; i < v.getUint16(dir, le); i++) {
      if (v.getUint16(dir + 2 + i * 12, le) === 0x0112) return v.getUint16(dir + 10 + i * 12, le);
    }
  }
  return 1;
}

export async function openFile(file: File): Promise<Photo> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isHeif(bytes)) return openHeif(bytes, heif(), canvas);
  const photo = await openPhoto(bytes);
  const turn = { 3: 2, 6: 1, 8: 3 }[orientation(bytes)] ?? 0;
  const head = new DataView(bytes.buffer, bytes.byteOffset);
  if (!turn || !storedSizeMatches(head, photo)) return photo;
  const flip = turn % 2 === 1;
  const c = createCanvas(flip ? photo.height : photo.width, flip ? photo.width : photo.height);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((turn * Math.PI) / 2);
  ctx.drawImage(photo.source as never, -photo.width / 2, -photo.height / 2);
  return { source: c as unknown as CanvasImageSource, width: c.width, height: c.height, close() {} };
}

/** False when the loader has already turned the picture upright. */
function storedSizeMatches(v: DataView, photo: Photo): boolean {
  for (let at = 2; at + 9 < v.byteLength; at += 2 + v.getUint16(at + 2)) {
    const marker = v.getUint8(at + 1);
    if (marker >= 0xc0 && marker <= 0xc3) return v.getUint16(at + 7) === photo.width && photo.width !== photo.height;
  }
  return false;
}

/** Runs the real photo pipeline in this process, in place of the browser workers. */
export class LocalProcessor implements Processor {
  readonly lanes = 2;
  constructor(readonly analyser: Analyser) {}
  async process(file: File, settings: CardSettings) {
    return processPhoto(await openFile(file), settings, this.analyser, canvas);
  }
  async render(file: File, options: RenderOptions) {
    return renderCard(await openFile(file), options, canvas);
  }
  async convert(jpeg: Blob, settings: CardSettings) {
    const card = await openPhoto(new Uint8Array(await jpeg.arrayBuffer()));
    return convertCard({ image: card.source, width: card.width, height: card.height }, settings, canvas);
  }
  async sheet(photos: { jpeg: Blob; name: string }[], text: SheetText, settings: CardSettings) {
    const open = photos.map(async (p) => ({ name: p.name, image: (await openPhoto(new Uint8Array(await p.jpeg.arrayBuffer()))).source }));
    return renderSheet(await Promise.all(open), text, settings, canvas);
  }
  async preview(file: File): Promise<Preview> {
    const p = await openFile(file);
    return { image: p.source as ImageBitmap, scale: 1 };
  }
}

export function folderPhotos(dir: string): Picked[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name !== 'truth.json')
    .map((e) => ({
      file: new File([readFileSync(join(e.parentPath, e.name))], e.name),
      folder: relative(dir, e.parentPath),
    }));
}
