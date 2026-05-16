import { createRequire } from 'module';
import { TelegramClient } from 'telegram';
import type { IJobSource, RawJob } from './source.interface.js';

// StringSession lives in a CJS sub-module not reachable via NodeNext type resolution
const _require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { StringSession } = _require('telegram/sessions') as { StringSession: new (value?: string) => any };

// ─── Channel list ──────────────────────────────────────────────────────────────
// Built-in list is merged with TELEGRAM_CHANNELS env var (comma-separated).
// Add channels in .env without touching code: TELEGRAM_CHANNELS=@my_channel,@other

const BUILT_IN_CHANNELS: string[] = [
  // ── Ukrainian / CIS ──────────────────────────────────────────────────────────
  '@javascript_jobs',
  '@javascript_jobs_feed',
  '@react_jobs_ukraine',
  '@react_jobs',
  '@reactjobs',
  '@nodejs_jobs',
  '@typescript_jobs',
  '@frontend_jobs',
  '@frontendjobs',
  '@hiring_it_ukraine',
  '@freelancehunt_jobs',
  '@djinni_jobs',
  // ── International / English ──────────────────────────────────────────────────
  '@web3jobs',           // Web3 & blockchain job posts
  '@remotejobs_io',      // Remote OK & global remote jobs
  '@reactjobboard',      // React-specific international board
  '@freelance_choice',   // Freelance projects & gigs (international)
  '@dev_jobs_english',   // English-language dev jobs feed
  '@nodejs_jobs_global', // Node.js / backend remote posts
  '@frontend_jobs_global', // Frontend remote job posts
  '@it_jobs_world',      // Broad IT jobs — global
];

// ─── Keyword filter ────────────────────────────────────────────────────────────
// A message must match AT LEAST ONE tech keyword AND
// AT LEAST ONE job-signal word (or contain a currency + number like "$500").

const TECH_KW = [
  // Frameworks & runtimes
  'react', 'node.js', 'nodejs', 'node js', 'typescript', 'javascript',
  'next.js', 'nextjs', 'mongo', 'mongodb', 'vue.js', 'vuejs', 'angular',
  // Role labels (semantic core)
  'frontend', 'front-end', 'fullstack', 'full-stack',
  'javascript developer', 'typescript developer',
  'web developer', 'frontend developer', 'fullstack developer',
  'js developer', 'ts developer',
];

const JOB_KW = [
  // English — work type
  'freelance', 'contract', 'project base', 'project-based', 'part-time',
  'fixed price', 'hourly', 'per hour', 'short-term',
  // English — hiring signals
  'remote', 'hiring', 'we are looking', 'looking for', 'seeking',
  'budget', 'open to work', 'job', 'vacancy', 'work', 'develop',
  // Ukrainian / Russian
  'фриланс', 'ищем', 'ищу', 'нужен', 'нужна', 'нужны', 'требуется', 'требуются',
  'бюджет', 'оплата', 'удалённо', 'вакансия', 'проект', 'разработчик',
  'контракт', 'подработка', 'part time', 'часть времени',
];

// A price pattern is a strong standalone signal — almost certainly a job post
const PRICE_RE = /[$₴€£]\s*\d+|\d+\s*[$₴€£k]/i;

function isJobPost(text: string): boolean {
  const lower      = text.toLowerCase();
  const hasTech    = TECH_KW.some((kw) => lower.includes(kw));
  const hasJobSign = JOB_KW.some((kw) => lower.includes(kw));
  const hasPrice   = PRICE_RE.test(text);
  return hasTech && (hasJobSign || hasPrice);
}

// ─── Title extraction ──────────────────────────────────────────────────────────
// Telegram job posts usually lead with the role on the first non-empty line,
// often prefixed with emoji. Strip leading emoji/punctuation, cap at 120 chars.

const EMOJI_STRIP = /^[\p{Emoji}\p{P}\s]+/u;

