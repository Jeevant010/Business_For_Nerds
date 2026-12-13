import type { ChannelAdapter, ChannelId } from "../core/types.js";
import { OwnedAppAdapter, OwnedWebAdapter } from "./adapters/owned.js";
import {
  InstagramAdapter,
  LinkedInAdapter,
  TikTokAdapter,
  XAdapter,
  YouTubeAdapter,
} from "./adapters/social.js";

export function createDefaultChannelRegistry(): Map<ChannelId, ChannelAdapter> {
  const adapters: ChannelAdapter[] = [
    new XAdapter(),
    new LinkedInAdapter(),
    new InstagramAdapter(),
    new YouTubeAdapter(),
    new TikTokAdapter(),
    new OwnedAppAdapter(),
    new OwnedWebAdapter(),
  ];

  return new Map(adapters.map((a) => [a.id, a]));
}
