import { usePage } from './pages';
import { bmpSize } from '../core/bmp';
import { isSize, savedSize, SIZES, type PhotoSize } from '../core/settings';
import type { CardSettings, FileType } from '../core/types';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSyncExternalStore } from 'preact/compat';
import { fromDrop, fromInput, type Picked } from '../core/files';
import { groupOf, type Group, type Item, type Session } from '../core/session';
import { ClassList } from './class-list';
import { Card } from './card';
import { Credit } from './credit';
import { Editor } from './editor';
import { SettingsPanel } from './settings-panel';

type Filter = 'all' | Group;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'ready', label: 'Ready' },
  { id: 'check', label: 'Check' },
  { id: 'no-crop', label: 'No crop' },
  { id: 'left-out', label: 'Left out' },
];

const photos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;

export interface AppProps {
  session: Session;
  /** Hands the finished ZIP to the browser. */
  save(blob: Blob, name: string): void;
}

export function App({ session, save }: AppProps) {
  const { items, looseRooms, settings, pending, skipped, downloaded } = useSyncExternalStore(session.subscribe, session.get);
  const [filter, setFilter] = useState<Filter>('all');
  const [guides, setGuides] = useState(false);
  const [listing, setListing] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const prompt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Download stays in the sticky toolbar even when staff are far down the batch.
    if (asking) {
      prompt.current?.focus({ preventScroll: true });
      prompt.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [asking]);
  /** Cards put in the ZIP so far, or null when none is being made. */
  const [zipped, setZipped] = useState<number | null>(null);
  const zipping = zipped !== null;
  const [problem, setProblem] = useState('');

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: items.length, waiting: 0, ready: 0, check: 0, 'no-crop': 0, 'left-out': 0 };
    for (const i of items) c[groupOf(i)]++;
    return c;
  }, [items]);

  const folders = useMemo(() => {
    const shown = new Map<string, typeof items[number][]>();
    for (const i of items) {
      if (filter !== 'all' && groupOf(i) !== filter) continue;
      const list = shown.get(i.folder);
      if (list) list.push(i);
      else shown.set(i.folder, [i]);
    }
    return [...shown];
  }, [items, filter]);

  // Crops live only in this tab, so closing it by accident would lose them.
  const unsaved = items.length > 0 && !downloaded;
  useEffect(() => {
    if (!unsaved) return;
    const stop = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    addEventListener('beforeunload', stop);
    return () => removeEventListener('beforeunload', stop);
  }, [unsaved]);

  const add = (picked: Picked[]) => {
    setProblem(picked.length ? '' : 'There were no files in that folder.');
    session.add(picked);
  };

  const download = async (which: 'ready' | 'all') => {
    setAsking(false);
    setZipped(0);
    setProblem('');
    try {
      const { blob } = await session.zip(which, (n) => { if (n % 20 === 0) setZipped(n); });
      const d = new Date();
      const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
      // The names inside are the same at every size, so the ZIP says which size it holds.
      const size = settings.pixels ? `-${settings.pixels.width}x${settings.pixels.height}` : '';
      save(blob, `id-card-photos-${day}${size}.zip`);
    } catch {
      setProblem('The ZIP could not be made. Try again, or download one class at a time.');
    } finally {
      setZipped(null);
    }
  };

  const edited = items.find((i) => i.id === editing);
  const finished = items.length - counts.waiting;
  const unmatched = items.some(i => !i.leftOut && session.roster(i.folder) && !i.student);
  const canSave = counts.ready + counts.check;

  return (
    <div class={`app${guides ? ' guides-on' : ''}`}>
      <header class="top">
        <h1>ID card photos</h1>
        <p>Photos stay on this computer. Nothing is uploaded.</p>
      </header>

      <SettingsPanel settings={settings} onChange={(s) => session.update(s)} />

      <main>
        <DropArea small={items.length > 0} onPick={add} onError={setProblem} />
        {looseRooms && (
          <fieldset class="rooms">
            <legend>Loose photos</legend>
            {(['same', 'different'] as const).map(choice => (
              <label key={choice}>
                <input type="radio" name="rooms" checked={looseRooms === choice}
                  onChange={() => session.setLooseRooms(choice)} />
                {choice === 'same' ? 'Same room' : 'Different rooms'}
              </label>
            ))}
            <small>{!settings.evenBrightness ? 'Brightness and colour matching is off in card settings.'
              : looseRooms === 'same' ? 'Match brightness and colour across loose photos.'
              : 'Keep the original brightness and colour of each loose photo.'}</small>
          </fieldset>
        )}
        {problem && <p class="notice bad" role="alert">{problem}</p>}
        {skipped.length > 0 && (
          <p class="notice">
            Skipped {skipped.length} {skipped.length === 1 ? 'file that isn’t a photo' : 'files that aren’t photos'}: {skipped.slice(0, 3).join(', ')}
            {skipped.length > 3 && ` and ${skipped.length - 3} more`}
          </p>
        )}

        {items.length > 0 && (
          <>
            <div class="bar">
              <div class="filters" role="group" aria-label="Show">
                {FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0 || filter === f.id).map((f) => (
                  <button key={f.id} class={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                    {f.label} <b>{counts[f.id]}</b>
                  </button>
                ))}
              </div>
              <label class="tick"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.currentTarget.checked)} /><span>Show guides</span></label>
              <button class="quiet" onClick={() => { if (!unsaved || confirm('Clear all photos? Crops you haven’t downloaded will be lost.')) session.clear(); }}>Clear all</button>
              <button class="main" disabled={unmatched || !canSave || pending > 0 || zipping} onClick={() => setAsking(true)}>
                {zipping ? `Making ZIP… ${photos(zipped)}` : `Download ${photos(canSave)}`}
              </button>
            </div>

            {unmatched && <p role="alert" class="notice bad">Unmatched photos. Review the class list under All before downloading.</p>}
            {pending > 0 && (
              <div class="progress" role="status">
                <progress aria-label="Processed photos" value={items.length - pending} max={items.length} />
                <span>{counts.waiting ? `Cropped ${finished} of ${items.length}` : `Updating ${photos(pending)}`}
                  <TimeLeft key={counts.waiting ? 'crop' : 'update'} remaining={counts.waiting || pending} />
                </span>
              </div>
            )}

            {asking && !unmatched && (canSave > 0 || pending > 0) && (
              <div ref={prompt} tabIndex={-1} class="notice ask" role="alertdialog" aria-label="Download">
                {counts.check > 0
                  ? <p>{photos(counts.check)} still {counts.check === 1 ? 'has' : 'have'} a warning.{counts['no-crop'] > 0 && ` ${photos(counts['no-crop'])} without a crop can’t be included.`} The ZIP lists them all in “Photos to check”.</p>
                  : counts['no-crop'] > 0 && <p>{photos(counts['no-crop'])} without a crop will be left out. See “Photos to check.csv” in the ZIP for names and reasons.</p>}
                <Sizes settings={settings} onChange={(size) => session.update(size)} />
                <FileTypes settings={settings} count={canSave} onChange={(fileType) => session.update({ fileType })} />
                {counts.check > 0 ? <>
                  <button onClick={() => { setAsking(false); setFilter('check'); }}>Check them first</button>
                  {counts.ready > 0 && <button disabled={pending > 0} onClick={() => void download('ready')}>Download {photos(counts.ready)} without warnings</button>}
                  <button class="main" disabled={pending > 0} onClick={() => void download('all')}>Download all {canSave}</button>
                </> : <>
                  {counts['no-crop'] > 0
                    ? <button onClick={() => { setAsking(false); setFilter('no-crop'); }}>Review missing crops</button>
                    : <button onClick={() => setAsking(false)}>Cancel</button>}
                  <button class="main" disabled={pending > 0} onClick={() => void download('ready')}>Download {photos(counts.ready)}</button>
                </>}
              </div>
            )}

            {folders.map(([folder, list]) => (
              <section key={folder} class="folder" aria-label={folder || 'Loose photos'}>
                {(folder || folders.length > 1) && <h2>{folder || 'Loose photos'} <span>{photos(list.length)}</span></h2>}
                <button class="list-open quiet" aria-haspopup="dialog" aria-description={folder || 'Loose photos'} disabled={!!pending || zipping} onClick={() => setListing(folder)}>
                  {session.roster(folder) ? 'Edit class list' : 'Class list'}
                </button>
                <PhotoGrid key={filter} lazy={folders.length > 5} list={list} session={session} settings={settings} adjust={setEditing} />
              </section>
            ))}
            {folders.length === 0 && <p class="empty">No photos here. <button class="quiet" onClick={() => setFilter('all')}>Show all</button></p>}
          </>
        )}
      </main>

      <footer class="foot"><Credit /></footer>

      {listing !== null && <ClassList folder={listing} session={session} items={items.filter(i => i.folder === listing)} close={() => setListing(null)} />}
      {edited?.analysis && (
        <Editor
          key={edited.id} item={edited} settings={settings} load={() => session.preview(edited.id)}
          onClose={() => setEditing(null)}
          onSave={(change) => { session.adjust(edited.id, change); setEditing(null); }}
        />
      )}
    </div>
  );
}

