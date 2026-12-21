import { createHmac, randomBytes } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { ChannelId, PublishPayload, PublishResult } from "../../core/types.js";
import { BaseChannelAdapter } from "./base.js";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function buildPublicUrl(localPath: string): string | undefined {
  const baseUrl = process.env.MEDIA_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (!baseUrl) return undefined;
  const relMarker = "monthly_queue/";
  const idx = localPath.replace(/\\/g, "/").indexOf(relMarker);
  const rel = idx >= 0 ? localPath.slice(idx + relMarker.length) : path.basename(localPath);
  return `${baseUrl}/${rel.replace(/^\/+/, "")}`;
}

async function publishViaSchedulerWebhook(channel: ChannelId, payload: PublishPayload): Promise<PublishResult> {
  const hookUrl = process.env.SCHEDULER_WEBHOOK_URL?.trim();
  if (!hookUrl) {
    throw new Error(`No direct API keys or SCHEDULER_WEBHOOK_URL configured for ${channel}.`);
  }
  const secret = process.env.SCHEDULER_WEBHOOK_SECRET?.trim();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (secret) {
    headers["Authorization"] = `Bearer ${secret}`;
    headers["X-Webhook-Secret"] = secret;
  }
  const publicMediaUrls = (payload.mediaPaths ?? []).map((p) => buildPublicUrl(p)).filter(Boolean);
  const res = await fetch(hookUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      channel,
      jobId: payload.jobId,
      title: payload.title,
      body: payload.body,
      scheduledFor: payload.scheduledFor,
      mediaPaths: payload.mediaPaths ?? [],
      publicMediaUrls,
      metadata: payload.metadata ?? {},
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Scheduler webhook error (${res.status}): ${text.slice(0, 240)}`);
  }
  return {
    channel,
    status: "success",
    externalId: `webhook-${channel}-${Date.now()}`,
    publishedAt: new Date().toISOString(),
    message: `Dispatched to SCHEDULER_WEBHOOK_URL (${res.status}).`,
  };
}

abstract class SocialMediaAdapter extends BaseChannelAdapter {
  constructor(id: ChannelId, private readonly requiredEnv: string[]) {
    super(id);
  }

  hasDirectKeys(): boolean {
    return this.requiredEnv.every((k) => Boolean(process.env[k]?.trim()));
  }

  hasWebhookRelay(): boolean {
    return Boolean(process.env.SCHEDULER_WEBHOOK_URL?.trim());
  }

  isConfigured(): boolean {
    return this.hasDirectKeys() || this.hasWebhookRelay();
  }

  protected async publishConfigured(payload: PublishPayload): Promise<PublishResult> {
    if (!this.hasDirectKeys() && this.hasWebhookRelay()) {
      return publishViaSchedulerWebhook(this.id, payload);
    }
    return this.publishDirect(payload);
  }

  protected abstract publishDirect(payload: PublishPayload): Promise<PublishResult>;
}

function pctEncode(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function signOAuth1Header(
  method: string,
  urlStr: string,
  params: Record<string, string>,
  consumerKey: string,
  consumerSecret: string,
  token: string,
  tokenSecret: string,
): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: token,
    oauth_version: "1.0",
  };
  const all = { ...params, ...oauthParams };
  const sorted = Object.keys(all)
    .sort()
    .map((k) => `${pctEncode(k)}=${pctEncode(all[k])}`)
    .join("&");
  const baseStr = `${method.toUpperCase()}&${pctEncode(urlStr)}&${pctEncode(sorted)}`;
  const key = `${pctEncode(consumerSecret)}&${pctEncode(tokenSecret)}`;
  oauthParams.oauth_signature = createHmac("sha1", key).update(baseStr).digest("base64");
  return (
    "OAuth " +
    Object.keys(oauthParams)
      .sort()
      .map((k) => `${pctEncode(k)}="${pctEncode(oauthParams[k])}"`)
      .join(", ")
  );
}

export class XAdapter extends SocialMediaAdapter {
  constructor() {
    super("x", ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_TOKEN_SECRET"]);
  }

  protected async publishDirect(payload: PublishPayload): Promise<PublishResult> {
    const ck = process.env.X_API_KEY!.trim();
    const cs = process.env.X_API_SECRET!.trim();
    const tk = process.env.X_ACCESS_TOKEN!.trim();
    const ts = process.env.X_ACCESS_TOKEN_SECRET!.trim();

    const mediaIds: string[] = [];
    for (const filePath of (payload.mediaPaths ?? []).slice(0, 4)) {
      const ext = path.extname(filePath).toLowerCase();
      const isVid = ext === ".mp4";
      const fileStat = await stat(filePath);
      const uploadUrl = "https://upload.twitter.com/1.1/media/upload.json";

      // INIT
      const initParams: Record<string, string> = {
        command: "INIT",
        total_bytes: String(fileStat.size),
        media_type: isVid ? "video/mp4" : "image/png",
        media_category: isVid ? "tweet_video" : "tweet_image",
      };
      const initRes = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          Authorization: signOAuth1Header("POST", uploadUrl, initParams, ck, cs, tk, ts),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(initParams),
      });
      if (!initRes.ok) throw new Error(`X media INIT failed (${initRes.status}): ${await initRes.text()}`);
      const initJson = (await initRes.json()) as { media_id_string: string };
      const mediaId = initJson.media_id_string;

      // APPEND (single/chunked 4MB blocks)
      const buf = await readFile(filePath);
      const chunkSize = 4 * 1024 * 1024;
      for (let seg = 0, off = 0; off < buf.length; seg++, off += chunkSize) {
        const chunk = buf.subarray(off, Math.min(off + chunkSize, buf.length));
        const fd = new FormData();
        fd.append("command", "APPEND");
        fd.append("media_id", mediaId);
        fd.append("segment_index", String(seg));
        fd.append("media", new Blob([chunk]));
        const appRes = await fetch(uploadUrl, {
          method: "POST",
          headers: { Authorization: signOAuth1Header("POST", uploadUrl, {}, ck, cs, tk, ts) },
          body: fd,
        });
        if (!appRes.ok) throw new Error(`X APPEND failed (${appRes.status}): ${await appRes.text()}`);
      }

      // FINALIZE
      const finParams = { command: "FINALIZE", media_id: mediaId };
      const finRes = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          Authorization: signOAuth1Header("POST", uploadUrl, finParams, ck, cs, tk, ts),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(finParams),
      });
      if (!finRes.ok) throw new Error(`X FINALIZE failed (${finRes.status}): ${await finRes.text()}`);
      const finJson = (await finRes.json()) as { processing_info?: { state: string; check_after_secs?: number } };

      if (finJson.processing_info?.state === "pending" || finJson.processing_info?.state === "in_progress") {
        for (let tries = 0; tries < 20; tries++) {
          await sleep((finJson.processing_info.check_after_secs ?? 3) * 1000);
          const stParams = { command: "STATUS", media_id: mediaId };
          const stUrl = `${uploadUrl}?${new URLSearchParams(stParams).toString()}`;
          const stRes = await fetch(stUrl, {
            headers: { Authorization: signOAuth1Header("GET", uploadUrl, stParams, ck, cs, tk, ts) },
          });
          const stJson = (await stRes.json()) as { processing_info?: { state: string; error?: { message: string } } };
          if (!stJson.processing_info || stJson.processing_info.state === "succeeded") break;
          if (stJson.processing_info.state === "failed") {
            throw new Error(`X video processing failed: ${stJson.processing_info.error?.message ?? "unknown"}`);
          }
        }
      }
      mediaIds.push(mediaId);
      if (isVid) break;
    }

    const tweetUrl = "https://api.twitter.com/2/tweets";
    const tweetBody: Record<string, unknown> = { text: payload.body.slice(0, 280) };
    if (mediaIds.length > 0) tweetBody.media = { media_ids: mediaIds };
    const res = await fetch(tweetUrl, {
      method: "POST",
      headers: {
        Authorization: signOAuth1Header("POST", tweetUrl, {}, ck, cs, tk, ts),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(tweetBody),
    });
    const txt = await res.text();
    if (!res.ok) throw new Error(`X post failed (${res.status}): ${txt.slice(0, 240)}`);
    const parsed = JSON.parse(txt) as { data?: { id?: string } };
    return {
      channel: "x",
      status: "success",
      externalId: parsed.data?.id ?? `x-${Date.now()}`,
      publishedAt: new Date().toISOString(),
      message: "Published tweet + media via X API v2.",
    };
  }
}

export class LinkedInAdapter extends SocialMediaAdapter {
  constructor() {
    super("linkedin", ["LINKEDIN_ACCESS_TOKEN", "LINKEDIN_ORGANIZATION_ID"]);
  }

  protected async publishDirect(payload: PublishPayload): Promise<PublishResult> {
    const token = process.env.LINKEDIN_ACCESS_TOKEN!.trim();
    const rawAuthor = process.env.LINKEDIN_ORGANIZATION_ID!.trim();
    const authorUrn = rawAuthor.startsWith("urn:li:") ? rawAuthor : `urn:li:organization:${rawAuthor}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "LinkedIn-Version": "202411",
      "X-Restli-Protocol-Version": "2.0.0",
      "Content-Type": "application/json",
    };

    let mediaAssetUrn: string | undefined;
    const firstFile = payload.mediaPaths?.[0];
    if (firstFile) {
      const isVid = firstFile.toLowerCase().endsWith(".mp4");
      const fileSize = (await stat(firstFile)).size;
      const endpoint = isVid ? "videos" : "images";
      const initBody = isVid
        ? { initializeUploadRequest: { owner: authorUrn, fileSizeBytes: fileSize, uploadCaptions: false, uploadThumbnail: false } }
        : { initializeUploadRequest: { owner: authorUrn } };

      const initRes = await fetch(`https://api.linkedin.com/rest/${endpoint}?action=initializeUpload`, {
        method: "POST",
        headers,
        body: JSON.stringify(initBody),
      });
      if (!initRes.ok) throw new Error(`LinkedIn ${endpoint} init failed (${initRes.status}): ${await initRes.text()}`);
      const initJson = (await initRes.json()) as {
        value: { uploadUrl?: string; uploadInstructions?: Array<{ uploadUrl: string; firstByte: number; lastByte: number }>; image?: string; video?: string };
      };
      const fileBuf = await readFile(firstFile);

      if (isVid && initJson.value.uploadInstructions?.length) {
        for (const part of initJson.value.uploadInstructions) {
          const slice = fileBuf.subarray(part.firstByte, part.lastByte + 1);
          const upRes = await fetch(part.uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: slice,
          });
          if (!upRes.ok) throw new Error(`LinkedIn video chunk upload failed (${upRes.status})`);
        }
        mediaAssetUrn = initJson.value.video;
      } else if (initJson.value.uploadUrl) {
        const upRes = await fetch(initJson.value.uploadUrl, {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": isVid ? "video/mp4" : "image/png" },
          body: fileBuf,
        });
        if (!upRes.ok) throw new Error(`LinkedIn upload PUT failed (${upRes.status})`);
        mediaAssetUrn = initJson.value.image ?? initJson.value.video;
      }
    }

    const postBody: Record<string, unknown> = {
      author: authorUrn,
      commentary: payload.body.slice(0, 2950),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    };
    if (mediaAssetUrn) {
      postBody.content = { media: { title: (payload.title ?? "ScholarDive").slice(0, 200), id: mediaAssetUrn } };
    }

    const res = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers,
      body: JSON.stringify(postBody),
    });
    if (!res.ok) throw new Error(`LinkedIn post failed (${res.status}): ${await res.text()}`);
    const restliId = res.headers.get("x-restli-id") ?? `li-${Date.now()}`;
    return {
      channel: "linkedin",
      status: "success",
      externalId: restliId,
      publishedAt: new Date().toISOString(),
      message: "Published via LinkedIn Posts REST API.",
    };
  }
}

