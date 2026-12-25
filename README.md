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
- Makes every photo lighter or darker with one **Brightness** slider, from −50 to +50. **Adjust** has the same slider for a single photo, on top of that one
- Finds the top of the hair against a plain wall and leaves room for it, with the eyes still on the line
- Straightens tilted heads, and evens out brightness and colour across a class by comparing the wall, never the face
- Marks photos to check or retake: no face, several faces, face or hair cut off, too far away, blurry,
  eyes closed, glare on glasses, head turned
- Lets staff move, size and tilt any crop by hand
- Matches a class list to photos in shooting order, with a preview and corrections for absences and repeats
- Replaces a photo with a retake while keeping its student, class and position
- Downloads one ZIP with class folders, the exact original file names by default (HEIC and PNG photos get .jpg), and a list of photos to check
- Asks for the size at download: 35 x 45 mm (413 x 531 px), or **60 x 70 pixels** for software that needs it. The new shape is cropped again from the raw photo, never stretched, with the same head size and eye line. It is reduced with the Lanczos filter, like in a photo editor. It is saved at 96 DPI, so ID card software shows it as large as its photo box instead of a third of that. It has no grey border or print sheets, and isn't remembered for the next visit
- Asks for the file type at download: **Same as raw photos** (JPG photos keep their exact names, PNG and HEIC photos come out as JPG), or **BMP** for ID card software (same names ending in .bmp, 24-bit, about 0.66 MB a photo). Print sheets stay JPG
- Adds A4 print sheets for each class, 20 photos to a page with the file name under each

It only crops, turns and resizes, then changes the whole picture at once: one brightness step and one colour step to match the class, and
the brightness staff choose. The colour step is for photos that came out more orange than the rest of the class in front of the same wall. It needs at least five photos in the folder. Where a photo ends above the head,
the plain wall is carried on to the edge of the card. Faces are not retouched.

## Crop and download without a class list

Choose **Photos only** to skip A4 sheets. Add loose photos or a folder containing class folders.
The time estimate covers the current step. A short updating step may follow cropping.
In large batches only nearby classes load their cards. Download still covers the whole batch.
Review warnings before saving. If a photo has no crop, the app shows how many will be left out
and lists their names and reasons in **Photos to check.csv**.

For loose photos, choose **Same room** to match brightness and colour or **Different rooms**
to keep each photo’s original lighting. The default is Same room for up to 60 loose photos
and Different rooms for 61 or more. You can switch during or after cropping. Your choice
lasts until you clear the batch. Each class folder still matches separately. Turning off
**Even out brightness and colour** in card settings disables matching everywhere.

## Using a class list

1. Add a folder per class. When cropping finishes, open **Class list** for that folder.
2. Paste three Excel columns or open a UTF-8 CSV. Put roll number, admission number and name in that order. A heading row is optional. Lists with columns in another order, missing cells, lost letters or shortened admission numbers are refused, with the row named. Include leading zeroes in the source text.
3. Check the shooting order. When every JPEG has a readable camera timestamp, the earliest comes first. Ties use numeric filename order. Otherwise the preview defaults to filename order. File modification time is available if the camera counter wrapped. The preview warns when the photos seem to come from more than one phone, or when camera times and file numbers disagree. Check the sequence before applying.
4. Review the numbered matches. Photos with no face, such as class boards, start left out. Leave out repeats, mark students absent or move a name to a numbered position. The other names shift. The page selector shows up to 40 entries at once. Counts must agree before **Apply matches** is available. Equal counts can still hide two mistakes that cancel out, so check every name against its face. **Cancel** discards the preview.
5. Choose original names, admission numbers or roll numbers with names. Duplicate names receive a number in parentheses. ZIP paths and A4 captions use the resulting names. **Student files.csv** links exported cards to the class, student, original and current photo. Only exported photos are listed.
6. Use **Replace photo** on a card for a retake. Check its new warnings. Adding more photos to a matched folder requires reviewing any new matches before download.

Only card settings persist, except **Brightness** and the 60 x 70 pixel size, which go back to 0 and 35 x 45 mm each time the page is opened. Clearing the batch removes the list. Keep the downloaded ZIP private because it contains student details.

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
