# Brightness and download checks

Tested the standalone build of e2a7eb9 in headless Chromium 156.0.8078.79 on Linux with a two-CPU quota and 8 GiB RAM. The 4× runs used DevTools CPU throttling. This does not slow every worker or file operation equally.

Each run opened a new browser, loaded 2,000 synthetic 900 × 1200 JPEGs in one selection and used Photos only. The folder runs had 40 files per class. A fixed generated portrait with a unique binary strip on each shirt made it possible to check identity and measure exposure changes independently of subject variation. Names included spaces, Hindi and four JPEG suffix variants.

Staff actions were simulated through the UI. After cropping, the test set 25 individual offsets to −20 and 25 to +20 through Adjust. At overall zero, exactly those 50 card previews changed. It downloaded both formats at 0, −50 and +50, in that order, using the same batch. Reading the embedded IDs verified all 48,000 archive entries against their names. The raw downloads matched the card JPEGs byte for byte. BMPs decoded to the same pixels as the previews and had the expected 24-bit uncompressed headers, 413 × 531 dimensions and padded row length. No unexpected files or duplicate paths appeared.

At each overall level, the darkest, unedited and lightest groups had non-overlapping green-channel means in a fixed central patch. At −50 the means were about 73, 89 and 109 respectively. At 0 they were 120, 145 and 161. At +50 they were 169, 183 and 196. Resetting one edited photo and replacing another cleared their offsets with overall +50 still selected. All four sessions completed without a crash.

## Preparation and redraws

Seconds per operation. The peak RSS and timer gap cover measured app steps including downloads. The timer normally fires every 100 ms. A gap estimates main-thread responsiveness and includes the normal interval. RSS sums the browser and Playwright child processes sampled every 100 ms. Shared pages may count more than once. The harness scrolls through every card to collect its preview before each pair of downloads, which can increase browser memory. Fixture generation, app startup, collecting previews and verifying ZIPs are outside the timed steps.

| Input | Crop | 50 edits | Redraw −50 | Redraw +50 | Peak MiB | Max gap ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 folders | 204.09 | 17.78 | 28.83 | 32.53 | 3417 | 840 |
| Loose | 197.77 | 14.15 | 30.98 | 28.53 | 3433 | 529 |
| 50 folders 4× | 316.29 | 44.09 | 61.24 | 58.38 | 2946 | 3114 |
| Loose 4× | 307.03 | 38.88 | 71.59 | 66.54 | 2985 | 2217 |

## Downloads

Seconds from clicking Download through the browser finishing the ZIP, including format selection. Each row shows that download's own peak and longest timer interval. Sizes use decimal MB.

| Input | Overall | Format | Seconds | ZIP MB | Peak MiB | Max gap ms |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| 50 folders | 0 | Same as raw | 2.96 | 82.812 | 2707 | 143 |
| 50 folders | 0 | BMP | 60.17 | 655.004 | 3292 | 267 |
| 50 folders | -50 | Same as raw | 2.12 | 68.98 | 3326 | 109 |
| 50 folders | -50 | BMP | 59.98 | 503.76 | 3417 | 208 |
| 50 folders | 50 | Same as raw | 2.96 | 88.097 | 3341 | 120 |
| 50 folders | 50 | BMP | 62.13 | 697.618 | 3407 | 329 |
| Loose | 0 | Same as raw | 2.54 | 82.748 | 2696 | 184 |
| Loose | 0 | BMP | 60.37 | 654.94 | 3275 | 330 |
| Loose | -50 | Same as raw | 2.48 | 68.916 | 3326 | 157 |
| Loose | -50 | BMP | 58.64 | 503.696 | 3433 | 305 |
| Loose | 50 | Same as raw | 2.58 | 88.033 | 3272 | 110 |
| Loose | 50 | BMP | 58.46 | 697.554 | 3367 | 272 |
| 50 folders 4× | 0 | Same as raw | 10.66 | 82.812 | 2559 | 343 |
| 50 folders 4× | 0 | BMP | 265.82 | 655.004 | 2867 | 982 |
| 50 folders 4× | -50 | Same as raw | 11.57 | 68.98 | 2487 | 414 |
| 50 folders 4× | -50 | BMP | 258.25 | 503.76 | 2743 | 644 |
| 50 folders 4× | 50 | Same as raw | 11.67 | 88.097 | 2598 | 334 |
| 50 folders 4× | 50 | BMP | 266.15 | 697.618 | 2946 | 1035 |
| Loose 4× | 0 | Same as raw | 11.68 | 82.748 | 2479 | 594 |
| Loose 4× | 0 | BMP | 270.72 | 654.94 | 2746 | 763 |
| Loose 4× | -50 | Same as raw | 11.66 | 68.916 | 2471 | 539 |
| Loose 4× | -50 | BMP | 260.53 | 503.696 | 2743 | 654 |
| Loose 4× | 50 | Same as raw | 11.48 | 88.033 | 2618 | 756 |
| Loose 4× | 50 | BMP | 274.06 | 697.554 | 2985 | 1012 |

## Smaller browser checks

Each engine processed 16 loose photos including a PNG, with eight individual edits. All six ZIPs per engine passed. The PNG became a JPEG in Same as raw. The test also sampled a corresponding patch in the Adjust canvas and card for an unedited, a darkened and a lightened photo at each overall level. The last column shows the largest absolute difference in mean channel intensity on a 0–255 scale. Reset and replacement restored both the zero control and the expected picture and lighting.

| Engine | Crop s | Raw s per ZIP | BMP s per ZIP | Peak MiB | Max gap ms | Max Adjust difference |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| chromium 156.0.8078.79 | 2.59 | 0.14–0.19 | 0.49–0.76 | 1353 | 248 | 0.402 |
| firefox 153.0 | 13.59 | 0.19–0.23 | 0.59–0.66 | 1719 | 141 | 0.387 |
| webkit 26.5 | 5.17 | 0.22–0.28 | 0.69–0.87 | 1375 | 233 | 0.339 |
| edge 155.0.4283.62 | 2.59 | 0.19–0.2 | 0.51–0.64 | 1913 | 226 | 0.402 |

## Reproduce

Install Pillow, psutil and Python Playwright with the browsers and their host dependencies. Use system Chromium on PATH and installed Edge or set EDGE_BIN to its executable. Run from the repository root. The app runs offline with its normal content policy. The harness observes local preview blobs and permits local blob workers. ZIPs are read directly from the browser download directory and discarded after verification.

```sh
npm ci
npm run build
npm run build:standalone
npm test
python scripts/brightness-check.py
python scripts/brightness-check.py --loose
python scripts/brightness-check.py --rate 4
python scripts/brightness-check.py --loose --rate 4
for engine in chromium firefox webkit edge; do
  python scripts/brightness-check.py --engine "$engine" --count 16 --loose
done
```

One run per full-size configuration. No physical school PCs, real students, HEIC, print sheets, roster matching, desktop Safari or 12-megapixel source files in this matrix. Browser versions and synthetic image content affect timings and compression. The large runs checked reset and replacement through the UI. The small runs added the direct reset pixel checks and Adjust canvas checks. No app defect was reproduced.
