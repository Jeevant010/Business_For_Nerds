# ScholarDive / Business For Nerds — Publishing & Auto-Scheduler Guide

You have **5,200 ready-to-post items** across 60 days inside `monthly_queue/` (`youtube`: 817, `instagram`: 1,339, `linkedin`: 1,269, `x`: 992, `tiktok`: 541, `owned-web`: 242). Because all 5,200 items sit in `day_01/post_XXXX/` folders mixed across platforms, browsing those raw folders manually is slow.

Do **not** post ~86 items per day on day one — fresh brand accounts get throttled for spam. Instead, publish **2–3 curated items per channel per day**, prioritized automatically from flagship documentaries down to posters (`flagship_film` → `zoom_spotlight` → `anim_video` → `carousel_5slide` → `kinetic_trap` → `poster_*`). At 3/day per platform, these 5,200 posts fuel months of daily distribution.

---

## Option 1 — Fastest Today (No API Approvals): Export Channel Folders + Bulk Scheduler CSVs

Use `bundle:export` to reorganize any day range into clean per-platform folders plus ready-to-import CSV sheets for schedulers (Metricool, Buffer, Publer, YouTube Studio). Media files are **hardlinked** (zero extra disk usage).

```bash
# Export Days 1–7, capped at 3 top-variety posts per channel per day
npm run bundle:export -- --days=1-7 --per-channel=3
```

Default output path: `./products/scholardive/exports/week_01/` (or `--out=<custom-path>`):

```text
exports/week_01/
├── README_UPLOAD.md
├── by_channel/
│   ├── youtube/
│   │   ├── videos/          # MP4 + *_COPY.txt (title, description, tags, first comment)
│   │   └── thumbnails/      # Matching PNG thumbnails
│   ├── instagram/
│   │   ├── videos/          # 9:16 Reels + *_COPY.txt
│   │   ├── carousels/       # Numbered slide_1..5.png + CAPTION.txt
│   │   └── posters/         # Single-image PNGs + *_COPY.txt
│   ├── linkedin/
│   ├── tiktok/
│   ├── x/
│   └── owned-web/
└── schedulers/
    ├── metricool_bulk.csv       # Metricool / Publer / generic bulk import
    ├── buffer_bulk.csv          # Buffer-compatible text, channel, time, media, first comment
    ├── youtube_upload_sheet.csv # YouTube Studio metadata + video/thumb filenames
    └── export_manifest.json     # Full structured batch JSON
```

### Importing CSVs that need public HTTPS URLs (e.g. Metricool)
1. Terminal 1 — start the local read-only media server (exposes **only** `.mp4` and `.png` files inside `CONTENT_MONTHLY_DIR`, returning `404` on `.json`/`.csv`):
   ```bash
   npm run bundle:serve -- --port=8787
   ```
2. Terminal 2 — expose that local port via a temporary HTTPS tunnel (for example Cloudflare Quick Tunnel):
   ```bash
   cloudflared tunnel --url http://127.0.0.1:8787
   ```
3. Re-export the CSV with `--public-url=` set to that tunnel HTTPS URL:
   ```bash
   npm run bundle:export -- --days=1-7 --per-channel=3 --public-url=https://YOUR-TUNNEL.trycloudflare.com
   ```
4. Upload `schedulers/metricool_bulk.csv` or `schedulers/buffer_bulk.csv` into your scheduler tool. Leave `bundle:serve` + the tunnel up until the scheduler finishes fetching the scheduled media (or host the exported MP4/PNG files on S3/R2/GCS and point `--public-url=` at your bucket).

---

## Option 2 — One-Webhook Auto-Poster (n8n, Make, Postiz, Zapier)

If you prefer connecting YouTube, Instagram, LinkedIn, X, and TikTok OAuth once inside an automation hub instead of managing 5 separate developer apps in `.env`:

