import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import type { AppConfig } from "../config/env.js";
import { filterAllowedChannels, validatePostableCopy } from "../core/content-guard.js";
import type { ChannelId, PublishPayload, PublishResult } from "../core/types.js";
import { createDefaultChannelRegistry } from "../channels/registry.js";

export interface MonthlyPostRecord {
  postId: string;
  day: number;
  scheduledDate: string;
  timeSlot: string;
  channel: ChannelId;
  aspectRatio: string;
  kind: string;
  language: string;
  subject: string;
  topic: string;
  hook: string;
  title: string;
  description: string;
  caption: string;
  hashtags: string[];
  firstComment: string;
  altText: string;
  cta: string;
  mediaType: "video" | "carousel" | "image";
  mediaPaths: string[];
  thumbnailPath: string;
}

export interface PublishStateEntry {
  postId: string;
  channel: ChannelId;
  status: PublishResult["status"];
  externalId?: string;
  publishedAt: string;
  message: string;
}

export interface QueuePublishOptions {
  config: AppConfig;
  manifestPath?: string;
  dayStart?: number;
  dayEnd?: number;
  channelFilter?: ChannelId;
  kindFilter?: string;
  limit: number;
  delayMs: number;
  dryRunOverride?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function readMonthlyPosts(queueDir: string): Promise<MonthlyPostRecord[]> {
  const manifestPath = path.join(path.resolve(queueDir), "monthly_manifest.json");
  const raw = await readFile(manifestPath, "utf8");
  const parsed = JSON.parse(raw) as { posts?: MonthlyPostRecord[] };
  return Array.isArray(parsed.posts) ? parsed.posts : [];
}

async function readPublishState(statePath: string): Promise<Record<string, PublishStateEntry>> {
  if (!existsSync(statePath)) return {};
  try {
    const raw = await readFile(statePath, "utf8");
    return JSON.parse(raw) as Record<string, PublishStateEntry>;
  } catch {
    return {};
  }
}

export async function publishMonthlyQueue(opts: QueuePublishOptions): Promise<{
  mode: "dry-run" | "live";
  attempted: number;
  succeeded: number;
  skipped: number;
  failed: number;
  stateFile: string;
  results: Array<{ postId: string; channel: ChannelId; kind: string; status: string; message: string; externalId?: string }>;
}> {
  const { config } = opts;
  const posts = await readMonthlyPosts(config.monthlyQueueDir);
  const stateFile = path.resolve(config.dataDir, "published_posts.json");
  const state = await readPublishState(stateFile);
  const registry = createDefaultChannelRegistry();

  const effectiveDryRun = opts.dryRunOverride ?? config.publishDryRun;
  const mode: "dry-run" | "live" = effectiveDryRun ? "dry-run" : "live";

  const candidates = posts.filter((p) => {
    if (opts.dayStart !== undefined && p.day < opts.dayStart) return false;
    if (opts.dayEnd !== undefined && p.day > opts.dayEnd) return false;
    if (opts.channelFilter && p.channel !== opts.channelFilter) return false;
    if (opts.kindFilter && p.kind !== opts.kindFilter) return false;
    if (filterAllowedChannels([p.channel], config).length === 0) return false;
    if (state[p.postId]?.status === "success") return false;
    const copyCheck = validatePostableCopy([p.title, p.description, p.caption, p.hashtags.join(" ")], config);
    return copyCheck.allowed;
  });

  const batch = candidates.slice(0, Math.max(1, opts.limit));
  const outResults: Array<{ postId: string; channel: ChannelId; kind: string; status: string; message: string; externalId?: string }> = [];
  let succeeded = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < batch.length; i++) {
    const post = batch[i];
    const adapter = registry.get(post.channel);

    // Ensure referenced media files actually exist before attempting upload
    const missingFile = post.mediaPaths.find((mp) => !existsSync(mp));
    if (missingFile) {
      failed += 1;
      outResults.push({
        postId: post.postId,
        channel: post.channel,
        kind: post.kind,
        status: "failed",
        message: `Missing media file: ${missingFile}`,
      });
      continue;
    }

    const hashtagsTxt = post.hashtags.join(" ");
    const fullBody =
      post.channel === "x"
        ? `${post.hook} ${post.title}\n\n${post.cta}\n${post.hashtags.slice(0, 3).join(" ")}`.slice(0, 280)
        : post.channel === "youtube"
          ? `${post.description}\n\n${hashtagsTxt}`
          : `${post.caption}\n\n${hashtagsTxt}`;

    const payload: PublishPayload = {
      jobId: post.postId,
      channel: post.channel,
      title: post.title,
      body: fullBody,
      mediaPaths: post.mediaPaths,
      scheduledFor: post.scheduledDate,
      metadata: {
        day: post.day,
        timeSlot: post.timeSlot,
        kind: post.kind,
        aspectRatio: post.aspectRatio,
        language: post.language,
        hashtags: post.hashtags,
        firstComment: post.firstComment,
        thumbnailPath: post.thumbnailPath,
      },
    };

    if (effectiveDryRun) {
      skipped += 1;
      const configured = adapter?.isConfigured() ?? false;
      outResults.push({
        postId: post.postId,
        channel: post.channel,
        kind: post.kind,
        status: "skipped",
        message: `Dry-run validated (${configured ? "credentials ready" : "add env keys or SCHEDULER_WEBHOOK_URL to post live"}). Media: ${post.mediaPaths.length} file(s).`,
      });
      continue;
    }

    if (!adapter) {
      failed += 1;
      outResults.push({
        postId: post.postId,
        channel: post.channel,
        kind: post.kind,
        status: "failed",
        message: `No channel adapter registered for ${post.channel}.`,
      });
      continue;
    }

    try {
      const res = await adapter.publish(payload);
      if (res.status === "success") {
        succeeded += 1;
        state[post.postId] = {
          postId: post.postId,
          channel: post.channel,
          status: res.status,
          externalId: res.externalId,
          publishedAt: res.publishedAt ?? new Date().toISOString(),
          message: res.message,
        };
      } else if (res.status === "skipped") {
        skipped += 1;
      } else {
        failed += 1;
      }
      outResults.push({
        postId: post.postId,
        channel: post.channel,
        kind: post.kind,
        status: res.status,
        externalId: res.externalId,
        message: res.message,
      });
    } catch (err) {
      failed += 1;
      outResults.push({
        postId: post.postId,
        channel: post.channel,
        kind: post.kind,
        status: "failed",
        message: err instanceof Error ? err.message : String(err),
      });
    }

    if (i < batch.length - 1 && opts.delayMs > 0) {
      await sleep(opts.delayMs);
    }
  }

