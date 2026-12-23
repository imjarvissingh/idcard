# ID card photos

Developed by Ayushman Singh

Staff drop in a batch of student photos and get every one back cropped to the same ID card frame:
same head size, eyes on the same line, head centred and straight.

A fixed-ratio crop cuts every photo in the same place, wherever the student is standing. This finds each
face first and places the frame around it.

**Photos never leave the computer.** All the work happens inside the browser tab. There is no server, no
account and no storage, and the page's own security policy blocks it from sending anything out.

## What it does

- Takes JPG, PNG, WebP and iPhone HEIC, as loose photos or whole class folders
- Crops to 35 x 45 mm at 300 DPI (413 x 531 px). Size, head size and eye line can be changed
- Finds the top of the hair against a plain wall and leaves room for it, with the eyes still on the line
- Straightens tilted heads, and evens out brightness and colour across a class by comparing the wall, never the face
- Marks photos to check or retake: no face, several faces, face or hair cut off, too far away, blurry,
  eyes closed, glare on glasses, head turned
- Lets staff move, size and tilt any crop by hand
- Downloads one ZIP with class folders and original names kept, plus a list of photos to check
- Adds A4 print sheets for each class, 20 photos to a page with the file name under each

It only crops, turns, resizes and applies one brightness step and one colour step to the whole picture. The colour step is for photos
that came out more orange than the rest of the class in front of the same wall. It needs at least five photos in the folder. Where a photo ends above the head,
the plain wall is carried on to the edge of the card. Faces are not retouched.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Two ways to give it to staff:

```sh
npm run build              # dist/: a static site for any web host
npm run build:standalone   # dist-standalone/index.html: one file, opens by double-click, works offline
```

Use an up-to-date Chrome, Edge, Firefox or Safari (16.4 or newer).

## Test it

```sh
npm test
```

The tests run the real face models on made-up faces. To measure a whole folder of photos:

```sh
EVAL_IN=path/to/photos EVAL_OUT=path/to/results npm run evaluate
```

Results so far, and what is still weak, are in [docs/testing.md](docs/testing.md).

## Where things are

| Path | What it holds |
| --- | --- |
| `src/core/framing.ts` | Where the card frame goes on the photo |
| `src/core/analyser.ts` | Finds the face and measures it |
| `src/core/hair.ts` | Finds the top of the hair |
| `src/core/flags.ts` | When a photo gets a warning |
| `src/core/pixels.ts` | Sharpness, wall reading, brightness |
| `src/core/sheet.ts` | A4 print sheets |
| `src/core/session.ts` | One batch: queue, settings, ZIP |
| `src/worker/` | Runs the photo work off the main thread, 1 to 3 photos at a time |
| `src/ui/` | The staff screens |
| `src/core/settings.ts` | The school's preset |

Libraries and models, with their licences: [THIRD_PARTY.md](THIRD_PARTY.md).
