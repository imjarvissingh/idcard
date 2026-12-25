import { captureTime } from './capture';
import { proposedName, type Roster, type Student } from './roster';
import { makeZip } from 'client-zip';
import { isJunk, isPhoto, outputNames, reportName, toCsv, type Picked } from './files';
import { findFlags, FLAG_TEXT } from './flags';
import { autoCrop, reshapeCrop } from './framing';
import { evenColours, evenGains, type Rgb } from './pixels';
import { DEFAULT_FILL, type Preview, type Processor } from './processor';
import { cleanSettings, LIMITS, outputSize } from './settings';
import { sheetGrid } from './sheet';
import type { Analysis, CardSettings, Crop, FlagCode } from './types';

export interface Item {
  id: number;
  student?: Student;
  original?: string;
  captured?: string;
  fileTime?: number;
  file: File;
  name: string;
  folder: string;
  state: 'waiting' | 'done' | 'failed';
  analysis: Analysis | null;
  crop: Crop | null;
  /** True once staff placed the frame themselves. Setting changes then leave it where it is. */
  byHand: boolean;
  gain: number;
  /** Colour step for a photo shot in warmer light than its class. */
  balance?: Rgb;
  /** Lighter or darker for this photo alone, on top of the brightness for all photos. */
  brightness: number;
  flags: FlagCode[];
  /** Staff looked at the warnings and said the photo is fine. */
  approved: boolean;
  leftOut: boolean;
  jpeg: Blob | null;
  url: string | null;
}

export type Group = 'waiting' | 'ready' | 'check' | 'no-crop' | 'left-out';

export function groupOf(i: Item): Group {
  if (i.leftOut) return 'left-out';
  if (i.state === 'waiting') return 'waiting';
  if (!i.crop) return 'no-crop';
  return i.flags.length && !i.approved ? 'check' : 'ready';
}

export type LooseRooms = 'same' | 'different';

export interface Snapshot {
  looseRooms: LooseRooms | null;
  items: readonly Item[];
  settings: CardSettings;
  /** Photos still being cropped, brightened or redrawn. */
  pending: number;
  /** Files that weren't photos in the last batch added. */
  skipped: string[];
  downloaded: boolean;
}

/** Changes to one photo. `crop: null` goes back to the automatic frame. */
export interface Adjustment {
  crop?: Crop | null;
  brightness?: number;
}

export interface SessionOptions {
  urls?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
  settings?: Partial<CardSettings> | null;
}

/** Holds one batch of photos and keeps every crop in step with the settings. */
export class Session {
  private lists = new Map<string, Roster>();
  private items: Item[] = [];
  private looseCount = 0;
  private roomChoice: LooseRooms | null = null;
  private settings: CardSettings;
  private drawn = new Map<number, string>();
  private keys = new WeakMap<Item, { settings: CardSettings; key: string }>();
  private busy = new Set<number>();
  private failedKeys = new Map<number, string>();
  private skipped: string[] = [];
  private downloaded = false;
  private nextId = 1;
  private listeners = new Set<() => void>();
  private view: Snapshot;
  private announced = false;
  private idle: (() => void)[] = [];
  private urls: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;

