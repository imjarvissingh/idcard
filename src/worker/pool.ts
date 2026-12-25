import type { Preview, Processed, Processor } from '../core/processor';
import type { RenderOptions } from '../core/render';
import type { SheetText } from '../core/sheet';
import type { CardSettings } from '../core/types';
import type { Files, FromWorker, Job } from './messages';

interface Task {
  job: Job;
  retried?: boolean;
  resolve(value: unknown): void;
  reject(error: Error): void;
}

interface Lane {
  worker: Worker;
  task: Task | null;
  timer?: ReturnType<typeof setTimeout>;
}

/** One bad photo must never hold up the rest. */
const TIME_LIMIT = 90_000;

/** Two or three photos at a time keeps a school PC with 4 to 8 GB of memory comfortable. */
export function laneCount(cores = navigator.hardwareConcurrency ?? 2, memoryGb = (navigator as { deviceMemory?: number }).deviceMemory ?? 4) {
  if (memoryGb <= 2 || cores <= 2) return 1;
  return memoryGb <= 4 ? 2 : Math.min(3, cores - 1);
}

export class WorkerPool implements Processor {
  private lanesList: Lane[] = [];
  private queue: Task[] = [];
  private broken: Error | null = null;

  private constructor(private files: Files, private makeWorker: () => Worker, readonly lanes: number) {}

  static async start(files: Files, makeWorker: () => Worker, lanes = laneCount()): Promise<WorkerPool> {
    const pool = new WorkerPool(files, makeWorker, lanes);
    // The first worker must work. The others only add speed.
    await pool.addLane();
    void Promise.allSettled(Array.from({ length: lanes - 1 }, () => pool.addLane()));
    return pool;
  }

  process(file: File, settings: CardSettings) {
    return this.add<Processed>({ kind: 'process', file, settings });
  }
  render(file: File, options: RenderOptions) {
    return this.add<Uint8Array>({ kind: 'render', file, options });
  }
  preview(file: File) {
    return this.add<Preview>({ kind: 'preview', file }, true);
  }

  sheet(photos: { jpeg: Blob; name: string }[], text: SheetText, settings: CardSettings) {
    return this.add<Uint8Array>({ kind: 'sheet', photos, text, settings });
  }

  convert(jpeg: Blob, settings: CardSettings) {
    return this.add<Uint8Array>({ kind: 'convert', jpeg, settings });
  }

  private add<T>(job: Job, first = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.broken) return reject(this.broken);
      const task: Task = { job, resolve: resolve as (v: unknown) => void, reject };
      if (first) this.queue.unshift(task);
      else this.queue.push(task);
      this.next();
    });
  }

  private addLane(): Promise<void> {
    return new Promise((resolve, reject) => {
      const lane: Lane = { worker: this.makeWorker(), task: null };
      lane.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        const task = lane.task;
        lane.task = null;
        clearTimeout(lane.timer);
        if (data.ok) task?.resolve(data.value);
        else task?.reject(new Error(data.error));
        this.next();
      };
      lane.worker.onerror = (e) => this.replace(lane, e.message || 'The photo tools stopped');
      // Each worker gets its own copy of the model files.
      this.give(lane, {
        job: { kind: 'start', files: this.files },
        resolve: () => {
          this.lanesList.push(lane);
          resolve();
        },
        reject,
      });
    });
  }

  private give(lane: Lane, task: Task) {
    lane.task = task;
    lane.timer = setTimeout(() => this.replace(lane, 'This photo took too long'), TIME_LIMIT);
    lane.worker.postMessage({ ...task.job, id: 0 });
  }

  private replace(lane: Lane, reason: string) {
    clearTimeout(lane.timer);
    lane.worker.terminate();
    const wasRunning = this.lanesList.includes(lane);
    this.lanesList = this.lanesList.filter((l) => l !== lane);
    const task = lane.task;
    if (task && !task.retried && ['process', 'render', 'convert'].includes(task.job.kind)) {
      // Files and options are cloned, so a fresh worker can replay the same job.
      task.retried = true;
      this.queue.unshift(task);
    } else {
      task?.reject(new Error(reason));
    }
    lane.task = null;
    if (!wasRunning) return;
    this.addLane().then(
      () => this.next(),
      (error: Error) => {
        if (this.lanesList.length) return;
        this.broken = error;
        for (const t of this.queue.splice(0)) t.reject(error);
      },
    );
  }

  private next() {
    for (const lane of this.lanesList) {
      if (lane.task) continue;
      const task = this.queue.shift();
      if (!task) return;
      this.give(lane, task);
    }
  }
}
