import type { Analysis, CardSettings, Crop, Face, Point } from './types';
import { outputSize } from './settings';

const rotate = (x: number, y: number, a: number): Point => ({
  x: x * Math.cos(a) - y * Math.sin(a),
  y: x * Math.sin(a) + y * Math.cos(a),
});

/** Wall kept above the hair, as a share of card height. */
export const HAIR_MARGIN = 0.02;
/** Beyond this the face would look too small beside the others. */
export const MAX_ZOOM_OUT = 1.2;

export const cropHeight = (crop: Crop, s: CardSettings) => {
  const out = outputSize(s);
  return (crop.width * out.height) / out.width;
};

/** A frame in another card shape. It keeps its height, so the head size and eye line stay where staff put them. */
export function reshapeCrop(crop: Crop, from: CardSettings, to: CardSettings): Crop {
  const out = outputSize(to);
  return { ...crop, width: (cropHeight(crop, from) * out.width) / out.height };
}

/** Photo point to card position, both axes 0..1. */
export function toCard(p: Point, crop: Crop, s: CardSettings): Point {
  const r = rotate(p.x - crop.cx, p.y - crop.cy, -crop.angle);
  return { x: r.x / crop.width + 0.5, y: r.y / cropHeight(crop, s) + 0.5 };
}

/** Card position (0..1) to photo point. */
export function toPhoto(p: Point, crop: Crop, s: CardSettings): Point {
  const r = rotate((p.x - 0.5) * crop.width, (p.y - 0.5) * cropHeight(crop, s), crop.angle);
  return { x: r.x + crop.cx, y: r.y + crop.cy };
}

/** Places the card frame so the head size, eye line, centring and tilt are the same for every student. */
export function frameFace(face: Face, s: CardSettings): Crop {
  const out = outputSize(s);
  let height = face.headHeight / s.headSize;
  // Tall hair needs more room. Zooming out about the eyes keeps the eye line the same for everyone.
  if (face.hairAbove) {
    const needed = face.hairAbove / Math.max(0.1, s.eyeLine - HAIR_MARGIN);
    height = Math.max(height, Math.min(needed, height * MAX_ZOOM_OUT));
  }
  const width = (height * out.width) / out.height;
  const angle = s.straighten ? face.tilt : 0;

  // Work in axes turned with the card: centre the head sideways, put the eyes on the eye line.
  const eye = rotate(face.eyes.x, face.eyes.y, -angle);
  const mid = rotate(face.centreX.x, face.centreX.y, -angle);
  const centre = rotate(mid.x, eye.y + (0.5 - s.eyeLine) * height, angle);
  return { cx: centre.x, cy: centre.y, width, angle };
}

/** A plain centred frame, the starting point when there is no face to go by. */
export function centredCrop(photo: { width: number; height: number }, s: CardSettings): Crop {
  const out = outputSize(s);
  const width = Math.min(photo.width, (photo.height * out.width) / out.height);
  return { cx: photo.width / 2, cy: photo.height / 2, width, angle: 0 };
}

export function autoCrop(a: Analysis, s: CardSettings): Crop | null {
  return a.face ? frameFace(a.face, s) : null;
}

/** Share of the card that falls outside the photo, 0..1. */
export function emptyShare(crop: Crop, photo: { width: number; height: number }, s: CardSettings): number {
  // A rectangle is convex. If its corners fit, all 1,600 sample points fit too.
  const inside = (x: number, y: number) => {
    const p = toPhoto({ x, y }, crop, s);
    return p.x >= 0 && p.x <= photo.width && p.y >= 0 && p.y <= photo.height;
  };
  if (inside(0, 0) && inside(0, 1) && inside(1, 0) && inside(1, 1)) return 0;
  const n = 40;
  let empty = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (!inside((i + 0.5) / n, (j + 0.5) / n)) empty++;
    }
  }
  return empty / (n * n);
}
