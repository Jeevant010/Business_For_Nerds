import type { PublishPayload, PublishResult } from "../../core/types.js";
import { BaseChannelAdapter } from "./base.js";

export class OwnedAppAdapter extends BaseChannelAdapter {
  constructor() {
    super("owned-app");
  }

  isConfigured(): boolean {
    return true; // Local/in-app publishing can be handled by your own backend.
  }

  protected async publishConfigured(payload: PublishPayload): Promise<PublishResult> {
    return {
      channel: this.id,
      status: "success",
      externalId: `owned-app-${payload.jobId}`,
      publishedAt: new Date().toISOString(),
      message: "Stored for owned app feed (stub). Wire to your app DB/CMS API.",
    };
  }
}

export class OwnedWebAdapter extends BaseChannelAdapter {
  constructor() {
    super("owned-web");
  }

  isConfigured(): boolean {
    return Boolean(process.env.OWNED_WEBHOOK_URL?.trim());
  }

  protected async publishConfigured(payload: PublishPayload): Promise<PublishResult> {
    const url = process.env.OWNED_WEBHOOK_URL?.trim();
    if (!url) throw new Error("OWNED_WEBHOOK_URL missing.");
    const apiKey = process.env.OWNED_API_KEY?.trim();
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Owned webhook HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    return {
      channel: this.id,
      status: "success",
      externalId: `owned-web-${payload.jobId}`,
      publishedAt: new Date().toISOString(),
      message: `Delivered payload to OWNED_WEBHOOK_URL (${res.status}).`,
    };
  }
}
