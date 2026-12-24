/** Bytes in one 24-bit BMP. Rows are padded to a multiple of four bytes. */
export const bmpSize = (width: number, height: number) => 54 + (((width * 3 + 3) >> 2) << 2) * height;

/**
 * A plain 24-bit Windows BMP, the kind every card program opens. The print size is written in, as in the JPEGs.
 * Canvases can't save BMP themselves.
 */
export function encodeBmp(rgba: Uint8ClampedArray, width: number, height: number, dpi: number): Uint8Array {
  const out = new Uint8Array(bmpSize(width, height));
  const head = new DataView(out.buffer);
  const row = (out.length - 54) / height;
  const perMetre = Math.round(dpi / 0.0254);
  out.set([0x42, 0x4d]);
  head.setUint32(2, out.length, true);
  head.setUint32(10, 54, true);
  head.setUint32(14, 40, true);
  head.setInt32(18, width, true);
  head.setInt32(22, height, true);
  head.setUint16(26, 1, true);
  head.setUint16(28, 24, true);
  head.setUint32(34, out.length - 54, true);
  head.setInt32(38, perMetre, true);
  head.setInt32(42, perMetre, true);
  // Rows run from the bottom up, and each pixel is blue, green, red.
  for (let y = 0; y < height; y++) {
    let to = 54 + (height - 1 - y) * row;
    for (let from = y * width * 4, end = from + width * 4; from < end; from += 4) {
      out[to++] = rgba[from + 2]!;
      out[to++] = rgba[from + 1]!;
      out[to++] = rgba[from]!;
    }
  }
  return out;
}
