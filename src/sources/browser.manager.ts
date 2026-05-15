import { chromium, type Browser, type Page } from 'playwright';

let browser: Browser | null = null;

export async function getBrowser(): Promise<Browser> {
  if (!browser || !browser.isConnected()) {
    // BROWSER_HEADLESS=false lets you watch scraping locally; default is true for cloud
    const headless = process.env.BROWSER_HEADLESS !== 'false';

    // PLAYWRIGHT_CHROMIUM_PATH lets Render (or any cloud) override the binary location.
    // When unset, Playwright resolves the path automatically from its own cache.
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

    browser = await chromium.launch({
      headless,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',      // prevents Chromium OOM crash in Docker / cloud VMs
        '--disable-gpu',                 // no GPU on headless servers
        '--disable-blink-features=AutomationControlled',
      ],
    });
  }
  return browser;
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close();
    browser = null;
    console.log('[Browser] Closed');
  }
}

export async function newStealthPage(): Promise<Page> {
  const b = await getBrowser();
  const page = await b.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });
  return page;
}

export function randomDelay(minMs = 1200, maxMs = 2800): Promise<void> {
  return new Promise((r) => setTimeout(r, minMs + Math.random() * (maxMs - minMs)));
}
