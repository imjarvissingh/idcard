# What was tested, 23 December 2026

All faces were AI-generated portraits (CC0). No real student photo was used.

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

## Not tested yet

- **Choosing or dropping a whole folder** on the live site. It is covered by tests only.
- **A full class on a school PC.** The live check used six photos.
- **Opening the ZIP from the live site.** It downloaded there. Its contents were checked in the tests.
- **Safari, Firefox and Edge.**
- **Real student photos.** The test faces are adults. Children's faces have different proportions.
