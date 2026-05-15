// ─── Shared job type ───────────────────────────────────────────────────────────
// Every source (Upwork, Hubstaff, Telegram…) must produce this shape.
// This is exactly what gets saved to MongoDB and passed to OpenAI.

export interface RawJob {
  jobId: string;       // stable unique key (URL or "source-id" composite)
  title: string;
  description: string;
  url: string;
  source: string;      // e.g. "upwork", "hubstaff", "telegram:@channel"
}

// ─── Source contract ───────────────────────────────────────────────────────────

export interface IJobSource {
  readonly name: string;
  fetch(): Promise<RawJob[]>;
  close?(): Promise<void>;        // optional cleanup (browser, network client…)
}
