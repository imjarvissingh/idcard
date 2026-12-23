import type { Files } from '../worker/messages';

/** Unpacks one file that the build tucked into the page as compressed text. */
export async function unpack(text: string): Promise<Uint8Array> {
  const packed = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function loadFiles(): Promise<Files> {
  const files = {} as Files;
  for (const name of ['runtime', 'heif', 'detector', 'landmarks', 'expression'] as const) {
    const holder = document.getElementById(`file-${name}`)!;
    files[name] = await unpack(holder.textContent!);
    holder.remove();
  }
  return files;
}
