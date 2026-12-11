# SentinelAI — Video Surveillance Project

SentinelAI is a local video surveillance prototype with a React dashboard, a FastAPI backend, and an Ultralytics YOLO11n detection pipeline. It analyzes uploaded videos for tracked objects and loitering events, and provides a separate browser-webcam workflow for object detection and rule-based threat alerts.

## Contents

- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Local setup](#local-setup)
- [Using the application](#using-the-application)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Command-line workflows](#command-line-workflows)
- [Data and generated outputs](#data-and-generated-outputs)
- [Training and evaluation](#training-and-evaluation)
- [Tests and known limitations](#tests-and-known-limitations)

## Architecture

```mermaid
flowchart TD
    UI[React dashboard] -->|Upload and start analysis| API[FastAPI]
    API -->|Background task| TRACK[YOLO detection and BoT-SORT tracking]
    TRACK --> EVENTS[Loitering detector]
    TRACK --> VIDEO[Annotated MP4]
    EVENTS --> REPORT[JSON events and report]
    API --> DB[(MongoDB Atlas metadata, events, alerts)]
    UI -->|Poll status and fetch results| API
    CAM[Browser webcam] -->|JPEG frame uploads| LIVE[Live detection API]
    LIVE --> THREATS[Weapon, scene, and fight models]
    TRACK --> THREATS
    THREATS --> POLICY[Context-aware threat policy]
    POLICY --> SNAP[Threat snapshots and email]
    SNAP --> UI
```

### Recorded-video pipeline

1. An upload is saved on disk and registered in the database with status `uploaded`; the backend also attempts to extract a preview image.
2. Starting analysis schedules a FastAPI background task. The task marks the video `processing` and runs YOLO tracking with BoT-SORT by default.
3. Tracks are passed to the loitering detector. The web analysis service enables only this event detector.
4. The service saves an annotated video, an events JSON file, and a summary report, then writes one database event and one alert per detected event.
5. The video becomes `completed`, or `failed` if analysis raises an exception. The frontend polls every three seconds while processing.

Loitering applies to `person`, `pedestrian`, and `people` classes. It uses the bottom-center of each bounding box, a default 30-second history window, and a maximum displacement of 40 pixels from the first retained position. It emits at most one loitering alert per track ID per detector instance. These are image-space rules, not physical distance measurements.

A separate `RestrictedZoneDetector` supports polygon entry events in Python, but is disabled by default and is not included in the web analysis service. There is no active zone-drawing workflow in the frontend.

### Live webcam pipeline

The browser captures JPEG frames and sends them to `/api/live/detect`. The backend combines the local COCO YOLO11n model for common everyday objects, YOLO-World for open-vocabulary objects, a Hugging Face YOLO11n gun/knife detector, and contextual action/scene models. Live inference runs on CPU and does not assign track IDs or run loitering detection. Person-level language matches are review-only; gun/knife labels use object boxes from the specialist model or a high-confidence direct object match.

The threat policy combines open-vocabulary prompts with the specialist gun/knife detector and a temporal fight classifier. When overlapping knife and scissors prompts disagree, the stronger object-class match wins. Selected tools are treated as expected use only in confidently recognized contexts; unknown context remains a potential threat. Incident frames are saved under `backend/generated/threats/` and an email is attempted when SMTP environment variables are configured. Alert emails use plain, readable English and include the evidence image. Live alerts are returned to the browser; uploaded-video incidents also appear in the recorded-video events and alerts.

## Project structure

| Path | Responsibility |
| --- | --- |
| `frontend/src/App.tsx`, `main.tsx` | React entry point and page routing |
| `frontend/src/components/` | Navigation layout and webcam capture/detection panel |
| `frontend/src/pages/` | Dashboard, video analysis, live feeds, alerts, events, analytics, reports, and settings |
| `frontend/src/services/api.ts` | HTTP client and generated-file URLs |
| `frontend/src/types/index.ts` | TypeScript API response interfaces |
| `frontend/src/styles.css` | Dashboard styles and responsive layouts |
| `frontend/package.json`, `package-lock.json` | Frontend scripts and dependency declarations/lockfile |
| `frontend/vite.config.ts`, `tsconfig.json`, `index.html` | Build, TypeScript, and HTML entry configuration |
| `backend/app/main.py` | FastAPI app, routers, CORS, static files, and database initialization |
| `backend/app/api/` | Upload, analysis, report, event, alert, and live detection routes |
| `backend/app/services/` | Recorded-video orchestration and live threat/snapshot policy |
| `backend/app/repository.py`, `schemas.py` | MongoDB document operations and validated REST response schemas |
| `backend/app/database.py`, `config.py` | MongoDB Atlas lifecycle, indexes, and environment configuration |
| `backend/scripts/migrate_sqlite_to_mongodb.py` | Optional one-time migration of old SQLite metadata to Atlas |
| `ml/detection/` | Single-frame detection, video inference, and separate webcam detector |
| `ml/tracking/tracker.py` | Ultralytics tracking and structured track records |
| `ml/events/` | Event engine, loitering, and optional restricted-zone detector |
| `ml/utils/` | Environment configuration, geometry, and OpenCV video I/O |
| `ml/training/` | VisDrone preparation, training, and validation scripts; see current limitations below |
| `ml/evaluation/` | Detection counts, confidence summaries, and video processing timings |
| `ml/models/training_runs/visdrone_yolo11n/` | Historical training arguments and epoch metrics; generated plots are excluded |
| `outputs/evaluation/` | Small historical evaluation metrics |
| `tests/` | Geometry and event-rule unit tests |
| `run_demo.py` | End-to-end command-line demonstration |
| `requirements.txt`, `.gitignore` | Python dependencies and local/generated file exclusions |

## Local setup

Run the following commands in Bash/WSL from the project root unless a different directory is shown.

### Prerequisites

- Python 3.10 or newer for the type syntax used in the source.
- Node.js compatible with the frontend lockfile: `^20.19.0` or `>=22.12.0`, plus npm.
- Model weights and an OpenCV-readable video for recorded analysis; a browser webcam for live detection.

The working copy may have local threat checkpoints, but model weights and datasets are excluded from GitHub. A fresh clone needs the required model files placed in the documented paths. CPU is the default inference device.

### Install Python dependencies

```bash
python -m venv .venv
# Windows Git Bash:
source .venv/Scripts/activate
# Linux or WSL Python environment:
# source .venv/bin/activate
python -m pip install -r requirements.txt
```

### Configure MongoDB Atlas

The FastAPI service requires MongoDB Atlas at startup. Create an Atlas database user, allow your development machine's IP address in the project's Network Access list, and copy the Python connection string from Atlas. Create a root `.env` file yourself and add the settings below, replacing every placeholder. URL-encode special characters in the MongoDB username or password. Keep `.env` private; it is git-ignored. No environment template is committed. See MongoDB's [Atlas driver connection guide](https://www.mongodb.com/docs/atlas/driver-connection/) for the Atlas-side setup.

```dotenv
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-host>/?retryWrites=true&w=majority&appName=SentinelAI
MONGODB_DATABASE=sentinelai
MONGODB_SERVER_SELECTION_TIMEOUT_MS=8000
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

ALERT_EMAIL_TO=authority@example.edu
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USER=your-sending-account@gmail.com
SMTP_PASSWORD=your-google-app-password
SMTP_FROM=your-sending-account@gmail.com
```

For Gmail, `SMTP_PASSWORD` is an App Password created after enabling 2-Step Verification, not your regular account password. See [Google App Passwords](https://support.google.com/accounts/answer/185833). Use an authority address you are authorized to notify. The live monitor and recorded-video incidents attach an evidence image to a short plain-English email. The Settings page can send a test message after the backend starts.

The database stores video metadata, event documents, alerts, and ID counters. Uploaded video files and generated media remain in `backend/uploads/` and `backend/generated/`; large video files are not stored as MongoDB documents.

To preserve an older `backend/sentinel.db` SQLite database, run the idempotent migration after filling in `.env` and installing dependencies:

```bash
python backend/scripts/migrate_sqlite_to_mongodb.py
```

The migration preserves metadata IDs and does not upload video files; the media remain local at their recorded paths.

### Supply model weights

Recorded-video inference selects weights in this order:

1. The `MODEL_PATH` environment variable, if set.
2. `ml/models/training_runs/visdrone_yolo11n/weights/best.pt`, if present.
3. The local COCO checkpoint at `ml/models/threat/yolo11n.pt`.

To use an existing trained checkpoint:

```bash
export MODEL_PATH="/absolute/path/to/best.pt"
```

Recorded-video BoT-SORT tracking requires `lap`, which is included in `requirements.txt`. On Windows Git Bash, install it into the same Python user environment that starts Uvicorn if Ultralytics cannot install it automatically:

```bash
python -m pip install --user "lap>=0.5.12"
```

Model weights are not uploaded to GitHub. Download or provide these files locally before inference: `ml/models/threat/yolo11n.pt`, `yolov8s-worldv2.pt`, `gun_knife_yolo11n.pt`, and `fight_x3d_m.onnx`. The threat detector also needs `resnet18_places365.pth.tar`, `categories_places365.txt`, `threat_prompts.txt`, and `threat_vocab_embeddings.npz` in that directory. The gun/knife checkpoint is from [cosgun99/gun-knife-yolo11n](https://huggingface.co/cosgun99/gun-knife-yolo11n), under MIT license, pinned to revision `572728c`.

To download the specialist checkpoint from the project root:

```bash
curl -L "https://huggingface.co/cosgun99/gun-knife-yolo11n/resolve/572728c/best.pt" -o ml/models/threat/gun_knife_yolo11n.pt
```

The pretrained COCO model and the trained VisDrone model have different class vocabularies. Falling back to COCO does not reproduce the saved VisDrone evaluation results.

### Start the backend

With the virtual environment active, run from the project root:

```bash
cd backend
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

The same command works in Git Bash on Windows. Keep this terminal open while using the application.

- Backend status: `http://localhost:8000/`
- Interactive API documentation: `http://localhost:8000/docs`
- MongoDB Atlas connectivity is checked and collection indexes are created at startup. Missing credentials or Atlas access stops startup with a configuration error.

### Start the frontend

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite. The frontend uses `http://localhost:8000` as its API base by default. To override it, create `frontend/.env.local`:

```dotenv
VITE_API_BASE=http://localhost:8000
```

Restart Vite after changing this value. For a frontend build and local preview:

```bash
npm run build
npm run preview
```

The build script runs TypeScript checking before building into `frontend/dist/`. The FastAPI application serves generated analysis files, not the frontend build.

## Using the application

| Page | Current behavior |
| --- | --- |
| Video Analysis (`/analysis`) | Select a video, upload/analyze it, monitor status, inspect counts/events and annotated playback, or delete the video |
| Dashboard (`/dashboard`) | Latest selected video's summary plus recent database alerts |
| Live Feeds (`/live`) | Start/stop browser camera, inspect detection boxes and potential-threat alerts, open saved snapshots |
| Events (`/events`) | Events for the latest selected video |
| Alerts (`/alerts`) | Warning/critical events for the latest selected video |
| Analytics (`/analytics`) | Video metadata, expected-use scene context, and security event totals |
| Reports (`/reports`) | JSON report links and annotated video playback |
| Settings (`/settings`) | Configuration guidance and an SMTP test-email action; runtime values are edited in the root `.env` |

Recorded-video pages resolve the selected record against the paginated MongoDB video library. If its saved selection was deleted, pages use the newest available record; an empty library shows an empty state. No page requires a hard-coded video ID, and an unknown ID returns a normal `404` response.

For webcam use, allow camera access in a browser context that supports `getUserMedia` (normally localhost or HTTPS). The browser owns the camera and sends frames to the backend; the backend does not open a local camera device.

## Configuration

Backend settings are loaded from the root `.env` file by `backend/app/config.py`. ML inference settings continue to use environment variables read by `ml/utils/config.py`.

| Variable | Default / effect |
| --- | --- |
| `MODEL_PATH` | Explicit recorded-video checkpoint; otherwise trained checkpoint then COCO fallback as described above |
| `CONF_THRESHOLD` | `0.35`, recorded-video detection confidence |
| `IOU_THRESHOLD` | `0.45`, recorded-video inference IoU threshold |
| `DEVICE` | `cpu`, recorded-video inference device |
| `TRACKER_NAME` | `botsort.yaml` |
| `LOITERING_SECONDS` | `30.0` seconds |
| `LOITERING_DISTANCE` | `40.0` pixels |
| `DATA_DIR` | `<project>/data` |
| `OUTPUT_DIR` | `<project>/outputs`, for command-line output subdirectories |
| `MODELS_DIR` | `<project>/ml/models`; does not relocate the separately defined automatic trained-checkpoint path |
| `MONGODB_URI` | Required Atlas connection string; use the URI from the Atlas Connect dialog |
| `MONGODB_DATABASE` | `sentinelai` |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | `8000`, Atlas connection timeout |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` |
| `UPLOAD_DIR` | `<project>/backend/uploads` |
| `GENERATED_DIR` | `<project>/backend/generated`, served at `/generated` |
| `VITE_API_BASE` | Frontend-only API URL; default `http://localhost:8000` |

Threat model loading, scene context, incident snapshots, and email delivery are implemented in `backend/app/services/threat_detection_service.py`.

## API reference

Paths below are relative to the backend URL. Upload endpoints use multipart form data with a field named `file`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | Backend status and active database |
| POST | `/api/videos/upload` | Validate and store a video locally; create its Atlas metadata document (`201`) |
| GET | `/api/videos?skip=0&limit=20&status=completed` | Paginated video library; `status` is optional |
| GET | `/api/videos/{video_id}` | Fetch metadata and processing status |
| POST | `/api/videos/{video_id}/analyze` | Schedule analysis (`202`; `409` if already processing) |
| GET | `/api/videos/{video_id}/preview` | Return the first-frame JPEG preview |
| GET | `/api/videos/{video_id}/events` | Return video events in ascending video timestamp order |
| GET | `/api/videos/{video_id}/report` | Return the saved report, or a limited fallback summary |
| DELETE | `/api/videos/{video_id}` | Delete the record, related events/alerts, and associated files where possible; returns 409 while processing |
| GET | `/api/events?video_id=1&limit=200` | Filterable event query; `video_id` is optional |
| POST | `/api/alerts/test-email` | Send a real SMTP connectivity test to `ALERT_EMAIL_TO` |
| GET | `/api/alerts?video_id=1&limit=200` | Filterable alert query; `video_id` is optional |
| GET | `/api/live/health` | Live route availability; does not load or validate model weights |
| POST | `/api/live/detect` | Detect objects in one image and return threat/snapshot information |
| GET | `/generated/{path}` | Serve generated videos, JSON files, previews, and snapshots |

Errors use FastAPI's JSON `{"detail":"..."}` shape. Validation errors return `422`, missing records return `404`, unsupported video types return `415`, Atlas operation failures return `503`, and SMTP test failures return `502`. Interactive schemas are available at `/docs`. API and network errors are shown as React-Toastify notifications.

For example, upload a video and use the returned `id` in the subsequent requests:

```bash
curl -F 'file=@/absolute/path/to/video.mp4' http://localhost:8000/api/videos/upload
curl -X POST http://localhost:8000/api/videos/1/analyze
curl http://localhost:8000/api/videos/1
curl http://localhost:8000/api/videos/1/report
```

Event timestamps are seconds from the beginning of their source video, not wall-clock event times. Global alert/event ordering therefore does not represent chronology across different videos.

## Command-line workflows

With the Python environment active, run from the project root:

```bash
# Detection, then a separate tracking/event pass; prints a summary.
python run_demo.py --video /absolute/path/to/video.mp4

# Detection only; annotated video and per-frame JSON.
python -m ml.detection.inference --video /absolute/path/to/video.mp4

# Tracking; annotated video and track-observation JSON.
python -m ml.tracking.tracker --video /absolute/path/to/video.mp4

# Tracking plus event rules; annotated video and event JSON.
python -m ml.events.event_engine --video /absolute/path/to/video.mp4

# Detection/tracking/event counts and combined processing timing.
python -m ml.evaluation.evaluate_video --video /absolute/path/to/video.mp4
```

The standalone tools write files and print results; they do not register videos or events in the web application's database. Default filenames are reused, so subsequent runs can overwrite earlier outputs. The demo and video evaluator run detection and tracking separately, making two inference passes.

## Data and generated outputs

| Producer | Default output |
| --- | --- |
| Video upload | `backend/uploads/<original filename>` and `backend/generated/<id>_preview.jpg` |
| Web analysis | `backend/generated/<id>_annotated.mp4`, `<id>_events.json`, and `<id>_report.json` |
| Live threat policy | `backend/generated/threats/threat_<timestamp>_<object>_<confidence>.jpg` |
| Demo | `outputs/tracking/demo_tracked.mp4`, `demo_tracks.csv`, and `outputs/events/demo_events.json` |
| Detection CLI | `outputs/detection/annotated.mp4` and `detections.json` |
| Tracking CLI | `outputs/tracking/tracked.mp4` and `tracks.json` |
| Event CLI | `outputs/tracking/annotated_tracked.mp4` and `outputs/events/events.json` |

Reports contain video dimensions/timing, unique track counts, per-class unique tracks and observations, person/vehicle summaries, event counts, totals, and generated-file URLs. A **track observation** is one tracked object in one frame; a **unique track** is a distinct tracker ID. Neither is a guaranteed count of distinct real-world identities. Detection-only class totals count repeated detections across frames.

The `.gitignore` excludes model weights, video files, database files, datasets, screenshots, frontend dependencies, runtime outputs, and generated training plots. Small evaluation summaries and training CSV/YAML metadata remain available as historical artifacts.

## Training and evaluation

The training workflow targets **VisDrone2019-VID, Task 2: Object Detection in Videos**. See the [official VisDrone dataset page](https://github.com/VisDrone/VisDrone-Dataset) for data access. Dataset files are not included in this repository. The intended ten classes are pedestrian, people, bicycle, car, van, truck, tricycle, awning-tricycle, bus, and motor.

The training modules implement the following intended workflow:

1. `prepare_visdrone.py` reads sequence images and per-sequence annotations, excludes ignored boxes/categories, and writes sampled YOLO images/labels plus dataset YAML. It supports pilot, full, frame-stride, sequence-limit, and image-limit options.
2. `train.py` fine-tunes YOLO11n and copies the best checkpoint to a configured destination.
3. `evaluate.py` validates a checkpoint and saves precision, recall, mAP, and timing results; it also has optional baseline comparison and test-video modes.

**These three entry points currently reference configuration constants missing from `ml/utils/config.py`, so they are not runnable as supplied.** Missing settings include VisDrone split paths and category mappings, `VISDRONE_DATASET_YAML`, training defaults, `TRAINING_RUNS_DIR`, `TRAINED_MODEL_PATH`, and `EVAL_OUTPUT_DIR`. Restore those definitions before attempting dataset preparation, training, or validation. Passing command-line flags alone does not fix defaults that are accessed before argument parsing.

Saved results in [trained_model_metrics.json](outputs/evaluation/trained_model_metrics.json) report:

| Metric | Saved value |
| --- | --- |
| Precision | 0.3395 |
| Recall | 0.3497 |
| mAP@0.50 | 0.2788 |
| mAP@0.50:0.95 | 0.1373 |
| Inference time per image | 16.38 ms |

These are historical artifacts, not results reproduced by this README update or a live-camera speed guarantee. Their model/dataset paths refer to a previous Windows workspace. The saved training arguments specify 10 epochs, image size 640, batch size 8, and CPU execution; the CSV contains ten epochs. Its final-epoch metrics differ from the separate validation JSON, so the two should not be treated as the same measurement.

A COCO checkpoint uses 80 classes while this VisDrone setup uses 10; a direct comparison requires compatible class mapping and evaluation. `ml/evaluation/evaluate_video.py` provides counts and timing rather than ground-truth accuracy or tracking-quality metrics.

## Tests and known limitations

Run the existing unit tests from the project root:

```bash
python -m pytest -q
```

The suite covers geometry helpers, stationary/moving loitering behavior, and restricted-zone entry. One known mismatch is `test_restricted_zone_fires_once_on_entry`: the test constructs the detector without `enabled=True`, while the detector defaults to disabled.

Other current limitations relevant to running the project:

- Training configuration is incomplete, and model weights/data must be supplied separately.
- Live object detection covers common COCO categories, not every possible object. Threat model output is advisory and needs operator review.
- Videos are written with OpenCV's `mp4v` codec. If a browser cannot play an output, check it in a local video player; browser-compatible transcoding is not implemented.
- Uploaded files retain their original filenames, so repeated names can overwrite an earlier upload. Filename sanitization, upload size enforcement, authentication, and access control are not implemented. CORS origins are configured with `CORS_ORIGINS`.
- Analysis uses in-process background tasks, without a durable job queue or restart recovery. Frames are streamed, but track/event/detection records accumulate in memory, so long videos still increase memory usage.

The frontend build and Python syntax can be checked locally. A real webcam session and SMTP delivery need to be verified on the computer running the application.
# Context-aware threat detection (local models)

The threat path runs locally on uploaded video frames and frames sent by the live webcam page. It uses a promptable YOLO-World detector with vocabulary in `ml/models/threat/threat_prompts.txt`, a Places365 scene classifier, and an X3D fight classifier. The starter vocabulary covers firearms, blades, scissors, blunt tools that can be weapons, explosives, and several violent actions. Knife/scissors detections are suppressed only in a confidently recognized food-preparation/dining scene; selected everyday tools are suppressed in expected work/sport scenes. Unknown context remains a potential threat for review. The prompt list is configurable but finite and cannot guarantee detection of every harmful object or action. New prompts need regenerated embeddings and validation on representative footage. Detections from the low-light sample video showed why human review is required.

Models are stored in `ml/models/threat/`; large checkpoints are ignored by Git. They come from [Ultralytics YOLO-World](https://docs.ultralytics.com/models/yolo-world), [Arystank01/fight-detection-x3d](https://huggingface.co/Arystank01/fight-detection-x3d), and the [Places365 project](https://github.com/CSAILVision/places365). Precomputed class embeddings let the backend run without loading the large text encoder. To change prompts, edit `threat_prompts.txt` and run `python ml/models/threat/build_vocabulary.py`; this build step may download the text encoder. These checkpoints are for demonstration and review, not a safety-certified system.

For email alerts, set `ALERT_EMAIL_TO` (the authority/HOD recipient) and `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in the root `.env`, then restart the backend. Gmail uses `smtp.gmail.com`, port `587`, and `starttls`; `SMTP_USER` and `SMTP_FROM` are your Gmail address, while `SMTP_PASSWORD` is a Google App Password (not your normal account password). Enable 2-Step Verification, then create an App Password in the Google Account App Passwords page: [Google App Passwords help](https://support.google.com/accounts/answer/185833). Gmail SMTP settings are documented [here](https://support.google.com/mail/answer/7104828). If copied in Google’s grouped format, the backend strips spaces from the app password automatically. For Google Workspace accounts, an administrator may need to allow SMTP access. Never commit or share the app password.

The Settings page has **Send test email**, which calls `POST /api/alerts/test-email` and sends a real connectivity message to `ALERT_EMAIL_TO`. Once configured, each recorded or live potential incident triggers a short plain-English email with a captured evidence image attached. If SMTP is not configured or delivery fails, the snapshot is still saved under `backend/generated/threats/`, and the backend logs the failure. Repeated detections of the same label/source are limited to one snapshot/email every 15 seconds.

For a CPU-only Linux setup, install CPU PyTorch first, then the project requirements:

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python --index-url https://download.pytorch.org/whl/cpu 'torch==2.9.1+cpu' 'torchvision==0.24.1+cpu'
uv pip install --python .venv/bin/python -r requirements.txt
uv run --python .venv/bin/python --directory backend uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The live webcam is captured by the browser and submitted as frames to `/api/live/detect`; the backend does not open the laptop camera device directly. This lets the browser use the laptop's built-in camera after the user grants camera permission.
