// Read only JPEG metadata, never decode a second full image for sorting.
// EXIF DateTimeOriginal is local camera time in sortable YYYY:MM:DD HH:MM:SS form.
export async function captureTime(file: File): Promise<string | undefined> {
  if (!/\.jpe?g$/i.test(file.name)) return;
  try {
    const data = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
    if (data.getUint16(0) !== 0xffd8) return;
    for (let at = 2; at + 4 <= data.byteLength; ) {
      const marker = data.getUint16(at);
      const length = data.getUint16(at + 2);
      const end = at + 2 + length;
      if (length < 2 || end > data.byteLength || marker === 0xffda) return;
      if (marker === 0xffe1 && data.getUint32(at + 4) === 0x45786966 && data.getUint16(at + 8) === 0) {
        const base = at + 10;
        const little = data.getUint16(base) === 0x4949;
        const u16 = (p: number) => data.getUint16(p, little);
        const u32 = (p: number) => data.getUint32(p, little);
        if ((!little && u16(base) !== 0x4d4d) || u16(base + 2) !== 42) return;
        function field(dir: number, tag: number, type: number, count: number) {
          const offset = base + dir;
          const size = u16(offset);
          if (offset + 2 + 12 * size > end) return;
          for (let n = 0; n < size; n++) {
            const p = offset + 2 + 12 * n;
            if (u16(p) === tag && u16(p + 2) === type && u32(p + 4) === count) return u32(p + 8);
          }
        }
        const exif = field(u32(base + 4), 0x8769, 4, 1);
        const time = exif && field(exif, 0x9003, 2, 20);
        if (!time || base + time + 20 > end) return;
        const value = String.fromCharCode(...new Uint8Array(data.buffer, base + time, 19));
        // A camera whose clock was never set writes zeros.
        if (/^(?!0000)\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return value;
      }
      at = end;
    }
  } catch { /* Unreadable or truncated metadata falls back to a visible manual choice. */ }
}
