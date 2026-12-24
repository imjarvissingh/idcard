import { PAGE_SIZE, usePage } from './pages';
import { useEffect, useRef, useState } from 'preact/hooks';
import { outputNames } from '../core/files';
import { moveStudent, orderWarnings, parseList, proposedName, type Naming, type Student } from '../core/roster';
import type { Item, Session } from '../core/session';
import { Credit } from './credit';

const compareNames = new Intl.Collator(undefined, { numeric: true }).compare;

interface Props {
  session: Session;
  folder: string;
  items: Item[];
  close(): void;
}

export function ClassList({ session, folder, items, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const matches = useRef<HTMLHeadingElement>(null);
  const csv = useRef<HTMLInputElement>(null);
  const saved = session.roster(folder);
  const [rows, setRows] = useState<Student[]>(saved?.students ?? []);
  const [naming, setNaming] = useState<Naming>(saved?.naming ?? 'original');
  // A class board has no face. Counted as a student, it would shift every name after it.
  const [faceless] = useState(() => items.filter(i => !i.leftOut && i.analysis && !i.analysis.face && !saved?.order.includes(i.id)).map(i => i.id));
  const [excluded, setExcluded] = useState(() => new Set([...items.filter(i => i.leftOut).map(i => i.id), ...faceless]));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const hasDates = items.every(i => i.captured);
  const [sort, setSort] = useState(saved ? 'saved' : hasDates ? 'camera' : 'filename');
  const [moving, setMoving] = useState<Student | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const d = dialog.current!;
    const trigger = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => { d.close(); trigger?.focus(); };
  }, []);

  const positions = new Map(saved?.order.map((id, n) => [id, n]));
  const photos = [...items].sort((a, b) => {
    if (sort === 'saved') return (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity);
    if (sort === 'camera' && a.captured !== b.captured) return (a.captured ?? '').localeCompare(b.captured ?? '');
    if (sort === 'time') return (a.fileTime ?? 0) - (b.fileTime ?? 0);
    return compareNames(a.original ?? a.name, b.original ?? b.name);
  });
  const included = photos.filter(p => !excluded.has(p.id));
  const present = rows.filter(s => !s.absent);
  const absent = rows.filter(s => s.absent);
  const page = usePage(photos.length + Math.max(0, present.length - included.length), 'Photo matches');
  const warnings = orderWarnings(included, present);
  const guessed = faceless.filter(id => excluded.has(id)).length;
  if (guessed) warnings.unshift(guessed === 1
    ? '1 photo with no face was left out. Put it back if it’s a student.'
    : guessed + ' photos with no face were left out. Put back any that show a student.');
  const matched = included.length === present.length;
  const slots = new Map(included.map((p, n) => [p.id, n]));
  const filenames = outputNames(included.map((p, n) => ({ folder: '', name: proposedName(p, present[n], naming) })), session.get().settings.fileType);

  function preview(value: string) {
    try {
      setRows(parseList(value));
      setMoving(null);
      page.setPage(0);
      setError('');
      setText('');
      setMessage('Preview updated.');
      requestAnimationFrame(() => matches.current?.focus());
    } catch (err) { setError((err as Error).message); }
  }
  function toggle(s: Student) {
    setMoving(null);
    setRows(rows.map(r => r === s ? { ...s, absent: !s.absent } : r));
    setMessage(s.name + (s.absent ? ' is back.' : ' marked absent.'));
  }
  function student(s: Student, n: number) {
    return <>
      <strong tabIndex={-1} data-position={n + 1}>{s.name}</strong>
      <small>Roll {s.roll} · Admission {s.admission}</small>
      {filenames[n] && <small class="destination">{filenames[n]}</small>}
      <div class="actions">
        <button aria-label={'Mark absent — ' + s.name} onClick={() => toggle(s)}>Absent</button>
        <button aria-label={'Move ' + s.name + ' to another position'} aria-expanded={moving === s}
          disabled={present.length < 2} onClick={() => setMoving(moving === s ? null : s)}>Move</button>
      </div>
      {moving === s && <form class="move" onSubmit={e => {
        e.preventDefault();
        const to = Number(new FormData(e.currentTarget).get('position'));
        const next = moveStudent(rows, s, to);
        if (next === rows) return;
        setRows(next);
        setMoving(null);
        setMessage(s.name + ' moved to position ' + to + '.');
        const target = included[to - 1];
        const index = target ? photos.indexOf(target) : photos.length + to - 1 - included.length;
        page.setPage(Math.floor(index / PAGE_SIZE));
        requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>('[data-position="' + to + '"]')?.focus());
      }}>
        <label class="field">Move to position
          <input type="number" name="position" required min={1} max={present.length} defaultValue={n + 1} />
        </label>
        <button type="submit">Move here</button>
      </form>}
    </>;
  }
  return <dialog ref={dialog} class="roster" aria-labelledby="list-heading list-title" onCancel={close}>
    <header>
      <div><small id="list-heading">Class list</small><h2 id="list-title">{folder || 'Loose photos'}</h2></div>
      <button onClick={close}>Cancel</button>
    </header>
    <div class="list-body" tabIndex={0} role="region" aria-label="Class list preview">
      <aside>
        <h3>Student details</h3>
        <small>Use three columns in order — roll number, admission number and name.</small>
        <label class="field">Paste from Excel
          <textarea rows={3} value={text} autoComplete="off" spellcheck={false} placeholder={'Roll, Admission, Name\n01, A101, Mira Rao'}
            onPaste={e => {
              // Let normal single-field edits use the browser. Insert a whole spreadsheet
              // in one update so the editor needn't lay out each line separately.
              const block = e.clipboardData?.getData('text/plain');
              if (!block || !/[\n\r\t]/.test(block)) return;
              e.preventDefault();
              const el = e.currentTarget;
              el.setRangeText(block, el.selectionStart, el.selectionEnd, 'end');
              setText(el.value);
              setError('');
            }}
            onInput={e => { setText(e.currentTarget.value); setError(''); }} />
        </label>
        <div class="actions">
          <button disabled={!text.trim()} onClick={() => preview(text)}>Preview list</button>
          <button onClick={() => csv.current!.click()}>Open CSV</button>
          <input hidden ref={csv} type="file" accept=".csv,.tsv,text/csv" aria-label="Class CSV" onChange={async e => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (!file) return;
            try { preview(await file.text()); } catch { setError('Could not read this CSV.'); }
          }} />
        </div>
        {error && <p role="alert" class="notice bad">{error}</p>}
        <label class="field">Shooting order
          <select value={sort} onChange={e => setSort(e.currentTarget.value)}>
            {saved && <option value="saved">Applied order</option>}
            {hasDates && <option value="camera">Camera capture time</option>}
            <option value="filename">Camera file number</option>
            <option value="time">File time, earliest first</option>
          </select>
        </label>
        <small>{sort === 'camera' ? 'Ties use camera file number.' : sort === 'saved' ? 'Using the order you applied.' :
          sort === 'time' ? 'File times can change when photos are copied.' : 'Using file names. Check that they follow shooting order.'}</small>
        <label class="field">File names
          <select value={naming} onChange={e => setNaming(e.currentTarget.value as Naming)}>
            <option value="original">Original name</option>
            <option value="admission">Admission number</option>
            <option value="roll">Roll number and name</option>
          </select>
        </label>
        <small>Names stay in this tab. The ZIP includes a student file list.</small>
        {saved && <button class="quiet" onClick={() => { session.applyList(folder, null, excluded); close(); }}>Remove class list</button>}
      </aside>
      <section aria-label="Photo matches">
        <h3 tabIndex={-1} ref={matches}>Check each match</h3>
        <p>Leave out boards and repeats. Mark missing students absent. Other names shift automatically.</p>
        {warnings.length > 0 && <ul class="notice order">{warnings.map(w => <li key={w}>{w}</li>)}</ul>}
        {absent.map(s => <button class="restore" onClick={() => toggle(s)}>Restore {s.name} · {s.roll}</button>)}
        {page.controls}
        <ul class="matches">
          {photos.slice(page.start, page.end).map(p => {
            const n = slots.get(p.id);
            return <li key={p.id}>
              <div class="match-photo">{p.url ? <img loading="lazy" src={p.url} alt={'Photo ' + p.name} /> : <Uncropped item={p} session={session} />}</div>
              <div>
                <small>{n === undefined ? 'Left out' : '#' + (n + 1)} · {p.name}</small>
                {n !== undefined && (present[n] ? student(present[n]!, n) : <strong>Unmatched</strong>)}
                <button class="quiet" aria-label={(n === undefined ? 'Put back ' : 'Leave out ') + p.name} onClick={() => {
                  const next = new Set(excluded);
                  if (next.has(p.id)) next.delete(p.id); else next.add(p.id);
                  setMoving(null);
                  setExcluded(next);
                  setMessage(p.name + (next.has(p.id) ? ' left out.' : ' put back.'));
                }}>{n === undefined ? 'Put back' : 'Leave out'}</button>
              </div>
            </li>;
          })}
          {present.slice(included.length).map((s, i) => i + photos.length >= page.start && i + photos.length < page.end && <li><div>
            <small>#{included.length + i + 1} · No photo</small>{student(s, included.length + i)}
          </div></li>)}
        </ul>
      </section>
    </div>
    <footer>
      <div role="status">
        <strong>{included.length} photos · {present.length} present · {absent.length} absent</strong>
        <small>{!rows.length ? 'Add a class list to start.' : !matched ? 'Counts differ. Resolve unmatched entries before applying.' :
          text.trim() ? 'Preview your changes first.' : (message + ' Equal counts can still hide a mix-up. Check every name against its face.').trim()}</small>
      </div>
      <button class="main" disabled={!matched || !rows.length || !!text.trim() || !!error}
        onClick={() => { session.applyList(folder, { students: rows, naming, order: photos.map(p => p.id) }, excluded); close(); }}>Apply matches</button>
    </footer>
    <Credit />
  </dialog>;
}

// Boards have no crop. Draw a small copy of the worker preview and release the bitmap.
function Uncropped({ item, session }: { item: Item; session: Session }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(item.state === 'failed');
  useEffect(() => {
    if (failed) return;
    let active = true;
    session.preview(item.id).then(({ image }) => {
      try {
        const c = canvas.current;
        if (!active || !c) return;
        const scale = Math.min(c.width / image.width, c.height / image.height);
        const w = image.width * scale, h = image.height * scale;
        c.getContext('2d')?.drawImage(image, (c.width - w) / 2, (c.height - h) / 2, w, h);
      } finally { image.close(); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [item.id]);
  return failed ? <>Unreadable</> :
    <canvas ref={canvas} width={210} height={270} role="img" aria-label={'Uncropped ' + item.name} />;
}
