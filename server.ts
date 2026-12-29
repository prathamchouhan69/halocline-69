import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { GEMINI_RESPONSE_SCHEMA, GEMINI_SYSTEM_PROMPT } from './src/ledger/geminiPrompt';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/parse', async (req, res) => {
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

      const contextPayload = {
        today: typeof req.body?.today === 'string' ? req.body.today : '2026-12-29',
        accounts: req.body?.accounts ?? {},
        parties: Array.isArray(req.body?.parties) ? req.body.parties.slice(0, 120) : [],
        categories: Array.isArray(req.body?.categories) ? req.body.categories.slice(0, 40) : [],
        qaHistory: Array.isArray(req.body?.qaHistory) ? req.body.qaHistory.slice(0, 12) : [],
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
      } catch (firstErr) {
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
      const msg = err instanceof Error ? err.message : 'Gemini request failed.';
      res.status(502).json({
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'GEMINI_ERROR',
          message: `Gemini parse error: ${msg}`,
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
    console.log(`KhataLedger server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
