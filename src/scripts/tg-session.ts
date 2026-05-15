/**
 * Run once to authenticate with Telegram MTProto API and get a session string.
 * The session string lets the agent read public channel messages without logging in again.
 *
 * Steps:
 *   1. Get API_ID + API_HASH from https://my.telegram.org → "API development tools"
 *   2. Add them to .env: TELEGRAM_API_ID=... and TELEGRAM_API_HASH=...
 *   3. Run: npm run tg-session
 *   4. Enter your phone number and the code Telegram sends you
 *   5. Copy the printed TELEGRAM_SESSION value into .env
 */
import 'dotenv/config';
import { createInterface } from 'readline';
import { createRequire } from 'module';
import { TelegramClient } from 'telegram';

const _require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { StringSession } = _require('telegram/sessions') as { StringSession: new (value?: string) => any };

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q: string): Promise<string> =>
  new Promise((resolve) => rl.question(q, resolve));

async function main(): Promise<void> {
  const apiId   = parseInt(process.env.TELEGRAM_API_ID   ?? '', 10);
  const apiHash = process.env.TELEGRAM_API_HASH ?? '';

  if (!apiId || !apiHash) {
    console.error('❌  Set TELEGRAM_API_ID and TELEGRAM_API_HASH in .env first.');
    process.exit(1);
  }

  const client = new TelegramClient(new StringSession(''), apiId, apiHash, {
    connectionRetries: 3,
  });

  await client.start({
    phoneNumber:  async () => ask('📱 Phone number (with country code, e.g. +380...): '),
    phoneCode:    async () => ask('🔑 Verification code from Telegram: '),
    password:     async () => ask('🔒 2FA password (press Enter if none): '),
    onError:      (err)   => console.error('Auth error:', err),
  });

  const session = (client.session.save() as unknown as string);

  console.log('\n✅  Authentication successful!\n');
  console.log('Add this line to your .env file:\n');
  console.log(`TELEGRAM_SESSION=${session}`);
  console.log('\nKeep this value secret — it gives full access to your Telegram account.\n');

  rl.close();
  await client.disconnect();
}

main().catch((err) => {
  console.error('Failed:', err);
  process.exit(1);
});
