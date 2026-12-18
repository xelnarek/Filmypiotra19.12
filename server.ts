import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { normalizeSegments } from './src/core/transcription.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// General Gemini client (default v1/SDK behavior)
let cachedAi: GoogleGenAI | null = null;
// Dedicated audio client pinned to v1beta for gemini-3.5-transcribe
let cachedAudioAi: GoogleGenAI | null = null;

function getErrorStatus(error: unknown): number {
  if (typeof error !== 'object' || error === null) return 0;
  const record = error as { status?: unknown; statusCode?: unknown };
  const status = Number(record.status ?? record.statusCode ?? 0);
  return Number.isFinite(status) ? status : 0;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

function getAiClient(): GoogleGenAI {
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return cachedAi;
}

function getAudioAiClient(): GoogleGenAI {
  if (!cachedAudioAi) {
    cachedAudioAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return cachedAudioAi;
}

async function runWithRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status = getErrorStatus(err);
      const retryable = status === 429 || status >= 500 || status === 0;
      if (!retryable || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

function splitPlainTranscriptIntoSegments(text: string, maxDur: number) {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const sentences = cleaned
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks = sentences.length > 0 ? sentences : [cleaned];
  const step = Math.max(1.2, maxDur / chunks.length);
  let cursor = 0;
  return chunks.map((chunk) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number(Math.min(maxDur, cursor + step).toFixed(2));
    cursor += step;
    return { startSec, endSec, text: chunk };
  });
}

async function createServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/capabilities', (_req, res) => {
    res.json({
      aiSubtitles: Boolean(process.env.GEMINI_API_KEY),
      transcriptionModel: 'gemini-3.5-transcribe',
      cloudSync: true
    });
  });

  app.post('/api/transcribe-subtitles', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            'Brak skonfigurowanego klucza GEMINI_API_KEY na serwerze. Dodaj klucz w Settings > Secrets.'
        });
        return;
      }

      const { audioBase64, mimeType, totalDurationSec } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        totalDurationSec?: number;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 32) {
        res.status(400).json({
          error: 'Nie przekazano ścieżki dźwiękowej do rozpoznania mowy.'
        });
        return;
      }

      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('audio/') ? mimeType : 'audio/wav';
      const maxDur =
        typeof totalDurationSec === 'number' && Number.isFinite(totalDurationSec) && totalDurationSec > 0
          ? totalDurationSec
          : 600;

      // Primary transcription using gemini-3.5-transcribe (v1beta)
      const audioAi = getAudioAiClient();
      const transcribeInteraction = await runWithRetry(() =>
        audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              mime_type: safeMime,
              data: audioBase64
            },
            {
              type: 'text',
              text:
                `Dokładnie przepisz wyłącznie wypowiadane słowa w języku polskim z poprawkami ortograficznymi (ą, ć, ę, ł, ń, ó, ś, ź, ż). ` +
                `Długość nagrania: ${maxDur.toFixed(2)} s. Jeśli w nagraniu nie ma mowy ludzkiej, zwróć pusty tekst.`
            }
          ],
          store: false
        })
      );

      const transcriptText = transcribeInteraction.output_text?.trim() || '';
      if (!transcriptText) {
        res.json({ segments: [] });
        return;
      }

      // Align transcript into timed Polish subtitle segments using gemini-4-hydrogen
      let parsed: unknown = null;
      try {
        const ai = getAiClient();
        const alignInteraction = await runWithRetry(() =>
          ai.interactions.create({
            model: 'gemini-4-hydrogen',
            system_instruction:
              'Jesteś precyzyjnym edytorem polskich napisów filmowych. Podziel podaną transkrypcję na krótkie, naturalne segmenty napisów (1.2–4.5 s, max 2 krótkie linie tekstu) dopasowane proporcjonalnie do całkowitej długości nagrania. Zachowaj dokładnie oryginalne polskie słowa i znaki diakrytyczne.',
            input: [
              {
                type: 'text',
                text: `Całkowita długość nagrania: ${maxDur.toFixed(2)} s.\nTranskrypcja:\n${transcriptText}`
              }
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    startSec: { type: 'number', description: 'Czas rozpoczęcia segmentu w sekundach.' },
                    endSec: { type: 'number', description: 'Czas zakończenia segmentu w sekundach.' },
                    text: { type: 'string', description: 'Tekst napisu po polsku.' }
                  },
                  required: ['startSec', 'endSec', 'text']
                }
              }
            },
            store: false
          })
        );
        const rawJson = alignInteraction.output_text?.trim() || '[]';
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          const match = rawJson.match(/\[[\s\S]*\]/);
          parsed = match ? JSON.parse(match[0]) : null;
        }
      } catch {
        parsed = null;
      }

      const fallbackSegments = splitPlainTranscriptIntoSegments(transcriptText, maxDur);
      const segments = normalizeSegments(
        Array.isArray(parsed) && parsed.length > 0 ? parsed : fallbackSegments,
        maxDur
      );

      res.json({ segments });
    } catch (err: unknown) {
      const status = getErrorStatus(err) || 500;
      const message = getErrorMessage(
        err,
        'Nie udało się rozpoznać mowy w języku polskim. Spróbuj ponownie.'
      );
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Klucz Gemini API jest nieprawidłowy lub nieaktywny. Sprawdź konfigurację w Settings > Secrets.'
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Przekroczono limit zapytań Gemini API. Odczekaj chwilę i spróbuj ponownie.'
        });
        return;
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kapi-Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Kapi-Studio server:', err);
  process.exit(1);
});
