import { execFile, spawn } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { ChannelId, ContentBrief, ProductProfile } from "../core/types.js";

const execFileAsync = promisify(execFile);

export interface ProductVideoEntry {
  id: string;
  episodeId: string;
  title: string;
  group: string;
  language: string;
  aspectRatio: "16:9" | "9:16";
  width: number;
  height: number;
  durationSeconds: number;
  sizeBytes: number;
  relativePath: string;
  recommendedChannels: ChannelId[];
  partTag?: string | null;
  nextHook?: string | null;
  nextHooks?: Record<string, string> | null;
  script?: string | null;
  captions?: string[] | null;
  tags?: string[] | null;
}

export interface ProductCatalog {
  productId: string;
  bundleRoot: string;
  totalVideos: number;
  groups: string[];
  videos: ProductVideoEntry[];
}

export interface ProductProfileBundle {
  product: ProductProfile;
  briefs: Array<Omit<ContentBrief, "productId">>;
}

export async function loadProductBundle(bundleDir: string): Promise<{
  bundleAbsDir: string;
  profile: ProductProfileBundle;
  catalog: ProductCatalog;
}> {
  const bundleAbsDir = path.resolve(bundleDir);
  const [rawProfile, rawCatalog] = await Promise.all([
    readFile(path.join(bundleAbsDir, "profile.json"), "utf8"),
    readFile(path.join(bundleAbsDir, "catalog.json"), "utf8"),
  ]);
  return {
    bundleAbsDir,
    profile: JSON.parse(rawProfile) as ProductProfileBundle,
    catalog: JSON.parse(rawCatalog) as ProductCatalog,
  };
}

export function resolveChannelAspect(channel: ChannelId, format: ContentBrief["format"]): "16:9" | "9:16" {
  if (channel === "instagram" || channel === "tiktok") return "9:16";
  if (format === "short-form-video" && (channel === "x" || channel === "youtube")) return "9:16";
  return "16:9";
}

function matchesLanguage(videoLanguage: string, requestedLanguage: string): boolean {
  const v = videoLanguage.trim().toLowerCase();
  const r = requestedLanguage.trim().toLowerCase();
  if (!r || !v) return false;
  if (v === r) return true;
  // Support matching ISO-like short codes (e.g., "en" <-> "english", "es" <-> "spanish")
  return (r.length === 2 && v.startsWith(r)) || (v.length === 2 && r.startsWith(v));
}

export function pickVideoForChannel(
  catalog: ProductCatalog,
  brief: ContentBrief,
  channel: ChannelId,
  language = "en",
): ProductVideoEntry | undefined {
  const aspect = resolveChannelAspect(channel, brief.format);
  const byLangAndAspect = catalog.videos.filter(
    (v) => v.aspectRatio === aspect && matchesLanguage(v.language, language),
  );
  const pool = byLangAndAspect.length > 0
    ? byLangAndAspect
    : catalog.videos.filter((v) => v.aspectRatio === aspect);

  for (const prefix of brief.preferredEpisodePrefixes ?? []) {
    const found = pool.find((v) => v.episodeId.startsWith(prefix));
    if (found) return found;
  }

  const tags = (brief.tags ?? []).map((t) => t.toLowerCase());
  if (tags.length > 0) {
    const tagged = pool.find((v) =>
      (v.tags ?? []).some((vt) => tags.includes(vt.toLowerCase())) ||
      tags.some((t) => v.episodeId.toLowerCase().includes(t) || v.title.toLowerCase().includes(t)),
    );
    if (tagged) return tagged;
  }

  const byBriefId = pool.find((v) => v.episodeId.toLowerCase().includes(brief.id.toLowerCase()));
  if (byBriefId) return byBriefId;

  return pool.find((v) => v.recommendedChannels.includes(channel)) ?? pool[0];
}

export async function verifyBundleFileExists(absPath: string): Promise<boolean> {
  try {
    await access(absPath);
    return true;
  } catch {
    return false;
  }
}

export async function runPythonPipelineRender(
  bundleDir: string,
  target: "16x9" | "9x16",
  langs = "en,silent",
  only = "",
): Promise<string> {
  const bundleAbsDir = path.resolve(bundleDir);
  const script = path.join(bundleAbsDir, "pipeline", target === "16x9" ? "build_social_16x9.py" : "build_social_9x16.py");
  const args = [script, "--langs", langs];
  if (only.trim()) args.push("--only", only.trim());
  const { stdout } = await execFileAsync("python3", args, { cwd: bundleAbsDir });
  return stdout.trim();
}

export interface MonthlyFactoryOptions {
  bundleDir: string;
  outDir: string;
  target: number;
  days?: number;
  maxHours: number;
  workers?: number;
  lang?: string;
  onlyKinds?: string;
  noResume?: boolean;
}

export async function runMonthlyFactory(opts: MonthlyFactoryOptions): Promise<void> {
  const bundleAbsDir = path.resolve(opts.bundleDir);
  const script = path.join(bundleAbsDir, "pipeline", "monthly_factory.py");
  const args = [
    script,
    "--target", String(opts.target),
    "--days", String(opts.days ?? 30),
    "--max-hours", String(opts.maxHours),
    "--lang", opts.lang ?? "en",
    "--out", path.resolve(opts.outDir),
  ];
  if (opts.workers) args.push("--workers", String(opts.workers));
  if (opts.onlyKinds?.trim()) args.push("--only-kinds", opts.onlyKinds.trim());
  if (opts.noResume) args.push("--no-resume");

  await new Promise<void>((resolve, reject) => {
    const child = spawn("python3", args, {
      cwd: process.cwd(),
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`monthly_factory.py exited with code ${code}`));
    });
  });
}

export async function loadMonthlyManifest(monthlyQueueDir: string): Promise<Record<string, unknown>> {
  const manifestPath = path.join(path.resolve(monthlyQueueDir), "monthly_manifest.json");
  const raw = await readFile(manifestPath, "utf8");
  return JSON.parse(raw) as Record<string, unknown>;
}
