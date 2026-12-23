import heifUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { Files } from '../worker/messages';

const base = import.meta.env.BASE_URL;

async function get(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Couldn’t load ${url} (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Loads the face tools from the same address as the page. */
export async function loadFiles(): Promise<Files> {
  const [runtime, heif, detector, landmarks, expression] = await Promise.all([
    get(runtimeUrl),
    get(heifUrl),
    get(`${base}models/face-detector.onnx`),
    get(`${base}models/face-landmarks.onnx`),
    get(`${base}models/face-expression.onnx`),
  ]);
  return { runtime: runtime!, heif: heif!, detector: detector!, landmarks: landmarks!, expression: expression! };
}
