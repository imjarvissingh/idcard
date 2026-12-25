// @vitest-environment happy-dom
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { afterAll, expect, test } from 'vitest';

// Opens the finished single-file app, uses it the way staff do and unpacks the ZIP it saves.
// The page and its workers run their own built code. Only the browser's canvas and workers are stand-ins.
const page = join(process.cwd(), 'dist-standalone/index.html');
const dir = mkdtempSync(join(tmpdir(), 'idcard-zip-'));
afterAll(() => rmSync(dir, { recursive: true }));

test.skipIf(!existsSync(page))('the finished app saves a ZIP with the right names, sizes and lists', async () => {
  const html = readFileSync(page, 'utf8');
  const code = /<script type="module"[^>]*>([\s\S]*?)<\/script>/.exec(html)![1]!;
  document.body.innerHTML = '<div id="app"></div>' + [...html.matchAll(/<script type="text\/plain" id="[^"]+">[^<]+<\/script>/g)].map((m) => m[0]).join('');

  const blobs = new Map<string, Blob>();
  URL.createObjectURL = (b: Blob | MediaSource) => {
    const url = `blob:null/${blobs.size}`;
    blobs.set(url, b as Blob);
    return url;
  };
  URL.revokeObjectURL = () => {};
  class FakeCanvas {
    constructor(w: number, h: number) {
      const c = createCanvas(w, h);
      return Object.assign(c, {
        convertToBlob: async () => new Blob([new Uint8Array(await c.encode('jpeg', 92))]),
        transferToImageBitmap: () => Object.assign(c, { close() {} }),
      }) as never;
    }
  }
  // Canvases on the page, so what the Adjust screen shows can be measured.
  const drawn = new WeakMap<object, Canvas>();
  const behind = (el: HTMLCanvasElement): Canvas => {
    const c = drawn.get(el);
    if (c && c.width === el.width && c.height === el.height) return c;
    const made = createCanvas(el.width, el.height);
    drawn.set(el, made);
    return made;
  };
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return new Proxy({}, {
      get: (_, key) => {
        const ctx = behind(this).getContext('2d') as unknown as Record<PropertyKey, unknown>;
        const value = ctx[key];
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => value.apply(ctx, args.map((a) => (a instanceof HTMLCanvasElement ? behind(a) : a)));
      },
      set: (_, key, value) => Reflect.set(behind(this).getContext('2d'), key, value),
    });
  } as never;
  class FakeWorker extends EventTarget {
    onmessage?: (e: { data: unknown }) => void;
    private scope: Promise<Record<string, unknown>>;
    constructor(url: string) {
      super();
      this.scope = blobs.get(url)!.text().then((source) => {
        const scope: Record<string, unknown> = {
          WebAssembly, TextDecoder, TextEncoder, URL, Blob, File, performance, console, setTimeout, clearTimeout, queueMicrotask,
          Uint8Array, Float32Array, Uint8ClampedArray, ArrayBuffer, DataView, Int32Array, Uint32Array, Int8Array, Int16Array, Uint16Array, Float64Array, BigInt64Array, BigUint64Array,
          navigator: { hardwareConcurrency: 4, userAgent: 'test' }, location: { href: url }, importScripts() {},
          OffscreenCanvas: FakeCanvas,
          createImageBitmap: async (f: Blob) => Object.assign(await loadImage(Buffer.from(await f.arrayBuffer())), { close() {} }),
          fetch: () => { throw new Error('The worker tried to use the network'); },
          postMessage: (data: unknown) => this.onmessage?.({ data }),
        };
        scope.self = scope;
        vm.runInContext(source, vm.createContext(scope, { codeGeneration: { strings: false, wasm: true } }));
        return scope;
      });
    }
    postMessage(data: unknown) {
      void this.scope.then((s) => (s.onmessage as (e: { data: unknown }) => void)({ data }));
    }
    terminate() {}
  }
  let saved: { name: string; blob: Blob } | undefined;
  HTMLAnchorElement.prototype.click = function () { saved = { name: this.download, blob: blobs.get(this.href)! }; };
  Object.assign(globalThis, { Worker: FakeWorker, OffscreenCanvas: FakeCanvas });
  Object.assign(window, { Worker: FakeWorker });
  new Function(code)();

  const input = (await screen.findByLabelText('Choose photos', {}, { timeout: 20_000 })) as HTMLInputElement;
  const photo = (from: string, name: string) => {
    const f = new File([readFileSync(join(process.cwd(), 'tests/fixtures', from))], name, { type: 'image/jpeg' });
    Object.defineProperty(f, 'webkitRelativePath', { value: `7-A/${name}` });
    return f;
  };
  fireEvent.change(input, { target: { files: [photo('portrait-1.jpg', 'IMG_2.jpg'), photo('portrait-2.jpg', 'IMG_10.jpg')] } });
  const button = (name: RegExp | string, inside: HTMLElement = document.body) => within(inside).getByRole('button', { name }) as HTMLButtonElement;
  await waitFor(() => expect(button(/^Download 2/).disabled).toBe(false), { timeout: 30_000 });
  fireEvent.click(button('Class list'));
  const list = await screen.findByRole('dialog');
  fireEvent.input(within(list).getByLabelText('Paste from Excel'), { target: { value: 'Roll\tAdm No\tName\n01\t0071\tमीरा राव\n02\t0072\t=Dev' } });
  await waitFor(() => expect(button('Preview list', list).disabled).toBe(false));
  fireEvent.click(button('Preview list', list));
  await within(list).findByText('मीरा राव');
  fireEvent.change(within(list).getByLabelText('File names'), { target: { value: 'roll' } });
  await waitFor(() => expect(button('Apply matches', list).disabled).toBe(false));
  fireEvent.click(button('Apply matches', list));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(button(/^Download 2/));
  // One of the two portraits ends inside the frame, so the app asks first.
  fireEvent.click(await screen.findByRole('button', { name: /^Download all/ }));
  await waitFor(() => expect(saved).toBeTruthy(), { timeout: 20_000 });

  expect(saved!.name).toMatch(/\.zip$/);
  writeFileSync(join(dir, 'app.zip'), new Uint8Array(await saved!.blob.arrayBuffer()));
  // Another program has to be able to read it, not only the library that wrote it.
  execFileSync('unzip', ['-q', join(dir, 'app.zip'), '-d', dir]);
  for (const name of ['7-A/01 मीरा राव.jpg', '7-A/02 =Dev.jpg']) {
    const bytes = readFileSync(join(dir, name));
    const card = await loadImage(bytes);
    expect([card.width, card.height]).toEqual([413, 531]);
    const at = bytes.indexOf('JFIF\0');
    expect([bytes[at + 7], bytes.readUInt16BE(at + 8), bytes.readUInt16BE(at + 10)]).toEqual([1, 300, 300]);
  }
  const sheet = await loadImage(readFileSync(join(dir, 'A4 sheets/7-A_A4_sheet_1.jpg')));
  expect([sheet.width, sheet.height]).toEqual([2480, 3508]);
  expect(readFileSync(join(dir, 'Student files.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n').slice(1)).toEqual([
    "7-A/01 मीरा राव.jpg,7-A,01,0071,मीरा राव,IMG_2.jpg,IMG_2.jpg",
    "7-A/02 =Dev.jpg,7-A,02,0072,'=Dev,IMG_10.jpg,IMG_10.jpg",
  ]);

  // The same batch again, lighter and as BMP.
  const first = await loadImage(readFileSync(join(dir, '7-A/01 मीरा राव.jpg')));
  const slider = screen.getByLabelText(/^Brightness/);
  const shown = () => screen.getAllByAltText(/^Cropped photo/).map((i) => (i as HTMLImageElement).src);
  const old = shown();
  // What a browser sends while a slider is dragged.
  fireEvent.input(slider, { target: { value: '30' } });
  await waitFor(() => {
    expect(shown().some((src) => old.includes(src))).toBe(false);
    expect(button(/^Download 2/).disabled).toBe(false);
  }, { timeout: 30_000 });
  saved = undefined;
  fireEvent.click(button(/^Download 2/));
  fireEvent.click(await screen.findByLabelText('BMP'));
  fireEvent.click(await screen.findByRole('button', { name: /^Download all/ }));
  await waitFor(() => expect(saved).toBeTruthy(), { timeout: 20_000 });
  const again = join(dir, 'again');
  writeFileSync(join(dir, 'bmp.zip'), new Uint8Array(await saved!.blob.arrayBuffer()));
  execFileSync('unzip', ['-q', join(dir, 'bmp.zip'), '-d', again]);
  const light = (image: Awaited<ReturnType<typeof loadImage>>) => {
    const ctx = createCanvas(image.width, image.height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height).data.reduce((t, v) => t + v, 0) / (image.width * image.height);
  };
  for (const name of ['7-A/01 मीरा राव.bmp', '7-A/02 =Dev.bmp']) {
    const bytes = readFileSync(join(again, name));
    expect([bytes.toString('latin1', 0, 2), bytes.length, bytes.readUInt16LE(28)]).toEqual(['BM', 658494, 24]);
    const card = await loadImage(bytes);
    expect([card.width, card.height]).toEqual([413, 531]);
    if (name.includes('01')) expect(light(card)).toBeGreaterThan(light(first) + 20);
  }
  const lighter = await loadImage(readFileSync(join(again, 'A4 sheets/7-A_A4_sheet_1.jpg')));
  expect(light(lighter)).toBeGreaterThan(light(sheet));

  // Then one photo darker again, in the Adjust screen.
  const now = await loadImage(readFileSync(join(again, '7-A/02 =Dev.bmp')));
  const card = screen.getByRole('listitem', { name: 'IMG_10.jpg' });
  const image = () => (within(card).getByAltText(/^Cropped photo/) as HTMLImageElement).src;
  const was = image();
  fireEvent.click(button('Adjust', card));
  const dialog = await screen.findByLabelText('Adjust IMG_10.jpg');
  await waitFor(() => expect(button('Save', dialog).disabled).toBe(false), { timeout: 20_000 });
  // The middle half of the frame, on the Adjust screen and on a card. Nearer the edge this photo has run out.
  const middle = (c: Canvas, [x, y, w, h]: number[]) => {
    const [mw, mh] = [Math.round(w! / 2), Math.round(h! / 2)];
    const d = c.getContext('2d').getImageData(Math.round(x! + w! / 4), Math.round(y! + h! / 4), mw, mh).data;
    return d.reduce((t, v) => t + v, 0) / (mw * mh);
  };
  const framed = () => middle(behind(dialog.querySelector('canvas')!), ['x', 'y', 'width', 'height'].map((k) => Number(dialog.querySelector('.edge')!.getAttribute(k))));
  const carded = (image: Awaited<ReturnType<typeof loadImage>>) => {
    const c = createCanvas(413, 531);
    c.getContext('2d').drawImage(image, 0, 0);
    return middle(c, [0, 0, 413, 531]);
  };
  await waitFor(() => expect(Math.abs(framed() - carded(now))).toBeLessThan(6));
  fireEvent.input(within(dialog).getByLabelText(/^Brightness, this photo/), { target: { value: '-40' } });
  await waitFor(() => expect(framed()).toBeLessThan(carded(now) - 20));
  const shownDark = framed();
  fireEvent.click(button('Save', dialog));
  await waitFor(() => {
    expect(image()).not.toBe(was);
    expect(button(/^Download 2/).disabled).toBe(false);
  }, { timeout: 20_000 });
  saved = undefined;
  fireEvent.click(button(/^Download 2/));
  fireEvent.click(await screen.findByRole('button', { name: /^Download all/ }));
  await waitFor(() => expect(saved).toBeTruthy(), { timeout: 20_000 });
  const one = join(dir, 'one');
  writeFileSync(join(dir, 'one.zip'), new Uint8Array(await saved!.blob.arrayBuffer()));
  execFileSync('unzip', ['-q', join(dir, 'one.zip'), '-d', one]);
  expect(readFileSync(join(one, '7-A/01 मीरा राव.bmp')).equals(readFileSync(join(again, '7-A/01 मीरा राव.bmp')))).toBe(true);
  const dark = carded(await loadImage(readFileSync(join(one, '7-A/02 =Dev.bmp'))));
  expect(dark).toBeLessThan(carded(now) - 20);
  // What the Adjust screen showed is what the card got.
  expect(Math.abs(dark - shownDark)).toBeLessThan(6);
  expect(light(await loadImage(readFileSync(join(one, 'A4 sheets/7-A_A4_sheet_1.jpg'))))).toBeLessThan(light(lighter));

  // And the same two at 60 × 70 pixels, as BMP and as JPG.
  for (const [type, ending] of [['BMP', 'bmp'], ['Same as raw photos', 'jpg']] as const) {
    saved = undefined;
    fireEvent.click(button(/^Download 2/));
    fireEvent.click(await screen.findByLabelText('60 × 70 pixels'));
    fireEvent.click(await screen.findByLabelText(type));
    await waitFor(() => expect(screen.getByText(`60 × 70 pixels, ${type === 'BMP' ? 'BMP' : 'JPG'}`)).toBeTruthy());
    await waitFor(() => expect(button(/^Download all/).disabled).toBe(false), { timeout: 30_000 });
    fireEvent.click(button(/^Download all/));
    await waitFor(() => expect(saved).toBeTruthy(), { timeout: 20_000 });
    expect(saved!.name).toMatch(/-60x70\.zip$/);
    const tiny = join(dir, 'tiny-' + ending);
    writeFileSync(tiny + '.zip', new Uint8Array(await saved!.blob.arrayBuffer()));
    execFileSync('unzip', ['-q', tiny + '.zip', '-d', tiny]);
    expect(existsSync(join(tiny, 'A4 sheets'))).toBe(false);
    for (const name of ['7-A/01 मीरा राव', '7-A/02 =Dev']) {
      const card = await loadImage(readFileSync(join(tiny, `${name}.${ending}`)));
      expect([card.width, card.height]).toEqual([60, 70]);
    }
    // The photo made darker in Adjust is still the darker one.
    expect(light(await loadImage(readFileSync(join(tiny, '7-A/02 =Dev.' + ending))))).toBeLessThan(light(now) - 20);
  }
}, 90_000);
