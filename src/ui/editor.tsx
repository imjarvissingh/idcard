import { Credit } from './credit';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { centredCrop, cropHeight } from '../core/framing';
import { applyCurves, photoCurves } from '../core/pixels';
import type { Adjustment, Item } from '../core/session';
import { LIMITS } from '../core/settings';
import type { Preview } from '../core/processor';
import type { CardSettings, Crop } from '../core/types';
import { signed } from './settings-panel';

interface Props {
  item: Item;
  settings: CardSettings;
  load(): Promise<Preview>;
  onSave(change: Adjustment): void;
  onClose(): void;
}

const VIEW = { width: 560, height: 600 };
const DEG = Math.PI / 180;
/** Turn of the photo in degrees, clockwise positive. It is the opposite of the frame's own angle. */
const turnOf = (c: Crop) => (c.angle === 0 ? 0 : -c.angle / DEG);

export function Editor({ item, settings, load, onSave, onClose }: Props) {
  const photo = item.analysis!;
  const start = item.crop ?? centredCrop(photo, settings);
  const [crop, setCrop] = useState<Crop>(start);
  /** For this photo alone, in the same steps as the slider for all photos. */
  const [light, setLight] = useState(Math.round(item.brightness * 100));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  // Size 100 is the frame the editor opened with.
  const size = Math.round((start.width / crop.width) * 100);
  const cardH = cropHeight(crop, settings);
  const frameH = Math.min(VIEW.height * 0.82, (VIEW.width * 0.78 * cardH) / crop.width);
  const frameW = (frameH * crop.width) / cardH;
  /** Screen pixels per photo pixel. */
  const zoom = frameW / crop.width;

  useEffect(() => {
    const d = dialog.current!;
    if (d.showModal) d.showModal();
    else d.setAttribute('open', '');
    let live = true;
    let image: ImageBitmap | null = null;
    load().then(
      (p) => {
        image = p.image;
        if (live) setPreview(p);
        else p.image.close?.();
      },
      () => live && setError(true),
    );
    return () => {
      live = false;
      image?.close?.();
    };
  }, []);

  // The photo in the light its card will have, so brightness can be judged here. Redone only when the light changes, not on every move.
  const total = settings.brightness + light / 100;
  const lit = useMemo(() => {
    if (!preview || (item.gain === 1 && !item.balance && !total)) return preview?.image;
    const { image } = preview;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return image;
    c.width = image.width;
    c.height = image.height;
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    applyCurves(data.data as Uint8ClampedArray, photoCurves(item.gain, item.balance, total));
    ctx.putImageData(data, 0, 0);
    return c;
  }, [preview, item.gain, item.balance, total]);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !lit) return;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    c.width = VIEW.width * sharp;
    c.height = VIEW.height * sharp;
    ctx.scale(sharp, sharp);
    ctx.imageSmoothingQuality = 'high';
    ctx.save();
    ctx.translate(VIEW.width / 2, VIEW.height / 2);
    ctx.rotate(-crop.angle);
    ctx.scale(zoom, zoom);
    ctx.translate(-crop.cx, -crop.cy);
    ctx.drawImage(lit, 0, 0, photo.width, photo.height);
    ctx.restore();
  }, [lit, crop, zoom]);

  /** Moves the photo under the frame by a distance on screen. */
  const move = (dx: number, dy: number) =>
    setCrop((c) => {
      const cos = Math.cos(c.angle);
      const sin = Math.sin(c.angle);
      return { ...c, cx: c.cx - (dx * cos - dy * sin) / zoom, cy: c.cy - (dx * sin + dy * cos) / zoom };
    });
  const resize = (percent: number) =>
    setCrop((c) => ({ ...c, width: start.width / (Math.min(400, Math.max(25, percent)) / 100) }));

  const keys = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) {
      e.preventDefault();
      move(by[0]!, by[1]!);
    }
  };

  const save = () => {
    const brightness = light / 100;
    // Only the light was changed: the automatic frame goes on following the settings, and its warnings stay.
    const lightOnly = item.crop && crop === start && brightness !== item.brightness;
    onSave(lightOnly ? { brightness } : { crop, brightness });
  };

  const left = (VIEW.width - frameW) / 2;
  const top = (VIEW.height - frameH) / 2;
  const eyes = top + settings.eyeLine * frameH;
  const headTop = eyes - settings.headSize * frameH * 0.49;

  return (
    <dialog ref={dialog} class="editor" aria-label={`Adjust ${item.name}`} onClose={onClose}>
      <header>
        <h2>{item.name}</h2>
        <p>Drag the photo until the eyes sit on the line and the chin touches the lower mark.</p>
      </header>
      <div
        class="stage" tabIndex={0} role="application" aria-label="Photo. Drag it, or use the arrow keys to move it."
        onKeyDown={keys}
        onWheel={(e) => { e.preventDefault(); resize(size * Math.exp(-e.deltaY / 600)); }}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const shown = e.currentTarget.getBoundingClientRect().width || VIEW.width;
          const k = VIEW.width / shown;
          move((e.clientX - drag.current.x) * k, (e.clientY - drag.current.y) * k);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <canvas ref={canvas} />
        {!preview && <p class="stage-note">{error ? 'This photo can’t be shown.' : 'Opening photo…'}</p>}
        <svg viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} aria-hidden="true">
          <path class="shade" fill-rule="evenodd" d={`M0 0H${VIEW.width}V${VIEW.height}H0ZM${left} ${top}h${frameW}v${frameH}h${-frameW}Z`} />
          <rect class="edge" x={left} y={top} width={frameW} height={frameH} />
          <g class="guide">
            <line x1={left} x2={left + frameW} y1={eyes} y2={eyes} />
            <line x1={VIEW.width / 2} x2={VIEW.width / 2} y1={top} y2={top + frameH} />
            <line class="soft" x1={left} x2={left + frameW} y1={headTop} y2={headTop} />
            <line class="soft" x1={left} x2={left + frameW} y1={headTop + settings.headSize * frameH} y2={headTop + settings.headSize * frameH} />
          </g>
        </svg>
      </div>
      <div class="controls">
        <label class="field">
          <span>Size <b class="value">{size}%</b></span>
          <input type="range" min={25} max={400} value={size} onInput={(e) => resize(e.currentTarget.valueAsNumber)} />
        </label>
        <label class="field">
          <span>Tilt <b class="value">{turnOf(crop).toFixed(1)}°</b></span>
          <input
            type="range" min={-45} max={45} step={0.5} value={turnOf(crop)}
            onInput={(e) => { const angle = -e.currentTarget.valueAsNumber * DEG; setCrop((c) => ({ ...c, angle })); }}
          />
        </label>
        <label class="field">
          <span>Brightness, this photo <b class="value">{signed(light)}</b></span>
          <input
            type="range" min={LIMITS.brightness.min * 100} max={LIMITS.brightness.max * 100} step={5} value={light}
            aria-valuetext={signed(light)} onInput={(e) => setLight(e.currentTarget.valueAsNumber)}
          />
        </label>
      </div>
      <footer>
        {photo.face && <button class="quiet" onClick={() => onSave({ crop: null, brightness: light / 100 })}>Use the automatic crop</button>}
        {light !== 0 && <button class="quiet" onClick={() => setLight(0)}>Reset brightness</button>}
        <span class="push" />
        <button onClick={onClose}>Cancel</button>
        <button class="main" disabled={!preview} onClick={save}>Save</button>
      </footer>
      <Credit />
    </dialog>
  );
}
