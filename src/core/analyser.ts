import * as ort from 'onnxruntime-web/wasm';
import { decodeDetections, mergeDetections, toDetectorInput, type Detection, type RawOutput } from './detector';
import { frameFace, toPhoto } from './framing';
import { findHairTop, HAIR_VIEW } from './hair';
import {
  BLINK_LEFT, BLINK_RIGHT, EXPRESSION_POINTS, MESH_SIZE,
  eyeOpening, irisLight, measureFace, meshFromOutput, patchFromDetection, patchFromMesh, turnAmount,
  type Mesh, type Patch,
} from './landmarks';
import { readBackdrop, sharpness } from './pixels';
import { SCHOOL_PRESET } from './settings';
import type { Analysis, Backdrop, CanvasFactory, Face, Photo, Point } from './types';

export interface ModelFiles {
  runtime: Uint8Array;
  detector: Uint8Array;
  landmarks: Uint8Array;
  expression: Uint8Array;
}

/** Long side of the picture given to the detector. Small finds close-ups, large finds distant faces. */
const FIRST_PASS = [320, 640];
const DISTANT_PASS = 1280;
const MIN_SCORE = 0.6;
const MIN_PRESENCE = 0.5;
/** Another face counts only when it is at least this big beside the main one. */
const RIVAL_SIZE = 0.45;
/** Smaller than this share of the photo is a sticker, a badge or a face on a poster, not a student posing. */
const MIN_HEAD = 0.05;

interface FaceRead {
  mesh: Mesh;
  /** The upright patch of the photo around the face, and the face points in that patch. */
  pixels: Uint8ClampedArray;
  points: Point[];
}

export class Analyser {
  private constructor(
    private detector: ort.InferenceSession,
    private landmarks: ort.InferenceSession,
    private expression: ort.InferenceSession,
    private canvas: CanvasFactory,
  ) {}

  static async create(files: ModelFiles, canvas: CanvasFactory): Promise<Analyser> {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = files.runtime;
    ort.env.logLevel = 'error';
    const open = (model: Uint8Array) => ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    // One after another: the runtime can only start once.
    const detector = await open(files.detector);
    const landmarks = await open(files.landmarks);
    const expression = await open(files.expression);
    return new Analyser(detector, landmarks, expression, canvas);
  }

  async analyse(photo: Photo): Promise<Analysis> {
    const { width, height } = photo;
    // Each look is only taken when the ones before it found no usable face.
    const looks = [
      async () => mergeDetections((await Promise.all(FIRST_PASS.map((s) => this.detect(photo, s)))).flat()),
      async () => (Math.max(width, height) > FIRST_PASS[1]! ? this.detect(photo, DISTANT_PASS) : []),
      // Some apps strip the "this way up" tag, which leaves the student lying sideways.
      ...[1, 3, 2].map((turns) => () => this.detect(photo, FIRST_PASS[1]!, turns)),
    ];
    for (const look of looks) {
      const seen = await this.pickFace(photo, await look());
      if (!seen) continue;
      const { mesh, pixels, points, faceCount } = seen;
      const face = this.withHair(photo, measureFace(mesh));
      return {
        width,
        height,
        face,
        faceCount,
        quality: {
          sharpness: sharpness(pixels, MESH_SIZE),
          eyeOpening: eyeOpening(mesh),
          blink: await this.blink(mesh),
          irisLight: irisLight(pixels, MESH_SIZE, points),
          turned: turnAmount(mesh),
        },
        backdrop: this.backdrop(photo, face),
      };
    }
    return { width, height, face: null, faceCount: 0, quality: null, backdrop: null };
  }

  /** The biggest, clearest face, and how many others could be mistaken for it. */
  private async pickFace(photo: Photo, found: Detection[]) {
    const size = (d: Detection) => Math.sqrt(d.width * d.height);
    const sorted = [...found].sort((a, b) => size(b) * b.score - size(a) * a.score);
    for (const main of sorted) {
      const read = await this.readMesh(photo, main);
      if (!read || measureFace(read.mesh).headHeight < MIN_HEAD * Math.max(photo.width, photo.height)) continue;
      const rivals = sorted.filter((d) => d !== main && size(d) >= RIVAL_SIZE * size(main));
      return { ...read, faceCount: 1 + rivals.length };
    }
    return null;
  }

  private context(width: number, height: number) {
    const ctx = this.canvas(width, height).getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return ctx;
  }

  /** Looks for faces, optionally with the photo turned by a number of quarter turns. */
  private async detect(photo: Photo, longSide: number, turns = 0): Promise<Detection[]> {
    const scale = longSide / Math.max(photo.width, photo.height);
    const pad = (v: number) => Math.max(32, Math.ceil((v * scale) / 32) * 32);
    const flat = turns % 2 === 0;
    const [pw, ph] = flat ? [photo.width, photo.height] : [photo.height, photo.width];
    const w = pad(pw);
    const h = pad(ph);
    const ctx = this.context(w, h);
    const angle = (turns * Math.PI) / 2;
    const cos = Math.round(Math.cos(angle));
    const sin = Math.round(Math.sin(angle));
    ctx.scale(scale, scale);
    ctx.translate(pw / 2, ph / 2);
    ctx.rotate(angle);
    ctx.drawImage(photo.source, -photo.width / 2, -photo.height / 2, photo.width, photo.height);
    const back = (x: number, y: number) => {
      const dx = x / scale - pw / 2;
      const dy = y / scale - ph / 2;
      return { x: dx * cos + dy * sin + photo.width / 2, y: -dx * sin + dy * cos + photo.height / 2 };
    };
    const input = toDetectorInput(ctx.getImageData(0, 0, w, h).data as Uint8ClampedArray, w * h);
    const out = await this.detector.run({ input: new ort.Tensor('float32', input, [1, 3, h, w]) });
    const raw: RawOutput = {};
    for (const name of this.detector.outputNames) raw[name] = out[name]!.data as Float32Array;
    return mergeDetections(decodeDetections(raw, w, h, MIN_SCORE)).map((d) => {
      const centre = back(d.x + d.width / 2, d.y + d.height / 2);
      const width = (flat ? d.width : d.height) / scale;
      const height = (flat ? d.height : d.width) / scale;
      return { x: centre.x - width / 2, y: centre.y - height / 2, width, height, score: d.score, points: d.points.map((p) => back(p.x, p.y)) };
    });
  }

