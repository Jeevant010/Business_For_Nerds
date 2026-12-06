# Roadmap

## Phase 1 - Starter (this repo)

- [x] Domain model for products, briefs, jobs, assets, channels
- [x] Mock content generation pipeline
- [x] Mock video manifest generation
- [x] Channel adapter interface
- [x] Social + owned channel stubs
- [x] Local JSON job store
- [x] Demo CLI flow

## Phase 2 - Real integrations

- [ ] LLM provider integration (OpenAI/Anthropic/local) behind `ContentGenerator`
- [ ] Prompt templates per format/channel with brand guardrails
- [ ] Real video pipeline (Remotion/FFmpeg or external video API)
- [ ] Media storage (S3/R2/GCS) and signed URLs
- [ ] OAuth and posting integrations for X, LinkedIn, Instagram, YouTube, TikTok
- [ ] Owned channel integrations: app CMS/DB + website/webhook

## Phase 3 - Product features

- [ ] Web UI/dashboard for briefs, approvals, calendar, and analytics
- [ ] Approval workflow: draft -> review -> approve -> schedule -> publish
- [ ] Scheduling/queue (BullMQ/Temporal/Cron) with retries and rate-limit handling
- [ ] Brand kit: voice, fonts, colors, logo, do/don't rules
- [ ] Content repurposing: one long video -> clips, posts, threads, blog
- [ ] Performance feedback loop: pull metrics and adapt future generation

## Phase 4 - Automation & scale

- [ ] Multi-product/multi-brand workspaces
- [ ] Team roles and permissions
- [ ] A/B testing for hooks/captions/thumbnails
- [ ] Policy/compliance checks before publishing
- [ ] Observability: job tracing, cost tracking, provider health
- [ ] Human-in-the-loop escalation for failed or sensitive posts
