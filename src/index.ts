import path from "node:path";
import { loadConfig } from "./config/env.js";
import { filterAllowedChannels, validatePostableCopy } from "./core/content-guard.js";
import { ContentOrchestrator } from "./core/orchestrator.js";
import type { ChannelId, ContentBrief, ProductProfile } from "./core/types.js";
import { exportChannelBundles } from "./publishing/export-organizer.js";
import { publishMonthlyQueue, startReadOnlyMediaServer } from "./publishing/queue-publisher.js";
import { loadMonthlyManifest, loadProductBundle, runMonthlyFactory, runPythonPipelineRender } from "./video/product-bundle.js";

const demoProduct: ProductProfile = {
  id: "product_demo",
  name: "Acme Automate",
  description: "An app that automates repetitive business workflows and content operations.",
  audience: ["founders", "small teams", "marketers"],
  valueProps: [
    "Turn one idea into channel-ready content",
    "Generate scripts, captions, and video manifests automatically",
    "Publish to social and owned channels from one pipeline",
  ],
  tone: "confident, clear, practical",
  goals: ["Show product value", "Drive signups", "Build trust through consistent posting"],
};

const demoBrief: Omit<ContentBrief, "id" | "productId"> = {
  topic: "Automate your product launch content",
  angle: "Teams waste hours repurposing the same update for every channel.",
  format: "short-form-video",
  targetChannels: ["x", "linkedin", "instagram", "youtube", "tiktok", "owned-app", "owned-web"],
  callToAction: "Start your free trial",
};

function readArg(prefix: string): string | undefined {
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length);
}

function parseDayRange(defaultStart = 1, defaultEnd = 7): { dayStart: number; dayEnd: number } {
  const single = readArg("--day=");
  if (single) {
    const d = Number(single);
    return { dayStart: d, dayEnd: d };
  }
  const range = readArg("--days=");
  if (range) {
    const parts = range.split("-").map((s) => Number(s.trim()));
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return { dayStart: parts[0], dayEnd: parts[1] };
    }
    if (parts.length === 1 && Number.isFinite(parts[0])) {
      return { dayStart: parts[0], dayEnd: parts[0] };
    }
  }
  return { dayStart: defaultStart, dayEnd: defaultEnd };
}

