import type { CardSettings } from './types';

/**
 * The school's ID card photo: 35 x 45 mm at 300 DPI (413 x 531 px).
 * Head size and eye line are close to the school's earlier 35 x 45 mm crops, with a little more room for hair.
 */
export const SCHOOL_PRESET: CardSettings = {
  widthMm: 35,
  heightMm: 45,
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

export const LIMITS = {
  mm: { min: 15, max: 120 },
  dpi: { min: 150, max: 600 },
  headSize: { min: 0.4, max: 0.85 },
  eyeLine: { min: 0.25, max: 0.55 },
  brightness: { min: -0.5, max: 0.5 },
} as const;

export function outputSize(s: Pick<CardSettings, 'widthMm' | 'heightMm' | 'dpi'>) {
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

/** Makes any saved or typed settings safe to use. */
export function cleanSettings(input: Partial<CardSettings> | null | undefined): CardSettings {
  const p = SCHOOL_PRESET;
  const s = input ?? {};
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    widthMm: clamp(s.widthMm, LIMITS.mm.min, LIMITS.mm.max, p.widthMm),
    heightMm: clamp(s.heightMm, LIMITS.mm.min, LIMITS.mm.max, p.heightMm),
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
