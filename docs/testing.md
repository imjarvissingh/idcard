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
