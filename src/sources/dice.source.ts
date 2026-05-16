import type { IJobSource, RawJob } from './source.interface.js';
import { fetchRss } from './rss.helper.js';

// Dice.com — USA/Global job board with RSS 2.0 feed support.
// Searches for remote freelance/contract JS/TS roles.

const COUNTRY = 'USA/Global';
const LOG_PFX = `[Dice] [${COUNTRY}]`;

const KEYWORDS = [
  'react remote freelance',
  'nodejs remote contract',
  'typescript remote',
  'javascript frontend remote',
  'fullstack javascript remote',
] as const;

function rssUrl(keyword: string): string {
  const params = new URLSearchParams({
    q:           keyword,
    location:    'Remote',
    remotework:  'true',
  });
  return `https://www.dice.com/jobs/rss20.xml?${params}`;
}

export class DiceSource implements IJobSource {
  readonly name = 'Dice';

  async fetch(): Promise<RawJob[]> {
    const seen = new Map<string, RawJob>();

    for (const kw of KEYWORDS) {
      try {
        const items = await fetchRss(rssUrl(kw));
        console.log(`${LOG_PFX} "${kw}": ${items.length} listings`);

        for (const item of items) {
          if (!seen.has(item.link)) {
            seen.set(item.link, {
              jobId:       item.link,
              title:       item.title,
              description: item.description || item.title,
              url:         item.link,
              source:      'dice',
            });
          }
        }
      } catch (err) {
        console.error(`${LOG_PFX} "${kw}" failed:`, (err as Error).message);
      }
    }

    console.log(`${LOG_PFX} Total unique: ${seen.size}`);
    return [...seen.values()];
  }
}
