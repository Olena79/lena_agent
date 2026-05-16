import { newStealthPage, randomDelay } from './browser.manager.js';
import type { IJobSource, RawJob } from './source.interface.js';

const BASE_URL = 'https://djinni.co/jobs/';
const KEYWORDS = ['JavaScript', 'React', 'Node', 'TypeScript', 'Next.js', 'Frontend'] as const;

function buildUrl(keyword: string): string {
  const p = new URLSearchParams({ primary_keyword: keyword });
  return `${BASE_URL}?${p}`;
}

const SEL = {
  // Djinni renders jobs as <li class="job-list-item"> inside <ul id="vacancies-list">
  jobCard: 'li.job-list-item, .job-list-item, [class*="job-item"], article',
  titleAnchor: 'a.job-list-item__link, a[class*="job-list-item__link"], h3 a, h2 a, .job-list-item__title a',
  description: '.job-list-item__description, .job-list-item__job-info, [class*="description"] p, p.description',
  salary: '.public-salary-item, [class*="salary"], .salary, [class*="budget"]',
} as const;

export class DjinniSource implements IJobSource {
  readonly name = 'Djinni';

  async fetch(): Promise<RawJob[]> {
    const seen = new Map<string, RawJob>();

    for (const keyword of KEYWORDS) {
      try {
        const jobs = await this.fetchByKeyword(keyword);
        for (const job of jobs) {
          if (!seen.has(job.url)) seen.set(job.url, job);
        }
      } catch (err) {
        console.error(`[Djinni] Keyword "${keyword}" failed — skipping:`, err);
      }
      await randomDelay(1500, 2500);
    }

    console.log(`[Djinni] Total unique listings: ${seen.size}`);
    return [...seen.values()];
  }

  private async fetchByKeyword(keyword: string): Promise<RawJob[]> {
    const searchUrl = buildUrl(keyword);
    const page = await newStealthPage();

    try {
      if (page.isClosed()) return [];

      console.log(`[Djinni] Searching "${keyword}"…`);
      await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await randomDelay(1000, 1800);

      if (page.isClosed()) return [];

      const hasCards = await page.waitForSelector(SEL.jobCard, { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);

      if (!hasCards) {
        console.warn(`[Djinni] No job cards found for "${keyword}"`);
        return this.fallbackLinkScrape(page, keyword);
      }

      type SELType = typeof SEL;
      type Extracted = { title: string; url: string; description: string; salary: string };

      const raw = await page.$$eval<Extracted[], SELType>(
        SEL.jobCard,
        (cards: Element[], s: SELType): Extracted[] =>
          cards.map((card: Element): Extracted => {
            const anchor    = card.querySelector(s.titleAnchor);
            const salaryEl  = card.querySelector(s.salary);
            const href      = anchor?.getAttribute('href') ?? '';
            const url       = href.startsWith('http') ? href : `https://djinni.co${href}`;
            const title     = anchor?.textContent?.trim() ?? '';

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
              salary: salaryEl?.textContent?.trim() ?? '',
            };
          }).filter((j: Extracted) => Boolean(j.title && j.url)),
        SEL,
      );

      console.log(`[Djinni] "${keyword}": ${raw.length} listings`);

      return raw.map((j) => ({
        jobId:       j.url,
        title:       j.title,
        description: j.salary ? `${j.description}\nSalary: ${j.salary}` : j.description,
        url:         j.url,
        source:      'djinni',
      }));
    } catch (err) {
      console.error(`[Djinni] Error for "${keyword}":`, err);
      return [];
    } finally {
      await page.close();
    }
  }

  private async fallbackLinkScrape(
    page: Awaited<ReturnType<typeof newStealthPage>>,
    keyword: string,
  ): Promise<RawJob[]> {
    try {
      if (page.isClosed()) return [];

      const links = await page.$$eval(
        'a[href*="/jobs/"]',
        (els: Element[]) =>
          els.map((el) => ({
            title: el.textContent?.trim() ?? '',
            url:   (el as HTMLAnchorElement).href,
          })).filter((l) => l.title.length > 5 && l.url.includes('/jobs/')),
      );

      if (links.length === 0) {
        console.warn(`[Djinni] No fallback links for "${keyword}"`);
        return [];
      }

      console.log(`[Djinni] Fallback for "${keyword}": ${links.length} links`);
      return links.map((l) => ({
        jobId:       l.url,
        title:       l.title,
        description: l.title,
        url:         l.url,
        source:      'djinni',
      }));
    } catch (err) {
      console.error(`[Djinni] Fallback failed for "${keyword}":`, err);
      return [];
    }
  }
}