export class InstagramAdapter extends SocialMediaAdapter {
  constructor() {
    super("instagram", ["INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_BUSINESS_ACCOUNT_ID", "MEDIA_PUBLIC_BASE_URL"]);
  }

  protected async publishDirect(payload: PublishPayload): Promise<PublishResult> {
    const token = process.env.INSTAGRAM_ACCESS_TOKEN!.trim();
    const igId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID!.trim();
    const files = payload.mediaPaths ?? [];
    if (files.length === 0) throw new Error("Instagram post requires at least 1 media file.");

    const graphBase = `https://graph.facebook.com/v21.0/${igId}`;
    let creationId: string;

    if (files.length > 1) {
      // Carousel of up to 10 PNGs
      const childIds: string[] = [];
      for (const f of files.slice(0, 10)) {
        const pubUrl = buildPublicUrl(f);
        if (!pubUrl) throw new Error("MEDIA_PUBLIC_BASE_URL is required for Instagram Graph URL ingestion.");
        const cRes = await fetch(`${graphBase}/media`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image_url: pubUrl, is_carousel_item: true, access_token: token }),
        });
        const cJson = (await cRes.json()) as { id?: string; error?: { message: string } };
        if (!cRes.ok || !cJson.id) throw new Error(`IG carousel child error: ${cJson.error?.message ?? cRes.status}`);
        childIds.push(cJson.id);
      }
      const pRes = await fetch(`${graphBase}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ media_type: "CAROUSEL", children: childIds, caption: payload.body.slice(0, 2150), access_token: token }),
      });
      const pJson = (await pRes.json()) as { id?: string; error?: { message: string } };
      if (!pRes.ok || !pJson.id) throw new Error(`IG carousel parent error: ${pJson.error?.message ?? pRes.status}`);
      creationId = pJson.id;
    } else {
      const f = files[0];
      const pubUrl = buildPublicUrl(f);
      if (!pubUrl) throw new Error("MEDIA_PUBLIC_BASE_URL is required for Instagram Graph URL ingestion.");
      const isVid = f.toLowerCase().endsWith(".mp4");
      const reqBody = isVid
        ? { media_type: "REELS", video_url: pubUrl, caption: payload.body.slice(0, 2150), access_token: token }
        : { image_url: pubUrl, caption: payload.body.slice(0, 2150), access_token: token };
      const res = await fetch(`${graphBase}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      });
      const json = (await res.json()) as { id?: string; error?: { message: string } };
      if (!res.ok || !json.id) throw new Error(`IG container error: ${json.error?.message ?? res.status}`);
      creationId = json.id;
    }

    // Poll until container finishes processing
    for (let i = 0; i < 24; i++) {
      await sleep(3000);
      const stRes = await fetch(`https://graph.facebook.com/v21.0/${creationId}?fields=status_code&access_token=${encodeURIComponent(token)}`);
      const stJson = (await stRes.json()) as { status_code?: string };
      if (stJson.status_code === "FINISHED") break;
      if (stJson.status_code === "ERROR") throw new Error("Instagram media container returned status ERROR.");
    }

    const pubRes = await fetch(`${graphBase}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: creationId, access_token: token }),
    });
    const pubJson = (await pubRes.json()) as { id?: string; error?: { message: string } };
    if (!pubRes.ok || !pubJson.id) throw new Error(`IG media_publish failed: ${pubJson.error?.message ?? pubRes.status}`);

    return {
      channel: "instagram",
      status: "success",
      externalId: pubJson.id,
      publishedAt: new Date().toISOString(),
      message: "Published Reel/Carousel/Image via Instagram Graph API v21.0.",
    };
  }
}

export class YouTubeAdapter extends SocialMediaAdapter {
  constructor() {
    super("youtube", ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN"]);
  }

  protected async publishDirect(payload: PublishPayload): Promise<PublishResult> {
    const clientId = process.env.YOUTUBE_CLIENT_ID!.trim();
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET!.trim();
    const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN!.trim();
    const videoFile = payload.mediaPaths?.find((p) => p.toLowerCase().endsWith(".mp4"));
    if (!videoFile) throw new Error("YouTube upload requires an .mp4 file in mediaPaths.");

    const tokRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const tokJson = (await tokRes.json()) as { access_token?: string; error_description?: string };
    if (!tokRes.ok || !tokJson.access_token) {
      throw new Error(`YouTube OAuth token refresh failed: ${tokJson.error_description ?? tokRes.status}`);
    }

    const accessToken = tokJson.access_token;
    const rawTags = Array.isArray(payload.metadata?.hashtags)
      ? (payload.metadata!.hashtags as string[]).map((t) => t.replace(/^#/, ""))
      : ["ScholarDive", "JEE", "NEET"];
    const privacyStatus = process.env.YOUTUBE_PRIVACY_STATUS?.trim() || "public";
    const statusObj: Record<string, unknown> = { privacyStatus, selfDeclaredMadeForKids: false };
    if (payload.scheduledFor && privacyStatus === "private") {
      const isoTime = payload.scheduledFor.includes("T") ? payload.scheduledFor : `${payload.scheduledFor}T09:00:00Z`;
      const ts = Date.parse(isoTime);
      if (Number.isFinite(ts) && ts > Date.now() + 60_000) {
        statusObj.publishAt = new Date(ts).toISOString();
      }
    }

    const fileSize = (await stat(videoFile)).size;
    const initRes = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(fileSize),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: {
          title: (payload.title ?? payload.body).slice(0, 98),
          description: payload.body.slice(0, 4900),
          tags: rawTags.slice(0, 15),
          categoryId: "27", // Education
        },
        status: statusObj,
      }),
    });
    const uploadUrl = initRes.headers.get("location");
    if (!initRes.ok || !uploadUrl) {
      throw new Error(`YouTube resumable init failed (${initRes.status}): ${await initRes.text()}`);
    }

    const blob = await openAsBlob(videoFile, { type: "video/mp4" });
    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Length": String(fileSize), "Content-Type": "video/mp4" },
      body: blob,
    });
    const putText = await putRes.text();
    if (!putRes.ok) throw new Error(`YouTube binary PUT failed (${putRes.status}): ${putText.slice(0, 240)}`);
    const videoJson = JSON.parse(putText) as { id?: string };

    // Set custom thumbnail when provided and valid PNG
    const thumb = typeof payload.metadata?.thumbnailPath === "string" ? payload.metadata.thumbnailPath : undefined;
    if (videoJson.id && thumb && thumb.toLowerCase().endsWith(".png")) {
      try {
        const tBlob = await openAsBlob(thumb, { type: "image/png" });
        await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoJson.id)}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "image/png" },
          body: tBlob,
        });
      } catch {
        // Optional thumbnail permission (unverified channels may ignore thumbnails/set)
      }
    }

    return {
      channel: "youtube",
      status: "success",
      externalId: videoJson.id ?? `yt-${Date.now()}`,
      publishedAt: new Date().toISOString(),
      message: `Uploaded to YouTube (https://youtu.be/${videoJson.id ?? ""}).`,
    };
  }
}

