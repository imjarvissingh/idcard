import { useState } from 'preact/hooks';
import { LIMITS, outputSize, SCHOOL_PRESET } from '../core/settings';
import { sheetGrid } from '../core/sheet';
import type { CardSettings } from '../core/types';

const SIZES = [
  { id: 'school', label: '35 × 45 mm, school ID', w: 35, h: 45 },
  { id: 'small', label: '25 × 35 mm, small', w: 25, h: 35 },
  { id: 'square', label: '51 × 51 mm, square', w: 51, h: 51 },
];

interface Props {
  settings: CardSettings;
  onChange(s: Partial<CardSettings>): void;
}

export function SettingsPanel({ settings: s, onChange }: Props) {
  const match = SIZES.find((z) => z.w === s.widthMm && z.h === s.heightMm);
  const [custom, setCustom] = useState(!match);
  const size = outputSize(s);
  const same = (Object.keys(SCHOOL_PRESET) as (keyof CardSettings)[]).every((k) => s[k] === SCHOOL_PRESET[k]);

  return (
    <section class="settings" aria-label="Card settings">
      <FramePicture settings={s} />
      <label class="field">
        <span>Photo size</span>
        <select
          value={custom || !match ? 'custom' : match.id}
          onChange={(e) => {
            const pick = SIZES.find((z) => z.id === e.currentTarget.value);
            setCustom(!pick);
            if (pick) onChange({ widthMm: pick.w, heightMm: pick.h });
          }}
        >
          {SIZES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
          <option value="custom">Other size</option>
        </select>
      </label>
      {(custom || !match) && (
        <div class="pair">
          <NumberField label="Width, mm" value={s.widthMm} limits={LIMITS.mm} onChange={(widthMm) => onChange({ widthMm })} />
          <NumberField label="Height, mm" value={s.heightMm} limits={LIMITS.mm} onChange={(heightMm) => onChange({ heightMm })} />
        </div>
      )}
      <NumberField label="Print quality, DPI" value={s.dpi} limits={LIMITS.dpi} onChange={(dpi) => onChange({ dpi })} />
      <p class="note">{size.width} × {size.height} pixels, {s.fileType === 'bmp' ? 'BMP' : 'JPG'}</p>

      <Share label="Head size" value={s.headSize} limits={LIMITS.headSize} onChange={(headSize) => onChange({ headSize })} />
      <Share label="Eyes from top" value={s.eyeLine} limits={LIMITS.eyeLine} onChange={(eyeLine) => onChange({ eyeLine })} />
      <Share label="Brightness" value={s.brightness} limits={LIMITS.brightness} step={5} show={signed} onChange={(brightness) => onChange({ brightness })} />

      <Tick label="Straighten tilted heads" on={s.straighten} onChange={(straighten) => onChange({ straighten })} />
      <Tick
        label="Even out brightness and colour"
        note="Matches the wall across each class. Faces aren’t measured or retouched."
        on={s.evenBrightness}
        onChange={(evenBrightness) => onChange({ evenBrightness })}
      />
      <Tick label="Thin grey border" on={s.border} onChange={(border) => onChange({ border })} />
      <Tick
        label="Photos only"
        note={`Skip A4 sheets (${sheetGrid(s).perPage} photos per page). The check CSV is still included when needed.`}
        on={!s.sheets}
        onChange={(only) => onChange({ sheets: !only })}
      />
      <button class="quiet" disabled={same} onClick={() => { setCustom(false); onChange(SCHOOL_PRESET); }}>
        Back to school settings
      </button>
    </section>
  );
}

function NumberField(p: { label: string; value: number; limits: { min: number; max: number }; onChange(v: number): void }) {
  return (
    <label class="field">
      <span>{p.label}</span>
      <input
        type="number" min={p.limits.min} max={p.limits.max} value={p.value}
        onChange={(e) => {
          const v = e.currentTarget.valueAsNumber;
          const safe = Number.isFinite(v) ? Math.min(p.limits.max, Math.max(p.limits.min, v)) : p.value;
          e.currentTarget.value = String(safe);
          p.onChange(safe);
        }}
      />
    </label>
  );
}

export const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');

function Share(p: {
  label: string; value: number; limits: { min: number; max: number }; step?: number;
  show?(v: number): string; onChange(v: number): void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? Math.round(p.value * 100);
  const text = p.show?.(shown) ?? `${shown}%`;
  return (
    <label class="field">
      <span>{p.label} <b class="value">{text}</b></span>
      <input
        type="range" min={p.limits.min * 100} max={p.limits.max * 100} step={p.step ?? 1} value={shown} aria-valuetext={text}
        onInput={(e) => setDraft(e.currentTarget.valueAsNumber)}
        // preact/compat turns this into an input event, so the cards follow the slider while it is dragged.
        onChange={(e) => { setDraft(null); p.onChange(e.currentTarget.valueAsNumber / 100); }}
      />
    </label>
  );
}

function Tick(p: { label: string; note?: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <label class="tick">
      <input type="checkbox" aria-label={p.label} checked={p.on} onChange={(e) => p.onChange(e.currentTarget.checked)} />
      <span>{p.label}{p.note && <small>{p.note}</small>}</span>
    </label>
  );
}

/** Shows where every head will sit, so a setting can be understood before any photo is added. */
function FramePicture({ settings: s }: { settings: CardSettings }) {
  const w = 100;
  const h = (100 * s.heightMm) / s.widthMm;
  const eyes = s.eyeLine * h;
  const head = s.headSize * h;
  const top = eyes - head * 0.49;
  return (
    <svg class="frame-picture" viewBox={`-14 -6 ${w + 28} ${h + 12}`} role="img" aria-label="Where the head sits on the card">
      <clipPath id="card"><rect width={w} height={h} /></clipPath>
      <rect class="card" width={w} height={h} />
      <g clip-path="url(#card)" class="person">
        <ellipse cx={w / 2} cy={top + head * 1.75} rx={head * 0.85} ry={head * 0.72} />
        <rect x={w / 2 - head * 0.17} y={top + head * 0.8} width={head * 0.34} height={head * 0.4} />
        <ellipse class="face" cx={w / 2} cy={top + head / 2} rx={head * 0.36} ry={head / 2} />
      </g>
      <g class="guide">
        <line x1={-10} x2={w + 10} y1={eyes} y2={eyes} />
        <line x1={w / 2} x2={w / 2} y1={-4} y2={h + 4} />
        <line class="soft" x1={-10} x2={w + 10} y1={top} y2={top} />
        <line class="soft" x1={-10} x2={w + 10} y1={top + head} y2={top + head} />
      </g>
    </svg>
  );
}
