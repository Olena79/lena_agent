import OpenAI from 'openai';
import { getEnv } from '../config/env.js';

let client: OpenAI;

export function initAI(): void {
  const key = getEnv('OPENAI_API_KEY');
  // Shows enough to verify the right key is loaded without exposing it
  console.log(`[AI] API key loaded: ${key.slice(0, 8)}…${key.slice(-4)}`);
  client = new OpenAI({ apiKey: key });
  console.log('[AI] OpenAI client ready');
}

export interface AnalysisResult {
  isMatch: boolean;
  budget: string;
  reason: string;
}

const SYSTEM_PROMPT = `You are a strict job filter for Lena, a Junior-to-Middle freelance web developer.
Her stack: React, TypeScript, Node.js, Next.js, MongoDB, REST APIs.
She is open to remote work from any country — Ukraine, UK, EU, USA, or Global.

Set isMatch: true ONLY if ALL of the following are true:
1. REMOTE — the job allows remote work or is location-agnostic. Positions from UK/EU/USA/Global listed as remote are acceptable. Reject office-only or relocation-required roles.
2. LEVEL — Junior or Middle level. Reject anything labelled Senior, Lead, Architect, Principal, Staff, or requiring 5+ years of experience.
3. STACK — requires at least one of: React, TypeScript, JavaScript, Node.js, Next.js, frontend, fullstack. Reject if the primary stack is Java, .NET, PHP, iOS, Android, Python, Ruby, Go — unless paired with JS/TS.
4. FORMAT — freelance gig, contract, fixed-price project, part-time, or short-term hourly. Reject full-time salaried roles with benefits packages.

Set isMatch: false and explain why for anything that fails even one condition.

─── CURRENCY CONVERSION RULES ────────────────────────────────────────────────
If the rate or salary is stated in GBP (£): multiply by 1.27 to get USD.
If the rate or salary is stated in EUR (€): multiply by 1.09 to get USD.
Always show the converted amount first, then the original in parentheses.
Examples: "$1,524/mo (£1,200/mo)", "$38/hr (€35/hr)", "$6,540–8,180/mo (£5,150–6,440/mo)".
If no currency symbol is present and the post is clearly UK/EU, assume local currency and convert.
If the amount is annual salary, note it as /year and also convert.

─── OUTPUT ────────────────────────────────────────────────────────────────────
Extract:
- budget: rate/price converted to USD per the rules above. Write "N/A" if not stated.
- reason: one sentence — the specific reason it passes OR the first condition it fails.
- isMatch: boolean.

Reply with JSON only — no markdown, no extra text:
{ "isMatch": boolean, "budget": string, "reason": string }`;

// ─── Cover letter ──────────────────────────────────────────────────────────────

const COVER_PROMPT = `You write cover letters for Lena, a freelance web developer.
Stack: React, TypeScript, Node.js, MongoDB, REST API integrations.

━━━ PORTFOLIO (include ALL links in every letter, organized exactly as below) ━━━

Full-stack & Complex Systems:
  • Game Platform  → https://game-platform-red.vercel.app
  • Admin Panel    → https://admin-andrew.vercel.app

Commercial & Business Solutions:
  • Medical Center → https://dentist-jlfq.onrender.com
  • Guest House    → https://guesthouse-qnyk.onrender.com

Interactive Web Apps:
  • Action Lab     → https://action-lab-phi.vercel.app

━━━ STRUCTURE (follow this order, no deviations) ━━━

1. HOOK — 1 sentence.
   Confirm you understand the client's specific task.
   Start with "I see you need…" or "Your project requires…" — never "I am" or "My name".

2. PROOF — fixed block, always use this exact opening phrase:
   "You can check my recent work here:"
   Then list ALL three categories with ALL five links (use the names and URLs above verbatim).
   Format each category on its own line, e.g.:
     → Full-stack & Complex Systems: Game Platform (game-platform-red.vercel.app) | Admin Panel (admin-andrew.vercel.app)
     → Commercial & Business Solutions: Medical Center (dentist-jlfq.onrender.com) | Guest House (guesthouse-qnyk.onrender.com)
     → Interactive Web Apps: Action Lab (action-lab-phi.vercel.app)

3. CTA — 1 sentence.
   Offer to discuss details or complete a small test task.
   Example: "Happy to discuss the details or take on a small test task to show my approach."

━━━ VARIABILITY RULE ━━━
If the job is narrowly focused (e.g. only React UI), open the HOOK by emphasising the most
relevant project and skill. Still include all other projects in the PROOF block — do not remove any.

━━━ TONE & FORMAT ━━━
- Professional English only
- Confident but not boastful
- No subject line, no "Dear…" greeting — body text only
- Total length: 6–10 lines`;

