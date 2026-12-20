import type { ChannelId, ContentBrief } from "./types.js";
import type { AppConfig } from "../config/env.js";

export interface ContentSafetyResult {
  allowed: boolean;
  reasons: string[];
}

export function isKeywordBlocked(text: string, blockedKeywords: string[]): string[] {
  const lower = text.toLowerCase();
  return blockedKeywords.filter((kw) => kw.length > 0 && lower.includes(kw.toLowerCase()));
}

export function validatePostableBrief(brief: ContentBrief, config: AppConfig): ContentSafetyResult {
  const reasons: string[] = [];
  const combined = `${brief.id} ${brief.topic} ${brief.angle} ${brief.callToAction ?? ""}`;
  const hits = isKeywordBlocked(combined, config.blockedContentKeywords);
  if (hits.length > 0) {
    reasons.push(`Blocked keywords matched in brief: ${hits.join(", ")}`);
  }
  return { allowed: reasons.length === 0, reasons };
}

export function validatePostableCopy(
  fields: Array<string | undefined | null>,
  config: AppConfig,
): ContentSafetyResult {
  const joined = fields.filter(Boolean).join("\n");
  const hits = isKeywordBlocked(joined, config.blockedContentKeywords);
  return {
    allowed: hits.length === 0,
    reasons: hits.length > 0 ? [`Blocked keywords matched: ${hits.join(", ")}`] : [],
  };
}

export function filterAllowedChannels(channels: ChannelId[], config: AppConfig): ChannelId[] {
  if (config.allowedPublishChannels.length === 0) return channels;
  const allow = new Set(config.allowedPublishChannels);
  return channels.filter((ch) => allow.has(ch));
}
