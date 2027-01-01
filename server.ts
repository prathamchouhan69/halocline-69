import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { GEMINI_RESPONSE_SCHEMA, GEMINI_SYSTEM_PROMPT } from './src/ledger/geminiPrompt.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

let FIREBASE_PROJECT_ID = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
  if (typeof raw.projectId === 'string') FIREBASE_PROJECT_ID = raw.projectId.trim();
} catch {
  FIREBASE_PROJECT_ID = '';
}

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache: { expiresAt: number; keys: Map<string, crypto.KeyObject> } = { expiresAt: 0, keys: new Map() };

async function getFirebasePublicKey(kid: string): Promise<crypto.KeyObject | null> {
  const now = Date.now();
  if (now >= jwksCache.expiresAt || !jwksCache.keys.has(kid)) {
    const resp = await fetch(JWKS_URL);
    if (!resp.ok) throw new Error('Unable to fetch Firebase public keys.');
    const cacheControl = resp.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 6 * 3600_000) : 3600_000;
    const body = (await resp.json()) as { keys?: Array<Record<string, unknown>> };
    const next = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys || []) {
      if (typeof jwk.kid === 'string') {
        next.set(jwk.kid, crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' }));
      }
    }
    jwksCache = { expiresAt: now + maxAgeMs, keys: next };
  }
  return jwksCache.keys.get(kid) || null;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf-8')) as T;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(authHeader: string | undefined): Promise<{ uid: string; email?: string } | null> {
  if (!FIREBASE_PROJECT_ID || !authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);
  if (!header || !payload || header.alg !== 'RS256' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    payload.aud !== FIREBASE_PROJECT_ID ||
    typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128 ||
    typeof payload.exp !== 'number' || payload.exp <= nowSec ||
    typeof payload.iat !== 'number' || payload.iat > nowSec + 300 ||
    payload.email_verified !== true
  ) {
    return null;
  }

  const key = await getFirebasePublicKey(header.kid);
  if (!key) return null;
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    key,
    Buffer.from(sigB64, 'base64url'),
  );
  if (!verified) return null;
  return { uid: payload.sub, email: payload.email };
}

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
    let caller: { uid: string; email?: string } | null = null;
    try {
      caller = await verifyFirebaseIdToken(req.headers.authorization);
    } catch {
      caller = null;
    }
    if (!caller) {
      res.status(401).json({
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Sign in with Google to use AI parsing. Offline parsing is still active automatically.',
        },
      });
      return;
    }

    const limit = checkParseRateLimit(`${caller.uid}:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'RATE_LIMITED',
          message: `Too many parse requests. Please wait ${limit.retryAfterSec}s — offline parsing is still active.`,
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
            message: 'AI parser is not configured on the server. Offline parsing is active automatically.',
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
        recentHistory: Array.isArray(req.body?.recentHistory)
          ? req.body.recentHistory
              .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
              .slice(0, 15)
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
          error: { code: 'GEMINI_ERROR', message: 'Empty AI response. Falling back to instant parser.' },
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
        ? 'AI parsing is temporarily unavailable. Please try again shortly.'
        : `AI parse error: ${err instanceof Error ? err.message : 'Request failed.'}`;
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
    console.log(`Neel server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