  if (!effectiveDryRun) {
    await mkdir(path.dirname(stateFile), { recursive: true });
    await writeFile(stateFile, JSON.stringify(state, null, 2), "utf8");
  }

  return {
    mode,
    attempted: batch.length,
    succeeded,
    skipped,
    failed,
    stateFile,
    results: outResults,
  };
}

export function startReadOnlyMediaServer(queueDir: string, port = 8787): http.Server {
  const rootAbs = path.resolve(queueDir);
  const server = http.createServer(async (req, res) => {
    if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(405).end("Method Not Allowed");
      return;
    }
    const reqPath = decodeURIComponent(req.url.split("?")[0]);
    const cleanRel = path.posix.normalize(reqPath).replace(/^\/+/, "");
    const abs = path.resolve(rootAbs, cleanRel);
    // Strict jail & media-only whitelist (never expose .json/.csv or dotfiles)
    if (!abs.startsWith(rootAbs + path.sep) || (!abs.endsWith(".mp4") && !abs.endsWith(".png"))) {
      res.writeHead(404).end("Not Found");
      return;
    }
    try {
      const st = await stat(abs);
      if (!st.isFile()) {
        res.writeHead(404).end("Not Found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": abs.endsWith(".mp4") ? "video/mp4" : "image/png",
        "Content-Length": String(st.size),
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=86400",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      createReadStream(abs).pipe(res);
    } catch {
      res.writeHead(404).end("Not Found");
    }
  });
  server.listen(port, "127.0.0.1");
  return server;
}
