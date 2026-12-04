# Business For Nerds

AI-powered content automation starter for showing off your product/app with generated content and automated publishing.

This repo is a **starter implementation**: it models the core pipeline, runs locally with mock providers, and gives you clear adapter boundaries for plugging in real AI, video, and social/owned-channel integrations.

## What it does

- Takes a **product profile** + **content brief**
- Generates channel-ready assets: script, captions, storyboard
- Creates a **video manifest** (mock video render step)
- Publishes through channel adapters to:
  - Social: X, LinkedIn, Instagram, YouTube, TikTok
  - Owned: in-app feed, owned web/webhook
- Stores jobs and publish results locally as JSON

## Quick start

```bash
npm install
cp .env.example .env
npm run demo
```

The demo runs an end-to-end mock flow and prints the job result.

## Commands

```bash
npm run dev -- demo   # generate + publish demo job
npm run dev -- list   # list stored jobs
npm run typecheck     # TypeScript checks
```

## Project structure

```text
.
├── docs/
│   ├── ARCHITECTURE.md
│   └── ROADMAP.md
├── data/
│   └── examples/
├── src/
│   ├── channels/        # social + owned adapters
│   ├── config/          # env/config loading
│   ├── core/            # domain types + orchestrator
│   ├── generation/      # AI/content generation
│   ├── publishing/      # publish fan-out
│   ├── storage/         # job persistence
│   └── video/           # video generation/render
└── .env.example
```

## How to extend

1. **Real AI generation**: implement `ContentGenerator` in `src/generation/` using your LLM provider.
2. **Real video**: implement `VideoGenerator` in `src/video/` (Remotion/FFmpeg/Runway/Pika/etc.).
3. **Real publishing**: replace stubbed adapter logic in `src/channels/adapters/`.
4. **Persistence**: swap `JsonJobStore` for Postgres/SQLite/CMS.
5. **App integration**: expose orchestrator via API/queue and connect your app's UI.

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)

## License

MIT - see [LICENSE](LICENSE).
