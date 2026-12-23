import { expect, test, vi } from 'vitest';
import { WorkerPool } from '../src/worker/pool';
import type { Files, Job } from '../src/worker/messages';
import { SCHOOL_PRESET } from '../src/core/settings';

test.each(['crash', 'timeout'])('retry a worker %s once and continue the queue', async failure => {
  vi.useFakeTimers();
  try {
    const attempts: File[] = [];
    let workers = 0;
    const pool = await WorkerPool.start({} as Files, () => {
      workers++;
      const worker = {
        terminate() {},
        postMessage(job: Job) {
          if (job.kind === 'process') {
            attempts.push(job.file);
            if (job.file.name === 'bad.jpg') {
              if (failure === 'crash') setTimeout(() => worker.onerror!({ message: 'crashed' } as ErrorEvent), 1);
              return;
            }
          }
          void Promise.resolve().then(() => worker.onmessage!({ data: { ok: true, value: 'done' } } as MessageEvent));
        },
      } as Worker;
      return worker;
    }, 1);
    const bad = new File([], 'bad.jpg'), good = new File([], 'good.jpg');
    const failed = expect(pool.process(bad, SCHOOL_PRESET)).rejects.toThrow(/crashed|too long/);
    const next = pool.process(good, SCHOOL_PRESET);
    await vi.runAllTimersAsync();
    await failed;
    expect(await next).toBe('done');
    expect(attempts).toEqual([bad, bad, good]);
    expect(workers).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});
