import cron from 'node-cron';
import { getEnvInt } from '../config/env.js';
import { isDuplicate, Job } from './db.service.js';
import { analyzeJob } from './ai.service.js';
import { sendJobAlert, sendScanSummary } from './telegram.service.js';
import { fetchAllJobs } from './scraper.service.js';
import type { RawJob } from '../sources/source.interface.js';

// ─── Types ─────────────────────────────────────────────────────────────────────

type JobResult = 'duplicate' | 'matched' | 'ignored';

// Maps the raw source string to a human-readable platform + country label.
function platformLabel(source: string): string {
  if (source.startsWith('telegram:')) return `Telegram [${source.slice(9)}]`;
  const map: Record<string, string> = {
    djinni:         'Djinni [UA]',
    dice:           'Dice [USA/Global]',
    reed:           'Reed [UK]',
    'eu-startups':  'EU-Startups [EU]',
    hubstaff:       'Hubstaff [Global]',
    weworkremotely: 'WeWorkRemotely [Global]',
  };
  return map[source] ?? `[${source}]`;
}

// ─── Pipeline ──────────────────────────────────────────────────────────────────

async function processJob(raw: RawJob): Promise<JobResult> {
  if (await isDuplicate(raw.jobId)) {
    console.log(`[Scanner] ⟳ Already in DB: "${raw.title}"`);
    return 'duplicate';
  }

  const { isMatch, budget, reason } = await analyzeJob(raw.title, raw.description);

  // Always persist — even rejected jobs are stored so we never process them twice.
  // isRelevant drives the notification; status stays human-readable.
  const created = await Job.create({
    ...raw,
    isRelevant: isMatch,
    status:     isMatch ? 'analyzed' : 'ignored',
    budget,
    summary: reason,
  });

  const platform = platformLabel(raw.source);

  if (isMatch) {
    const mongoId = String(created._id);
    await sendJobAlert({ title: raw.title, url: raw.url, budget, reason, mongoId, source: raw.source });
    console.log(`[Scanner] ✓ Relevant: "${raw.title}" (${budget}) | ${platform}`);
    return 'matched';
  }

  console.log(`[Scanner] ✗ Filtered out: "${raw.title}" — ${reason} | ${platform}`);
  return 'ignored';
}

async function runScan(): Promise<void> {
  console.log('[Scanner] Scan started at', new Date().toISOString());

  try {
    const all = await fetchAllJobs();

    if (all.length === 0) {
      console.log('[Scanner] No items fetched from any source');
      return;
    }

    const stats = { total: all.length, duplicates: 0, analyzed: 0, matched: 0 };

    for (const job of all) {
      const result = await processJob(job).catch((err): JobResult => {
        console.error(`[Scanner] Error processing "${job.title}":`, err);
        return 'ignored';
      });

      if (result === 'duplicate')      stats.duplicates++;
      else if (result === 'matched') { stats.analyzed++; stats.matched++; }
      else                             stats.analyzed++;
    }

    console.log(
      `[Scanner] Done — total: ${stats.total}, ` +
      `duplicates: ${stats.duplicates}, ` +
      `analyzed: ${stats.analyzed}, ` +
      `matched: ${stats.matched}`
    );

    if (stats.matched === 0) {
      await sendScanSummary(stats);
    }
  } catch (error) {
    console.error('[Scanner] Unexpected error (skipping cycle):', error);
  }
}

// ─── Scheduler ─────────────────────────────────────────────────────────────────

export function startScanner(): void {
  const intervalMinutes = getEnvInt('SCAN_INTERVAL_MINUTES', 30);
  const cronExpr = `*/${intervalMinutes} * * * *`;

  runScan();
  cron.schedule(cronExpr, runScan);

  console.log(`[Scanner] Scheduled every ${intervalMinutes} min`);
}