function extractTitle(text: string): string {
  const firstLine = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? '';
  const clean     = firstLine.replace(EMOJI_STRIP, '').trim() || firstLine;
  return (clean || 'Telegram job post').slice(0, 120);
}

// ─── Source ────────────────────────────────────────────────────────────────────

const MESSAGES_PER_CHANNEL = 50;

export class TelegramChannelsSource implements IJobSource {
  readonly name = 'Telegram Channels';
  private client: TelegramClient | null = null;

  // ── Client bootstrap ────────────────────────────────────────────────────────

  private async getClient(): Promise<TelegramClient> {
    if (this.client?.connected) return this.client;

    const apiId   = parseInt((process.env.TELEGRAM_API_ID   ?? '').trim(), 10);
    const apiHash =           (process.env.TELEGRAM_API_HASH ?? '').trim();
    // Strip any accidental whitespace or duplicate-prefix artefacts from the session string
    const session =           (process.env.TELEGRAM_SESSION  ?? '').trim()
      .replace(/^TELEGRAM_SESSION=/i, ''); // guard against copy-paste doubling

    if (!apiId || !apiHash) {
      throw new Error('TELEGRAM_API_ID / TELEGRAM_API_HASH not set');
    }
    if (!session) {
      throw new Error('TELEGRAM_SESSION missing — run: npm run tg-session');
    }

    this.client = new TelegramClient(new StringSession(session), apiId, apiHash, {
      connectionRetries: 3,
    });
    await this.client.connect();
    return this.client;
  }

  // ── Public fetch ────────────────────────────────────────────────────────────

  async fetch(): Promise<RawJob[]> {
    const extra    = (process.env.TELEGRAM_CHANNELS ?? '')
      .split(',').map((c) => c.trim()).filter(Boolean);
    const channels = [...new Set([...BUILT_IN_CHANNELS, ...extra])];

    // If Telegram credentials aren't configured, skip gracefully
    let client: TelegramClient;
    try {
      client = await this.getClient();
    } catch (err) {
      console.warn(`[TG Channels] Skipping — ${(err as Error).message}`);
      return [];
    }

    const allJobs: RawJob[]  = [];
    const seenIds            = new Set<string>(); // cross-channel dedup within one scan

    for (const channel of channels) {
      try {
        const jobs = await this.readChannel(client, channel, seenIds);
        allJobs.push(...jobs);
        console.log(`[TG Channels] ${channel}: ${jobs.length} matching post(s)`);
      } catch (err) {
        console.error(`[TG Channels] ${channel} — ${(err as Error).message}`);
      }
    }

    console.log(`[TG Channels] Total: ${allJobs.length} job post(s) across ${channels.length} channels`);
    return allJobs;
  }

  // ── Per-channel reader ──────────────────────────────────────────────────────

  private async readChannel(
    client: TelegramClient,
    channel: string,
    seenIds: Set<string>,
  ): Promise<RawJob[]> {
    const messages = await client.getMessages(channel, { limit: MESSAGES_PER_CHANNEL });
    const jobs: RawJob[] = [];

    for (const msg of messages) {
      const text = msg.message ?? '';
      if (text.length < 40)  continue; // too short to be a real post
      if (!isJobPost(text))  continue; // doesn't match keyword conditions

      const slug  = channel.replace('@', '');
      const jobId = `tg-${slug}-${msg.id}`;

      if (seenIds.has(jobId)) continue;
      seenIds.add(jobId);

      jobs.push({
        jobId,
        title:       extractTitle(text),
        description: text.slice(0, 1500),
        url:         `https://t.me/${slug}/${msg.id}`,
        source:      `telegram:${channel}`,
      });
    }

    return jobs;
  }

  // ── Cleanup ─────────────────────────────────────────────────────────────────

  async close(): Promise<void> {
    if (this.client) {
      await this.client.disconnect();
      this.client = null;
    }
  }
}
