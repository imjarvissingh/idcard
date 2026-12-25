export interface Point {
  x: number;
  y: number;
}

/** A drawable, decoded photo. Upright: any camera rotation is already applied. */
export interface Photo {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

/** Makes an off-screen canvas. Injected so the same code runs in a browser worker and in Node tests. */
export type CanvasFactory = (width: number, height: number) => OffscreenCanvas;

/** What was measured on the chosen face, in full-size photo pixels. */
export interface Face {
  /** Point that should sit on the vertical centre line of the card. */
  centreX: Point;
  /** Midpoint between the two eyes. */
  eyes: Point;
  /** Tilt of the head in radians, clockwise positive. */
  tilt: number;
  /** Estimated top-of-hair to chin height. */
  headHeight: number;
  /** Eyes to the real top of the hair, or null when the background makes it hard to tell. */
  hairAbove: number | null;
  /** The hair runs past the edge of the photo. */
  hairCut: boolean;
  /** Outline points of the face, used to check that nothing is cut off. */
  outline: Point[];
}

/** Where the card frame sits on the photo: a rotated rectangle in photo pixels. */
export interface Crop {
  cx: number;
  cy: number;
  width: number;
  /** Radians, clockwise positive. The photo is turned by the opposite angle. */
  angle: number;
}

export type FlagCode =
  | 'no-face'
  | 'unreadable'
  | 'several-faces'
  | 'cut-off'
  | 'hair-cut'
  | 'no-room'
  | 'small'
  | 'blurry'
  | 'eyes-closed'
  | 'glare'
  | 'turned';

export interface Quality {
  /** Sharpness of the face at a fixed scale. Higher is sharper. */
  sharpness: number;
  /** Opening of the more closed eye divided by its width. An open eye is usually above 0.2. */
  eyeOpening: number;
  /** The expression model's blink score for the more closed eye, 0..1. */
  blink: number;
  /** How bright the pupils look beside the cheeks. Glare on glasses lifts this. */
  irisLight: number;
  darkerIris?: number;
  /** 0 = facing the camera. Sideways offset of the nose as a share of face width. */
  turned: number;
}

/** Brightness of the wall behind the student. Never measured on the face. */
export interface Backdrop {
  /** Linear-light level 0..1. */
  level: number;
  /** RGB of the wall, used to fill any gap where the photo ends. */
  colour: [number, number, number];
  /** False when the background is too busy to compare between photos. */
  plain: boolean;
}

export interface Analysis {
  width: number;
  height: number;
  face: Face | null;
  /** Faces big enough to be mistaken for the student, including the chosen one. */
  faceCount: number;
  quality: Quality | null;
  backdrop: Backdrop | null;
}

/** `raw` keeps each photo's own name and JPG ending. `bmp` saves every card as a 24-bit BMP. */
export type FileType = 'raw' | 'bmp';

export interface CardSettings {
  widthMm: number;
  heightMm: number;
  /** Saves every card at exactly this many pixels, in this shape, instead of the size in mm. */
  pixels: { width: number; height: number } | null;
  dpi: number;
  /** Top of hair to chin, as a share of card height. */
  headSize: number;
  /** Distance from the top of the card to the eyes, as a share of card height. */
  eyeLine: number;
  /** Lighter (up to 0.5) or darker (down to -0.5) for every photo. 0 leaves them as they are. */
  brightness: number;
  straighten: boolean;
  evenBrightness: boolean;
  border: boolean;
  /** Also put A4 print sheets in the ZIP. */
  sheets: boolean;
  /** What the cards in the ZIP are saved as. */
  fileType: FileType;
}
