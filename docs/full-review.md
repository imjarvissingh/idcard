# School photo workflow review

Reviewed from feature/card-software-size at 0ab47cd. Only generated faces and synthetic test data were used. No deployment or live student records.

## Findings and fixes

| Severity | Failure and consequence | Resolution and regression coverage |
|---|---|---|
| High | When only some dragged files exposed directory entries, importing discarded the rest. Matching the remaining sequence against a class list could shift assignments. An unreadable folder could also reject with no explanation. | Read each file item synchronously via its entry or file fallback. Reject an incomplete drop as a unit and show a retry message. Mixed and unavailable items in files.test.ts. |
| High | A card named Photos_A4_sheet_1.jpg under A4 sheets could be overwritten by the loose-photo sheet on extraction. A file could also have the same path as a directory, including directories named like CSV reports. | Reserve folder paths and allocate sheet names after photo names. Give conflicting reports a suffix. Covered in files.test.ts and roster.test.ts. |
| High | A ready-only ZIP disabled the refresh and Clear all warnings even when unchecked crops were omitted. | Only mark the session downloaded when every crop was included. Photos with no crop, such as class boards, don’t keep the warning on. Partial then complete ZIP in roster.test.ts. This tracks ZIP generation. Browsers do not confirm final disk writes to the app. |
| Medium, open | A confirmed reload loses matches and adjustments. A failed retake replaces the previous crop. Extreme dimensions can exhaust memory before worker retry because decoding precedes dimension checks. | Keep originals available. Use smaller batches on memory-constrained machines. No persistent copy of student data was added. |
| Medium, open | A repeated import creates extra cards, and equal roster and photo counts cannot verify identities. Class preview names are calculated within the class. Distinct folders that normalize to one path can cause extra suffixes in the final ZIP. | Check the preview against student identities and use the exported Student files.csv for applied lists. Existing tests cover absent students, reordering, duplicate names, partial export, retakes during processing and unmatched additions. |
| Medium, open | npm audit reported 2 high and 4 moderate package findings in the development chain through @preact/preset-vite, vite-prerender-plugin, node-html-parser, css-select, domutils and css-what. | Parser resource consumption and CSS handling advisories. No flagged runtime package in that report. Reassess the preset and parser versions together. No dependency changes or exploit testing. |
| Low, open | Repeated Adjust and Leave out buttons rely on surrounding card context. Warning help uses title text, hard to reach on touch or by keyboard. “Same as raw photos” can suggest HEIC stays HEIC. | Existing UI provides file pickers, named dialogs, progress, keyboard crop controls and a JPG explanation. Screen reader behavior remains unverified. |

## Output changes

A card whose full path would also be a directory now takes the first available numeric suffix, for example A (2).jpg alongside A.jpg/x.jpg. When a card and sheet collide the card keeps its name and the sheet gets the suffix. Reports conflicting with a folder are suffixed too. No changes to image processing, DPI, dimensions, ordinary names, extensions or default settings.

## Verification

- Both Vite builds passed. All 132 tests in 12 files passed with npm test -- --testTimeout=60000 --maxWorkers=1. The initial concurrent run hit the five-second synthetic queue timeout and the sandbox denied spawning unzip. The rerun allowed external extraction. The fixture evaluation also passed.
- Reanalysis of six 413 × 531 cards including rotated JPEG and HEIC inputs measured eyes at 38.995–39.089% versus 39% and horizontal centers at 49.884–50.050%. This uses the same detector twice. Two portraits warned about frame edges. The board and severely cut face returned no face. Unit tests exercise warm and busy backgrounds, monotonic lightness, per-photo and batch brightness, glare, blink and head-turn thresholds. These checks cannot estimate classroom false-positive or false-negative rates.
- Headless Chromium 156, Firefox 162 and WebKit 27.2 ran the standalone app via Playwright. Each exported a print JPEG batch and both small formats. Python zipfile and Pillow verified nine archives, CRCs, unique entries, expected card names, 413 × 531 at 300 DPI, 2480 × 3508 A4 at 300 DPI, and 60 × 70 at 96 DPI. RGB BMP files were 12,654 bytes each with rounded density of 96 DPI. No small-format sheets. Chromium included a 6000 × 6000 JPEG. Both HEICs converted. The bad JPEG and board were omitted with reasons. Confirming Chromium's mid-batch reload left zero cards.
- No unexpected network request observed in successful standalone smoke runs with outbound requests intercepted. Blob URLs are browser-local. Standalone CSP denies connections. Hosted startup fetches same-origin model/runtime assets and permits same-origin connections. Settings go to local storage. Source review found no photo upload. Downloaded ZIPs and CSVs contain identifying data and must be handled accordingly. No independent security certification.

## Ranked improvements

1. **High value, low effort.** Add filename context to action labels, make warning explanations keyboard accessible, and label JPEG conversion explicitly.
2. **High value, medium effort.** Highlight duplicate imports and ambiguous matches before applying a roster. Compare the actual final paths across classes.
3. **High value, medium effort.** Validate a retake before discarding the old crop. Warn explicitly about unsaved roster changes on refresh.
4. **High value, higher effort.** Bound decoding by pixel count and available memory, then benchmark representative phone resolutions on the school's hardware.
5. **Medium value, higher effort.** Evaluate warning accuracy on a larger labeled synthetic set with varied pose, glare, lighting and eyelids before adjusting thresholds.

## Limits

No Edge installation, Windows Access report, physical print, mobile device, screen reader, calibrated color target, live hosting, real students, full 200-face optional eye corpus, or extreme decompression stress. Browser checks used the initial fixes before the final nested-directory and CSV reservation refinement. The rebuilt suite covers those cases.

## Chromium large batch

Used scripts/school-batch.py large_run with 50 folders of 40 individually named JPEGs, cycling through three generated portraits resized to 480 × 480. Standalone, photos only, print JPEG, two workers, two CPU quota, 8 GiB container. Chromium DevTools page CPU throttling was set after startup. This does not guarantee every worker or native decoder slows by the same factor. Other tests and builds overlapped part of the normal run. These are single observations, unsuitable for estimating a slowdown ratio.

| CPU setting | Import to ready | Total including save | Peak summed RSS | Longest interval on 100 ms timer |
|---|---:|---:|---:|---:|
| Normal | 974 s | 986 s | 1,191 MiB | 2.69 s |
| 4× throttle | 1,144 s | 1,249 s | 1,105 MiB | 16.32 s |

Quarter median RSS in MiB was 905 / 932 / 960 / 1028 and 925 / 956 / 988 / 1020. Sampling summed browser processes every 250 ms can double count shared memory. 40 cards were mounted at completion. Long pauses are a usability risk on slower computers. The final save stage including automation took 12 and 105 seconds. Profile file selection and archive creation separately before optimizing.

Both 96,990,939-byte archives passed CRC. Each contained the exact 2,000 requested JPEG paths once and one warning CSV. All 2,001 entries were byte-identical across runs by path. The 1,333 warnings reflect repeated fixtures and do not estimate prevalence. Four distinct card hashes separated the three source identities without overlap. One portrait had a second variant only in classes where the third portrait was most frequent, consistent with class lighting adjustments. Repeated identical inputs cannot detect swaps between copies of the same portrait. These runs do not measure 2,000 phone-resolution photos, BMP conversion or printing at scale.
