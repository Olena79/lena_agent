import { getEnv } from '../config/env.js';
import { newStealthPage, randomDelay } from './browser.manager.js';
import type { IJobSource, RawJob } from './source.interface.js';

const SEL = {
  jobTile:     'article.job-tile, [data-test="job-tile"]',
  titleAnchor: 'h2 a, [data-test="job-title"]',
  descriptionCandidates: [
    '[data-test="job-description-text"]',
    '[data-test="JobDescription"]',
    '[data-test="job-description"]',
    '.job-description-text',
    '.description',
    'p',
    'span',
  ],
  budget: '[data-test="budget"], [data-test="job-type"], [data-test="JobInfoItem"], .job-tile-price',
} as const;

export class UpworkSource implements IJobSource {
  readonly name = 'Upwork';

  async fetch(): Promise<RawJob[]> {
    const searchUrl = getEnv('UPWORK_SEARCH_URL');
    const page = await newStealthPage();

    try {
      console.log('[Upwork] Navigating to search page…');
      await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await randomDelay();
      await page.mouse.wheel(0, 400);
      await randomDelay(800, 1500);

      let hasTiles = await page.waitForSelector(SEL.jobTile, { timeout: 15_000 })
        .then(() => true).catch(() => false);

      if (!hasTiles) {
        const MANUAL_TIMEOUT_MS = 3 * 60 * 1000;
        console.warn(
          '[Upwork] No tiles found — CAPTCHA or login wall detected.\n' +
          `         → Complete verification in the browser. Waiting up to ${MANUAL_TIMEOUT_MS / 60_000} min…`
        );
        hasTiles = await page.waitForSelector(SEL.jobTile, { timeout: MANUAL_TIMEOUT_MS })
          .then(() => { console.log('[Upwork] Verification passed ✓'); return true; })
          .catch(() => false);
      }

      if (!hasTiles) {
        console.error('[Upwork] Timed out. Saving scraper-debug.png and skipping.');
        await page.screenshot({ path: 'scraper-debug.png', fullPage: true });
        return [];
      }

      type SELType = typeof SEL;
      type ExtractedJob = { title: string; url: string; description: string; budget: string };

      const jobs = await page.$$eval<ExtractedJob[], SELType>(
        SEL.jobTile,
        (tiles: Element[], selectors: SELType): ExtractedJob[] =>
          tiles.map((tile: Element): ExtractedJob => {
            const anchor   = tile.querySelector(selectors.titleAnchor);
            const budgetEl = tile.querySelector(selectors.budget);
            const href     = anchor?.getAttribute('href') ?? '';
            const url      = href.startsWith('http') ? href : `https://www.upwork.com${href}`;
            const title    = anchor?.textContent?.trim() ?? '';

            let description = '';
            for (const sel of selectors.descriptionCandidates) {
              const text = tile.querySelector(sel)?.textContent?.trim() ?? '';
              if (text.length > 30) { description = text; break; }
            }

            return {
              title,
              url,
              description:  description || title,
              budget:       budgetEl?.textContent?.trim() ?? '',
            };
          }).filter((j: ExtractedJob) => Boolean(j.title && j.url)),
        SEL,
      );

      console.log(`[Upwork] Extracted ${jobs.length} listings`);

      return jobs.map((j) => ({
        jobId:       j.url,
        title:       j.title,
        description: j.budget ? `${j.description}\nBudget: ${j.budget}` : j.description,
        url:         j.url,
        source:      'upwork',
      }));
    } catch (error) {
      console.error('[Upwork] Scrape failed:', error);
      return [];
    } finally {
      await page.close();
    }
  }
}
