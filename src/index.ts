import { loadConfig } from "./config/env.js";
import { ContentOrchestrator } from "./core/orchestrator.js";
import type { ContentBrief, ProductProfile } from "./core/types.js";

const demoProduct: ProductProfile = {
  id: "product_demo",
  name: "Acme Automate",
  description: "An app that automates repetitive business workflows and content operations.",
  audience: ["founders", "small teams", "marketers"],
  valueProps: [
    "Turn one idea into channel-ready content",
    "Generate scripts, captions, and video manifests automatically",
    "Publish to social and owned channels from one pipeline",
  ],
  tone: "confident, clear, practical",
  goals: ["Show product value", "Drive signups", "Build trust through consistent posting"],
};

const demoBrief: Omit<ContentBrief, "id" | "productId"> = {
  topic: "Automate your product launch content",
  angle: "Teams waste hours repurposing the same update for every channel.",
  format: "short-form-video",
  targetChannels: ["x", "linkedin", "instagram", "youtube", "tiktok", "owned-app", "owned-web"],
  callToAction: "Start your free trial",
};

async function main(): Promise<void> {
  const [command = "demo"] = process.argv.slice(2);
  const config = loadConfig();
  const orchestrator = new ContentOrchestrator(config);

  if (command === "demo") {
    const job = await orchestrator.runDemo(demoProduct, demoBrief);
    console.log(JSON.stringify({
      app: config.appName,
      jobId: job.id,
      status: job.status,
      assets: job.assets.map((a) => ({ type: a.type, channel: a.channel, content: a.content })),
      publishResults: job.publishResults,
      dataDir: config.dataDir,
    }, null, 2));
    return;
  }

  if (command === "list") {
    const jobs = await orchestrator.listJobs();
    console.log(JSON.stringify(jobs, null, 2));
    return;
  }

  console.error(`Unknown command: ${command}`);
  console.error("Usage: npm run dev -- [demo|list]");
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
