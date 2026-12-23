import createHeif from 'libheif-js/libheif-wasm/libheif.js';
import type { CanvasFactory, Photo } from '../core/types';

const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

export function isHeif(start: Uint8Array): boolean {
  const text = String.fromCharCode(...start.subarray(4, 32));
  return text.startsWith('ftyp') && HEIF_BRANDS.some((b) => text.includes(b));
}

type Heif = ReturnType<typeof createHeif>;
let heif: Heif | null = null;

/** Decodes an iPhone photo. The library turns the picture upright itself. */
export async function openHeif(bytes: Uint8Array, wasm: Uint8Array, canvas: CanvasFactory): Promise<Photo> {
  heif ??= createHeif({ wasmBinary: wasm });
  await heif.ready;
  const decoder = new heif.HeifDecoder();
  const images = decoder.decode(bytes);
  try {
    const image = images.find((i) => i.is_primary?.()) ?? images[0];
    if (!image) throw new Error('No picture inside this HEIC file');
    const width = image.get_width();
    const height = image.get_height();
    const target = canvas(width, height);
    const ctx = target.getContext('2d')!;
    const data = ctx.createImageData(width, height);
    await new Promise<void>((resolve, reject) =>
      image.display(data, (done) => (done ? resolve() : reject(new Error('This HEIC file could not be read')))),
    );
    ctx.putImageData(data, 0, 0);
    return {
      source: target,
      width,
      height,
      close() {
        // Gives the memory back at once instead of waiting for the browser to tidy up.
        target.width = target.height = 0;
      },
    };
  } finally {
    for (const i of images) i.free();
    decoder.decoder?.delete?.();
  }
}

export async function openPhoto(file: File, heifWasm: Uint8Array, canvas: CanvasFactory): Promise<Photo> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch (error) {
    if (!isHeif(new Uint8Array(await file.slice(0, 32).arrayBuffer()))) throw error;
    return openHeif(new Uint8Array(await file.arrayBuffer()), heifWasm, canvas);
  }
}
