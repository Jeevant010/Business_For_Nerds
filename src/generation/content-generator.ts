import type { ChannelId, ContentBrief, GeneratedAsset, ProductProfile } from "../core/types.js";
import { loadProductBundle, pickVideoForChannel } from "../video/product-bundle.js";

export interface ContentGenerator {
  generate(product: ProductProfile, brief: ContentBrief, language?: string): Promise<GeneratedAsset[]>;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export class MockContentGenerator implements ContentGenerator {
  async generate(product: ProductProfile, brief: ContentBrief): Promise<GeneratedAsset[]> {
    const hook = `${product.name} helps ${product.audience[0] ?? "teams"} ${brief.topic.toLowerCase()}.`;
    const script = [
      `Hook: ${hook}`,
      `Problem: ${brief.angle}`,
      `Value: ${product.valueProps[0] ?? product.description}`,
      `Demo: Show the product solving it in seconds.`,
      `CTA: ${brief.callToAction ?? "Try it today."}`,
    ].join("\n");

    const caption = `${hook} ${product.valueProps.slice(0, 2).join(" ")}`.trim();

    const storyboard = [
      "Scene 1 (0-2s): Bold hook on screen with product logo.",
      "Scene 2 (2-6s): Show the pain point with quick visual contrast.",
      "Scene 3 (6-12s): Screen recording of the app automating the workflow.",
      "Scene 4 (12-15s): Result/metric overlay and CTA.",
    ].join("\n");

    const assets: GeneratedAsset[] = [
      { id: makeId("asset"), type: "script", content: script, metadata: { format: brief.format } },
      { id: makeId("asset"), type: "caption", content: caption },
      { id: makeId("asset"), type: "storyboard", content: storyboard },
    ];

    for (const channel of brief.targetChannels) {
      assets.push({
        id: makeId("asset"),
        type: "caption",
        channel,
        content: this.captionForChannel(channel, caption, brief.callToAction),
      });
    }

    return assets;
  }

  private captionForChannel(channel: string, base: string, cta?: string): string {
    const suffix = cta ? ` ${cta}` : "";
    switch (channel) {
      case "x":
        return `${base.slice(0, 220)}${suffix}`.trim();
      case "linkedin":
        return `${base}\n\nBuilt for teams who want speed without chaos.${suffix}`.trim();
      case "instagram":
        return `${base}\n\n#buildinpublic #saas #automation${suffix}`.trim();
      case "youtube":
        return `${base}\n\nWatch the full walkthrough.${suffix}`.trim();
      case "tiktok":
        return `${base} #saas #automation #founder${suffix}`.trim();
      case "owned-app":
      case "owned-web":
        return `${base}\n\nPublished from the Business For Nerds automation pipeline.${suffix}`.trim();
      default:
        return base;
    }
  }
}

export class ProductCatalogContentGenerator implements ContentGenerator {
  constructor(
    private readonly bundleDir: string,
    private readonly defaultLanguage = "en",
  ) {}

  async generate(
    product: ProductProfile,
    brief: ContentBrief,
    language = this.defaultLanguage,
  ): Promise<GeneratedAsset[]> {
    const { catalog } = await loadProductBundle(this.bundleDir);
    const primaryVideo =
      pickVideoForChannel(catalog, brief, brief.targetChannels[0] ?? "youtube", language) ??
      catalog.videos[0];

    const defaultCta = product.websiteUrl
      ? `Learn more at ${product.websiteUrl}`
      : "Try it today.";

    const script =
      primaryVideo?.script?.trim() ||
      [
        `Hook: ${brief.topic}`,
        `Problem: ${brief.angle}`,
        `Proof: ${product.valueProps[0] ?? product.description}`,
        `CTA: ${brief.callToAction ?? defaultCta}`,
      ].join("\n");

    const headlineCaptions = primaryVideo?.captions?.join(" · ") || brief.angle;
    const assets: GeneratedAsset[] = [
      { id: makeId("asset"), type: "script", content: script, metadata: { format: brief.format, language } },
      { id: makeId("asset"), type: "caption", content: `${brief.topic} — ${headlineCaptions}` },
      {
        id: makeId("asset"),
        type: "storyboard",
        content: `${product.name} Campaign (${primaryVideo?.aspectRatio ?? "16:9"}): ${primaryVideo?.title ?? brief.topic}`,
      },
    ];

    for (const channel of brief.targetChannels) {
      const chVideo = pickVideoForChannel(catalog, brief, channel, language) ?? primaryVideo;
      const nextHook = chVideo?.nextHooks?.[language] ?? chVideo?.nextHook ?? undefined;
      assets.push({
        id: makeId("asset"),
        type: "caption",
        channel,
        content: this.captionForChannel(
          channel,
          product,
          brief,
          chVideo?.captions ?? [],
          nextHook,
        ),
      });
    }

    return assets;
  }

  private captionForChannel(
    channel: ChannelId,
    product: ProductProfile,
    brief: ContentBrief,
    highlights: string[],
    nextHook?: string,
  ): string {
    const cta = brief.callToAction ?? (product.websiteUrl ? `Learn more at ${product.websiteUrl}` : "Learn more.");
    const keyPoint = highlights[0] ?? brief.angle;
    const bridge = nextHook ? `\n${nextHook}` : "";
    const slug = product.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const tags = product.defaultHashtags?.length
      ? product.defaultHashtags.join(" ")
      : `#${slug || "product"} #automation #workflow`;

    switch (channel) {
      case "x":
        return `${brief.topic}\n\n${keyPoint}${bridge}\n\n${cta}`.slice(0, 275).trim();
      case "linkedin":
        return `${brief.topic}\n\n${brief.angle}\n• ${highlights.join("\n• ") || keyPoint}${bridge}\n\n${cta}\n${tags}`.trim();
      case "instagram":
        return `${brief.topic}\n\n${keyPoint}${bridge}\n\n${cta}\n${tags}`.trim();
      case "youtube":
        return `${brief.topic}\n\n${brief.angle}${bridge}\n\n${cta}`.trim();
      case "tiktok":
        return `${brief.topic} | ${keyPoint} ${cta} ${tags}`.trim();
      case "owned-app":
      case "owned-web":
        return `${brief.topic}: ${brief.angle}\n${cta}`.trim();
      default:
        return `${brief.topic} — ${cta}`;
    }
  }
}
