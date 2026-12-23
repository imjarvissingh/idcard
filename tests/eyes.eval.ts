import { test, vi } from 'vitest';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as landmarks from '../src/core/landmarks';
import { eyesLookClosed } from '../src/core/flags';
import type { Quality } from '../src/core/types';
import { canvas, loadAnalyser, openPhoto } from './support/node';

interface Pair { light: number; open: Quality; shut: Quality | null }

function report(rows: Pair[]) {
  const before = (q: Quality) => q.eyeOpening < 0.12 || (q.irisLight <= 0.26 &&
    (q.eyeOpening < 0.17 || (q.eyeOpening < 0.22 && q.blink > 0.35)));
  rows.sort((a, b) => a.light - b.light);
  for (const group of [rows.slice(0, 67), rows.slice(67, 134), rows.slice(134), rows]) {
    for (const rule of [before, eyesLookClosed]) {
      console.log(rule.name, group.length, 'caught', group.filter(r => r.shut && rule(r.shut)).length,
        'false alarms', group.filter(r => rule(r.open)).length);
    }
  }
}

test.skipIf(!process.env.EYE_REPLAY)('replay generated pairs', () => {
  report(JSON.parse(readFileSync(process.env.EYE_REPLAY!, 'utf8')));
});

// Run only on the CC0 generated portraits. Draw lids over both eyes, then rerun all three models.
test.skipIf(!process.env.EYE_FACES)('measure paired eye warnings', async () => {
  const dir = process.env.EYE_FACES!;
  const analyser = await loadAnalyser();
  const measure = vi.spyOn(landmarks, 'measureFace');
  const rows = [];
  for (const path of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(p => p.includes('512/') && /\.jpg$/i.test(p)).sort()) {
    const photo = await openPhoto(join(dir, path));
    measure.mockClear();
    const original = await analyser.analyse(photo);
    const mesh = measure.mock.calls.at(-1)?.[0];
    if (!original.quality || !mesh) throw Error(path);
    const source = canvas(photo.width, photo.height);
    const ctx = source.getContext('2d')!;
    ctx.drawImage(photo.source, 0, 0);
    let light = 0;
    for (const [a, b, cheek] of [[33, 133, 50], [362, 263, 280]] as const) {
      const l = mesh[a]!, r = mesh[b]!, p = mesh[cheek]!;
      const w = Math.hypot(r.x - l.x, r.y - l.y);
      const data = ctx.getImageData(p.x - 4, p.y - 4, 9, 9).data;
      const rgb = [0, 1, 2].map(i => data.filter((_, j) => j % 4 === i).reduce((s, v) => s + v, 0) / 81);
      light += rgb[1]! / 2;
      ctx.save();
      ctx.translate((l.x + r.x) / 2, (l.y + r.y) / 2);
      ctx.rotate(Math.atan2(r.y - l.y, r.x - l.x));
      ctx.scale(w, w);
      ctx.fillStyle = 'rgb(' + rgb.map(Math.round).join(',') + ')';
      ctx.beginPath();
      ctx.ellipse(0, -0.03, 0.59, 0.29, 0, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,18,12,0.85)';
      ctx.lineWidth = 0.055;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0);
      ctx.quadraticCurveTo(0, 0.18, 0.5, 0);
      ctx.stroke();
      ctx.restore();
    }
    const shut = await analyser.analyse({ ...photo, source });
    rows.push({ path, light, open: original.quality, shut: shut.quality });
  }
  if (rows.length !== 200) throw Error('Expected 200 generated portraits');
  report(rows);
  writeFileSync(process.env.EVAL_OUT!, JSON.stringify(rows));
}, 300_000);