  constructor(private processor: Processor, options: SessionOptions = {}) {
    this.settings = cleanSettings(options.settings);
    this.urls = options.urls ?? URL;
    this.view = this.snapshot();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  get = () => this.view;

  /** Resolves once nothing is left to crop or redraw. */
  settled(): Promise<void> {
    return this.pendingCount() === 0 ? Promise.resolve() : new Promise((r) => this.idle.push(r));
  }

  // A deliberate choice lasts for this batch, even if more photos are added.
  private get looseRooms(): LooseRooms | null {
    if (!this.looseCount) return null;
    return this.roomChoice ?? (this.looseCount > 60 ? 'different' : 'same');
  }

  setLooseRooms(choice: LooseRooms) {
    if (!this.looseCount) return;
    this.roomChoice = choice;
    this.evenOut('');
    this.downloaded = false;
    this.changed();
    this.pump();
  }

  add(picked: Picked[]) {
    this.skipped = [];
    const added: Item[] = [];
    for (const { file, folder } of picked) {
      if (isJunk(file.name)) continue;
      if (!isPhoto(file)) {
        this.skipped.push(file.name);
        continue;
      }
      if (!folder) this.looseCount++;
      added.push({
        id: this.nextId++, file, name: file.name, folder, state: 'waiting', analysis: null, crop: null, byHand: false,
        gain: 1, brightness: 0, flags: [], approved: false, leftOut: false, jpeg: null, url: null,
      });
    }
    added.sort((a, b) => byName(a.folder, b.folder) || byName(a.name, b.name));
    this.items = [...this.items, ...added];
    if (added.length) this.downloaded = false;
    this.changed();
    this.pump();
  }

  update(settings: Partial<CardSettings>) {
    const before = this.settings;
    this.settings = cleanSettings({ ...before, ...settings });
    const resized = before.widthMm !== this.settings.widthMm || before.heightMm !== this.settings.heightMm
      || before.pixels?.width !== this.settings.pixels?.width || before.pixels?.height !== this.settings.pixels?.height;
    this.failedKeys.clear();
    this.items = this.items.map((i) => {
      if (!i.analysis || i.state !== 'done') return i;
      const byHand = i.byHand && i.crop && resized ? reshapeCrop(i.crop, before, this.settings) : i.crop;
      const crop = i.byHand ? byHand : autoCrop(i.analysis, this.settings);
      const flags = findFlags(i.analysis, crop, this.settings);
      // Staff approved the card at the old size. A new problem at this size needs its own look.
      const approved = i.approved && (!resized || flags.every((f) => i.flags.includes(f)));
      return { ...i, crop, flags, approved };
    });
    this.evenOut();
    this.downloaded = false;
    this.changed();
    this.pump();
  }

  /** Saves a frame placed by hand. Null goes back to the automatic one. */
  setCrop(id: number, crop: Crop | null) {
    this.adjust(id, { crop });
  }

  /** Saves what staff changed for one photo. Anything left out stays as it was, so brightness alone never moves a frame or clears a warning. */
  adjust(id: number, { crop, brightness }: Adjustment) {
    this.edit(id, (i) => {
      if (!i.analysis || i.state !== 'done') return i;
      const { min, max } = LIMITS.brightness;
      const light = { ...i, brightness: Math.min(max, Math.max(min, brightness ?? i.brightness)) };
      if (crop === undefined) return light;
      const next = crop ?? autoCrop(i.analysis, this.settings);
      return { ...light, crop: next, byHand: !!crop, approved: !!crop, flags: findFlags(i.analysis, next, this.settings) };
    });
    this.pump();
  }

  approve(id: number, approved = true) {
    this.edit(id, (i) => ({ ...i, approved }));
  }

  leaveOut(id: number, leftOut = true) {
    this.edit(id, (i) => ({ ...i, leftOut }));
    this.pump();
  }

  replace(id: number, file: File) {
    if (!isPhoto(file)) throw Error('Choose a photo for the retake.');
    this.edit(id, i => {
      if (i.url) this.urls.revokeObjectURL(i.url);
      this.drawn.delete(id);
      this.failedKeys.delete(id);
      return {
        ...i, original: i.original ?? i.name, name: file.name, file,
        state: 'waiting', analysis: null, crop: null, byHand: false, gain: 1, balance: undefined, brightness: 0,
        flags: [], approved: false, jpeg: null, url: null,
      };
    });
    this.pump();
  }

  roster(folder: string) { return this.lists.get(folder); }

  applyList(folder: string, roster: Roster | null, excluded: Set<number>) {
    const photos = this.items.filter(i => i.folder === folder);
    const ids = roster?.order ?? photos.map(i => i.id);
    const present = roster?.students.filter(s => !s.absent) ?? [];
    const included = ids.filter(id => !excluded.has(id));
    const byId = new Map(photos.map(i => [i.id, i]));
    if (roster && (present.length !== included.length || new Set(ids).size !== photos.length ||
        ids.length !== photos.length || ids.some(id => !byId.has(id)))) throw Error('Review the class list again.');
    const assignments = new Map(included.map((id, n) => [id, present[n]]));
    if (roster) this.lists.set(folder, roster);
    else this.lists.delete(folder);
    // Keep the preview order on the contact sheet and in the ZIP, even when
    // the camera clock and the filename counter disagree.
    let index = 0;
    this.items = this.items.map(i => {
      if (i.folder !== folder) return i;
      const photo = byId.get(ids[index++]!)!;
      return { ...photo, student: assignments.get(photo.id), leftOut: excluded.has(photo.id) };
    });
    this.downloaded = false;
    this.changed();
    this.pump();
  }

  clear() {
    this.lists.clear();
    this.looseCount = 0;
    this.roomChoice = null;
    for (const i of this.items) if (i.url) this.urls.revokeObjectURL(i.url);
    this.items = [];
    this.drawn.clear();
    this.failedKeys.clear();
    this.skipped = [];
    this.downloaded = false;
    this.changed();
  }

  preview(id: number): Promise<Preview> {
    const item = this.items.find((i) => i.id === id);
    return item ? this.processor.preview(item.file) : Promise.reject(new Error('This photo was removed'));
  }

  /** The ZIP, with class folders kept. `all` also takes photos that still have warnings. */
  async zip(which: 'ready' | 'all', onCard: (done: number) => void = () => {}): Promise<{ blob: Blob; count: number }> {
    await this.settled();
    const candidates = this.items.filter(i => !i.leftOut);
    if (candidates.some(i => this.lists.has(i.folder) && !i.student)) throw Error('Review the class list for unmatched photos.');
    // Resolve duplicates before filtering warnings, so a partial export never
    // reassigns a filename that belonged to someone else in the preview.
    const paths = outputNames(candidates.map(i => ({
      folder: i.folder, name: proposedName(i, i.student, this.lists.get(i.folder)?.naming ?? 'original'),
    })), this.settings.fileType);
    const names: string[] = [];
    const take = candidates.filter((i, n) => {
      if (!i.jpeg || !(groupOf(i) === 'ready' || (which === 'all' && groupOf(i) === 'check'))) return false;
      names.push(paths[n]!);
      return true;
    });
    const captions = take.map((i, n) => ({ ...i, name: names[n]!.split('/').pop()! }));
    const items = this.items;
    const settings = this.settings;
    const cards = settings.fileType === 'bmp' || settings.pixels ? this.converted(take, settings) : take.map((i) => i.jpeg!);
    // Print sheets are for cutting out at a size in mm.
    const pages = settings.sheets && !settings.pixels ? this.sheets(captions, settings, paths) : [];
    async function* entries() {
      let n = 0;
      // BMPs shrink by about 40% in the ZIP. JPEGs are already as small as they get.
      for await (const input of cards) {
        yield { name: names[n]!, input, compress: settings.fileType === 'bmp' };
        onCard(++n);
      }
      yield* pages;
      if (items.some(i => i.student)) yield {
        name: reportName('Student files.csv', names),
        input: toCsv([
          ['File', 'Class', 'Roll number', 'Admission number', 'Name', 'Original photo', 'Source photo'],
          ...take.map((i, n) => [names[n]!, i.folder, i.student?.roll ?? '', i.student?.admission ?? '',
            i.student?.name ?? '', i.original ?? i.name, i.name]),
        ]),
      };
      // A list staff can work through when they call students back for a retake.
      const listed = items.filter((i) => groupOf(i) !== 'ready');
      if (listed.length) {
        const included = new Set(take);
        yield {
          name: reportName('Photos to check.csv', names),
          input: toCsv([
            ['Folder', 'Photo', 'Reason', 'In this ZIP'],
            ...listed.map((i) => [i.folder, i.name, reasonFor(i), included.has(i) ? 'Yes' : 'No']),
          ]),
        };
      }
    }
    const blob = await collect(makeZip(entries()));
    if (this.items === items && this.settings === settings) {
      // A ready-only ZIP can leave crops behind. A class board or a photo with no face has no crop to lose.
      const saved = new Set(take);
      this.downloaded ||= candidates.every((i) => saved.has(i) || groupOf(i) === 'no-crop');
    }
    this.changed();
    return { blob, count: take.length };
  }

  /** The finished crops as the files staff asked for, only a few at a time: 2,000 BMPs take 1.3 GB. */
  private async *converted(take: Item[], settings: CardSettings) {
    const { lanes } = this.processor;
    for (let start = 0; start < take.length; start += lanes) {
      yield* await Promise.all(take.slice(start, start + lanes).map((i) => this.processor.convert(i.jpeg!, settings)));
    }
  }

  /** A4 pages of the same photos, a set for each class. */
  private async *sheets(take: Item[], settings: CardSettings, reserved: string[]) {
    const { perPage } = sheetGrid(settings);
    const classes = byFolder(take);
    const jobs = [...classes].flatMap(([folder, list]) => {
      const pages = Math.ceil(list.length / perPage);
      return Array.from({ length: pages }, (_, n) => ({ folder, page: n + 1, pages, list: list.slice(n * perPage, (n + 1) * perPage) }));
    });
    const names = outputNames(jobs.map((j) => ({
      folder: 'A4 sheets', name: `${j.folder.replaceAll('/', '_') || 'Photos'}_A4_sheet_${j.page}.jpg`,
    })), 'raw', reserved);
    // Only retain one worker-sized group of encoded pages while the ZIP consumes them.
    const lanes = this.processor.lanes;
    for (let start = 0; start < jobs.length; start += lanes) {
      yield* await Promise.all(jobs.slice(start, start + lanes).map(async (j, n) => {
        const text = { title: j.folder || 'ID card photos', page: j.page, pages: j.pages };
        const input = await this.processor.sheet(j.list.map((i) => ({ jpeg: i.jpeg!, name: i.name })), text, settings);
        return { name: names[start + n]!, input };
      }));
    }
  }

  // --- keeping crops up to date -------------------------------------------------------------

  /** Describes exactly what a finished crop should look like. A different key means it must be redrawn. */
  private keyFor(i: Item, settings = this.settings): string {
    const known = this.keys.get(i);
    if (known?.settings === settings) return known.key;
    const { border, brightness } = settings;
    const { width, height } = outputSize(settings);
    const key = JSON.stringify([i.crop, i.gain, i.balance ?? null, width, height, settings.dpi, border, brightness + i.brightness]);
    this.keys.set(i, { settings, key });
    return key;
  }

  private isStale(i: Item) {
    if (i.leftOut || !i.crop) return false;
    const key = this.keyFor(i);
    return this.drawn.get(i.id) !== key && this.failedKeys.get(i.id) !== key;
  }

  private pendingCount() {
    return this.items.filter((i) => i.state === 'waiting' || this.isStale(i) || (this.busy.has(i.id) && !i.leftOut)).length;
  }

  private pump() {
    for (const first of [true, false]) {
      for (const i of this.items) {
        if (this.busy.size >= this.processor.lanes) return;
        if (this.busy.has(i.id)) continue;
        if (first ? i.state === 'waiting' : i.state === 'done' && this.isStale(i)) void this.work(i);
      }
    }
    if (this.pendingCount() === 0) for (const done of this.idle.splice(0)) done();
  }

  private async work(start: Item) {
    this.busy.add(start.id);
    const current = () => this.items.some(i => i.id === start.id && i.file === start.file);
    const settings = this.settings;
    try {
      if (start.state === 'waiting') {
        // Accessing lastModified can perform synchronous file I/O. Spread
        // metadata reads over the worker queue instead of blocking on all files at import.
        const fileTime = start.fileTime ?? start.file.lastModified;
        const [{ analysis, jpeg }, captured] = await Promise.all([
          this.processor.process(start.file, settings),
          start.original ? start.captured : captureTime(start.file),
        ]);
        if (!current()) return;
        const crop = autoCrop(analysis, this.settings);
        if (jpeg) this.setDrawn(start.id, jpeg, { ...start, crop: autoCrop(analysis, settings), gain: 1, balance: undefined }, settings);
        this.edit(start.id, (i) => ({ ...i, state: 'done', analysis, captured, fileTime, crop, flags: findFlags(analysis, crop, this.settings) }));
        // Brightness is compared within a class, so it can only be settled once the class has been read.
        if (!this.items.some((i) => i.state === 'waiting' && i.folder === start.folder)) this.evenOut(start.folder);
      } else {
        const item = this.items.find((i) => i.id === start.id);
        if (item?.crop) {
          const fill = item.analysis?.backdrop?.colour ?? DEFAULT_FILL;
          const key = this.keyFor(item);
          try {
            const jpeg = await this.processor.render(item.file, { crop: item.crop, settings, gain: item.gain, fill, balance: item.balance, brightness: item.brightness });
            if (!current()) return;
            this.setDrawn(item.id, jpeg, item, settings);
          } catch (error) {
            // Don't ship a crop that no longer matches what staff asked for.
            if (!current()) return;
            this.failedKeys.set(item.id, key);
            throw error;
          }
        }
      }
    } catch {
      if (!current()) return;
      this.edit(start.id, (i) => {
        if (i.url) this.urls.revokeObjectURL(i.url);
        return { ...i, state: 'failed', crop: null, jpeg: null, url: null, flags: ['unreadable'], approved: false };
      });
      if (!this.items.some((i) => i.state === 'waiting' && i.folder === start.folder)) this.evenOut(start.folder);
    } finally {
      this.busy.delete(start.id);
      this.changed();
      this.pump();
    }
  }

  private setDrawn(id: number, jpeg: Uint8Array, from: Item, settings: CardSettings) {
    const key = this.keyFor(from, settings);
    this.edit(id, (i) => {
      if (i.url) this.urls.revokeObjectURL(i.url);
      this.drawn.set(id, key);
      const blob = new Blob([jpeg as BlobPart], { type: 'image/jpeg' });
      return { ...i, jpeg: blob, url: this.urls.createObjectURL(blob) };
    });
  }

  private evenOut(folder?: string) {
    // Finishing one class cannot change another class's wall measurements.
    const folders = byFolder(folder === undefined ? this.items : this.items.filter(i => i.folder === folder));
    const steps = new Map<number, Pick<Item, 'gain' | 'balance'>>();
    for (const [name, group] of folders) {
      if (group.some((i) => i.state === 'waiting')) continue;
      const walls = group.map((i) => i.analysis?.backdrop ?? null);
      const match = this.settings.evenBrightness && (name !== '' || this.looseRooms === 'same');
      const gains = match ? evenGains(walls) : [];
      const colours = match ? evenColours(walls) : [];
      group.forEach((i, n) => steps.set(i.id, { gain: gains[n] ?? 1, balance: colours[n] }));
    }
    this.items = this.items.map((i) => {
      const step = steps.get(i.id);
      return !step || (step.gain === i.gain && String(step.balance) === String(i.balance)) ? i : { ...i, ...step };
    });
  }

  private edit(id: number, change: (i: Item) => Item) {
    this.downloaded = false;
    this.items = this.items.map((i) => (i.id === id ? change(i) : i));
    this.changed();
  }

  private snapshot(): Snapshot {
    return {
      looseRooms: this.looseRooms, items: this.items, settings: this.settings, pending: this.pendingCount(), skipped: this.skipped, downloaded: this.downloaded,
    };
  }

  private changed() {
    if (this.announced) return;
    this.announced = true;
    // Many photos can finish at once. The screen hears about them together.
    queueMicrotask(() => {
      this.announced = false;
      this.view = this.snapshot();
      for (const fn of this.listeners) fn();
    });
  }
}

/** Hands the ZIP to the browser in pieces as it is made. The browser can keep those on disk, so a big ZIP doesn't fill the tab's memory. */
async function collect(zip: ReadableStream<Uint8Array>): Promise<Blob> {
  const reader = zip.getReader();
  const parts: Blob[] = [];
  let held: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (value) {
      held.push(value);
      size += value.length;
    }
    if (size >= 16_000_000 || done) {
      parts.push(new Blob(held as BlobPart[]));
      held = [];
      size = 0;
    }
    if (done) return new Blob(parts, { type: 'application/zip' });
  }
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

function reasonFor(i: Item): string {
  const reasons = i.flags.map((f) => FLAG_TEXT[f].label);
  if (i.leftOut) reasons.unshift('Left out by staff');
  return reasons.join('; ');
}


function byFolder(items: Item[]) {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(item.folder);
    if (group) group.push(item);
    else groups.set(item.folder, [item]);
  }
  return groups;
}
