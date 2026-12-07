import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ChannelId, ContentBrief, GeneratedAsset, ProductProfile } from "../core/types.js";
import { loadProductBundle, pickVideoForChannel, verifyBundleFileExists } from "./product-bundle.js";

export interface VideoGenerator {
  generate(product: ProductProfile, brief: ContentBrief, script: string): Promise<GeneratedAsset>;
  generateForChannels?(
    product: ProductProfile,
    brief: ContentBrief,
    script: string,
    language?: string,
  ): Promise<GeneratedAsset[]>;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export class MockVideoGenerator implements VideoGenerator {
  constructor(private readonly mediaDir: string) {}

  async generate(product: ProductProfile, brief: ContentBrief, script: string): Promise<GeneratedAsset> {
    await mkdir(this.mediaDir, { recursive: true });
    const fileName = `${brief.id}-video-manifest.json`;
    const filePath = path.join(this.mediaDir, fileName);

    const manifest = {
      provider: "mock",
      product: product.name,
      briefId: brief.id,
      format: brief.format,
      script,
      render: {
        status: "mocked",
        note: "Replace MockVideoGenerator with a real provider (Remotion, FFmpeg pipeline, Runway, Pika, etc.).",
      },
    };

    await writeFile(filePath, JSON.stringify(manifest, null, 2), "utf8");

    return {
      id: makeId("asset"),
      type: "video",
      content: filePath,
      metadata: {
        provider: "mock",
        manifestPath: filePath,
        durationSeconds: 15,
      },
    };
  }
}

export class ProductCatalogVideoGenerator implements VideoGenerator {
  constructor(
    private readonly bundleDir: string,
    private readonly defaultLanguage = "en",
  ) {}

  async generate(product: ProductProfile, brief: ContentBrief, script: string): Promise<GeneratedAsset> {
    const perChannel = await this.generateForChannels(product, brief, script, this.defaultLanguage);
    return perChannel[0] ?? new MockVideoGenerator(path.join(this.bundleDir, "videos")).generate(product, brief, script);
  }

  async generateForChannels(
    _product: ProductProfile,
    brief: ContentBrief,
    _script: string,
    language = this.defaultLanguage,
  ): Promise<GeneratedAsset[]> {
    const { bundleAbsDir, catalog } = await loadProductBundle(this.bundleDir);
    const channelAssets: GeneratedAsset[] = [];
    const channelVideoMap: Partial<Record<ChannelId, string>> = {};
    let masterVideoPath = "";
    let masterDuration = 0;

    for (const channel of brief.targetChannels) {
      const picked = pickVideoForChannel(catalog, brief, channel, language);
      if (!picked) continue;
      const relFromRepo = path.relative(process.cwd(), path.join(bundleAbsDir, picked.relativePath));
      const exists = await verifyBundleFileExists(path.join(bundleAbsDir, picked.relativePath));
      if (!exists) continue;

      if (!masterVideoPath) {
        masterVideoPath = relFromRepo;
        masterDuration = picked.durationSeconds;
      }
      channelVideoMap[channel] = relFromRepo;
      channelAssets.push({
        id: makeId("asset"),
        type: "video",
        channel,
        content: relFromRepo,
        metadata: {
          provider: "product-catalog",
          episodeId: picked.episodeId,
          language: picked.language,
          aspectRatio: picked.aspectRatio,
          width: picked.width,
          height: picked.height,
          durationSeconds: picked.durationSeconds,
          partTag: picked.partTag ?? undefined,
          nextHook: picked.nextHooks?.[language] ?? picked.nextHook ?? undefined,
        },
      });
    }

    const masterAsset: GeneratedAsset = {
      id: makeId("asset"),
      type: "video",
      content: masterVideoPath,
      metadata: {
        provider: "product-catalog",
        language,
        durationSeconds: masterDuration,
        channelVideos: channelVideoMap,
      },
    };

    return [masterAsset, ...channelAssets];
  }
}
