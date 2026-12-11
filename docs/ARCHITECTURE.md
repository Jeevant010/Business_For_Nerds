# Architecture

## Goal

Business For Nerds is a product-agnostic content automation framework for product-led companies worldwide. It turns a product profile and content brief into channel-ready assets (script, captions, storyboard, video assets/manifests), screens them against safety policies, and publishes them to social and owned channels from one pipeline.

## High-level flow

```text
Product Profile + Content Brief
              |
              v
       Content Guard (channel allowlist + blocked keywords)
              |
              v
      Content Orchestrator
      /        |         \
     v         v          v
Generation   Video      Storage
(script,   (manifest /  (jobs, assets,
captions,   catalog)     publish logs)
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
- `src/core/content-guard.ts` - Pre-publish policy screening (`ALLOWED_PUBLISH_CHANNELS` and `BLOCKED_CONTENT_KEYWORDS`).
- `src/core/orchestrator.ts` - Main workflow: validate -> generate -> media -> publish/dry-run -> persist.
- `src/generation/` - Content generation (`MockContentGenerator` and `ProductCatalogContentGenerator`); swap or extend with your LLM provider.
- `src/video/` - Video generation and local bundle binding (`MockVideoGenerator`, `ProductCatalogVideoGenerator`, and `product-bundle.ts`); swap with Remotion/FFmpeg/provider API.
- `src/channels/` - Channel adapters and registry. Each adapter implements `publish()`.
- `src/publishing/` - Publisher that fans out a job to selected channel adapters.
- `src/storage/` - Persistence. Starter uses local JSON file storage (`JsonJobStore`); replace with Postgres/SQLite/CMS.
- `src/config/` - Environment/config and safety-guardrail loading (`loadConfig`).

## Job lifecycle

1. **Draft** - Job created from product + brief after channel allowlist & keyword checks.
2. **Generated** - Script/captions/storyboard created and screened against blocked keywords.
3. **Media ready** - Video/image assets or render manifests attached.
4. **Published/Skipped/Failed** - Per-channel publish results recorded (`PUBLISH_DRY_RUN=true` records safe `skipped` results).

## Design principles

- **Adapter boundaries** - Generation, video, storage, and channels are replaceable interfaces.
- **Privacy by default** - Company-specific bundles (`products/`), runtime data (`data/runtime/`), credentials (`.env`), and auth artifacts are gitignored so proprietary assets never leave your local environment.
- **Channel-aware assets** - Base content plus per-channel aspect ratio (`16:9` / `9:16`) and caption variants.
- **Owned + social parity** - Owned app/web are first-class channels alongside social platforms.
- **Auditability** - Every job stores generated assets and publish results.
- **Safe defaults** - Mock providers and `PUBLISH_DRY_RUN=true` let the pipeline run locally without credentials or accidental posts.
