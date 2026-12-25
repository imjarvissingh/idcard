import { loadFiles } from '#files';
import { render } from 'preact';
import { Session } from './core/session';
import { dropOldPreset } from './core/settings';
import type { CardSettings } from './core/types';
import { App } from './ui/app';
import { Credit } from './ui/credit';
import './ui/style.css';
import { WorkerPool } from './worker/pool';
import PhotoWorker from './worker/worker?worker&inline';

const SETTINGS = 'id-card-settings';

function savedSettings(): Partial<CardSettings> | null {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS) ?? 'null');
  } catch {
    return null;
  }
}

function save(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

const root = document.getElementById('app')!;

async function start() {
  render(<div class="start" role="status"><h1>ID card photos</h1><p>Getting the face tools ready…</p><progress /><Credit /></div>, root);
  if (typeof OffscreenCanvas === 'undefined' || typeof DecompressionStream === 'undefined') {
    throw new Error('This browser is too old. Use an up-to-date Chrome, Edge, Firefox or Safari.');
  }
  const pool = await WorkerPool.start(await loadFiles(), () => new PhotoWorker());
  // Brightness and a size in pixels suit one batch. Left over from last time, they would quietly change the next one.
  const session = new Session(pool, { settings: { ...dropOldPreset(savedSettings()), brightness: 0, pixels: null } });
  let last = session.get().settings;
  session.subscribe(() => {
    const { settings } = session.get();
    if (settings === last) return;
    last = settings;
    try {
      localStorage.setItem(SETTINGS, JSON.stringify(settings));
    } catch {
      // Private windows can refuse storage. The settings still work for this visit.
    }
  });
  render(<App session={session} save={save} />, root);
}

start().catch((error: Error) => {
  render(
    <div class="start" role="alert">
      <h1>The face tools didn’t start</h1>
      <p>{error.message}</p>
      <p><button class="main" onClick={() => location.reload()}>Try again</button></p>
      <Credit />
    </div>,
    root,
  );
});
