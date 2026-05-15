import { type Page } from 'playwright';
import { newStealthPage, randomDelay } from './browser.manager.js';
import type { IJobSource, RawJob } from './source.interface.js';

// ─── Modal dismissal ───────────────────────────────────────────────────────────
// Hubstaff sometimes shows a maintenance or cookie modal that blocks the page.
// This runs after every navigation and clicks away any OK-style button it finds.

async function dismissMaintenanceModal(page: Page): Promise<void> {
  try {
    // Strategy 1: role-based lookup (most reliable across Hubstaff UI changes)
    const okBtn = page.getByRole('button', { name: /^(ok|got it|continue|dismiss|close)$/i });
    if (await okBtn.count() > 0) {
      await okBtn.first().click({ timeout: 2_000 });
      console.log('[Hubstaff] Modal dismissed ✓');
      await page.waitForTimeout(3000); // wait for jobs to load after modal closes
      return;
    }

    // Strategy 2: any button inside a dialog / modal container
    const modalBtns = page.locator('[role="dialog"] button, .modal button, dialog button');
    const total = await modalBtns.count();
    for (let i = 0; i < total; i++) {
      const text = ((await modalBtns.nth(i).textContent()) ?? '').trim();
      if (/^(ok|got it|continue|dismiss|close)$/i.test(text)) {
        await modalBtns.nth(i).click({ timeout: 2_000 });
        console.log(`[Hubstaff] Modal dismissed via "${text}" button ✓`);
        await page.waitForTimeout(3000); // wait for jobs to load after modal closes
        return;
      }
    }
  } catch {
    // No modal found — proceed normally
  }
}

// ─── Config ────────────────────────────────────────────────────────────────────

const BASE_URL = 'https://talent.hubstaff.com/search/jobs';
// Run a separate search pass for each keyword, then deduplicate by URL
const SEARCH_KEYWORDS = ['React', 'Node.js', 'TypeScript'] as const;

function buildUrl(keyword: string): string {
  const p = new URLSearchParams({
    'search[keywords]': keyword,
    'search[type]':     '0',   // type 0 = project/gig, not full-time
    'sort_by':          'recent',
  });
  return `${BASE_URL}?${p}`;
}

// ─── Selectors ─────────────────────────────────────────────────────────────────
// Hubstaff Talent is server-rendered (no heavy JS SPA) — selectors are stable.

const SEL = {
  jobCard: [
    '.agency-profile-card',
    '.search-result-item',
    '.job-listing',
    '[class*="JobCard"]',
    '[data-job-id]',
    'article',
  ].join(', '),

  titleAnchor: [
    'h2 a',
    'h3 a',
    '.job-title a',
    '.profile-name a',
    '[class*="title"] a',
  ].join(', '),

  description: [
    '.job-description',
    '.profile-description',
    '[class*="description"] p',
    'p.description',
    'p.text',
  ].join(', '),

  rate: [
    '.rate',
    '.hourly-rate',
    '[class*="rate"]',
    '[class*="budget"]',
    '[class*="price"]',
  ].join(', '),
} as const;

// ─── Source ────────────────────────────────────────────────────────────────────

export class HubstaffSource implements IJobSource {
  readonly name = 'Hubstaff Talent';

  async fetch(): Promise<RawJob[]> {
    // Map keyed by URL ensures cross-keyword deduplication
    const seen = new Map<string, RawJob>();

    for (const keyword of SEARCH_KEYWORDS) {
      try {
        const jobs = await this.fetchByKeyword(keyword);
        for (const job of jobs) {
          if (!seen.has(job.url)) seen.set(job.url, job);
        }
      } catch (err) {
        // One keyword failing must not stop the remaining keywords or other sources
        console.error(`[Hubstaff] Keyword "${keyword}" aborted — skipping:`, err);
      }
      // Polite pause between keyword requests
      await randomDelay(1500, 2500);
    }

    console.log(`[Hubstaff] Total unique listings: ${seen.size}`);
    return [...seen.values()];
  }

  // ─── Single keyword pass ──────────────────────────────────────────────────────

  private async fetchByKeyword(keyword: string): Promise<RawJob[]> {
    const searchUrl = buildUrl(keyword);
    const page = await newStealthPage();

    try {
      if (page.isClosed()) return [];

      console.log(`[Hubstaff] Searching "${keyword}"…`);
      await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await randomDelay(1000, 1800);

      if (page.isClosed()) return [];

      await dismissMaintenanceModal(page);

      const hasCards = await page.waitForSelector(SEL.jobCard, { timeout: 20_000 })
        .then(() => true)
        .catch(() => false);

      if (!hasCards) {
        return this.fallbackLinkScrape(page, keyword);
      }

      type SELType = typeof SEL;
      type Extracted = { title: string; url: string; description: string; rate: string };

      const raw = await page.$$eval<Extracted[], SELType>(
        SEL.jobCard,
        (cards: Element[], s: SELType): Extracted[] =>
          cards.map((card: Element): Extracted => {
            const anchor  = card.querySelector(s.titleAnchor);
            const rateEl  = card.querySelector(s.rate);
            const href    = anchor?.getAttribute('href') ?? '';
            const url     = href.startsWith('http') ? href : `https://talent.hubstaff.com${href}`;
            const title   = anchor?.textContent?.trim() ?? '';

            // Walk all text nodes inside the card; pick the first with ≥ 40 chars
            // that isn't just repeating the title
            let description = card.querySelector(s.description)?.textContent?.trim() ?? '';
            if (!description || description.length < 40) {
              const candidates = Array.from(card.querySelectorAll('p, span, div'));
              for (const el of candidates) {
                const t = el.textContent?.trim() ?? '';
                if (t.length >= 40 && t !== title) { description = t; break; }
              }
            }

            return {
              title,
              url,
              description: description || title,
              rate:        rateEl?.textContent?.trim() ?? '',
            };
          }).filter((j: Extracted) => Boolean(j.title && j.url)),
        SEL,
      );

      console.log(`[Hubstaff] "${keyword}": ${raw.length} listings`);

      return raw.map((j) => ({
        jobId:       j.url,
        title:       j.title,
        description: j.rate ? `${j.description}\nRate: ${j.rate}` : j.description,
        url:         j.url,
        source:      'hubstaff',
      }));
    } catch (err) {
      console.error(`[Hubstaff] Error for "${keyword}":`, err);
      return [];
    } finally {
      await page.close();
    }
  }

  // ─── Fallback: harvest every <a> pointing to a job page ──────────────────────

  private async fallbackLinkScrape(
    page: Awaited<ReturnType<typeof newStealthPage>>,
    keyword: string,
  ): Promise<RawJob[]> {
    try {
      if (page.isClosed()) {
        console.warn(`[Hubstaff] Fallback skipped for "${keyword}" — page already closed`);
        return [];
      }

      const links = await page.$$eval(
        'a[href*="/jobs/"]',
        (els: Element[]) =>
          els.map((el) => ({
            title: el.textContent?.trim() ?? '',
            url:   (el as HTMLAnchorElement).href,
          })).filter((l) => l.title.length > 5 && l.url.includes('/jobs/')),
      );

      if (links.length === 0) {
        console.warn(`[Hubstaff] No results for "${keyword}" — page may have changed structure`);
        return [];
      }

      console.log(`[Hubstaff] Fallback for "${keyword}": ${links.length} links`);
      return links.map((l) => ({
        jobId:       l.url,
        title:       l.title,
        description: l.title,
        url:         l.url,
        source:      'hubstaff',
      }));
    } catch (err) {
      console.error(`[Hubstaff] Fallback failed for "${keyword}":`, err);
      return [];
    }
  }
}
