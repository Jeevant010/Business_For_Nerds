import type { AppConfig } from "../config/env.js";
import type { ContentBrief, ContentJob, ProductProfile } from "./types.js";
import { filterAllowedChannels, validatePostableBrief, validatePostableCopy } from "./content-guard.js";
import { MockContentGenerator, ProductCatalogContentGenerator, type ContentGenerator } from "../generation/content-generator.js";
import { Publisher } from "../publishing/publisher.js";
import { JsonJobStore } from "../storage/json-store.js";
import { MockVideoGenerator, ProductCatalogVideoGenerator, type VideoGenerator } from "../video/video-generator.js";
import { createDefaultChannelRegistry } from "../channels/registry.js";

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export class ContentOrchestrator {
  private readonly store: JsonJobStore;
  private readonly defaultGenerator: MockContentGenerator;
  private readonly defaultVideoGenerator: MockVideoGenerator;
  private readonly catalogGenerator: ProductCatalogContentGenerator;
  private readonly catalogVideoGenerator: ProductCatalogVideoGenerator;
  private readonly publisher: Publisher;

  constructor(private readonly config: AppConfig) {
    this.store = new JsonJobStore(config.dataDir);
    this.defaultGenerator = new MockContentGenerator();
    this.defaultVideoGenerator = new MockVideoGenerator(config.mediaDir);
    this.catalogGenerator = new ProductCatalogContentGenerator(config.bundleDir, config.defaultLanguage);
    this.catalogVideoGenerator = new ProductCatalogVideoGenerator(config.bundleDir, config.defaultLanguage);
    this.publisher = new Publisher(createDefaultChannelRegistry());
  }

  private resolveGenerators(product: ProductProfile): { generator: ContentGenerator; videoGenerator: VideoGenerator } {
    const useBundleCatalog =
      product.id !== "product_demo" &&
      (this.config.aiProvider === "product-catalog" ||
        this.config.videoProvider === "catalog" ||
        this.config.videoProvider === "ffmpeg");

    if (useBundleCatalog) {
      return {
        generator: this.catalogGenerator,
        videoGenerator: this.catalogVideoGenerator,
      };
    }
    return {
      generator: this.defaultGenerator,
      videoGenerator: this.defaultVideoGenerator,
    };
  }

  async createJob(
    product: ProductProfile,
    briefInput: Omit<ContentBrief, "id" | "productId"> & { id?: string },
    options?: { language?: string },
  ): Promise<ContentJob> {
    await this.store.init();

    const brief: ContentBrief = {
      id: briefInput.id ?? makeId("brief"),
      productId: product.id,
      ...briefInput,
      targetChannels: filterAllowedChannels(briefInput.targetChannels, this.config),
    };

    const briefCheck = validatePostableBrief(brief, this.config);
    if (!briefCheck.allowed) {
      throw new Error(`Brief blocked by content policy: ${briefCheck.reasons.join("; ")}`);
    }

    const now = new Date().toISOString();
    const job: ContentJob = {
      id: makeId("job"),
      brief,
      status: "draft",
      assets: [],
      publishResults: [],
      createdAt: now,
      updatedAt: now,
    };

    const { generator, videoGenerator } = this.resolveGenerators(product);
    const assets = (await generator.generate(product, brief, options?.language)).filter((asset) => {
      const check = validatePostableCopy([asset.content], this.config);
      return check.allowed;
    });
    job.assets.push(...assets);
    job.status = "generated";

    const script = assets.find((a) => a.type === "script")?.content ?? "";
    if (brief.format === "short-form-video" || brief.format === "showcase") {
      if (videoGenerator.generateForChannels) {
        const videoAssets = await videoGenerator.generateForChannels(product, brief, script, options?.language);
        job.assets.push(...videoAssets);
      } else {
        const video = await videoGenerator.generate(product, brief, script);
        job.assets.push(video);
      }
      job.status = "media_ready";
    }

    job.updatedAt = new Date().toISOString();
    await this.store.saveJob(job);
    return job;
  }

  async publishJob(jobId: string): Promise<ContentJob> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);

    if (this.config.publishDryRun) {
      job.publishResults = job.brief.targetChannels.map((channel) => ({
        channel,
        status: "skipped",
        message: "Skipped by PUBLISH_DRY_RUN=true guardrail in .env (safe local generation mode).",
      }));
      job.updatedAt = new Date().toISOString();
      await this.store.saveJob(job);
      return job;
    }

    const results = await this.publisher.publishJob(job);
    job.publishResults = results;
    const hasFailure = results.some((r) => r.status === "failed");
    const hasSuccess = results.some((r) => r.status === "success");
    job.status = hasFailure ? "failed" : hasSuccess ? "published" : job.status;
    job.updatedAt = new Date().toISOString();
    await this.store.saveJob(job);
    return job;
  }

  async runDemo(product: ProductProfile, briefInput: Omit<ContentBrief, "id" | "productId">): Promise<ContentJob> {
    const job = await this.createJob(product, briefInput);
    return this.publishJob(job.id);
  }

  async listJobs(): Promise<ContentJob[]> {
    return this.store.listJobs();
  }
}
