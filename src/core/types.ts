export type ChannelId =
  | "x"
  | "linkedin"
  | "instagram"
  | "youtube"
  | "tiktok"
  | "owned-app"
  | "owned-web";

export type ContentFormat = "short-form-video" | "post" | "thread" | "article" | "showcase";

export type AssetType = "script" | "caption" | "storyboard" | "video" | "image" | "thumbnail";

export type JobStatus =
  | "draft"
  | "generated"
  | "media_ready"
  | "scheduled"
  | "published"
  | "failed";

export interface ProductProfile {
  id: string;
  name: string;
  description: string;
  audience: string[];
  valueProps: string[];
  tone: string;
  goals: string[];
  websiteUrl?: string;
  defaultHashtags?: string[];
}

export interface ContentBrief {
  id: string;
  productId: string;
  topic: string;
  angle: string;
  format: ContentFormat;
  targetChannels: ChannelId[];
  callToAction?: string;
  scheduledFor?: string;
  preferredEpisodePrefixes?: string[];
  tags?: string[];
}

export interface GeneratedAsset {
  id: string;
  type: AssetType;
  channel?: ChannelId;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface ContentJob {
  id: string;
  brief: ContentBrief;
  status: JobStatus;
  assets: GeneratedAsset[];
  publishResults: PublishResult[];
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface PublishPayload {
  jobId: string;
  channel: ChannelId;
  title?: string;
  body: string;
  mediaPaths?: string[];
  scheduledFor?: string;
  metadata?: Record<string, unknown>;
}

export interface PublishResult {
  channel: ChannelId;
  status: "success" | "failed" | "skipped";
  externalId?: string;
  publishedAt?: string;
  message: string;
}

export interface ChannelAdapter {
  id: ChannelId;
  isConfigured(): boolean;
  publish(payload: PublishPayload): Promise<PublishResult>;
}
