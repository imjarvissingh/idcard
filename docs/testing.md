# Loose photos from different rooms

Run `npm run build:standalone`, then `python -u scripts/school-batch.py --rooms /tmp/rooms-new`.
Use a fresh directory. To measure the baseline, run the same script from a standalone build of
7dfc9b6 with a different output directory. The separate `--large --compare` test selects Same room
for compatibility with the original class-list baseline.

In Chromium 156, one selection contained 2,000 separate 12 MP JPEGs. Each had a unique ID strip,
the same generated portrait at fixed exposure and one of three synthetic walls. The verifier
read all IDs, filenames and dimensions. Both runs used Photos only.

| Measurement | 7dfc9b6 | Different rooms |
| --- | ---: | ---: |
| Selection through saved ZIP | 349.9 s | 262.1 s |
| Peak sampled Chromium RSS | 1,251 MiB | 1,246 MiB |
| Largest 100 ms timer gap | 848 ms | 565 ms |
| Darker warm wall, mean central RGB | 203.43 / 164.18 / 146.91 | 189.82 / 144.73 / 126.72 |
| Mid-grey wall | 189.81 / 144.74 / 126.71 | 189.81 / 144.74 / 126.71 |
| Lighter grey wall | 176.44 / 134.37 / 117.45 | 189.81 / 144.74 / 126.72 |

The test script sampled a fixed 90 × 110 pixel patch of the exported images. Matching had changed
the portrait even though only the wall varied. Disabling it changed 1,333 JPEGs. The remaining
667 matched byte for byte. This controlled test does not model changing subject exposure.

A 50-folder replay matched all 2,003 JPEGs and the check CSV from 7dfc9b6 byte for byte.
In a mixed Chromium batch with 12 loose photos and 12 in a folder, switching to Different rooms
changed eight loose photos and no class photos. Switching back restored all 24 JPEGs exactly.

# Large batches without class lists

Run `npm run build:standalone`, then `python -u scripts/school-batch.py --large /tmp/cards-new`.
Use a new directory for every run. Allow about 1.3 GB for synthetic inputs and ZIPs. To compare
with f5213ae, run this branch's script from a separate build of that revision with
`--large /tmp/cards-old --legacy`. Add `--compare /tmp/cards-old` to the new run.
Use the same Chromium and Pillow versions. The older 500-photo list test remains the default.

Chromium 156.0.8078.79 ran headless at 1366 × 768 with two workers, a two-CPU quota and 8 GiB RAM.
Each selection contained 2,000 distinct 3000 × 4000 JPEGs, two HEICs, a rotated JPEG, a blank photo
and a corrupt file. Folder runs used 50 classes. The loose run selected the same files together.
Both builds skipped sheets. Time runs from selection through saving the ZIP, including confirmation.
The gap is the largest interval between 100 ms timer ticks, a proxy for a freeze. Peak memory sums
Chromium process RSS every 250 ms, so shared pages can count twice. DevTools CPU throttling
does not reproduce all aspects of slow hardware. One clean run per cell limits precision.

| Selection | Total seconds | Peak MiB | Longest gap ms | Median MiB by quarter |
| --- | ---: | ---: | ---: | --- |
| 50 classes, f5213ae | 421.4 | 1550 | 2821 | 1159 / 1188 / 1269 / 1328 |
| 50 classes, updated | 297.6 | 1458 | 778 | 1070 / 1090 / 1146 / 1226 |
| Loose, f5213ae | 323.4 | 1409 | 601 | 1192 / 1224 / 1275 / 1319 |
| Loose, updated | 278.3 | 1421 | 532 | 1207 / 1234 / 1278 / 1332 |
| 50 classes at 4×, f5213ae | 626.2 | 1433 | 6461 | 1084 / 1168 / 1205 / 1276 |
| 50 classes at 4×, updated | 456.8 | 1383 | 2077 | 1059 / 1097 / 1159 / 1192 |

Memory rose during processing. The finished JPEGs alone total about 101 MiB. The first and last
classes each showed 40 mounted cards after scrolling, down from 2,000. The browser runs did not
measure repeated clear-and-reload cycles or prove the absence of leaks. The session test checks
that clearing releases all 2,000 preview URLs. The first slowed baseline was discarded because
a verification script rewrote three inputs while Chrome held them open. The table uses a clean repeat.

