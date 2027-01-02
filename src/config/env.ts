import { existsSync } from "node:fs";
import path from "node:path";
import type { ChannelId } from "../core/types.js";

export interface AppConfig {
  appName: string;
  env: string;
  dataDir: string;
  mediaDir: string;
  bundleDir: string;
  monthlyQueueDir: string;
  defaultLanguage: string;
  aiProvider: "mock" | "openai" | "anthropic" | "product-catalog";
  videoProvider: "mock" | "catalog" | "ffmpeg";
  publishDryRun: boolean;
  allowDbSeeding: boolean;
  enableWebsiteStatsPosts: boolean;
  monthlyPostTarget: number;
  overnightMaxHours: number;
  allowedPublishChannels: ChannelId[];
  blockedContentKeywords: string[];
  mediaPublicBaseUrl?: string;
  schedulerWebhookUrl?: string;
  schedulerWebhookSecret?: string;
  ownedWebhookUrl?: string;
  ownedApiKey?: string;
}

const DEFAULT_BLOCKED_KEYWORDS = [
  "adminpanel",
  "/api/admin",
  "localhost",
  "127.0.0.1",
  "mongodb",
  "mongoose",
  "seed",
  "seeding",
  "jwt",
  "token",
  "password",
  "secret",
  "private_key",
  "internal",
];

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const loader = (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile;
  if (typeof loader === "function") {
    try {
      loader(envPath);
    } catch {
      // Ignore malformed/unreadable .env during bootstrap
    }
  }
}

function readEnv(key: string): string | undefined {
  const value = process.env[key];
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function readBool(key: string, fallback: boolean): boolean {
  const v = readEnv(key)?.toLowerCase();
  if (!v) return fallback;
  return ["1", "true", "yes", "on"].includes(v);
}

function readCsv(key: string, fallback: string[]): string[] {
  const raw = readEnv(key);
  if (!raw) return fallback;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(): AppConfig {
  loadDotEnvIfPresent();

  const dataDir = readEnv("DATA_DIR") ?? "./data/runtime";
  const mediaDir = readEnv("MEDIA_STORAGE_DIR") ?? path.join(dataDir, "media");
  const bundleDir = readEnv("PRODUCT_BUNDLE_DIR") ?? "./products/default";
  const monthlyQueueDir = readEnv("CONTENT_MONTHLY_DIR") ?? path.join(dataDir, "monthly_queue");
  const defaultLanguage = readEnv("CONTENT_LANGUAGE") ?? "en";

  const aiProvider = (readEnv("AI_PROVIDER") ?? "mock") as AppConfig["aiProvider"];
  const videoProvider = (readEnv("VIDEO_PROVIDER") ?? "mock") as AppConfig["videoProvider"];

  const targetNum = Number.parseInt(readEnv("MONTHLY_POST_TARGET") ?? "600", 10);
  const hoursNum = Number.parseFloat(readEnv("OVERNIGHT_MAX_HOURS") ?? "10");

  return {
    appName: readEnv("APP_NAME") ?? "Business For Nerds",
    env: readEnv("APP_ENV") ?? "development",
    dataDir,
    mediaDir,
    bundleDir,
    monthlyQueueDir,
    defaultLanguage,
    aiProvider: ["mock", "openai", "anthropic", "product-catalog"].includes(aiProvider) ? aiProvider : "mock",
    videoProvider: ["mock", "catalog", "ffmpeg"].includes(videoProvider) ? videoProvider : "mock",
    publishDryRun: readBool("PUBLISH_DRY_RUN", true),
    allowDbSeeding: false, // Hard-locked false: external/production databases must never be modified by content generation
    enableWebsiteStatsPosts: readBool("ENABLE_WEBSITE_STATS_POSTS", false),
    monthlyPostTarget: Number.isFinite(targetNum) && targetNum > 0 ? targetNum : 600,
    overnightMaxHours: Number.isFinite(hoursNum) && hoursNum > 0 ? hoursNum : 10,
    allowedPublishChannels: readCsv("ALLOWED_PUBLISH_CHANNELS", [
      "youtube",
      "linkedin",
      "instagram",
      "x",
      "owned-web",
    ]) as ChannelId[],
    blockedContentKeywords: readCsv("BLOCKED_CONTENT_KEYWORDS", DEFAULT_BLOCKED_KEYWORDS),
    mediaPublicBaseUrl: readEnv("MEDIA_PUBLIC_BASE_URL"),
    schedulerWebhookUrl: readEnv("SCHEDULER_WEBHOOK_URL"),
    schedulerWebhookSecret: readEnv("SCHEDULER_WEBHOOK_SECRET"),
    ownedWebhookUrl: readEnv("OWNED_WEBHOOK_URL"),
    ownedApiKey: readEnv("OWNED_API_KEY"),
  };
}
