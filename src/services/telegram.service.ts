import { Telegraf, Markup } from 'telegraf';
import { getEnv } from '../config/env.js';
import { findJobById, updateJobStatus } from './db.service.js';
import { generateCoverLetter } from './ai.service.js';

let bot: Telegraf;
let chatId: string;

// ─── Init ──────────────────────────────────────────────────────────────────────

export function initTelegram(): void {
  bot    = new Telegraf(getEnv('TELEGRAM_BOT_TOKEN'));
  chatId = getEnv('MY_CHAT_ID');

  bot.start((ctx) => {
    const id = ctx.chat.id;
    console.log(`[TG] 👋 /start — chat_id: ${id}`);
    ctx.reply(
      `Привет! Твой chat_id: <code>${id}</code>\n\nВставь в .env: MY_CHAT_ID=${id}`,
      { parse_mode: 'HTML' }
    ).catch(() => {});
  });

  // ── Button: Ignore ────────────────────────────────────────────────────────────
  bot.action(/^ignore:([a-f\d]{24})$/, async (ctx) => {
    const mongoId = ctx.match[1];
    await ctx.answerCbQuery('Убрано ✓');

    try {
      await updateJobStatus(mongoId, 'ignored');
      // Replace keyboard with a single disabled label
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [[{ text: '❌ Игнорирован', callback_data: 'noop' }]],
      });
    } catch (err) {
      console.error('[TG] Ignore action failed:', err);
    }
  });

  // ── Button: Generate cover letter ─────────────────────────────────────────────
  bot.action(/^cover:([a-f\d]{24})$/, async (ctx) => {
    const mongoId = ctx.match[1];

    // Answer immediately to prevent Telegram's "query too old" timeout
    await ctx.answerCbQuery('Генерирую отклик… 🤖');

    try {
      const job = await findJobById(mongoId);
      if (!job) {
        await ctx.reply('❌ Заказ не найден в базе — возможно, удалён по TTL.');
        return;
      }

      const isTelegram = job.source?.startsWith('telegram:') ?? false;
      const letter = await generateCoverLetter(job.title, job.description ?? '', job.source);

      const header = isTelegram ? '💬 <b>DM для ответа</b>' : '📝 <b>Cover Letter</b>';
      const message = [
        header,
        `<i>${escapeHtml(job.title)}</i>`,
        ``,
        `<blockquote>${escapeHtml(letter)}</blockquote>`,
        ``,
        `💬 Скопируй и отправь клиенту напрямую!`,
      ].join('\n');

      await bot.telegram.sendMessage(chatId, message, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      });

      // Mark buttons as used so they can't be clicked twice
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [[{ text: '✓ Отклик сгенерирован', callback_data: 'noop' }]],
      });
    } catch (err) {
      console.error('[TG] Cover letter action failed:', err);
      await ctx.reply('Что-то пошло не так при генерации отклика. Попробуй ещё раз.').catch(() => {});
    }
  });

  // Silently swallow the noop button press (disabled-state buttons)
  bot.action('noop', (ctx) => ctx.answerCbQuery());

  bot.launch().catch((error) => console.error('[TG] Bot launch error:', error));

  console.log('[TG] Telegram bot started');
}

export function stopBot(signal: string): void {
  bot?.stop(signal);
}

// ─── Job alert ─────────────────────────────────────────────────────────────────

export async function sendJobAlert(params: {
  title: string;
  url: string;
  budget: string;
  reason: string;
  mongoId: string;
  source: string;
}): Promise<void> {
  const { title, url, budget, reason, mongoId, source } = params;
  const isTelegram = source.startsWith('telegram:');

  const message = [
    `🎯 <b>New Gig Found!</b>`,
    ``,
    `📌 <b>${escapeHtml(title)}</b>`,
    `💰 Budget: ${escapeHtml(budget)}`,
    ``,
    `📝 ${escapeHtml(reason)}`,
    ``,
    `<a href="${url}">Открыть →</a>`,
  ].join('\n');

  const coverLabel = isTelegram ? '💬 Написать в личку' : '📝 Сгенерировать отклик';

  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback(coverLabel,         `cover:${mongoId}`),
      Markup.button.callback('❌ Игнорировать', `ignore:${mongoId}`),
    ],
  ]);

  try {
    await bot.telegram.sendMessage(chatId, message, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard.reply_markup,
    });
  } catch (error) {
    console.error('[TG] Failed to send job alert:', error);
  }
}

// ─── Scan summary ──────────────────────────────────────────────────────────────

export interface ScanStats {
  total: number;
  duplicates: number;
  analyzed: number;
  matched: number;
}

export async function sendScanSummary(stats: ScanStats): Promise<void> {
  const { total, duplicates, analyzed, matched } = stats;

  const message = [
    `🔍 <b>Скан завершён</b>`,
    ``,
    `Всего найдено: ${total}`,
    `├ Уже видела раньше: ${duplicates}`,
    `├ Проанализировано новых: ${analyzed}`,
    `└ Подходящих: <b>${matched}</b>`,
    ``,
    `Подходящих заказов пока нет. Слежу дальше 👀`,
  ].join('\n');

  try {
    await bot.telegram.sendMessage(chatId, message, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
  } catch (error) {
    console.error('[TG] Failed to send summary:', error);
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
