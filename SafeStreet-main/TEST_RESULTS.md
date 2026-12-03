# SafeStreet test results

Run on Windows on 27 November 2026 with Python 3.13, PyTorch 2.7.1 CPU, TorchVision 0.22.1, and Ultralytics 8.3.167. Expected road labels were determined by inspecting the ten images. A row passes the pipeline smoke check when the gate matches the visible scene and a visibly damaged road produces at least one box. This check does not measure detection accuracy or complete localization.

| Sample | Expected | CNN prediction | Confidence | Road probability | YOLO invoked | Detections | Severity / priority | Pipeline |
|---|---|---|---:|---:|---|---|---|---|
| alligator1.jpg | Road | Road | 80.24% | 80.24% | Yes | D40 40.2% | MEDIUM / 5 | PASS |
| longitudinal1.jpg | Road | Road | 92.89% | 92.89% | Yes | D40 56.1%, D00 43.2%, D40 41.9%, D40 35.1% | MEDIUM / 6 | PASS |
| nonroad1.jpeg | Non-road | Non-road | 99.71% | 0.29% | No | None | — | PASS |
| nonroad2.jpeg | Non-road | Non-road | 93.51% | 6.49% | No | None | — | PASS |
| nonroad3.jpg | Non-road | Non-road | 97.75% | 2.25% | No | None | — | PASS |
| nonroad4.jpg | Non-road | Non-road | 98.42% | 1.58% | No | None | — | PASS |
| nonroad5.jpeg | Non-road | Non-road | 98.15% | 1.85% | No | None | — | PASS |
| pot1.jpg | Road | Non-road | 83.90% | 16.10% | No | None | — | FAIL |
| roadam3.jpg | Road | Road | 88.91% | 88.91% | Yes | None | — | FAIL |
| roaddam2.jpg | Road | Road | 96.65% | 96.65% | Yes | D00 51.8% | LOW / 3 | PASS |

The gate classified 9/10 correctly. The pipeline smoke check passed 8/10. The four accepted roads were tested through the unified endpoint. The rejected road, pot1.jpg, was additionally tested through the standalone detector and produced zero boxes at 0.30. The no-detection response for roadam3.jpg had empty detections and null severity and priority. Longitudinal1.jpg exercised multiple boxes.

Visual review of the annotated images found partial localization. For longitudinal1.jpg, the D00 box overlaps the visible longitudinal crack. Several D40 boxes appear off the main crack, including one near a lane marking. Alligator1.jpg has a D40 box near the damaged region edge and misses much of the main region. Roaddam2.jpg has a D00 box over part of the visibly distressed road. Treat the labels and coverage as model observations. No hand-labeled boxes were supplied for quantitative scoring.

Full class IDs, confidence values, image dimensions, and pixel coordinates are in [sample-results.json](test-artifacts/sample-results.json). See the [five road image previews](test-artifacts/annotation-preview.png). Images with zero boxes show the input without overlays.

## Service checks

- Flask returned 400 for corrupt input, 413 for an oversized image payload, 415 for GIF, and 503 for unavailable models. See [validation results](test-artifacts/validation.txt).
- The Express smoke test passed 12/12 against an isolated MongoDB 8.2 instance and real Flask inference. It verified login, account creation, upload, persistence, admin API visibility, conversion, assignment, status changes, after-photo upload, and resolution. See [smoke output](test-artifacts/smoke.txt).
- Both checkpoint paths were set to absent files in a fresh Python process. The model status reported both unavailable, and inference returned 503. See [missing checkpoint results](test-artifacts/missing-checkpoints.txt).
- With Flask offline, the authenticated Express proxy returned 503. With MongoDB offline, Express logged ECONNREFUSED and exited with status 1. See [AI offline](test-artifacts/ai-offline.txt) and [MongoDB offline](test-artifacts/db-failure.txt).
- All five saved road-image outputs matched their reported dimensions, and all six returned boxes were within bounds.
- The Expo SDK 53 Android production bundle exported successfully with 1,917 modules. Camera, gallery, GPS permissions, and report submission on a physical device were not exercised.
- The admin portal production build completed with existing ESLint, Browserslist, and bundle-size warnings. Admin report visibility was verified through the authenticated API. An interactive browser session was not exercised.

## Follow-up detector check

Compared 640, 960, and 1280 pixel inference with the same best.pt checkpoint, confidence cutoff 0.30, and NMS IoU 0.50. At 960 the detector lost the longitudinal crack detection in longitudinal1.jpg and returned no boxes on roaddam2.jpg. At 1280 it produced two false crack detections on the empty-room sample nonroad2.jpeg when run directly. On the 538 × 360 pothole photo supplied from the phone, 960 produced two crack candidates at the right edge and 1280 produced a high-confidence pothole candidate outside the central pothole. The live detector retains 640. The final training epoch in results.csv records validation precision 52.4%, recall 34.3%, mAP50 32.5%, and mAP50–95 12.2%. Those metrics describe the training run and are separate from the small local sample.

## Checkpoint and augmentation comparison

Compared best.pt with a horizontal flip at 640 and 960 pixels and Ultralytics augmented inference at 640. Also ran last.pt at 640 on all ten original images and the user's 538 × 360 pothole photo. All runs used the existing confidence cutoff of 0.30 and NMS IoU of 0.50. Augmentation added incorrect detections to a non-road interior and missed the large pothole on the 538 × 360 photo. Flipped candidates on that photo did not reliably cover the visible pothole. Two larger-scale candidates on roadam3.jpg agreed on a region that visual inspection showed was beside the main damage. Last.pt produced a D40 candidate at 47% on the right edge of the user's 538 × 360 pothole photo, with coordinates approximately [372, 178, 515, 300]. It still produced zero boxes for pot1.jpg and roadam3.jpg and detected a pothole in an interior image when tested directly. None of the alternatives was adopted. These samples have scene labels and visual review only. A representative set with ground-truth damage boxes is needed to measure precision, recall and localization of a replacement configuration.

## Accepted road with no detection

The live model accepted roadam3.jpg and returned zero boxes. A report with an explicit worker-entered type and severity was saved in an isolated MongoDB database with predictionClass MANUAL and zero YOLO detections. The admin report API returned that submission and its manual classification. The model's thresholds and severity heuristic were unchanged.

## Report counts, completion, and low-confidence suggestions

The live worker dashboard and report list agreed on 2 reports, with 2 pending and 0 completed. An isolated admin completion test confirmed pending decreased by one, completed increased by one, and the total stayed the same. The linked repair appeared in the worker's Completed tasks. Repeating the same completion request did not create a second repair in the sequential test.

An accepted road photo can receive an editable candidate from the existing YOLO model between 10% and 30% confidence. The top low-confidence candidate on the supplied 538 × 360 pothole photo was a longitudinal crack at 15.7%, which is incorrect for the main damage. Suggestions require worker review and are not counted as detected boxes. The regular detection cutoff remains 30%.
