# Run SafeStreet on Windows

Use PowerShell in VS Code. The configuration uses Python 3.13, Node.js 22, MongoDB Community Server, and Expo SDK 53. This workspace already has Python 3.13, Node.js 22, and MongoDB binaries. Keep the original `model_files` directory beside `SafeStreet-main`.

## One-time setup

Start in `SafeStreet-main`.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch==2.7.1 torchvision==0.22.1 --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install -r .\ai_models_server\requirements-windows.txt

if (!(Test-Path .\backend\.env)) { Copy-Item .\backend\.env.example .\backend\.env }
if (!(Test-Path .\ai_models_server\.env)) { Copy-Item .\ai_models_server\.env.sample .\ai_models_server\.env }
if (!(Test-Path .\apps\admin-portal\.env)) { Copy-Item .\apps\admin-portal\.env.example .\apps\admin-portal\.env }

npm.cmd --prefix backend ci
npm.cmd --prefix apps/admin-portal ci
npm.cmd --prefix apps/user-app ci
```

Set a unique `JWT_SECRET`, `OWNER_PASSWORD`, and `WORKER_PASSWORD` in `backend\.env` before seeding. Set `MONGO_URI=mongodb://127.0.0.1:27017/safestreets` and `AI_SERVER_URL=http://127.0.0.1:5000`. Gemini and Redis are optional.

## Start the services

Open a separate PowerShell terminal for each service. Start each terminal in `SafeStreet-main`.

1. Start MongoDB if it is not already running on port 27017.

   ```powershell
   New-Item -ItemType Directory -Force .\.mongo-data | Out-Null
   mongod --dbpath .\.mongo-data --bind_ip 127.0.0.1 --port 27017
   ```

   If `mongod` is missing from PATH, use the full path to `mongod.exe` in the MongoDB Server installation's `bin` directory. If MongoDB is absent, install MongoDB Community Server via the Windows MSI with the Complete option. The database can run as a Windows service or in this terminal.

2. Start Flask.

   ```powershell
   Set-Location .\ai_models_server
   ..\.venv\Scripts\python.exe app.py
   ```

   `Invoke-RestMethod http://127.0.0.1:5000/health` should show the road classifier and YOLO as loaded.

3. Seed the accounts once, then start Express.

   ```powershell
   Set-Location .\backend
   npm.cmd run seed
   npm.cmd start
   ```

4. Start the admin portal.

   ```powershell
   Set-Location .\apps\admin-portal
   npm.cmd start
   ```

   Open [the admin portal](http://localhost:3000). Use `OWNER_EMAIL` and `OWNER_PASSWORD` from your local environment file.

5. Start Expo.

   ```powershell
   Set-Location .\apps\user-app
   npm.cmd start -- --lan
   ```

   Open with an Expo SDK 53-compatible Android client. Use the same Wi-Fi network for the phone and laptop. The app derives the backend host from Expo. If needed, set the API URL to `http://<laptop-LAN-IP>:5030/api` in the app settings. For the Android emulator, use `http://10.0.2.2:5030/api`. Sign in using the seeded worker account, grant location and camera permissions, and use the camera or gallery. A submitted detection appears in the dashboard's AI reports. An admin can turn it into a maintenance report and then assign it.

## Smoke test

Use a disposable local MongoDB database because the smoke test creates accounts and reports. Start MongoDB, Flask, and Express, then run from `SafeStreet-main`.

```powershell
$env:SMOKE_IMAGE_PATH = (Resolve-Path ..\testing\longitudinal1.jpg).Path
npm.cmd --prefix backend run smoke
```
