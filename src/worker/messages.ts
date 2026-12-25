import type { ModelFiles } from '../core/analyser';
import type { RenderOptions } from '../core/render';
import type { SheetText } from '../core/sheet';
import type { CardSettings } from '../core/types';

export type Files = ModelFiles & { heif: Uint8Array };

export type Job =
  | { kind: 'start'; files: Files }
  | { kind: 'process'; file: File; settings: CardSettings }
  | { kind: 'render'; file: File; options: RenderOptions }
  | { kind: 'preview'; file: File }
  | { kind: 'convert'; jpeg: Blob; settings: CardSettings }
  | { kind: 'sheet'; photos: { jpeg: Blob; name: string }[]; text: SheetText; settings: CardSettings };

export type ToWorker = Job & { id: number };
export type FromWorker = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };
