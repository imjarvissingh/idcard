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
