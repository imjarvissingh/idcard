import type { FileType } from './types';

export interface Picked {
  file: File;
  /** Folder the photo came from, such as "5-F". Empty for loose files. */
  folder: string;
}

const PHOTO = /\.(jpe?g|png|webp|heic|heif|bmp|avif)$/i;
/** Files that Macs and Windows leave in folders. */
const JUNK = /^(\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;

export const isJunk = (name: string) => JUNK.test(name);
export const isPhoto = (file: { name: string; type: string }) => PHOTO.test(file.name) || file.type.startsWith('image/');

const cleanPart = (part: string) => {
  const safe = part.normalize().replace(/[\/<>:"|?*\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_');
  // Leave room for the duplicate suffix and extension on 255-byte filesystems.
  let bytes = 0, result = '';
  for (const c of safe) {
    const code = c.codePointAt(0)!;
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    if (bytes > 236) break;
    result += c;
  }
  result = result.replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *(\.|$)/i.test(result)) return '_' + result;
  return result || '_';
};

const JPEG = /\.jpe?g$/i;

const BMP = /\.bmp$/i;

// A directory and a file cannot share a path on extraction.
function reserveFolders(used: Set<string>, parts: string[]) {
  let prefix = '';
  for (const part of parts) {
    prefix += part.toLowerCase();
    used.add(prefix);
    prefix += '/';
  }
}

export function reportName(name: string, paths: string[]) {
  const folders = new Set(paths.map(path => path.split('/')[0]!.toLowerCase()));
  let result = name;
  for (let n = 2; folders.has(result.toLowerCase()); n++) result = name.replace(/\.csv$/, ` (${n}).csv`);
  return result;
}

/**
 * Names for the ZIP: the original name and folder. Crops are JPEGs, so a JPEG keeps its own ending (.JPG, .jpeg)
 * and other kinds, such as HEIC and PNG, get .jpg. When cards are saved as BMP, every name ends in .bmp instead.
 * Two photos that would land on the same name get " (2)", " (3)" and so on, but never a name another photo already has.
 */
export function outputNames(items: { name: string; folder: string }[], fileType: FileType = 'raw', reserved: string[] = []): string[] {
  const own = fileType === 'bmp' ? BMP : JPEG;
  const used = new Set(reserved.map(path => path.toLowerCase()));
  for (const path of reserved) reserveFolders(used, path.split('/').slice(0, -1));
  const wanted = items.map(({ name, folder }) => {
    const dir = folder.split('/').filter(Boolean).map(cleanPart);
    reserveFolders(used, dir);
    const ending = own.exec(name)?.[0] ?? (fileType === 'bmp' ? '.bmp' : '.jpg');
    const base = cleanPart(name.replace(/\.[^.]+$/, ''));
    return (n: number) => [...dir, `${base}${n > 1 ? ` (${n})` : ''}${ending}`].join('/');
  });
  const result: string[] = Array(items.length);
  const claim = (i: number, n: number) => {
    const path = wanted[i]!(n);
    if (used.has(path.toLowerCase())) return false;
    used.add(path.toLowerCase());
    result[i] = path;
    return true;
  };
  // Photos that can keep their exact name come first, then the ones whose ending changes, then the doubles.
  const order = items.map((_, i) => i);
  const kept = order.filter((i) => own.test(items[i]!.name));
  const changed = order.filter((i) => !own.test(items[i]!.name));
  const doubles = new Set([...kept, ...changed].filter((i) => !claim(i, 1)));
  for (const i of order) if (doubles.has(i)) for (let n = 2; !claim(i, n); n++);
  return result;
}

const csvCell = (v: string) => {
  // A name starting with = + - @ would run as a formula in Excel.
  const safe = /^\s*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const toCsv = (rows: string[][]) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const readAll = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    // The browser hands folder contents over in pieces, and an empty piece means the end.
    const next = () => reader.readEntries((part) => (part.length ? (all.push(...part), next()) : resolve(all)), reject);
    next();
  });

async function walk(entry: FileSystemEntry, folder: string): Promise<Picked[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no));
    return [{ file, folder }];
  }
  const inside = folder ? `${folder}/${entry.name}` : entry.name;
  const children = await readAll((entry as FileSystemDirectoryEntry).createReader());
  const nested = await Promise.all(children.map((c) => walk(c, inside)));
  return nested.flat();
}

export async function fromDrop(data: DataTransfer): Promise<Picked[]> {
  // Entries must be taken before the first wait: the browser empties the drop afterwards.
  const items = [...data.items].filter(item => item.kind === 'file');
  if (!items.length) return fromInput(data.files);
  const groups = items.map(async item => {
    const entry = item.webkitGetAsEntry?.();
    if (entry) return walk(entry, '');
    const file = item.getAsFile();
    if (!file) throw Error('Unreadable drop');
    return [{ file, folder: '' }];
  });
  return (await Promise.all(groups)).flat();
}

export const fromInput = (files: FileList | File[]): Picked[] =>
  [...files].map((file) => ({ file, folder: (file.webkitRelativePath ?? '').split('/').slice(0, -1).join('/') }));
