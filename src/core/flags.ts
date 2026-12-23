import { emptyShare } from './framing';
import { outputSize } from './settings';
import type { Analysis, CardSettings, Crop, FlagCode, Quality } from './types';

/** Tuned on generated portraits, see docs/testing.md. */
export const THRESHOLDS = {
  sharpness: 14,
  turned: 0.33,
  /** Fewer photo pixels than this share of the printed head's pixels looks soft on the card. */
  detail: 0.6,
  empty: 0.004,
};

/** A missed blink costs a reprint, a false alarm costs a glance, so this leans towards flagging. */
export const eyesLookClosed = (q: Quality) => q.eyeOpening < 0.17 || (q.eyeOpening < 0.22 && q.blink > 0.35);

export const FLAG_TEXT: Record<FlagCode, { label: string; help: string }> = {
  'no-face': { label: 'No face found', help: 'Place the frame by hand, or leave this photo out.' },
  unreadable: { label: 'Can’t open this file', help: 'Save it again as JPG and add it once more.' },
  'several-faces': { label: 'More than one face', help: 'The biggest face was used. Check it is the right student.' },
  'cut-off': { label: 'Face cut off', help: 'Part of the face is outside the photo. Retake it.' },
  'no-room': { label: 'Photo ends inside the frame', help: 'There isn’t enough photo around the student. Retake it from further back.' },
  small: { label: 'Student too far away', help: 'The face will print soft. Retake it from closer.' },
  blurry: { label: 'Looks blurry', help: 'Check the face, and retake it if it isn’t sharp.' },
  'eyes-closed': { label: 'Eyes may be closed', help: 'Check the eyes, and retake it if they are shut.' },
  turned: { label: 'Head turned to the side', help: 'The student isn’t facing the camera.' },
};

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
    if (eyesLookClosed(quality)) flags.push('eyes-closed');
    if (quality.turned > THRESHOLDS.turned) flags.push('turned');
  }
  if (crop && !flags.includes('cut-off') && emptyShare(crop, a, s) > THRESHOLDS.empty) flags.push('no-room');
  return flags;
}