/** The size every card is saved at. Another shape is cut again from the raw photo, never stretched. */
function Sizes({ settings: s, onChange }: { settings: CardSettings; onChange(size: PhotoSize['size']): void }) {
  const choices = SIZES.filter((z) => z.atDownload);
  // Another size chosen in card settings is a choice here too.
  const inMm = { ...s, pixels: null };
  if (!choices.some((z) => isSize(inMm, z))) {
    const known = SIZES.find((z) => isSize(inMm, z));
    choices.push(known ?? { id: 'typed', label: `${s.widthMm} × ${s.heightMm} mm`, size: { widthMm: s.widthMm, heightMm: s.heightMm, pixels: null } });
  }
  const { width, height } = savedSize(s);
  return (
    <fieldset class="file-types">
      <legend>Size, width × height</legend>
      {choices.map((z) => (
        <label key={z.id}>
          <input type="radio" name="size" checked={isSize(s, z)} onChange={() => onChange(z.size)} />
          {z.label}
        </label>
      ))}
      <small>{s.pixels
        ? `For ID card software with a small photo box${s.sheets ? '. Print sheets are left out' : ''}.`
        : `${width} × ${height} pixels at ${s.dpi} DPI.`}</small>
    </fieldset>
  );
}

/** The last thing to choose before the ZIP is made. The choice is remembered with the card settings. */
function FileTypes({ settings, count, onChange }: { settings: CardSettings; count: number; onChange(t: FileType): void }) {
  const { width, height } = savedSize(settings);
  const mb = (bmpSize(width, height) * count) / 1e6;
  const size = mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : mb >= 1 ? `${Math.round(mb)} MB` : `${Math.ceil(mb * 1000)} KB`;
  return (
    <fieldset class="file-types">
      <legend>File type</legend>
      {(['raw', 'bmp'] as const).map((type) => (
        <label key={type}>
          <input type="radio" name="file-type" checked={settings.fileType === type} onChange={() => onChange(type)} />
          {type === 'raw' ? 'Same as raw photos' : 'BMP'}
        </label>
      ))}
      <small>{settings.fileType === 'raw'
        ? 'JPG photos keep their exact names. PNG and HEIC photos come out as JPG.'
        : `For ID card software. About ${size} for ${photos(count)} once unzipped.`}</small>
    </fieldset>
  );
}

