# SafeStreet

SafeStreet helps field workers report road damage and gives administrators a place to review submissions, assign repairs, and track each report through completion.

## How it works

1. A field worker takes a photo or selects one from the gallery. The MobileNetV2 road classifier checks whether the image contains a road.
2. For an accepted image, YOLOv8 looks for damage. The app shows the full annotated photo, damage labels, confidence scores, and a severity estimate when detections are available.
3. If YOLO finds no boxes above its 30% threshold, an available low-confidence candidate appears as an editable suggestion. The worker can also enter the damage type and severity manually. Submitted manual assessments are labeled as worker-rated.
4. The worker submits the report, which is stored in MongoDB. The admin dashboard includes submissions awaiting review in its report counts. An admin can create and assign a repair or mark a finished repair complete. The worker can view the report and track completed repairs on mobile.

Automatic severity is a heuristic based on the detected class and the box's coverage of the image. It estimates severity from the photo. The supplied detector can miss visible damage or label it incorrectly. Check the confidence and the annotated image before relying on a result. [Test results and known limitations](SafeStreet-main/TEST_RESULTS.md)

## Run locally on Windows

Install Python 3.13, Node.js 22, and MongoDB Community Server. The Android app uses Expo SDK 53. For a physical Android device, install the compatible Expo Go client. [Expo Go for SDK 53](https://expo.dev/go?device=true&platform=android&sdkVersion=53)

Clone the repository and place these two trained checkpoints in the clone's existing `model_files/` directory, next to `SafeStreet-main/`:

| File | Purpose |
| --- | --- |
| `model_files/road_gate_mobilenetv2.pth` | Road classifier |
| `model_files/best.pt` | YOLOv8 damage detector |

The checkpoints are separate from the Git checkout. A fresh clone needs both files for image analysis.

Follow the [Windows setup guide](SafeStreet-main/WINDOWS_SETUP.md) to install dependencies, create the local environment files, seed the admin and worker accounts, and start the services.

| Service | Default address |
| --- | --- |
| Admin portal | `http://localhost:3000` |
| Express API health | `http://127.0.0.1:5030/api/health` |
| Flask model health | `http://127.0.0.1:5000/health` |
| MongoDB | `127.0.0.1:27017` |
| Expo | Port 8081 by default. Scan the QR shown by your current session. |

On a physical phone, keep it and the laptop on the same Wi-Fi. If the laptop changes networks, restart Expo and scan the new QR. Use the seeded worker credentials from your local `backend/.env`; use the seeded owner credentials for the admin portal.

## Try the workflow

- In the mobile app, select [longitudinal1.jpg](testing/longitudinal1.jpg). It returned four detections during local verification. Grant location access and submit the report.
- In the admin dashboard, open **Recent Reports** or **AI Reports**. Your submission starts pending review. Use **Mark complete** on a recent report when the repair is finished.
- In the worker app, open **Reports** for submission details and **Tasks → Completed** for completed repairs.

The backend smoke test covers the report lifecycle. Run it only against a disposable local database because it creates test accounts and reports. [Smoke test instructions](SafeStreet-main/WINDOWS_SETUP.md#smoke-test)

## Project layout

| Folder | Contents |
| --- | --- |
| [ai_models_server](SafeStreet-main/ai_models_server/) | Flask inference API, road gating, YOLOv8, and severity estimates |
| [backend](SafeStreet-main/backend/) | Express API, authentication, MongoDB report lifecycle, and Socket.IO |
| [apps/user-app](SafeStreet-main/apps/user-app/) | React Native / Expo field worker app |
| [apps/admin-portal](SafeStreet-main/apps/admin-portal/) | React admin dashboard |
| [model_files](model_files/) | Model metadata and training notebook |
| [testing](testing/) | Ten sample road and non-road photos |

[Integration report](SafeStreet-main/INTEGRATION_REPORT.md) · [Test results](SafeStreet-main/TEST_RESULTS.md)
