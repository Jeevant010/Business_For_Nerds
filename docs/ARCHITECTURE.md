# Architecture

## Goal

Business For Nerds is a content automation system for product-led businesses. It turns a product profile and content brief into channel-ready assets (script, captions, storyboard, video manifest) and publishes them to social and owned channels from one pipeline.

## High-level flow

```text
Product Profile + Content Brief
              |
              v
      Content Orchestrator
      /        |         \
     v         v          v
Generation   Video      Storage
(script,   (manifest /  (jobs, assets,
captions,   render job)  publish logs)
storyboard)     |          |
      \         v          /
       \--> Publish Engine <--
                 |
        -----------------------
        |          |          |
    Social      Owned App   Owned Web
   adapters      adapter     adapter
```

## Modules

- `src/core/types.ts` - Domain model: products, briefs, jobs, assets, channels, publish results.
- `src/core/orchestrator.ts` - Main workflow: generate -> media -> publish -> persist.
- `src/generation/` - AI/content generation. `MockContentGenerator` is the default; swap with LLM provider.
- `src/video/` - Video generation/rendering. `MockVideoGenerator` writes a render manifest; replace with Remotion/FFmpeg/provider API.
- `src/channels/` - Channel adapters and registry. Each adapter implements `publish()`.
- `src/publishing/` - Publisher that fans out a job to selected channel adapters.
- `src/storage/` - Persistence. Starter uses JSON file storage; replace with Postgres/SQLite/CMS.
- `src/config/` - Environment/config loading.

## Job lifecycle

1. **Draft** - Job created from product + brief.
2. **Generated** - Script/captions/storyboard created.
3. **Media ready** - Video/image assets created or render job attached.
4. **Published/Failed** - Per-channel publish results recorded.

## Design principles

- **Adapter boundaries** - Generation, video, storage, and channels are replaceable interfaces.
- **Channel-aware assets** - Base content plus per-channel caption variants.
- **Owned + social parity** - Owned app/web are first-class channels, not afterthoughts.
- **Auditability** - Every job stores assets and publish results.
- **Safe defaults** - Mock providers let the pipeline run locally without credentials.