  private async readMesh(photo: Photo, d: Detection): Promise<FaceRead | null> {
    let patch: Patch = patchFromDetection(d);
    let result: FaceRead | null = null;
    // The second look is centred, upright and at one fixed scale, which is what makes sizes repeatable.
    for (let look = 0; look < 2; look++) {
      const pixels = this.cut(photo, patch);
      const input = new Float32Array(MESH_SIZE * MESH_SIZE * 3);
      for (let i = 0, p = 0; p < pixels.length; p += 4) {
        input[i++] = pixels[p]! / 255;
        input[i++] = pixels[p + 1]! / 255;
        input[i++] = pixels[p + 2]! / 255;
      }
      const name = this.landmarks.inputNames[0]!;
      const out = await this.landmarks.run({
        [name]: new ort.Tensor('float32', input, [1, MESH_SIZE, MESH_SIZE, 3]),
      });
      const [raw, presence] = this.landmarks.outputNames.map((n) => out[n]!.data as Float32Array);
      if (presence![0]! < MIN_PRESENCE) return null;
      const mesh = meshFromOutput(raw!, patch);
      const points = mesh.map((_, i) => ({ x: raw![i * 3]!, y: raw![i * 3 + 1]! }));
      result = { mesh, pixels, points };
      patch = patchFromMesh(mesh);
    }
    return result;
  }

  private cut(photo: Photo, patch: Patch): Uint8ClampedArray {
    const ctx = this.context(MESH_SIZE, MESH_SIZE);
    const k = MESH_SIZE / patch.size;
    ctx.translate(MESH_SIZE / 2, MESH_SIZE / 2);
    ctx.rotate(-patch.angle);
    ctx.scale(k, k);
    ctx.translate(-patch.cx, -patch.cy);
    ctx.drawImage(photo.source, 0, 0, photo.width, photo.height);
    return ctx.getImageData(0, 0, MESH_SIZE, MESH_SIZE).data as Uint8ClampedArray;
  }

  /** Adds where the hair really ends, so tall hair gets its room on the card. */
  private withHair(photo: Photo, face: Face): Face {
    const k = HAIR_VIEW.pixelsPerHead / face.headHeight;
    const width = Math.round(HAIR_VIEW.width * HAIR_VIEW.pixelsPerHead);
    const height = Math.round(HAIR_VIEW.height * HAIR_VIEW.pixelsPerHead);
    const ctx = this.context(width, height);
    ctx.translate(width / 2, height);
    ctx.rotate(-face.tilt);
    ctx.scale(k, k);
    ctx.translate(-face.eyes.x, -face.eyes.y);
    ctx.drawImage(photo.source, 0, 0, photo.width, photo.height);
    const view = ctx.getImageData(0, 0, width, height).data as Uint8ClampedArray;
    const top = findHairTop(view, width, height, HAIR_VIEW.pixelsPerHead);
    return top ? { ...face, hairAbove: top.above / k, hairCut: top.cut } : face;
  }

  private async blink(mesh: Mesh): Promise<number> {
    const input = new Float32Array(EXPRESSION_POINTS.length * 2);
    EXPRESSION_POINTS.forEach((p, i) => {
      input[i * 2] = mesh[p]!.x;
      input[i * 2 + 1] = mesh[p]!.y;
    });
    const name = this.expression.inputNames[0]!;
    const out = await this.expression.run({ [name]: new ort.Tensor('float32', input, [1, EXPRESSION_POINTS.length, 2]) });
    const scores = out[this.expression.outputNames[0]!]!.data as Float32Array;
    return Math.max(scores[BLINK_LEFT]!, scores[BLINK_RIGHT]!);
  }

  /** Looks at the wall on both sides of the head, inside the area the school frame would show. */
  private backdrop(photo: Photo, face: Face): Backdrop | null {
    const crop = frameFace(face, SCHOOL_PRESET);
    const side = 24;
    const sides = [0.09, 0.91].map((x) => {
      const patches: Uint8ClampedArray[] = [];
      for (const y of [0.1, 0.26]) {
        const p = toPhoto({ x, y }, crop, SCHOOL_PRESET);
        const half = crop.width * 0.06;
        if (p.x < half || p.y < half || p.x > photo.width - half || p.y > photo.height - half) continue;
        const ctx = this.context(side, side);
        ctx.drawImage(photo.source, p.x - half, p.y - half, half * 2, half * 2, 0, 0, side, side);
        patches.push(ctx.getImageData(0, 0, side, side).data as Uint8ClampedArray);
      }
      return patches;
    });
    return readBackdrop(sides);
  }
}