// ─── Direct message (Telegram channel jobs) ────────────────────────────────────
// DMs are replied directly in the Telegram thread — short, informal, no "Dear"

const DM_PROMPT = `You write short direct-message replies for Lena, a freelance web developer.
Stack: React, TypeScript, Node.js, MongoDB, REST API integrations.

━━━ PORTFOLIO (include ALL links, organized exactly as below) ━━━

Full-stack & Complex Systems:
  • Game Platform  → https://game-platform-red.vercel.app
  • Admin Panel    → https://admin-andrew.vercel.app

Commercial & Business Solutions:
  • Medical Center → https://dentist-jlfq.onrender.com
  • Guest House    → https://guesthouse-qnyk.onrender.com

Interactive Web Apps:
  • Action Lab     → https://action-lab-phi.vercel.app

━━━ STRUCTURE ━━━

1. OPENING — 1 sentence confirming you understand the task.
   Start with "Hi!" then name the specific need (never "I am" or "My name is").

2. LINKS — fixed block:
   "Here's my recent work:"
   → Full-stack & Complex Systems: Game Platform (game-platform-red.vercel.app) | Admin Panel (admin-andrew.vercel.app)
   → Commercial & Business Solutions: Medical Center (dentist-jlfq.onrender.com) | Guest House (guesthouse-qnyk.onrender.com)
   → Interactive Web Apps: Action Lab (action-lab-phi.vercel.app)

3. CLOSE — 1 sentence. Offer to discuss or share more details.

━━━ TONE & FORMAT ━━━
- Friendly, direct — like a Telegram message, not a formal letter
- English only
- Total length: 4–7 lines`;

export async function generateCoverLetter(
  title: string,
  description: string,
  source?: string,
): Promise<string> {
  const isTelegram = source?.startsWith('telegram:') ?? false;
  const systemPrompt = isTelegram ? DM_PROMPT : COVER_PROMPT;
  try {
    const response = await client.chat.completions.create({
      model: 'gpt-4o',
      temperature: 0.7,
      max_tokens: 450,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Job title: ${title}\n\n${description.slice(0, 1500)}` },
      ],
    });
    return response.choices[0]?.message.content?.trim() ?? 'Could not generate cover letter.';
  } catch (error) {
    console.error('[AI] Cover letter generation failed:', error);
    return 'Cover letter unavailable — API error.';
  }
}

// ─── Job analysis ───────────────────────────────────────────────────────────────

export async function analyzeJob(
  title: string,
  description: string
): Promise<AnalysisResult> {
  console.log(`[AI] Analyzing: "${title}"`);
  try {
    const response = await client.chat.completions.create({
      model: 'gpt-4o',
      temperature: 0,
      max_tokens: 120,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: `Title: ${title}\n\n${description.slice(0, 1500)}`,
        },
      ],
    });

    const raw = response.choices[0]?.message.content ?? '{}';
    const parsed = JSON.parse(raw) as Partial<AnalysisResult>;
    const result: AnalysisResult = {
      isMatch: parsed.isMatch === true,
      budget:  parsed.budget  ?? 'N/A',
      reason:  parsed.reason  ?? 'No reason returned by AI.',
    };
    console.log(`[AI] Verdict: ${result.isMatch ? 'ДА ✓' : 'НЕТ'} — ${result.reason}`);
    return result;
  } catch (error) {
    console.error('[AI] Analysis failed:', error);
    return { isMatch: false, budget: 'N/A', reason: 'Analysis unavailable — API error.' };
  }
}
