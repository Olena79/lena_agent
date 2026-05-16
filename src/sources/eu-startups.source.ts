import { newStealthPage, randomDelay } from './browser.manager.js';
import type { IJobSource, RawJob } from './source.interface.js';

// EU-Startups Job Board — eu-startups.com/jobs (WordPress-based, WP Job Manager plugin).
// No public RSS or API — scraped via Playwright.

const COUNTRY = 'EU';
const LOG_PFX = `[EU-Startups] [${COUNTRY}]`;
const BOARD_URL = 'https://eu-startups.com/jobs/';

// Keywords to keep from the full listing (tech filter applied client-side)
const FILTER_KW = [
  'react', 'node', 'typescript', 'javascript', 'frontend', 'front-end',
  'fullstack', 'full-stack', 'next.js', 'nextjs', 'vue', 'web developer',
];

// WP Job Manager selectors (eu-startups.com uses this plugin)
const SEL = {
  jobCard: [
    'li.job_listing',
    'article.job_listing',
    '.job-listing',
    'li[class*="job"]',
    'article',
  ].join(', '),

  titleAnchor: [
    'li.job_listing > a',        // WP Job Manager wraps the whole card in <a>
    'a.job_listing',
    'h3 a',
    'h2 a',
    '[class*="title"] a',
  ].join(', '),

  meta: '.job-type, .location, p.job-type, [class*="type"]',
} as const;

export class EuStartupsSource implements IJobSource {
  readonly name = 'EU-Startups';

  async fetch(): Promise<RawJob[]> {
    const page = await newStealthPage();

    try {
      console.log(`${LOG_PFX} Loading job board…`);
      await page.goto(BOARD_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await randomDelay(1500, 2500);

      if (page.isClosed()) return [];

      const hasCards = await page.waitForSelector(SEL.jobCard, { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);

      if (!hasCards) {
        console.warn(`${LOG_PFX} No job cards found — trying link scan`);
        return this.fallbackLinkScrape(page);
      }

      type SELType = typeof SEL;
      type Extracted = { title: string; url: string; meta: string };

      const raw = await page.$$eval<Extracted[], SELType>(
        SEL.jobCard,
        (cards, s) =>
          cards.map((card) => {
            const anchor = card.querySelector(s.titleAnchor) as HTMLAnchorElement | null;
            // WP Job Manager: the whole <li> is sometimes wrapped in <a>
            const self = card.tagName === 'A' ? card as HTMLAnchorElement : null;
            const href = anchor?.href ?? self?.href ?? '';
            const title = (anchor?.textContent ?? self?.textContent ?? card.querySelector('h3, h2')?.textContent ?? '').trim();
            const meta = card.querySelector(s.meta)?.textContent?.trim() ?? '';
            return { title, url: href, meta };
          }).filter((j) => Boolean(j.title && j.url && j.url.includes('://'))),
        SEL,
      );

      console.log(`${LOG_PFX} Found ${raw.length} listings, applying keyword filter…`);

      const filtered = raw.filter(({ title, meta }) => {
        const text = `${title} ${meta}`.toLowerCase();
        return FILTER_KW.some((kw) => text.includes(kw));
      });

      console.log(`${LOG_PFX} ${filtered.length} listings after filter`);

      return filtered.map((j) => ({
        jobId:       j.url,
        title:       j.title,
        description: j.meta ? `${j.title} — ${j.meta}` : j.title,
        url:         j.url,
        source:      'eu-startups',
      }));
    } catch (err) {
      console.error(`${LOG_PFX} Error:`, err);
      return [];
    } finally {
      await page.close();
    }
  }

  private async fallbackLinkScrape(
    page: Awaited<ReturnType<typeof newStealthPage>>,
  ): Promise<RawJob[]> {
    try {
      if (page.isClosed()) return [];

      const links = await page.$$eval(
        'a[href*="/jobs/"]',
        (els) =>
          els.map((el) => ({
            title: el.textContent?.trim() ?? '',
            url:   (el as HTMLAnchorElement).href,
          })).filter((l) => l.title.length > 5 && !l.url.endsWith('/jobs/')),
      );

      const filtered = links.filter(({ title }) =>
        FILTER_KW.some((kw) => title.toLowerCase().includes(kw)),
      );

      console.log(`${LOG_PFX} Fallback: ${filtered.length} matching links`);
      return filtered.map((l) => ({
        jobId:       l.url,
        title:       l.title,
        description: l.title,
        url:         l.url,
        source:      'eu-startups',
      }));
    } catch (err) {
      console.error(`${LOG_PFX} Fallback failed:`, err);
      return [];
    }
  }
}
