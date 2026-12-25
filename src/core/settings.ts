import type { CardSettings } from './types';

/**
 * The school's ID card photo: 35 x 45 mm at 300 DPI (413 x 531 px).
 * Head size and eye line are close to the school's earlier 35 x 45 mm crops, with a little more room for hair.
 */
export const SCHOOL_PRESET: CardSettings = {
  widthMm: 35,
  heightMm: 45,
  pixels: null,
  dpi: 300,
  headSize: 0.59,
  eyeLine: 0.39,
  brightness: 0,
  straighten: true,
  evenBrightness: true,
  border: true,
  sheets: true,
  fileType: 'raw',
};

export type Size = Pick<CardSettings, 'widthMm' | 'heightMm' | 'pixels'>;

export interface PhotoSize {
  id: string;
  label: string;
  size: Partial<Size> & Pick<Size, 'pixels'>;
  /** Also offered when staff download. */
  atDownload?: boolean;
}

const mm = (widthMm: number, heightMm: number) => ({ widthMm, heightMm, pixels: null });

/** Photo sizes to pick from. */
export const SIZES: PhotoSize[] = [
  { id: 'school', label: '35 × 45 mm, school ID', size: mm(35, 45), atDownload: true },
  { id: 'pixels', label: '60 × 70 pixels', size: { pixels: { width: 60, height: 70 } }, atDownload: true },
  { id: 'small', label: '25 × 35 mm, small', size: mm(25, 35) },
  { id: 'square', label: '51 × 51 mm, square', size: mm(51, 51) },
];

export const isSize = (s: CardSettings, { size }: PhotoSize) =>
  size.pixels
    ? s.pixels?.width === size.pixels.width && s.pixels.height === size.pixels.height
    : !s.pixels && s.widthMm === size.widthMm && s.heightMm === size.heightMm;

export const LIMITS = {
  pixels: { min: 20, max: 1000 },
  mm: { min: 15, max: 120 },
  dpi: { min: 150, max: 600 },
  headSize: { min: 0.4, max: 0.85 },
  eyeLine: { min: 0.25, max: 0.55 },
  brightness: { min: -0.5, max: 0.5 },
} as const;

/** How many times larger than the saved file a card is drawn. A 60 pixel photo is too small to check on screen. */
export const drawnAt = (s: Pick<CardSettings, 'pixels'>) => (s.pixels ? Math.max(1, Math.ceil(360 / s.pixels.width)) : 1);

/** Pixels in a saved card. */
export function savedSize(s: Size & Pick<CardSettings, 'dpi'>) {
  return s.pixels ?? outputSize(s);
}

/**
 * The DPI written into a saved card. ID card software places a photo at its print size, and photo boxes made for
 * 60 × 70 pixels expect the 96 DPI of a Windows screen: at 300 the photo fills a third of the box.
 */
export const savedDpi = (s: Pick<CardSettings, 'pixels' | 'dpi'>) => (s.pixels ? 96 : s.dpi);

/** Pixels a card is drawn at. The same as the saved file, except for a small size in pixels. */
export function outputSize(s: Size & Pick<CardSettings, 'dpi'>) {
  if (s.pixels) return { width: s.pixels.width * drawnAt(s), height: s.pixels.height * drawnAt(s) };
  return {
    width: Math.round((s.widthMm / 25.4) * s.dpi),
    height: Math.round((s.heightMm / 25.4) * s.dpi),
  };
}

/**
 * The first version saved its own head size and eye line along with any other setting staff changed.
 * Where those are still untouched, the preset of today takes their place.
 */
export function dropOldPreset(saved: Partial<CardSettings> | null): Partial<CardSettings> | null {
  if (saved?.headSize !== 0.61 || saved.eyeLine !== 0.38) return saved;
  const { headSize: _, eyeLine: __, ...rest } = saved;
  return rest;
}

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

function cleanPixels(p: unknown): CardSettings['pixels'] {
  const { width, height } = (p ?? {}) as Record<string, unknown>;
  const ok = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= LIMITS.pixels.min && (v as number) <= LIMITS.pixels.max;
  return ok(width) && ok(height) ? { width, height } : null;
}

/** Makes any saved or typed settings safe to use. */
export function cleanSettings(input: Partial<CardSettings> | null | undefined): CardSettings {
  const p = SCHOOL_PRESET;
  const s = input ?? {};
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    widthMm: clamp(s.widthMm, LIMITS.mm.min, LIMITS.mm.max, p.widthMm),
    heightMm: clamp(s.heightMm, LIMITS.mm.min, LIMITS.mm.max, p.heightMm),
    pixels: cleanPixels(s.pixels),
    dpi: Math.round(clamp(s.dpi, LIMITS.dpi.min, LIMITS.dpi.max, p.dpi)),
    headSize: clamp(s.headSize, LIMITS.headSize.min, LIMITS.headSize.max, p.headSize),
    eyeLine: clamp(s.eyeLine, LIMITS.eyeLine.min, LIMITS.eyeLine.max, p.eyeLine),
    brightness: clamp(s.brightness, LIMITS.brightness.min, LIMITS.brightness.max, p.brightness),
    straighten: flag(s.straighten, p.straighten),
    evenBrightness: flag(s.evenBrightness, p.evenBrightness),
    border: flag(s.border, p.border),
    sheets: flag(s.sheets, p.sheets),
    fileType: s.fileType === 'bmp' ? 'bmp' : p.fileType,
  };
}
