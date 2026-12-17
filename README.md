# RAKSHA-VMS working model

Real-time hazard alerts for safer night driving: a live, multi-device model of the RAKSHA-VMS system.

- **Control centre** (`#control`): hazards come in from permits, police, toll kiosk staff, sensors and driver reports. Duplicate reports are fused, a severity engine suggests Caution / Warning / Critical, and the operator publishes to VMS boards, phones and FM.
- **VMS board** (`#board`): an LED gantry sign for any of the four gantries on the 60 km demo stretch of NH-45. Open it full screen on a TV.
- **Driver app** (`#driver`): a night dashcam view of a simulated car. It gets geofenced alerts with voice, passes the gantries showing their live messages, and can report hazards.
- **How to demo** (`#how`): the three-screen demo script and the rules the model uses.

## Deploy on Vercel

1. Import this repository in Vercel (Add New → Project). No build settings are needed.
2. For reliable sync between devices, open the project's **Storage** tab and add **Upstash Redis** (free plan) from the Marketplace, connected to this project. It adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`). Redeploy once after connecting it.
3. Without Redis the app still runs, but shared data lives in the serverless function's memory and can vanish whenever Vercel restarts it. The status in the top bar says which one is in use.

## How it works

- `index.html`: the whole app (no build step, no dependencies).
- `api/db.js`: a Vercel serverless function. `GET /api/db` returns all shared state; `POST /api/db` with `{ op: "put" | "del" | "wipe", col, id, data }` changes it. Every client polls about once a second.
- The API has no login: anyone with the link can add or clear hazards. That is fine for a demo; don't put real personal data in it.