function TimeLeft({ remaining }: { remaining: number }) {
  const now = performance.now();
  const start = useRef({ now, remaining });
  if (remaining > start.current.remaining) start.current = { now, remaining };
  const done = start.current.remaining - remaining;
  if (done < 2) return <> · Estimating time…</>;
  const seconds = Math.ceil((now - start.current.now) * remaining / done / 1000);
  return <> · About {seconds >= 60 ? Math.ceil(seconds / 60) + ' min' : Math.max(1, seconds) + ' sec'} left</>;
}

function DropArea({ small, onPick, onError }: { small: boolean; onError(message: string): void; onPick(p: Picked[]): void }) {
  const [over, setOver] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const pick = (e: { currentTarget: HTMLInputElement }) => {
    onPick(fromInput(e.currentTarget.files ?? []));
    // Lets the same files be chosen again.
    e.currentTarget.value = '';
  };

  useEffect(() => {
    // A photo dropped beside the box would otherwise replace the page and lose the batch.
    const block = (e: DragEvent) => e.preventDefault();
    addEventListener('dragover', block);
    addEventListener('drop', block);
    return () => { removeEventListener('dragover', block); removeEventListener('drop', block); };
  }, []);

  return (
    <div
      class={`drop${small ? ' small' : ''}${over ? ' over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setOver(false);
        if (!e.dataTransfer) return;
        try {
          onPick(await fromDrop(e.dataTransfer));
        } catch {
          onError('Couldn’t read the drop. Nothing from it was added. Try Choose photos or Choose folder.');
        }
      }}
    >
      <p><strong>{small ? 'Add more photos' : 'Drop student photos or class folders here'}</strong>{!small && <span>JPG, PNG and iPhone HEIC. Class folders stay as they are.</span>}</p>
      <button class={small ? '' : 'main'} onClick={() => files.current!.click()}>Choose photos</button>
      <button onClick={() => folder.current!.click()}>Choose folder</button>
      <input ref={files} type="file" multiple hidden accept="image/*,.heic,.heif" aria-label="Choose photos" onChange={pick} />
      <input ref={folder} type="file" hidden aria-label="Choose folder" {...{ webkitdirectory: true }} onChange={pick} />
    </div>
  );
}

function PhotoGrid({ list, session, settings, adjust, lazy }: {
  lazy: boolean;
  list: Item[]; session: Session; settings: CardSettings; adjust(id: number): void;
}) {
  const page = usePage(list.length, list[0]?.folder || 'Loose photos');
  const grid = useRef<HTMLUListElement>(null);
  const [near, setNear] = useState(false);
  const height = useRef(0);
  const observe = lazy && typeof IntersectionObserver !== 'undefined';
  useEffect(() => {
    if (!observe) return;
    const observer = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1]!;
      // Retain the measured space when unloading cards above the viewport.
      if (!entry.isIntersecting) height.current = entry.boundingClientRect.height;
      setNear(entry.isIntersecting);
    }, { rootMargin: '800px 0px' });
    observer.observe(grid.current!);
    return () => observer.disconnect();
  }, [observe]);
  const visible = !observe || near;
  const estimate = Math.ceil(Math.min(list.length, page.end - page.start) / 6) * 350;
  return <>
    {page.controls}
    <ul ref={grid} class="grid" style={visible ? undefined : { height: height.current || estimate }}>
      {visible && list.slice(page.start, page.end).map(i =>
        <Card key={i.id} item={i} session={session} settings={settings} onAdjust={adjust} />)}
    </ul>
  </>;
}