async function main(): Promise<void> {
  const [command = "demo"] = process.argv.slice(2);
  const config = loadConfig();
  const orchestrator = new ContentOrchestrator(config);

  if (command === "demo") {
    const job = await orchestrator.runDemo(demoProduct, demoBrief);
    console.log(JSON.stringify({
      app: config.appName,
      jobId: job.id,
      status: job.status,
      assets: job.assets.map((a) => ({ type: a.type, channel: a.channel, content: a.content })),
      publishResults: job.publishResults,
      dataDir: config.dataDir,
    }, null, 2));
    return;
  }

  if (command === "list") {
    const jobs = await orchestrator.listJobs();
    console.log(JSON.stringify(jobs, null, 2));
    return;
  }

  if (command === "bundle:list") {
    const bundleDir = readArg("--bundle=") ?? config.bundleDir;
    const { catalog } = await loadProductBundle(bundleDir);
    const langFlag = readArg("--lang=");
    const groupFlag = readArg("--group=");
    const filtered = catalog.videos.filter(
      (v) =>
        (!langFlag || v.language.toLowerCase() === langFlag.toLowerCase()) &&
        (!groupFlag || v.group === groupFlag),
    );
    console.log(
      JSON.stringify(
        {
          bundleDir,
          totalMatched: filtered.length,
          groups: catalog.groups,
          videos: filtered.map((v) => ({
            id: v.id,
            group: v.group,
            language: v.language,
            aspectRatio: v.aspectRatio,
            durationSeconds: v.durationSeconds,
            relativePath: v.relativePath,
            recommendedChannels: v.recommendedChannels,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "bundle:sync") {
    const bundleDir = readArg("--bundle=") ?? config.bundleDir;
    const language = readArg("--lang=") ?? config.defaultLanguage;
    const { profile } = await loadProductBundle(bundleDir);
    const synced = [];
    for (const brief of profile.briefs) {
      const job = await orchestrator.createJob(profile.product, brief, { language });
      const published = await orchestrator.publishJob(job.id);
      synced.push({
        jobId: published.id,
        briefId: brief.id,
        topic: brief.topic,
        language,
        status: published.status,
        videoAssets: published.assets
          .filter((a) => a.type === "video" && a.channel)
          .map((a) => ({
            channel: a.channel,
            aspectRatio: a.metadata?.aspectRatio,
            file: a.content,
          })),
        publishResults: published.publishResults,
      });
    }
    console.log(JSON.stringify({ app: config.appName, product: profile.product.name, synced }, null, 2));
    return;
  }

  if (command === "bundle:render") {
    const bundleDir = readArg("--bundle=") ?? config.bundleDir;
    const target = (process.argv[3] === "9x16" ? "9x16" : "16x9") as "16x9" | "9x16";
    const langs = readArg("--langs=") ?? "en,silent";
    const only = readArg("--only=") ?? "";
    const output = await runPythonPipelineRender(bundleDir, target, langs, only);
    console.log(output);
    return;
  }

  if (command === "bundle:overnight") {
    const bundleDir = readArg("--bundle=") ?? config.bundleDir;
    const target = Number(readArg("--target=") ?? config.monthlyPostTarget);
    const days = Number(readArg("--days=") ?? 30);
    const maxHours = Number(readArg("--hours=") ?? config.overnightMaxHours);
    const workersRaw = readArg("--workers=");
    const lang = readArg("--lang=") ?? config.defaultLanguage;
    const outDir = readArg("--out=") ?? config.monthlyQueueDir;
    const onlyKinds = readArg("--only-kinds=") ?? "";
    const noResume = process.argv.includes("--no-resume");

    await runMonthlyFactory({
      bundleDir,
      outDir,
      target,
      days,
      maxHours,
      workers: workersRaw ? Number(workersRaw) : undefined,
      lang,
      onlyKinds,
      noResume,
    });
    return;
  }

  if (command === "bundle:queue") {
    const dayFilter = readArg("--day=") ? Number(readArg("--day=")) : undefined;
    const limit = Number(readArg("--limit=") ?? 20);
    const outDir = readArg("--out=") ?? config.monthlyQueueDir;
    const manifest = await loadMonthlyManifest(outDir);
    const posts = Array.isArray(manifest.posts) ? manifest.posts : [];
    const screened = posts.filter((p) => {
      const rec = p as Record<string, unknown>;
      if (dayFilter !== undefined && Number(rec.day) !== dayFilter) return false;
      const ch = String(rec.channel ?? "") as ChannelId;
      if (filterAllowedChannels([ch], config).length === 0) return false;
      const copyCheck = validatePostableCopy(
        [String(rec.title ?? ""), String(rec.description ?? ""), String(rec.caption ?? "")],
        config,
      );
      return copyCheck.allowed;
    });
    console.log(JSON.stringify({
      outputDir: manifest.outputDir,
      completedCount: manifest.completedCount,
      breakdown: manifest.breakdown,
      matchedCount: screened.length,
      preview: screened.slice(0, limit),
    }, null, 2));
    return;
  }

  if (command === "bundle:export") {
    const { dayStart, dayEnd } = parseDayRange(1, 7);
    const perChannelRaw = readArg("--per-channel=");
    const perChannelPerDay = perChannelRaw !== undefined ? Number(perChannelRaw) : 3;
    const defaultFolder = dayStart === 1 && dayEnd === 7 ? "week_01" : `days_${dayStart}_${dayEnd}`;
    const outDir =
      readArg("--out=") ??
      path.resolve(config.bundleDir || path.join(config.dataDir, "exports"), "exports", defaultFolder);
    const publicBaseUrl = readArg("--public-url=") ?? (config.mediaPublicBaseUrl || undefined);
    const result = await exportChannelBundles({
      config,
      outDir,
      dayStart,
      dayEnd,
      perChannelPerDay: Number.isFinite(perChannelPerDay) && perChannelPerDay > 0 ? perChannelPerDay : undefined,
      publicBaseUrl,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "bundle:publish") {
    const singleDay = readArg("--day=");
    const daysRange = readArg("--days=");
    let dayStart: number | undefined;
    let dayEnd: number | undefined;
    if (singleDay || daysRange) {
      ({ dayStart, dayEnd } = parseDayRange(1, 1));
    }
    const channelArg = readArg("--channel=") as ChannelId | undefined;
    const kindArg = readArg("--kind=");
    const limit = Number(readArg("--limit=") ?? 6);
    const delayMs = Number(readArg("--delay-ms=") ?? 1500);
    const hasLive = process.argv.includes("--live");
    const hasDryRun = process.argv.includes("--dry-run");
    // Require both PUBLISH_DRY_RUN=false in .env AND explicit --live flag for real uploads.
    const dryRunOverride = hasDryRun ? true : !(hasLive && !config.publishDryRun);
    const result = await publishMonthlyQueue({
      config,
      dayStart,
      dayEnd,
      channelFilter: channelArg,
      kindFilter: kindArg,
      limit,
      delayMs,
      dryRunOverride,
    });
    const safetyNote =
      hasLive && config.publishDryRun
        ? "Kept in dry-run because PUBLISH_DRY_RUN=true in .env. Set PUBLISH_DRY_RUN=false in .env and pass --live to upload."
        : !hasLive
          ? "Running in dry-run preview. Pass --live (with PUBLISH_DRY_RUN=false in .env) to publish for real."
          : undefined;
    console.log(JSON.stringify(safetyNote ? { safetyNote, ...result } : result, null, 2));
    return;
  }

  if (command === "bundle:serve") {
    const port = Number(readArg("--port=") ?? 8787);
    const server = startReadOnlyMediaServer(config.monthlyQueueDir, port);
    console.log(
      JSON.stringify(
        {
          status: "listening",
          url: `http://127.0.0.1:${port}`,
          queueDir: path.resolve(config.monthlyQueueDir),
          exampleUrl: `http://127.0.0.1:${port}/day_01/post_0001/thumb.png`,
          note: "Read-only media server (.mp4 and .png only). Press Ctrl+C to stop.",
        },
        null,
        2,
      ),
    );
    const shutdown = () => {
      server.close(() => process.exit(0));
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  console.error(`Unknown command: ${command}`);
  console.error(
    "Usage: npm run dev -- [demo|list|bundle:list|bundle:sync|bundle:render|bundle:overnight|bundle:queue|bundle:export|bundle:publish|bundle:serve]",
  );
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
