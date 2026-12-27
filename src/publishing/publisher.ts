import type { ChannelAdapter, ChannelId, ContentJob, PublishPayload, PublishResult } from "../core/types.js";

export class Publisher {
  constructor(private readonly registry: Map<ChannelId, ChannelAdapter>) {}

  async publishJob(job: ContentJob): Promise<PublishResult[]> {
    const results: PublishResult[] = [];

    for (const channel of job.brief.targetChannels) {
      const adapter = this.registry.get(channel);
      if (!adapter) {
        results.push({
          channel,
          status: "failed",
          message: `No adapter registered for channel ${channel}.`,
        });
        continue;
      }

      const payload = this.buildPayload(job, channel);
      try {
        const result = await adapter.publish(payload);
        results.push(result);
      } catch (error) {
        results.push({
          channel,
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return results;
  }

  private buildPayload(job: ContentJob, channel: ChannelId): PublishPayload {
    const caption =
      job.assets.find((a) => a.type === "caption" && a.channel === channel)?.content ??
      job.assets.find((a) => a.type === "caption" && !a.channel)?.content ??
      job.brief.topic;

    const channelVideo = job.assets.find((a) => a.type === "video" && a.channel === channel)?.content;
    const fallbackVideo = job.assets.find((a) => a.type === "video" && !a.channel)?.content;
    const video = channelVideo ?? fallbackVideo;
    const mediaPaths = video ? [video] : undefined;

    return {
      jobId: job.id,
      channel,
      title: `${job.brief.topic} - ${channel}`,
      body: caption,
      mediaPaths,
      scheduledFor: job.brief.scheduledFor,
      metadata: {
        productId: job.brief.productId,
        format: job.brief.format,
      },
    };
  }
}
