import { Analyser } from '../core/analyser';
import { processPhoto, convertCard, type Preview } from '../core/processor';
import { renderCard } from '../core/render';
import { renderSheet } from '../core/sheet';
import type { CanvasFactory, Photo } from '../core/types';
import type { FromWorker, ToWorker } from './messages';
import { openPhoto } from './open-photo';

const PREVIEW_SIDE = 1800;
const canvas: CanvasFactory = (w, h) => new OffscreenCanvas(w, h);
let ready: { analyser: Analyser; heif: Uint8Array } | null = null;

async function withPhoto<T>(file: File, use: (photo: Photo) => Promise<T>): Promise<T> {
  const photo = await openPhoto(file, ready!.heif, canvas);
  try {
    return await use(photo);
  } finally {
    photo.close();
  }
}

async function makePreview(photo: Photo): Promise<Preview> {
  const scale = Math.min(1, PREVIEW_SIDE / Math.max(photo.width, photo.height));
  const c = canvas(Math.round(photo.width * scale), Math.round(photo.height * scale));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo.source, 0, 0, c.width, c.height);
  return { image: c.transferToImageBitmap(), scale: c.width / photo.width };
}

async function run(job: ToWorker): Promise<{ value: unknown; transfer?: Transferable[] }> {
  if (job.kind === 'start') {
    ready = { analyser: await Analyser.create(job.files, canvas), heif: job.files.heif };
    return { value: true };
  }
  if (!ready) throw new Error('The photo tools have not started');
  const { analyser } = ready;
  switch (job.kind) {
    case 'process': {
      const value = await withPhoto(job.file, (p) => processPhoto(p, job.settings, analyser, canvas));
      return { value, transfer: value.jpeg ? [value.jpeg.buffer] : [] };
    }
    case 'render': {
      const value = await withPhoto(job.file, (p) => renderCard(p, job.options, canvas));
      return { value, transfer: [value.buffer] };
    }
    case 'preview': {
      const value = await withPhoto(job.file, makePreview);
      return { value, transfer: [value.image] };
    }
    case 'convert': {
      const image = await createImageBitmap(job.jpeg);
      const value = await convertCard({ image, width: image.width, height: image.height }, job.settings, canvas);
      image.close();
      return { value, transfer: [value.buffer] };
    }
    case 'sheet': {
      const photos = await Promise.all(job.photos.map(async (p) => ({ name: p.name, image: await createImageBitmap(p.jpeg) })));
      const value = await renderSheet(photos, job.text, job.settings, canvas);
      for (const p of photos) p.image.close();
      return { value, transfer: [value.buffer] };
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const post = (m: FromWorker, transfer: Transferable[] = []) => self.postMessage(m, { transfer });
  try {
    const { value, transfer } = await run(data);
    post({ id: data.id, ok: true, value }, transfer);
  } catch (error) {
    post({ id: data.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