Each portrait carries a unique binary strip. The verifier reads it from each cropped JPEG, checks
the expected path, dimensions and DPI, and compares the three phone fixtures with individual exports.
It rejects duplicate entries and missing or extra files. The baseline comparison pairs crops by raw path
to allow for the old JPEG naming. The two omitted inputs must appear with reasons in the CSV.
A separate test checks a PNG competing with an existing JPG and a Hindi filename.

The 2,000 portraits use three generated faces with varying surrounds. Some wall samples fall inside
the original portrait background. In the baseline, 208 loose crops differed from their grouped versions.
For one repeated face the loose crops had a consistent central patch averaging RGB (190, 145, 127).
Grouping darkened 208 to (177, 135, 118). This does not establish that mixed rooms are safe.
A separate calculation passed 2,000 plain neutral wall readings at grey values 190, 210 and 230
in alternating groups of 40 to evenGains. With constant subject exposure, grouping gave unity gain,
while pooling changed 1,320 gains to about 1.252 or 0.85. The room choice below addresses this case.

# Class lists and retakes

## Repeating the browser test

Build with `npm run build:standalone`, then run `python scripts/school-batch.py` on a test host
with Chromium, Playwright for Python, Pillow and psutil. These test tools are separate from the app.
The script supplies the HTML directly to the browser and blocks all other requests. It creates
only made-up input files, in a temporary folder.

The test makes 500 separate 3000 × 4000 JPEGs by varying the size and position of the three
generated CC0 portrait fixtures. This exercises batch size and decoding, not face diversity.
It selects a class folder, waits for the initial crops and exposure redraws, pastes 500 rows,
chooses admission numbers and saves the ZIP with the default school preset. Timings exclude
generating fixtures, starting the models and verifying the ZIP. The machine has a two-CPU
quota and 8 GiB RAM. Chromium 156 ran headless at 1366 × 768 with two photo workers.

Peak memory is the highest summed resident size of Chromium processes sampled every 250 ms,
including the browser. Shared memory may be counted more than once and shorter peaks can
fall between samples. The slowed test uses Chromium's DevTools 4× CPU setting. This does
not simulate every part of an older PC, especially file access and worker scheduling.

| Measured step | Normal | 4× CPU slowdown |
| --- | ---: | ---: |
| Select folder through final crops | 96.27 s | 159.54 s |
| Open list, paste, preview and apply | 0.43 s | 1.48 s |
| Make and download ZIP | 4.99 s | 8.59 s |
| Total | 101.69 s | 169.61 s |
| Peak sampled browser RSS | 1,165 MiB | 1,213 MiB |
| Guide toggle median / maximum | 68 / 231 ms | 228 / 403 ms |
| Largest gap in a 100 ms timer | 553 ms | 1,288 ms |

The test toggled guides roughly every ten seconds during cropping, waiting for the app's
display state to change. Every toggle succeeded. The page could still pause briefly.
These are single runs in the test workspace. They do not guarantee school PC performance.

An early 4× run recorded an 8.69 s timer gap during automated text entry. Tracing showed
that the automation's fill command simulated many individual edits. The app now inserts
a pasted block in one update. The final test sends a clipboard event with generated TSV,
without reading or writing the system clipboard. Because the input method also changed,
the difference cannot be attributed entirely to the app. Both grids now present 40 cards
per page and metadata reads are limited to the active processing lanes.

Both final archives opened and passed CRC checks. Each contained 500 JPEGs named
`Class-7/A0001.jpg` through `Class-7/A0500.jpg`, 25 A4 pages and one student CSV.
Every photo header reported 413 × 531 pixels and 300 × 300 DPI. All 500 CSV paths matched
the original filenames. Automated tests cover duplicate suffixes and A4 caption inputs.
The 25 pages were not manually proofread or physically printed.

## Staff screens

[Desktop preview](class-list-desktop.png) · [Phone controls](class-list-phone.png) · [Phone matches](class-list-matches.png)

