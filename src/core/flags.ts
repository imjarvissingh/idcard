import { cropHeight, emptyShare, toCard, toPhoto } from './framing';
import { outputSize } from './settings';
import type { Analysis, CardSettings, Crop, FlagCode, Quality } from './types';

/** Tuned on generated portraits, see docs/testing.md. */
export const THRESHOLDS = {
  sharpness: 14,
  turned: 0.33,
  /** Fewer photo pixels than this share of the printed head's pixels looks soft on the card. */
  detail: 0.6,
  empty: 0.004,
  /** Plain wall above the head can be carried on this far without anyone noticing. */
  wallAbove: 0.06,
  irisLight: 0.26,
};

/** Below this the lids are shut, whatever the glasses do. */
const SHUT = 0.12;

export function eyesLookClosed(q: Quality): boolean {
  if (q.eyeOpening < SHUT) return true;
  // One bright lens alone isn't evidence of a blink. Two obscured pupils
  // with narrow lids can be a blink even when glare is also plausible.
  if (q.irisLight > THRESHOLDS.irisLight) {
    return (q.darkerIris ?? 0) > THRESHOLDS.irisLight && q.eyeOpening < 0.22 && q.blink > 0.25;
  }
  // Squinting can leave a very distinct dark pupil in each eye.
  if (q.irisLight < 0.08) return q.eyeOpening < 0.15 || (q.eyeOpening < 0.22 && q.blink > 0.5);
  return q.eyeOpening < 0.17 || (q.eyeOpening < 0.22 && q.blink > 0.35);
}

export const FLAG_TEXT: Record<FlagCode, { label: string; help: string }> = {
  'no-face': { label: 'No face found', help: 'Place the frame by hand, or leave this photo out.' },
  unreadable: { label: 'Can’t open this file', help: 'Save it again as JPG and add it once more.' },
  'several-faces': { label: 'More than one face', help: 'The biggest face was used. Check it is the right student.' },
  'cut-off': { label: 'Face cut off', help: 'Part of the face is outside the photo. Retake it.' },
  'hair-cut': { label: 'Hair cut off by the photo', help: 'The photo ends at the hair. Retake it with more space above the head.' },
  'no-room': { label: 'Photo ends inside the frame', help: 'There isn’t enough photo around the student. Retake it from further back.' },
  small: { label: 'Student too far away', help: 'The face will print soft. Retake it from closer.' },
  blurry: { label: 'Looks blurry', help: 'Check the face, and retake it if it isn’t sharp.' },
  'eyes-closed': { label: 'Eyes may be closed', help: 'Check the eyes, and retake it if they are shut.' },
  glare: { label: 'Glare hides the eyes', help: 'Light is shining on the glasses. Retake it with the glasses tilted down a little, or off.' },
  turned: { label: 'Head turned to the side', help: 'The student isn’t facing the camera.' },
};

/** True when the photo only runs out above the head, over plain wall. */
function onlyWallAbove(a: Analysis, crop: Crop, s: CardSettings): boolean {
  const { face, backdrop } = a;
  if (!face?.hairAbove || !backdrop?.plain) return false;
  const inside = (x: number, y: number) => {
    const p = toPhoto({ x, y }, crop, s);
    return p.x >= 0 && p.x <= a.width && p.y >= 0 && p.y <= a.height;
  };
  const hairTop = toCard(face.eyes, crop, s).y - face.hairAbove / cropHeight(crop, s);
  return [0, 0.5, 1].every((x) => inside(x, Math.max(0, hairTop)) && inside(x, 1));
}

export function findFlags(a: Analysis, crop: Crop | null, s: CardSettings): FlagCode[] {
  const flags: FlagCode[] = [];
  const { face, quality } = a;
  if (!face) flags.push('no-face');
  if (a.faceCount > 1) flags.push('several-faces');
  if (face && quality) {
    if (face.outline.some((p) => p.x < 0 || p.y < 0 || p.x > a.width || p.y > a.height)) flags.push('cut-off');
    const printed = outputSize(s).height * s.headSize;
    if (face.headHeight < THRESHOLDS.detail * printed) flags.push('small');
    else if (quality.sharpness < THRESHOLDS.sharpness) flags.push('blurry');
    const glare = quality.irisLight > THRESHOLDS.irisLight && quality.eyeOpening >= SHUT;
    if (glare) flags.push('glare');
    if (eyesLookClosed(quality)) flags.push('eyes-closed');
    if (quality.turned > THRESHOLDS.turned) flags.push('turned');
  }
  if (face?.hairCut && !flags.includes('cut-off')) flags.push('hair-cut');
  if (crop && !flags.includes('cut-off') && !flags.includes('hair-cut')) {
    const empty = emptyShare(crop, a, s);
    if (empty > THRESHOLDS.empty && !(empty < THRESHOLDS.wallAbove && onlyWallAbove(a, crop, s))) flags.push('no-room');
  }
  return flags;
}