export class TikTokAdapter extends SocialMediaAdapter {
  constructor() {
    super("tiktok", ["TIKTOK_ACCESS_TOKEN"]);
  }

  protected async publishDirect(payload: PublishPayload): Promise<PublishResult> {
    const token = process.env.TIKTOK_ACCESS_TOKEN!.trim();
    const videoFile = payload.mediaPaths?.find((p) => p.toLowerCase().endsWith(".mp4"));
    if (!videoFile) throw new Error("TikTok upload requires an .mp4 file.");
    const fileSize = (await stat(videoFile)).size;

    const initRes = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        post_info: {
          title: payload.body.slice(0, 2100),
          privacy_level: "PUBLIC_TO_EVERYONE",
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false,
        },
        source_info: { source: "FILE_UPLOAD", video_size: fileSize, chunk_size: fileSize, total_chunk_count: 1 },
      }),
    });
    const initJson = (await initRes.json()) as { data?: { publish_id?: string; upload_url?: string }; error?: { message?: string } };
    if (!initRes.ok || !initJson.data?.upload_url) {
      throw new Error(`TikTok init failed (${initRes.status}): ${initJson.error?.message ?? "unknown"}`);
    }

    const buf = await readFile(videoFile);
    const putRes = await fetch(initJson.data.upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": `bytes 0-${fileSize - 1}/${fileSize}`,
        "Content-Length": String(fileSize),
      },
      body: buf,
    });
    if (!putRes.ok) throw new Error(`TikTok binary upload failed (${putRes.status})`);

    return {
      channel: "tiktok",
      status: "success",
      externalId: initJson.data.publish_id ?? `tt-${Date.now()}`,
      publishedAt: new Date().toISOString(),
      message: "Uploaded via TikTok Content Posting API v2.",
    };
  }
}
