import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'vitest';
import { groupOf, Session } from '../src/core/session';
import { folderPhotos, LocalProcessor, loadAnalyser, openPhoto } from './support/node';

// Crops a real folder of photos and measures the finished cards again from scratch.
// EVAL_IN=folder EVAL_OUT=folder npm run evaluate
test('evaluate', async () => {
  const out = process.env.EVAL_OUT!;
  const processor = new LocalProcessor(await loadAnalyser());
  const began = Date.now();
  const session = new Session(processor);
  session.add(folderPhotos(process.env.EVAL_IN!));
  await session.settled();
  const seconds = (Date.now() - began) / 1000;
  await Promise.resolve();
  const rows = [];
  for (const i of session.get().items) {
    const row: Record<string, unknown> = {
      file: join(i.folder, i.name), group: groupOf(i), flags: i.flags, gain: i.gain, backdrop: i.analysis?.backdrop,
    };
    if (i.jpeg) {
      const bytes = new Uint8Array(await i.jpeg.arrayBuffer());
      const path = join(out, i.folder, i.name + '.jpg');
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
      const card = await openPhoto(bytes);
      const again = await processor.analyser.analyse(card);
      if (again.face) {
        const f = again.face;
        row.card = {
          width: card.width, height: card.height, bytes: bytes.length,
          eyeLine: f.eyes.y / card.height, centre: f.centreX.x / card.width, head: f.headHeight / card.height,
          tilt: (f.tilt * 180) / Math.PI, wall: again.backdrop?.level, plain: again.backdrop?.plain,
        };
      }
    }
    rows.push(row);
  }
  const { blob, count } = await session.zip('all');
  writeFileSync(join(out, 'cards.zip'), new Uint8Array(await blob.arrayBuffer()));
  writeFileSync(join(out, 'results.json'), JSON.stringify({ seconds, count, skipped: session.get().skipped, rows }, null, 1));
}, 300_000);