The screenshot names are invented. Portraits are AI-generated CC0 examples from
[faker-js/assets-person-portrait](https://github.com/faker-js/assets-person-portrait)
at revision 63aef57b5a839aebe3ad913ec7c76469aabbb6c5. No student files were used.

The Chromium check opened the list by keyboard, previewed pasted rows, resolved a mismatch,
moved a name by position, applied matches, reopened the dialog, cancelled with Escape and
replaced a photo. It checked focus return and the accessibility tree, plus horizontal overflow
at 1366 × 768, 390 × 844 and 320 × 844. Long lists scroll vertically. The phone views use a
resized viewport. Physical phones, live screen reader speech and other browsers remain untested.

---


# Improvements since b45c14c

Only generated portraits and synthetic data were used for this comparison. The earlier
measurements below use different inputs and are historical.

## Colour

Photos are matched to their own class, not to white. The usual shade of the wall is taken from the class, and only shots more orange
than that get a colour step. The wall keeps its brightness. Checked on four real classes outside this repository, 60 students
in front of one cream wall, with standard Lab colour values measured on the finished cards.

| | No colour step | Fixed step towards white | Matched to the class |
| --- | ---: | ---: | ---: |
| Yellowness of the wall, spread over all four classes | 4.2 | 3.0 | 2.2 |
| The same, in the most uneven class | 5.5 | 4.2 | 2.8 |
| Brightness of the wall, spread in that class | 2.3 | 5.5 | 2.3 |
| Photos changed enough to see (Lab difference above 1 on the cheeks) | | 7 | 15 |

The fixed step darkened the photos it changed and left them cooler than the class. It also skipped orange photos just inside its limit.
Not solved: a class that is orange throughout stays orange, a folder with fewer than five photos gets no colour step, and the most
orange shots are brought closer but not all the way.

## Paired eye measurements

Use faker-js/assets-person-portrait at 63aef57b5a839aebe3ad913ec7c76469aabbb6c5 (CC0).
With a local checkout, run the following from this project.

```sh
EVAL_IN=1 EYE_FACES=/tmp/faces EVAL_OUT=/tmp/pairs.json npm test -- tests/eyes.eval.ts --reporter=verbose
```

The test uses both 512 folders. It treats the original portraits as open and draws two
closed lids using the detected corners. It reruns the models and compares the old and new
warning rules on the same measurements. Glare alone does not count as a blink. A card
can now show both warnings. The original 50-pair benchmark was unavailable.
Of the 85 drawn-shut pairs not caught as a blink before, all 85 already had the glare warning, so none went without a warning.

| Cheek brightness | Pairs | Shut caught before → after | Open flagged before → after |
| --- | ---: | ---: | ---: |
| Lower | 67 | 41 → 64 | 3 → 1 |
| Middle | 67 | 43 → 62 | 6 → 1 |
| Higher | 66 | 31 → 59 | 3 → 0 |
| All | 200 | 115 → 185 | 12 → 2 |

These are tuning data. Drawn eyelids can resemble glare and lack natural detail.
The three groups use average green intensity on the cheeks for evaluation only.
Exposure, shadows and makeup can affect it. This cannot establish parity across
skin tones. The detection gap between groups was 17.2 percentage points before and
6.1 after. Real blinks, sunglasses and uneven light remain unverified.

## Batch review

Run `BENCH=1 npm test -- tests/batch.test.ts --reporter=verbose`. Median of three alternating
runs on Node 24 in the cloud workspace, using the same test on both revisions. The test
uses two lanes, one folder, 500 in-frame crops and 25 pages with 32,000-byte stand-ins.
It excludes image decoding, inference and drawing. The two regression tests fail on the base.

| Measurement | Before | After |
| --- | ---: | ---: |
| Add to settled | 190 ms | 117 ms |
| ZIP creation | 327 ms | 416 ms |
| Outstanding sheet requests | 25 | 2 |
| Encoded page payload per group | 800,000 B | 64,000 B |
| ZIP size | 16,862,634 B | 16,862,634 B |
| Sample positions checked per fully contained frame | 1,600 | 4 |

The pool already limited concurrent drawing. Grouping the pages bounds queued requests
and encoded page data at the cost of slower ZIP assembly in this run. Payload counts
are calculated, not heap measurements. Original files, card JPEGs and the final ZIP Blob
still scale with batch size. A 300 DPI page alone needs about 33 MiB of RGBA pixels.
The session still scans the batch repeatedly and exposure redraws can decode files twice.
No physical school PC or browser memory profile was available for this comparison.

An export now uses the original batch for its CSV and does not mark a changed batch as
downloaded. All 500 preview URLs were released on clear in both runs.

---

# What was tested, 23 December 2026

Two sets were used: AI-generated portraits (CC0), and four real classes run with the app's own code outside
the site. The real photos are not in this repository and were not put on the site.

## Four real classes

60 students in front of one wall, two classes shot wide on a camera and two upright on a phone, plus 4 photos of the class board.
"Before" is the first version of the app on the same photos.

| | Before | Now |
| --- | --- | --- |
| Hair over the top edge of the card | 9 | 0 |
| Hair within 1% of the edge | 4 | 0 |
| Class boards cropped as if they were a student | 1 of 4 | 0 of 4 |
| Glasses with glare over the eyes | 2 of 4 caught, as shut eyes | 4 of 4 caught, as glare |
| Shut eyes, head turned away | 1 of 1, 1 of 1 | 1 of 1, 1 of 1 |
| Wall brightness, spread over all four classes (15% as shot) | 10% | 6% |
| Head size, share of card height | 61% | 59%, down to 51% for tall hair |

In the new version the eye line varies by 0.03% or less of the card height within each class.

The glare, hair and wall limits were set on these same photos, so expect them to do a little worse on others. Still weak:

- **Colour.** One brightness step can't fix a photo that came out orange. Those stay warmer than the rest.
- **Very bright photos** are only darkened by 15% at most, so a few still look lighter than their class.
- **Hair is only found against a plain wall.** Anywhere else the standard head size is used, and hair can touch the edge.

The older results below are from the first version. After the changes, a new made-up batch of 60 gave the same
alignment in both versions (eye line spread 0.05% and 0.04%), and 200 portraits gave the same shut-eye and turned-head warnings.

## Alignment

60 made-up phone photos in three class folders: JPG, PNG, HEIC and sideways JPG, with the student near or
far, off centre, tilted up to 14 degrees and lit differently. Each finished card was measured again by a
different model (YuNet) from the one that placed the frame (MediaPipe).

| Spread across the 60 cards | Fixed-ratio crop | This app |
| --- | --- | --- |
| Eye height, share of card height | 8.9% | 0.6% |
| Side to side, share of card width | 6.8% | 1.8% |
| Head size (eyes to mouth), relative | 36% | 4.9% |
| Tilt | 6.2° | 1.9° |

Spread is one standard deviation. Part of what remains is the measuring model's own error and real
differences between faces.

![Before and after](before-after.jpg)

## Warnings

- All 200 portraits had their face found, including head scarves and turbans.
- No face, unreadable file, too far, blurry and two students were each caught in the batch.
- **Closed eyes** is the weakest warning. No real closed-eye photos were available, so eyelids were drawn
  shut on 50 portraits: 47 were caught, and 4 of the 50 open-eyed originals were flagged by mistake, mostly
  people squinting in sun. The threshold was set on these same 50, so expect it to do worse on real photos.
  It missed more of the darkest faces (2 of 16) than the rest (1 of 34).
- **Blur** is judged on the face only. Mild softness is not flagged.

## Brightness

17 people in front of the same wall, shot from 0.62 to 1.3 times normal exposure: the wall's brightness varied by
20% before and 5% after. If one class is shot in two places whose walls have the same tint, the darker place
can be brightened by mistake. Turn "Even out brightness" off for that class.

## Speed

About 0.3 seconds for a 12 megapixel JPG on one core of the test machine. A batch of 2,000 stand-in photos queued,
finished and zipped without trouble.

## In a real browser

Checked on the live site in Chrome with six made-up photos: JPG, PNG, HEIC and a sideways JPG, a photo with no face and a
blurry one. The crops, the warnings, moving a crop by hand, changing the card size, the ZIP download and the phone layout
all worked. Each photo took about a second.

The second version was checked live with two made-up photos: cropping, the glare and hair warnings, moving a crop by hand,
the ZIP download, the credit line and the phone layout.

## Not tested yet

- **Choosing or dropping a whole folder** on the live site. It is covered by tests only.
- **A full class on a school PC.** The live check used six photos.
- **Opening the ZIP from the live site.** It downloaded there. Its contents were checked in the tests.
- **Safari, Firefox and Edge.**
