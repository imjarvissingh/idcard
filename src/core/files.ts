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

/**
 * Names for the ZIP: the original name and folder, always ending in .jpg.
 * Two photos that would land on the same name get " (2)", " (3)" and so on.
 */
export function outputNames(items: { name: string; folder: string }[]): string[] {
  const used = new Set<string>();
  return items.map(({ name, folder }) => {
    const dir = folder.split('/').filter(Boolean).map(cleanPart);
    const base = cleanPart(name.replace(/\.[^.]+$/, ''));
    for (let n = 1; ; n++) {
      const path = [...dir, `${base}${n > 1 ? ` (${n})` : ''}.jpg`].join('/');
      const key = path.toLowerCase();
      if (!used.has(key)) {
        used.add(key);
        return path;
      }
    }
  });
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
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.() ?? null);
  const files = [...data.files];
  if (entries.some(Boolean)) {
    return (await Promise.all(entries.filter((e): e is FileSystemEntry => !!e).map((e) => walk(e, '')))).flat();
  }
  return files.map((file) => ({ file, folder: '' }));
}

export const fromInput = (files: FileList | File[]): Picked[] =>
  [...files].map((file) => ({ file, folder: (file.webkitRelativePath ?? '').split('/').slice(0, -1).join('/') }));
