import 'dotenv/config';
import { createServer } from 'node:http';
import { connectDB } from './services/db.service.js';
import { initAI } from './services/ai.service.js';
import { initTelegram, stopBot } from './services/telegram.service.js';
import { registerSource, closeScraper } from './services/scraper.service.js';
import { startScanner } from './services/scanner.service.js';
import { HubstaffSource } from './sources/hubstaff.source.js';
import { DjinniSource } from './sources/djinni.source.js';
import { WeWorkRemotelySource } from './sources/weworkremotely.source.js';
import { TelegramChannelsSource } from './sources/telegram-channels.source.js';
import { DiceSource } from './sources/dice.source.js';
import { ReedSource } from './sources/reed.source.js';
import { EuStartupsSource } from './sources/eu-startups.source.js';

// ─── Health-check server ───────────────────────────────────────────────────────
// Render requires the process to bind a port — otherwise the deploy is marked failed.
// The server starts immediately so the port is open before any async init runs.

const PORT = process.env.PORT || 3000;

const healthServer = createServer((req, res) => {
  if ((req.method === 'GET' || req.method === 'HEAD') && req.url === '/health') {
    const body = JSON.stringify({ status: 'alive', uptime: Math.floor(process.uptime()) });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
    // HEAD must not send a body, but headers must match GET
    res.end(req.method === 'HEAD' ? undefined : body);
  } else {
    res.writeHead(404);
    res.end();
  }
});

healthServer.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`Server is running on port ${PORT}`);
  console.log(`[Health] /health endpoint ready`);
});

// ─── Graceful shutdown ─────────────────────────────────────────────────────────

async function shutdown(signal: string): Promise<void> {
  console.log(`\n[Agent] Received ${signal} — shutting down…`);
  stopBot(signal);
  await closeScraper();
  healthServer.close();
  process.exit(0);
}

// ─── Main startup ──────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("[Agent] Starting Lena's Freelance Agent…");

  await connectDB();
  initAI();
  initTelegram();

  // Telegram first — highest priority source
  registerSource(new TelegramChannelsSource());
  // Ukrainian / CIS platforms
  registerSource(new DjinniSource());
  // Global browser-based platforms
  registerSource(new HubstaffSource());
  registerSource(new WeWorkRemotelySource());
  registerSource(new EuStartupsSource());
  // RSS-based international platforms
  registerSource(new DiceSource());
  registerSource(new ReedSource());

  startScanner();

  process.once('SIGINT',  () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  console.log('[Agent] All services up. Watching for gigs…');
}

main().catch((error) => {
  console.error('[Agent] Fatal startup error:', error);
  process.exit(1);
});
