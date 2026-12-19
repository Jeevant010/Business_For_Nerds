import type { ChannelAdapter, ChannelId, PublishPayload, PublishResult } from "../../core/types.js";

export abstract class BaseChannelAdapter implements ChannelAdapter {
  constructor(public readonly id: ChannelId) {}

  abstract isConfigured(): boolean;

  protected notConfigured(): PublishResult {
    return {
      channel: this.id,
      status: "skipped",
      message: `Channel ${this.id} is not configured. Add credentials/env and implement provider API call.`,
    };
  }

  async publish(payload: PublishPayload): Promise<PublishResult> {
    if (!this.isConfigured()) return this.notConfigured();
    return this.publishConfigured(payload);
  }

  protected abstract publishConfigured(payload: PublishPayload): Promise<PublishResult>;
}
