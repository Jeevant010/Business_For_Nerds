import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ContentJob } from "../core/types.js";

export class JsonJobStore {
  constructor(private readonly baseDir: string) {}

  private jobsFile(): string {
    return path.join(this.baseDir, "jobs.json");
  }

  async init(): Promise<void> {
    await mkdir(this.baseDir, { recursive: true });
    try {
      await readFile(this.jobsFile(), "utf8");
    } catch {
      await writeFile(this.jobsFile(), JSON.stringify([], null, 2), "utf8");
    }
  }

  async listJobs(): Promise<ContentJob[]> {
    await this.init();
    const raw = await readFile(this.jobsFile(), "utf8");
    return JSON.parse(raw) as ContentJob[];
  }

  async saveJob(job: ContentJob): Promise<void> {
    const jobs = await this.listJobs();
    const idx = jobs.findIndex((j) => j.id === job.id);
    if (idx >= 0) jobs[idx] = job;
    else jobs.push(job);
    await writeFile(this.jobsFile(), JSON.stringify(jobs, null, 2), "utf8");
  }

  async getJob(id: string): Promise<ContentJob | undefined> {
    const jobs = await this.listJobs();
    return jobs.find((j) => j.id === id);
  }
}
