# Business For Nerds

An open-source, product-agnostic content automation framework for generating, screening, and publishing product marketing content across global social and owned channels.

Any company, team, or creator can plug in their own product profile, media catalog, language preferences, and channel adapters while keeping proprietary brand assets, credentials, and generated queues private on their local machine.

## What it does

- Takes a **product profile** and **content brief** (any industry, region, or language)
- Generates channel-ready assets: scripts, per-channel captions, storyboards, and video manifests
- Optionally binds to a local **product bundle** (`products/<your-product>/`) with pre-rendered or scripted media catalogs
- Enforces **safety guardrails** before any job or queue item can be published:
  - `PUBLISH_DRY_RUN=true` by default so nothing posts externally until explicitly enabled
  - `ALLOW_DB_SEEDING=false` hard-locked to protect production databases
  - `ALLOWED_PUBLISH_CHANNELS` channel allowlist
  - `BLOCKED_CONTENT_KEYWORDS` filter to block internal routes, credentials, or sensitive terms
- Fans out through channel adapters to:
  - **Social:** X, LinkedIn, Instagram, YouTube, TikTok
  - **Owned:** in-app feed (`owned-app`), owned website/webhook (`owned-web`)
- Persists jobs, assets, and publish logs locally as JSON under `data/runtime/`

## Quick start

```bash
npm install
cp .env.example .env
npm run demo
```

The demo runs an end-to-end local flow with mock providers (no API keys or external accounts required) and writes job state to `data/runtime/jobs.json`.

## Commands

```bash
npm run demo                 # run end-to-end mock content job
npm run list                 # list stored local jobs
npm run bundle:list          # inspect videos in PRODUCT_BUNDLE_DIR/catalog.json
npm run bundle:sync          # create + route per-channel jobs from PRODUCT_BUNDLE_DIR/profile.json
npm run bundle:render:16x9   # run local 16:9 Python/FFmpeg render pipeline (if present in bundle)
npm run bundle:render:9x16   # run local 9:16 Python/FFmpeg render pipeline (if present in bundle)
npm run bundle:overnight     # run batch content factory inside PRODUCT_BUNDLE_DIR
npm run bundle:queue         # inspect policy-screened monthly_manifest.json queue
npm run bundle:export        # organize screened assets by channel + scheduler CSVs
npm run bundle:publish       # publish queue batch via direct APIs or webhook relay
npm run bundle:serve         # start read-only local HTTP server for .mp4/.png assets
npm run typecheck            # run TypeScript type checks
```

## Privacy & Git Security

This repository is designed so proprietary company data never leaks to GitHub:

- `products/` is **gitignored** — keep your company's brand profiles, videos, voiceovers, custom render scripts, and generated queues strictly local under `products/<your-product>/`.
- `.env`, `.env.*` (except `.env.example`), `auth_*.json`, `*cookies*.json`, `credentials*.json`, `*.pem`, and `*.key` are **gitignored**.
- `data/runtime/`, logs (`*.log`, `nohup.out`), temporary files (`*.tmp`), Python caches (`__pycache__/`, `.venv/`), and `node_modules/` are **gitignored**.

## Using Your Own Product Bundle (Local Only)

1. Create a local folder (never tracked by git), e.g. `products/my-product/`.
2. Add `profile.json` (matching `ProductProfile` + `briefs[]` in `src/core/types.ts` and `data/examples/`) and `catalog.json` (matching `ProductCatalog` in `src/video/product-bundle.ts`).
3. Configure `.env`:
   ```dotenv
   AI_PROVIDER=product-catalog
   VIDEO_PROVIDER=catalog
   PRODUCT_BUNDLE_DIR=./products/my-product
   CONTENT_MONTHLY_DIR=./data/runtime/monthly_queue
   CONTENT_LANGUAGE=en
   ```
4. Run `npm run bundle:list` and `npm run bundle:sync`.

## Project structure

```text
.
├── docs/
│   ├── ARCHITECTURE.md
│   └── ROADMAP.md
├── data/
│   └── examples/          # generic example product & brief JSON schemas
├── scripts/
│   └── run_overnight.sh   # optional batch runner targeting PRODUCT_BUNDLE_DIR
├── src/
│   ├── channels/          # social + owned channel adapters
│   ├── config/            # environment/config & guardrail loading
│   ├── core/              # domain types, content-guard, orchestrator
│   ├── generation/        # mock & product-catalog content generators
│   ├── publishing/        # channel fan-out publisher
│   ├── storage/           # local JSON job persistence
│   └── video/             # mock & product-bundle video generators
├── .env.example
└── .gitignore
```

## How to extend

1. **Real AI generation**: implement `ContentGenerator` in `src/generation/` using your LLM provider.
2. **Real video**: implement `VideoGenerator` in `src/video/` (Remotion, FFmpeg, external video API, or local bundle scripts).
3. **Real publishing**: replace stubbed adapter logic in `src/channels/adapters/`.
4. **Persistence**: swap `JsonJobStore` in `src/storage/` for Postgres, SQLite, or your CMS.
5. **App integration**: expose `ContentOrchestrator` via an API/queue and connect your internal UI.

## Docs

- [Publishing Guide](PUBLISHING_GUIDE.md) — Bulk scheduler CSV export, webhook automation, and direct API setup
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)

## License

MIT - see [LICENSE](LICENSE).
