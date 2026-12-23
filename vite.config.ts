import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import preact from '@preact/preset-vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * The browser itself blocks the page from sending anything anywhere.
 * Workers made from a blob follow the same policy as the page.
 */
function contentPolicy(standalone: boolean): Plugin {
  const self = standalone ? '' : "'self' ";
  const policy = [
    "default-src 'none'",
    `script-src ${self}blob: 'wasm-unsafe-eval'${standalone ? " 'unsafe-inline'" : ''}`,
    `worker-src ${self}blob:`,
    `style-src ${self}'unsafe-inline'`,
    'img-src blob: data:',
    `connect-src ${standalone ? "'none'" : "'self'"}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
        { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
      ],
    },
  };
}

/**
 * The app hands the runtime its .wasm itself. Without this the build would also bake
 * a second 15 MB copy into the worker.
 */
function dropSecondRuntime(): Plugin {
  const address = 'new URL("ort-wasm-simd-threaded.wasm",import.meta.url).href';
  return {
    name: 'drop-second-runtime',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('ort.wasm.bundle.min.mjs')) return null;
      if (!code.includes(address)) throw new Error('onnxruntime-web has changed. Check dropSecondRuntime in vite.config.ts');
      return { code: code.replaceAll(address, '"ort-wasm-simd-threaded.wasm"'), map: null };
    },
  };
}

/** Puts the face tools inside the page, so one file works by double-click with no internet. */
function packFiles(): Plugin {
  const files = {
    runtime: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
    heif: 'node_modules/libheif-js/libheif-wasm/libheif.wasm',
    detector: 'public/models/face-detector.onnx',
    landmarks: 'public/models/face-landmarks.onnx',
    expression: 'public/models/face-expression.onnx',
  };
  return {
    name: 'pack-files',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('No page to pack the files into');
        const tags = Object.entries(files)
          .map(([id, path]) => `<script type="text/plain" id="file-${id}">${gzipSync(readFileSync(here(path)), { level: 9 }).toString('base64')}</script>`)
          .join('\n');
        // A function, because "$&" inside packed text would otherwise be expanded.
        page.source = String(page.source).replace('<div id="app"></div>', () => `<div id="app"></div>\n${tags}`);
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    // Relative addresses, so the site also works from a sub-folder.
    base: './',
    plugins: [preact(), contentPolicy(standalone), ...(standalone ? [viteSingleFile(), packFiles()] : [])],
    resolve: { alias: { '#files': here(standalone ? 'src/assets/standalone.ts' : 'src/assets/hosted.ts') } },
    publicDir: standalone ? false : 'public',
    build: {
      outDir: standalone ? 'dist-standalone' : 'dist', target: 'es2022', chunkSizeWarningLimit: 4000,
    },
    worker: { format: 'iife' as const, plugins: () => [dropSecondRuntime()] },
    test: { include: process.env.EVAL_IN ? ['tests/*.eval.ts'] : ['tests/*.test.{ts,tsx}'] },
  };
});
