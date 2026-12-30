import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { GEMINI_RESPONSE_SCHEMA, GEMINI_SYSTEM_PROMPT } from './src/ledger/geminiPrompt';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Lightweight per-IP sliding-window rate limiter for /api/parse
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const parseBuckets = new Map<string, number[]>();

function checkParseRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (parseBuckets.size > 500) {
    for (const [key, timestamps] of parseBuckets) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) parseBuckets.delete(key);
      else parseBuckets.set(key, fresh);
    }
  }

  const hits = (parseBuckets.get(ip) || []).filter((t) => t > cutoff);
  if (hits.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = hits[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    parseBuckets.set(ip, hits);
    return { allowed: false, retryAfterSec };
  }

  hits.push(now);
  parseBuckets.set(ip, hits);
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/parse', async (req, res) => {
    const limit = checkParseRateLimit(getClientIp(req));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'RATE_LIMITED',
          message: `Too many parse requests. Please wait ${limit.retryAfterSec}s or use Parse Shorthand offline.`,
        },
      });
      return;
    }

    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!prompt || prompt.length > 600) {
        res.status(400).json({
          status: 'invalid',
          draft: null,
          question: null,
          error: { code: 'UNPARSEABLE_PROMPT', message: 'Provide a transaction prompt between 1 and 600 characters.' },
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          status: 'invalid',
          draft: null,
          question: null,
          error: {
            code: 'GEMINI_ERROR',
            message: 'Gemini API key is not configured in Settings > Secrets. Use Parse Shorthand for instant offline parsing.',
          },
        });
        return;
      }

      const rawToday = typeof req.body?.today === 'string' ? req.body.today.trim() : '';
      const today = /^\d{4}-\d{2}-\d{2}$/.test(rawToday) ? rawToday : new Date().toISOString().slice(0, 10);
      const accounts =
        req.body?.accounts && typeof req.body.accounts === 'object' && !Array.isArray(req.body.accounts)
          ? req.body.accounts
          : {};

      const contextPayload = {
        today,
        accounts,
        parties: Array.isArray(req.body?.parties) ? req.body.parties.slice(0, 120) : [],
        categories: Array.isArray(req.body?.categories)
          ? req.body.categories.filter((c: unknown): c is string => typeof c === 'string').slice(0, 40)
          : [],
        qaHistory: Array.isArray(req.body?.qaHistory)
          ? req.body.qaHistory
              .filter((item: unknown): item is { question: string; answer: string } =>
                Boolean(item && typeof item === 'object' && typeof (item as { question?: unknown }).question === 'string' && typeof (item as { answer?: unknown }).answer === 'string'),
              )
              .slice(0, 12)
          : [],
      };

      const input = `Runtime Context JSON:\n${JSON.stringify(contextPayload)}\n\nUser Entry Prompt:\n${prompt}`;

      let interaction;
      try {
        interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: GEMINI_SYSTEM_PROMPT,
          input,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: GEMINI_RESPONSE_SCHEMA,
          },
          store: false,
        });
      } catch {
        // Single transient retry before surfacing error
        await new Promise((r) => setTimeout(r, 400));
        interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: GEMINI_SYSTEM_PROMPT,
          input,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: GEMINI_RESPONSE_SCHEMA,
          },
          store: false,
        });
      }

      const rawText = interaction.output_text?.trim() || '';
      if (!rawText) {
        res.status(502).json({
          status: 'invalid',
          draft: null,
          question: null,
          error: { code: 'GEMINI_ERROR', message: 'Gemini returned an empty response. Retry or use Parse Shorthand.' },
        });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
        parsed = JSON.parse(cleaned);
      } catch {
        res.status(502).json({
          status: 'invalid',
          draft: null,
          question: null,
          error: { code: 'GEMINI_ERROR', message: 'Gemini returned non-JSON output. Safely rejected with zero sheet impact.' },
        });
        return;
      }

      const allowedStatuses = new Set(['complete', 'needs_clarification', 'invalid', 'pending_transfer']);
      if (typeof parsed.status !== 'string' || !allowedStatuses.has(parsed.status)) {
        res.status(502).json({
          status: 'invalid',
          draft: null,
          question: null,
          error: { code: 'GEMINI_ERROR', message: 'Unexpected parser status returned by Gemini. Safely rejected.' },
        });
        return;
      }

      res.json({
        ...parsed,
        engine: 'gemini',
      });
    } catch (err) {
      console.error('Gemini /api/parse error:', err);
      const clientMessage = isProduction
        ? 'Gemini parsing is temporarily unavailable. Use Parse Shorthand or retry shortly.'
        : `Gemini parse error: ${err instanceof Error ? err.message : 'Gemini request failed.'}`;
      res.status(502).json({
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'GEMINI_ERROR',
          message: clientMessage,
        },
      });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ṚTA by KARM server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