1. Set these keys in `.env`:
   ```dotenv
   PUBLISH_DRY_RUN=false
   SCHEDULER_WEBHOOK_URL=https://your-n8n-or-make-webhook-url
   SCHEDULER_WEBHOOK_SECRET=optional-shared-secret
   MEDIA_PUBLIC_BASE_URL=https://YOUR-PUBLIC-MEDIA-URL
   ```
   *(Direct keys always win per channel when configured; any channel missing its own API keys automatically falls back to `SCHEDULER_WEBHOOK_URL`.)*
2. Preview first (safe dry-run, uploads nothing):
   ```bash
   npm run bundle:publish -- --day=1 --limit=6
   ```
3. Publish a batch live (requires **both** `PUBLISH_DRY_RUN=false` in `.env` **and** `--live` on the CLI):
   ```bash
   npm run bundle:publish -- --day=1 --limit=6 --delay-ms=2000 --live
   ```

Every published item is recorded by `postId` in `data/runtime/published_posts.json` so re-running never double-posts the same item.

---

## Option 3 — Direct Platform APIs (Zero Third-Party Scheduler Fee)

Fill the credentials in `.env` for the channels you want the Node runner (`src/channels/adapters/social.ts`) to upload directly via built-in `fetch`:

| Channel | Required `.env` keys | Notes |
| --- | --- | --- |
| **YouTube** | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN` | Optional `YOUTUBE_PRIVACY_STATUS=public` (default `public`). Uploads `.mp4` via resumable upload + attaches thumbnail PNG. |
| **LinkedIn** | `LINKEDIN_ACCESS_TOKEN`, `LINKEDIN_ORGANIZATION_ID` | Supports `urn:li:organization:...` or numeric org ID (or `urn:li:person:...`). |
| **Instagram** | `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ACCOUNT_ID`, `MEDIA_PUBLIC_BASE_URL` | Meta Graph API v21.0 pulls Reels/Carousels/Images from `MEDIA_PUBLIC_BASE_URL` (run `bundle:serve` + tunnel or upload to cloud storage). |
| **X (Twitter)** | `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET` | Chunked OAuth 1.0a upload (`INIT`/`APPEND`/`FINALIZE`/`STATUS`) + v2 tweet create. |
| **TikTok** | `TIKTOK_ACCESS_TOKEN` | TikTok Content Posting API v2 `FILE_UPLOAD` binary PUT. *(Client keys `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` are stored for OAuth setup.)* |
| **Owned Web** | `OWNED_WEBHOOK_URL`, optional `OWNED_API_KEY` | JSON POST with Bearer token if `OWNED_API_KEY` is set. |

After adding keys, set `PUBLISH_DRY_RUN=false` in `.env`, preview with dry-run, then run with `--live`:

```bash
# Example: upload 2 YouTube videos from Day 1
npm run bundle:publish -- --day=1 --channel=youtube --limit=2 --live

# Daily cron example (Linux crontab -e): post 3 screened items across allowed channels at 09:00 IST
0 9 * * * cd /home/jeevant/Desktop/Business_For_Nerds && npm run bundle:publish -- --limit=3 --delay-ms=3000 --live >> data/runtime/publish_cron.log 2>&1
```

---

## CLI Reference

| Command | Purpose | Key Flags |
| --- | --- | --- |
| `npm run bundle:queue` | Inspect policy-screened posts | `--day=N`, `--limit=20`, `--out=<dir>` |
| `npm run bundle:export` | Export hardlinked `by_channel/` folders + CSVs | `--day=N` or `--days=1-7`, `--per-channel=3`, `--out=<dir>`, `--public-url=<url>` |
| `npm run bundle:publish` | Publish or dry-run a batch from `monthly_manifest.json` | `--day=N` or `--days=1-7`, `--channel=<ch>`, `--kind=<k>`, `--limit=6`, `--delay-ms=1500`, `--live`, `--dry-run` |
| `npm run bundle:serve` | Read-only local `.mp4`/`.png` HTTP server | `--port=8787` |

**Safety guardrails stay active on every command:**
- Live posting stays locked unless **both** `PUBLISH_DRY_RUN=false` (`.env`) and `--live` (CLI) are enabled.
- `ALLOW_DB_SEEDING=false` and `BLOCKED_CONTENT_KEYWORDS` prevent internal/admin content from ever leaving the queue.
