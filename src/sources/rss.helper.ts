// ─── RSS / Atom feed fetcher ───────────────────────────────────────────────────
// Parses RSS 2.0 feeds without external dependencies.
// Handles both plain-text and CDATA-wrapped tag content.

export interface RssItem {
  title: string;
  link: string;
  description: string;
}

function htmlDecode(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')  // strip any inline HTML tags
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, name: string): string {
  // CDATA form: <tag><![CDATA[...]]></tag>
  const cdataRe = new RegExp(
    `<${name}[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*<\\/${name}>`,
    'i',
  );
  const cdataMatch = cdataRe.exec(block);
  if (cdataMatch) return cdataMatch[1].trim();

  // Plain form: <tag>text</tag>  (no nested same-name tags in RSS items)
  const plainRe = new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i');
  const plainMatch = plainRe.exec(block);
  if (plainMatch) return htmlDecode(plainMatch[1]);

  return '';
}

export async function fetchRss(url: string): Promise<RssItem[]> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; FreelanceBot/1.0)',
      'Accept': 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);

  const xml = await res.text();
  const items: RssItem[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;

  while ((m = itemRe.exec(xml)) !== null) {
    const block = m[1];
    const title = extractTag(block, 'title');
    const link  = extractTag(block, 'link') || extractTag(block, 'guid');
    const desc  = extractTag(block, 'description');

    if (title && link) {
      items.push({ title, link: link.trim(), description: desc });
    }
  }

  return items;
}
