import { linearLight, tint } from './pixels';

/** The area above the eyes that is searched, drawn upright. Sizes are shares of the head height. */
export const HAIR_VIEW = { width: 1.5, height: 1.1, pixelsPerHead: 80 } as const;

export interface HairTop {
  /** Pixels of the view between the eyes and the top of the hair. */
  above: number;
  /** The photo itself ends at the hair, so the real top can't be seen. */
  cut: boolean;
}

interface Wall {
  level: number;
  r: number;
  g: number;
}

/** A strip of wall beside the head, or null when something else is there. */
function readWall(rgba: Uint8ClampedArray, width: number, x0: number, x1: number, y1: number): Wall | null {
  const levels: number[] = [], rs: number[] = [], gs: number[] = [];
  for (let y = 0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3]! < 255) continue;
      const t = tint([rgba[i]!, rgba[i + 1]!, rgba[i + 2]!]);
      levels.push(linearLight(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!));
      rs.push(t.r);
      gs.push(t.g);
    }
  }
  if (levels.length < 60) return null;
  for (const v of [levels, rs, gs]) v.sort((a, b) => a - b);
  const at = (v: number[], q: number) => v[Math.floor(q * (v.length - 1))]!;
  const level = at(levels, 0.5);
  if (level < 0.1 || at(levels, 0.1) < 0.6 * level || at(rs, 0.9) - at(rs, 0.1) > 0.04) return null;
  return { level, r: at(rs, 0.5), g: at(gs, 0.5) };
}

/**
 * Finds the top of the hair against a plain wall: the first row, coming down, where something that isn't
 * wall is wide enough to be a head and stays that way. Loose strands are too thin to count.
 * Returns null when the wall isn't plain enough to tell.
 */
export function findHairTop(rgba: Uint8ClampedArray, width: number, height: number, head: number): HairTop | null {
  const strip = Math.round(0.12 * head);
  const beside = Math.round(height - 0.25 * head);
  const left = readWall(rgba, width, 0, strip, beside);
  const right = readWall(rgba, width, width - strip, width, beside);
  if (!left || !right) return null;
  const walls = [left, right];
  // The head's own shadow makes one side darker, so go by the darker one.
  const dim = 0.4 * Math.min(left.level, right.level);
  const from = Math.round(width / 2 - 0.3 * head);
  const to = Math.round(width / 2 + 0.3 * head);
  const wide = 0.14 * head;
  const deep = Math.round(0.1 * head);

  let run = 0;
  let firstRow = -1;
  for (let y = 0; y < height; y++) {
    let seen = 0;
    let solid = 0;
    for (let x = from; x < to; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3]! < 255) continue;
      seen++;
      const [r, g, b] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
      const t = tint([r, g, b]);
      const isWall = linearLight(r, g, b) > dim && walls.some((w) => Math.hypot(t.r - w.r, t.g - w.g) < 0.035);
      if (!isWall) solid++;
    }
    if (seen < (to - from) / 2) continue;
    if (firstRow < 0) firstRow = y;
    run = solid >= wide ? run + 1 : 0;
    if (run === deep) {
      const top = y - deep + 1;
      // Lower than this is a forehead against a wall of the same colour, not hair.
      if (height - top < 0.38 * head) return null;
      return { above: height - top, cut: firstRow > 0 && top - firstRow < 2 };
    }
  }
  return null;
}
