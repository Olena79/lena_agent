import type { IJobSource, RawJob } from './source.interface.js';

// Reed.co.uk — UK job board with a free developer API.
// Requires REED_API_KEY in .env  (register at https://www.reed.co.uk/developers/jobseeker).
// If the key is absent the source skips gracefully with a warning.

const COUNTRY = 'UK';
const LOG_PFX = `[Reed] [${COUNTRY}]`;
const API_BASE = 'https://www.reed.co.uk/api/1.0/search';

const KEYWORDS = [
  'react',
  'node.js',
  'typescript',
  'javascript frontend',
  'fullstack javascript',
] as const;

interface ReedJob {
  jobId:          number;
  jobTitle:       string;
  jobUrl:         string;
  jobDescription: string;
  minimumSalary?: number;
  maximumSalary?: number;
  currency?:      string;
  locationName?:  string;
}

interface ReedResponse {
  results?: ReedJob[];
}

function formatSalary(job: ReedJob): string {
  if (!job.minimumSalary && !job.maximumSalary) return '';
  const sym = job.currency === 'GBP' ? '£' : (job.currency ?? '');
  const min = job.minimumSalary ? `${sym}${job.minimumSalary.toLocaleString()}` : '';
  const max = job.maximumSalary ? `${sym}${job.maximumSalary.toLocaleString()}` : '';
  return min && max ? `${min}–${max}/year` : (min || max);
}

export class ReedSource implements IJobSource {
  readonly name = 'Reed';

  async fetch(): Promise<RawJob[]> {
    const apiKey = (process.env.REED_API_KEY ?? '').trim();
    if (!apiKey) {
      console.warn(`${LOG_PFX} REED_API_KEY not set — skipping (get a free key at reed.co.uk/developers)`);
      return [];
    }

    // Reed uses HTTP Basic auth: API key as username, empty password
    const auth = Buffer.from(`${apiKey}:`).toString('base64');
    const seen = new Map<string, RawJob>();

    for (const kw of KEYWORDS) {
      try {
        const params = new URLSearchParams({
          keywords:        kw,
          contract:        'true',
          remote:          'true',
          resultsToReturn: '50',
        });
        const url = `${API_BASE}?${params}`;

        const res = await fetch(url, {
          headers: {
            'Authorization': `Basic ${auth}`,
            'Accept':        'application/json',
            'User-Agent':    'FreelanceBot/1.0',
          },
          signal: AbortSignal.timeout(15_000),
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const data = await res.json() as ReedResponse;
        const results = data.results ?? [];
        console.log(`${LOG_PFX} "${kw}": ${results.length} listings`);

        for (const job of results) {
          const jobUrl = job.jobUrl;
          // Guard: API can return null for required fields despite the TypeScript type
          if (!jobUrl || seen.has(jobUrl)) continue;

          const title   = job.jobTitle       ?? '';
          const rawDesc = job.jobDescription ?? title;
          const salary  = formatSalary(job);

          seen.set(jobUrl, {
            jobId:       jobUrl,
            title,
            description: salary ? `${rawDesc}\nSalary: ${salary}` : rawDesc,
            url:         jobUrl,
            source:      'reed',
          });
        }
      } catch (err) {
        console.error(`${LOG_PFX} "${kw}" failed:`, (err as Error).message);
      }
    }

    console.log(`${LOG_PFX} Total unique: ${seen.size}`);
    return [...seen.values()];
  }
}
