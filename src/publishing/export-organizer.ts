import { copyFile, link, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AppConfig } from "../config/env.js";
import { filterAllowedChannels, validatePostableCopy } from "../core/content-guard.js";
import type { ChannelId } from "../core/types.js";
import { readMonthlyPosts, type MonthlyPostRecord } from "./queue-publisher.js";

export interface ExportOrganizerOptions {
  config: AppConfig;
  outDir: string;
  dayStart: number;
  dayEnd: number;
  perChannelPerDay?: number;
  publicBaseUrl?: string;
}

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function hardlinkOrCopy(src: string, dest: string): Promise<void> {
  await mkdir(path.dirname(dest), { recursive: true });
  try {
    await link(src, dest);
  } catch {
    await copyFile(src, dest);
  }
}

function toRelQueuePath(absPath: string): string {
  const norm = absPath.replace(/\\/g, "/");
  const idx = norm.indexOf("monthly_queue/");
  return idx >= 0 ? norm.slice(idx + "monthly_queue/".length) : path.basename(absPath);
}

function slotTo24h(slot: string): string {
  const m = slot.match(/(\d{1,2}):(\d{2})/);
  if (!m) return "09:00";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

export async function exportChannelBundles(opts: ExportOrganizerOptions): Promise<{
  outDir: string;
  totalExported: number;
  byChannel: Record<string, number>;
  schedulers: string[];
}> {
  const { config } = opts;
  const outAbs = path.resolve(opts.outDir);
  const allPosts = await readMonthlyPosts(config.monthlyQueueDir);

  const screened = allPosts.filter((p) => {
    if (p.day < opts.dayStart || p.day > opts.dayEnd) return false;
    if (filterAllowedChannels([p.channel], config).length === 0) return false;
    const copyCheck = validatePostableCopy([p.title, p.description, p.caption, p.hashtags.join(" ")], config);
    return copyCheck.allowed;
  });

  // Optional smart cap per channel per day (prevents new social accounts from hitting spam limits!)
  const selected: MonthlyPostRecord[] = [];
  if (opts.perChannelPerDay && opts.perChannelPerDay > 0) {
    const dayChanCounts = new Map<string, number>();
    // Prioritize diverse kinds (flagship_film -> zoom_spotlight -> anim_video -> carousel -> kinetic_trap -> posters)
    const priorityOrder: Record<string, number> = {
      flagship_film: 1,
      zoom_spotlight: 2,
      anim_video: 3,
      carousel_5slide: 4,
      kinetic_trap: 5,
      poster_mission: 6,
      poster_playbook: 7,
      poster_formula: 8,
    };
    const sorted = [...screened].sort((a, b) => {
      if (a.day !== b.day) return a.day - b.day;
      return (priorityOrder[a.kind] ?? 9) - (priorityOrder[b.kind] ?? 9);
    });
    for (const p of sorted) {
      const k = `${p.day}:${p.channel}`;
      const cur = dayChanCounts.get(k) ?? 0;
      if (cur < opts.perChannelPerDay) {
        dayChanCounts.set(k, cur + 1);
        selected.push(p);
      }
    }
  } else {
    selected.push(...screened);
  }

  selected.sort((a, b) => (a.day !== b.day ? a.day - b.day : a.postId.localeCompare(b.postId)));

  const baseUrl = opts.publicBaseUrl?.trim().replace(/\/+$/, "");
  const byChannelCount: Record<string, number> = {};
  const bufferRows: string[] = [csvCell("Text") + "," + csvCell("Channel") + "," + csvCell("Posting Time") + "," + csvCell("Title") + "," + csvCell("MediaFile") + "," + csvCell("FirstComment")];
  const metricoolRows: string[] = [
    ["Text", "Date", "Time", "Twitter", "LinkedIn", "Instagram", "TikTok", "YouTube", "Post Type", "Video Title", "Picture Url 1", "Picture Url 2", "Picture Url 3", "Picture Url 4", "Picture Url 5", "Video Url", "Local Media Files"]
      .map(csvCell)
      .join(","),
  ];
  const ytRows: string[] = [
    ["Day", "ScheduledDate", "TimeSlot", "PostId", "Kind", "AspectRatio", "Title", "Description", "Tags", "VideoFile", "ThumbnailFile"].map(csvCell).join(","),
  ];

  const guideLines: string[] = [
    `# Organized Upload Pack (Days ${opts.dayStart}–${opts.dayEnd}) — ${selected.length} Screened Posts`,
    "",
    `All files below are hardlinked (zero extra disk waste) into clean per-platform folders under \`by_channel/\`, plus bulk-scheduler CSVs in \`schedulers/\`.`,
    "",
  ];

  for (const p of selected) {
    byChannelCount[p.channel] = (byChannelCount[p.channel] ?? 0) + 1;
    const dPad = String(p.day).padStart(2, "0");
    const prefix = `d${dPad}_${p.postId}_${p.kind}`;
    const chanDir = path.join(outAbs, "by_channel", p.channel);
    const localExportFiles: string[] = [];

    if (p.mediaType === "carousel") {
      const carDir = path.join(chanDir, "carousels", prefix);
      for (let si = 0; si < p.mediaPaths.length; si++) {
        const dest = path.join(carDir, `slide_${si + 1}.png`);
        await hardlinkOrCopy(p.mediaPaths[si], dest);
        localExportFiles.push(path.relative(outAbs, dest));
      }
      await writeFile(
        path.join(carDir, "CAPTION.txt"),
        `TITLE: ${p.title}\nSCHEDULE: ${p.scheduledDate} ${p.timeSlot}\n\nCAPTION:\n${p.caption}\n\nHASHTAGS:\n${p.hashtags.join(" ")}\n\nFIRST COMMENT:\n${p.firstComment}\n`,
        "utf8",
      );
    } else if (p.mediaPaths.length > 0) {
      const sub = p.mediaType === "video" ? "videos" : "posters";
      const ext = path.extname(p.mediaPaths[0]) || (p.mediaType === "video" ? ".mp4" : ".png");
      const destMedia = path.join(chanDir, sub, `${prefix}${ext}`);
      await hardlinkOrCopy(p.mediaPaths[0], destMedia);
      localExportFiles.push(path.relative(outAbs, destMedia));

      if (p.mediaType === "video" && p.thumbnailPath) {
        const destThumb = path.join(chanDir, "thumbnails", `${prefix}_thumb.png`);
        await hardlinkOrCopy(p.thumbnailPath, destThumb);
      }

      await writeFile(
        path.join(chanDir, sub, `${prefix}_COPY.txt`),
        `TITLE: ${p.title}\nLANGUAGE: ${p.language}\nASPECT: ${p.aspectRatio}\nSCHEDULE: ${p.scheduledDate} ${p.timeSlot}\n\nDESCRIPTION:\n${p.description}\n\nHASHTAGS:\n${p.hashtags.join(" ")}\n\nFIRST COMMENT:\n${p.firstComment}\n`,
        "utf8",
      );
    }

    const hashtagsStr = p.hashtags.join(" ");
    const postText =
      p.channel === "x"
        ? `${p.hook} ${p.title}\n\n${p.cta}\n${p.hashtags.slice(0, 3).join(" ")}`.slice(0, 280)
        : `${p.caption}\n\n${hashtagsStr}`;

    const mediaRefs = p.mediaPaths.map((mp) => (baseUrl ? `${baseUrl}/${toRelQueuePath(mp)}` : mp));
    const t24 = slotTo24h(p.timeSlot);

    bufferRows.push([postText, p.channel, `${p.scheduledDate} ${t24}`, p.title, mediaRefs.join(" | "), p.firstComment].map(csvCell).join(","));

    const pics = p.mediaType === "video" ? ["", "", "", "", ""] : [0, 1, 2, 3, 4].map((idx) => mediaRefs[idx] ?? "");
    const vidUrl = p.mediaType === "video" ? (mediaRefs[0] ?? "") : "";
    const isCh = (c: ChannelId) => (p.channel === c ? "TRUE" : "FALSE");
    const postType = p.channel === "instagram" && p.mediaType === "video" ? "REEL" : "POST";

    metricoolRows.push(
      [
        postText,
        p.scheduledDate,
        t24,
        isCh("x"),
        isCh("linkedin"),
        isCh("instagram"),
        isCh("tiktok"),
        isCh("youtube"),
        postType,
        p.title.slice(0, 98),
        pics[0],
        pics[1],
        pics[2],
        pics[3],
        pics[4],
        vidUrl,
        localExportFiles.join(" | "),
      ]
        .map(csvCell)
        .join(","),
    );

    if (p.channel === "youtube") {
      ytRows.push(
        [
          p.day,
          p.scheduledDate,
          p.timeSlot,
          p.postId,
          p.kind,
          p.aspectRatio,
          p.title.slice(0, 98),
          `${p.description}\n\n${hashtagsStr}`,
          p.hashtags.map((h) => h.replace(/^#/, "")).join(","),
          localExportFiles[0] ?? "",
          `by_channel/youtube/thumbnails/${prefix}_thumb.png`,
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }

  const schedDir = path.join(outAbs, "schedulers");
  await mkdir(schedDir, { recursive: true });
  const bufPath = path.join(schedDir, "buffer_bulk.csv");
  const metPath = path.join(schedDir, "metricool_bulk.csv");
  const ytPath = path.join(schedDir, "youtube_upload_sheet.csv");
  const manPath = path.join(schedDir, "export_manifest.json");

  await Promise.all([
    writeFile(bufPath, bufferRows.join("\n"), "utf8"),
    writeFile(metPath, metricoolRows.join("\n"), "utf8"),
    writeFile(ytPath, ytRows.join("\n"), "utf8"),
    writeFile(manPath, JSON.stringify({ dayStart: opts.dayStart, dayEnd: opts.dayEnd, totalExported: selected.length, byChannel: byChannelCount, posts: selected }, null, 2), "utf8"),
    writeFile(
      path.join(outAbs, "README_UPLOAD.md"),
      [
        ...guideLines,
        "## Per-Channel Counts",
        ...Object.entries(byChannelCount).map(([c, n]) => `- **${c}**: ${n} ready post(s)`),
        "",
        "## Ready Scheduler CSVs",
        `- \`schedulers/metricool_bulk.csv\` — Metricool / Publer / generic bulk scheduler import`,
        `- \`schedulers/buffer_bulk.csv\` — Buffer-style text + media + schedule CSV`,
        `- \`schedulers/youtube_upload_sheet.csv\` — YouTube Studio / API upload queue`,
      ].join("\n"),
      "utf8",
    ),
  ]);

  return {
    outDir: outAbs,
    totalExported: selected.length,
    byChannel: byChannelCount,
    schedulers: [metPath, bufPath, ytPath, manPath],
  };
}
