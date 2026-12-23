import { Image, createCanvas, loadImage } from '@napi-rs/canvas';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import { unpack } from '../src/assets/standalone';
import { SCHOOL_PRESET } from '../src/core/settings';
import type { Processed } from '../src/core/processor';
import type { Files, FromWorker, Job } from '../src/worker/messages';

// Runs the finished single-file build's own worker code, with Node stand-ins for the browser's canvas.
const page = new URL('../dist-standalone/index.html', import.meta.url);

describe.skipIf(!existsSync(page))('single-file build', () => {
  const html = existsSync(page) ? readFileSync(page, 'utf8') : '';

  test('blocks every outgoing connection', () => {
    expect(html).toMatch(/Content-Security-Policy"[^>]*connect-src &#39;none&#39;/);
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)="(https?:)?\/\//);
  });

  test('its worker starts and crops a photo', async () => {
    const packed = (name: string) => unpack(new RegExp(`id="file-${name}">([^<]+)<`).exec(html)![1]!);
    const files = Object.fromEntries(
      await Promise.all(['runtime', 'heif', 'detector', 'landmarks', 'expression'].map(async (n) => [n, await packed(n)])),
    ) as unknown as Files;

    const code = findWorkerCode(html);
    const replies: ((m: FromWorker) => void)[] = [];
    class FakeCanvas {
      constructor(w: number, h: number) {
        const c = createCanvas(w, h);
        return Object.assign(c, { convertToBlob: async () => new Blob([new Uint8Array(await c.encode('jpeg', 92))]) }) as never;
      }
    }
    const scope: Record<string, unknown> = {
      WebAssembly, TextDecoder, TextEncoder, URL, Blob, performance, console, setTimeout, clearTimeout, queueMicrotask,
      Uint8Array, Float32Array, Uint8ClampedArray, ArrayBuffer, DataView, Int32Array, Uint32Array, Int8Array, Int16Array, Uint16Array, Float64Array, BigInt64Array, BigUint64Array,
      navigator: { hardwareConcurrency: 4, userAgent: 'test' },
      location: { href: 'blob:null/worker' },
      importScripts() {},
      OffscreenCanvas: FakeCanvas,
      createImageBitmap: async (f: Blob) => {
        // Like Chrome, refuse iPhone photos, so the app's own HEIC reader has to step in.
        if (f instanceof File && f.name.endsWith('.heic')) throw new Error('The source image could not be decoded');
        const img = (await loadImage(Buffer.from(await f.arrayBuffer()))) as Image & { close?(): void };
        img.close = () => {};
        return img;
      },
      fetch: () => { throw new Error('The worker tried to use the network'); },
      postMessage: (m: FromWorker) => replies.shift()!(m),
    };
    scope.self = scope;
    // The page's policy forbids building code from text, so the worker must manage without it here too.
    vm.runInContext(code, vm.createContext(scope, { codeGeneration: { strings: false, wasm: true } }));
    const ask = (job: Job) =>
      new Promise<unknown>((resolve, reject) => {
        replies.push((m) => (m.ok ? resolve(m.value) : reject(new Error(m.error))));
        (scope.onmessage as (e: { data: unknown }) => void)({ data: { ...job, id: 0 } });
      });

    await ask({ kind: 'start', files });
    for (const name of ['portrait-1.jpg', 'iphone.heic']) {
      const file = new File([readFileSync(new URL(`fixtures/${name}`, import.meta.url))], name);
      const { analysis, jpeg } = (await ask({ kind: 'process', file, settings: SCHOOL_PRESET })) as Processed;
      expect(analysis.face, name).not.toBeNull();
      const card = await loadImage(Buffer.from(jpeg!));
      expect([card.width, card.height]).toEqual([413, 531]);
    }
  }, 30_000);
});

function findWorkerCode(html: string): string {
  // The worker sits in the page's script as one quoted string.
  const start = html.search(/=\s*[`'"][^`'"]{0,40}\(function\(\)|=\s*`\(function/);
  if (start >= 0) {
    const at = html.indexOf('(function', start);
    const quote = html[at - 1]!;
    let end = at;
    while (html[end] !== quote) end += html[end] === '\\' ? 2 : 1;
    return vm.runInNewContext(quote + html.slice(at, end) + quote) as string;
  }
  throw new Error('No worker found in the page');
}
