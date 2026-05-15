import type { IJobSource, RawJob } from '../sources/source.interface.js';
import { closeBrowser } from '../sources/browser.manager.js';

// ─── Source registry ───────────────────────────────────────────────────────────

const sources: IJobSource[] = [];

export function registerSource(source: IJobSource): void {
  sources.push(source);
  console.log(`[Scraper] Registered source: ${source.name}`);
}

// ─── Fetch all ─────────────────────────────────────────────────────────────────
// Sources run sequentially so the browser window stays uncluttered
// and Upwork's manual-verification flow doesn't overlap with other tabs.

export async function fetchAllJobs(): Promise<RawJob[]> {
  const all: RawJob[] = [];

  for (const source of sources) {
    try {
      const jobs = await source.fetch();
      console.log(`[${source.name}] ${jobs.length} item(s) fetched`);
      all.push(...jobs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[${source.name}] Ошибка — пропускаю: ${msg}`);
    }
  }

  return all;
}

// ─── Shutdown ──────────────────────────────────────────────────────────────────

export async function closeScraper(): Promise<void> {
  for (const source of sources) {
    await source.close?.().catch(() => {});
  }
  await closeBrowser();
}
