import { newStealthPage, randomDelay } from './browser.manager.js';
import type { IJobSource, RawJob } from './source.interface.js';

const SEARCH_URLS = [
  // Keyword searches — broader catch for React/Node/TS roles
  'https://weworkremotely.com/remote-jobs/search?term=react',
  'https://weworkremotely.com/remote-jobs/search?term=node.js',
  'https://weworkremotely.com/remote-jobs/search?term=typescript',
  // Category pages as fallback coverage
  'https://weworkremotely.com/categories/remote-front-end-programming-jobs',
  'https://weworkremotely.com/categories/remote-full-stack-programming-jobs',
] as const;

const SEL = {
  jobCard: 'ul.jobs li[class*="feature"], ul.jobs li:not(.view-all)',
  titleAnchor: 'span.title, a span.title',
  company: 'span.company',
  region: 'span.region',
} as const;

export class WeWorkRemotelySource implements IJobSource {
  readonly name = 'WeWorkRemotely';

  async fetch(): Promise<RawJob[]> {
    const seen = new Map<string, RawJob>();

    for (const url of SEARCH_URLS) {
      try {
        const jobs = await this.fetchCategory(url);
        for (const job of jobs) {
          if (!seen.has(job.url)) seen.set(job.url, job);
        }
      } catch (err) {
        console.error(`[WWR] "${url}" failed — skipping:`, err);
      }
      await randomDelay(1500, 2500);
    }

    console.log(`[WWR] Total unique listings: ${seen.size}`);
    return [...seen.values()];
  }

  private async fetchCategory(categoryUrl: string): Promise<RawJob[]> {
    const page = await newStealthPage();
    const label = new URL(categoryUrl).searchParams.get('term')
      ?? categoryUrl.split('/').pop()
      ?? categoryUrl;

    try {
      if (page.isClosed()) return [];

      console.log(`[WWR] Fetching "${label}"…`);
      await page.goto(categoryUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await randomDelay(800, 1500);

      if (page.isClosed()) return [];

      // WWR is static HTML — wait for the job list to be present
      // WWR uses ul.jobs for categories and .jobs-container/.job for search results
      const cardSelector = 'ul.jobs li, .jobs-container .job, article.job';
      const hasCards = await page.waitForSelector(cardSelector, { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);

      if (!hasCards) {
        console.warn(`[WWR] No listings found for "${label}"`);
        return [];
      }

      type Extracted = { title: string; url: string; company: string; region: string };

      const raw = await page.$$eval<Extracted[]>(
        cardSelector,
        (items: Element[]): Extracted[] =>
          items
            .map((li: Element): Extracted | null => {
              const anchor  = li.querySelector('a[href*="/remote-jobs/"], a[href*="/jobs/"]') ?? li.querySelector('a');
              const href    = anchor?.getAttribute('href') ?? '';
              if (!href || href.includes('view-all') || href === '#') return null;

              const url     = href.startsWith('http') ? href : `https://weworkremotely.com${href}`;
              // title: dedicated span, h2/h3, or anchor text
              const title   = (
                li.querySelector('span.title, h2, h3')?.textContent?.trim() ||
                anchor?.textContent?.trim()
              ) ?? '';
              const company = li.querySelector('span.company, .company')?.textContent?.trim() ?? '';
              const region  = li.querySelector('span.region, .region')?.textContent?.trim() ?? '';

              return title ? { title, url, company, region } : null;
            })
            .filter((j): j is Extracted => j !== null),
      );

      console.log(`[WWR] "${label}": ${raw.length} listings`);

      return raw.map((j) => ({
        jobId:       j.url,
        title:       j.title,
        description: [j.company, j.region].filter(Boolean).join(' — ') || j.title,
        url:         j.url,
        source:      'weworkremotely',
      }));
    } catch (err) {
      console.error(`[WWR] Error for "${label}":`, err);
      return [];
    } finally {
      await page.close();
    }
  }
}
