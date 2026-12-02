import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface HelperHistoryItem {
  role: 'user' | 'model';
  text: string;
}

interface HelperRequestBody {
  message: string;
  fen?: string;
  pgn?: string;
  lastMoveSan?: string;
  classification?: string;
  classificationReason?: string;
  skillLevel?: string;
  mode?: string;
  engineEval?: string;
  engineDepth?: number;
  engineLines?: Array<{
    multipv: number;
    scoreText: string;
    pvSan: string[];
  }>;
  puzzleContext?: {
    themes: string[];
    rating: number;
    hintStep: number;
  };
  playContext?: {
    stockfishElo: number | 'max';
    engineColor: 'w' | 'b';
    openingName?: string;
    openingEco?: string;
    timeControlLabel?: string;
    userClockMs?: number;
    engineClockMs?: number;
    personaStyle?: 'friendly' | 'competitive' | 'analyst';
    gameStatus?: string;
    movesCount?: number;
  };
  history?: HelperHistoryItem[];
}

function sanitizeShortString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen).trim();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const key = process.env.GEMINI_API_KEY;
    res.json({
      ok: true,
      geminiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/chess-helper', async (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<HelperRequestBody>;
      const message = sanitizeShortString(body?.message, 2000);
      if (!message) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Gemini API key is not configured in environment secrets.',
        });
        return;
      }

      const fen = sanitizeShortString(body.fen, 200);
      const pgn = sanitizeShortString(body.pgn, 4000);
      const lastMoveSan = sanitizeShortString(body.lastMoveSan, 32);
      const classification = sanitizeShortString(body.classification, 32);
      const classificationReason = sanitizeShortString(body.classificationReason, 300);
      const skillLevel = sanitizeShortString(body.skillLevel, 40) || 'Intermediate (1200-1800)';
      const mode = sanitizeShortString(body.mode, 40) || 'Analysis';
      const engineEval = sanitizeShortString(body.engineEval, 40);
      const engineDepth = typeof body.engineDepth === 'number' ? Math.min(99, Math.max(0, body.engineDepth)) : 0;

      const engineLines = Array.isArray(body.engineLines)
        ? body.engineLines.slice(0, 5).map((line) => ({
            multipv: Number(line.multipv) || 1,
            scoreText: sanitizeShortString(line.scoreText, 30),
            pvSan: Array.isArray(line.pvSan) ? line.pvSan.slice(0, 12).map((m) => sanitizeShortString(m, 16)) : [],
          }))
        : [];

      const contextLines: string[] = [
        `Active Workspace: ${mode}`,
        `Student Skill Level: ${skillLevel}`,
      ];

      if (fen) contextLines.push(`Current FEN: ${fen}`);
      if (lastMoveSan) contextLines.push(`Last Move Played: ${lastMoveSan}`);
      if (classification) {
        contextLines.push(
          `Move Classification: ${classification}${classificationReason ? ` (${classificationReason})` : ''}`
        );
      }

      if (engineLines.length > 0 || engineEval) {
        contextLines.push(
          `Stockfish Ground-Truth Evaluation: ${engineEval || engineLines[0]?.scoreText || 'N/A'} at depth ${engineDepth}`
        );
        for (const line of engineLines) {
          contextLines.push(`  Line #${line.multipv} (${line.scoreText}): ${line.pvSan.join(' ')}`);
        }
      } else {
        contextLines.push(
          'Stockfish Ground-Truth Evaluation: Engine has not analyzed this position yet. Do NOT invent or guess centipawn numbers or mate counts; explain positional/tactical ideas conceptually or invite the user to start Stockfish.'
        );
      }

      if (pgn) {
        contextLines.push(`Game Moves (PGN excerpt): ${pgn.slice(-1200)}`);
      }

      if (body.puzzleContext) {
        contextLines.push(
          `Puzzle Mode Context: Rating ${Number(body.puzzleContext.rating) || 1500}, Themes: ${(body.puzzleContext.themes || []).slice(0, 5).join(', ')}, Current Hint Step: ${Number(body.puzzleContext.hintStep) || 0}. CRITICAL: If the user asks for a hint in a puzzle, give a progressive clue (e.g., tactical motif or key square) WITHOUT revealing the full solution unless they explicitly ask for the answer.`
        );
      }

      const playCtx = body.playContext;
      if (playCtx) {
        const eloText = playCtx.stockfishElo === 'max' ? 'Maximum Strength (~3500+)' : `${Number(playCtx.stockfishElo) || 1500} Elo`;
        const engineSide = playCtx.engineColor === 'w' ? 'White' : 'Black';
        const userSide = playCtx.engineColor === 'w' ? 'Black' : 'White';
        const fmtClock = (ms?: number) => {
          if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Untimed';
          const s = Math.max(0, Math.floor(ms / 1000));
          return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        };
        contextLines.push(
          `Live Match vs Stockfish: You are playing ${engineSide} at ${eloText}; user is ${userSide}.`,
          `Forced/Detected Opening: ${playCtx.openingEco ? `${playCtx.openingEco} ` : ''}${sanitizeShortString(playCtx.openingName, 120) || 'Standard'}`,
          `Time Control: ${sanitizeShortString(playCtx.timeControlLabel, 60) || 'Unlimited'} (User clock: ${fmtClock(playCtx.userClockMs)}, Stockfish clock: ${fmtClock(playCtx.engineClockMs)})`,
          `Game Status: ${sanitizeShortString(playCtx.gameStatus, 80) || 'In progress'} (${Number(playCtx.movesCount) || 0} half-moves played)`,
          `Opponent Persona: ${playCtx.personaStyle || 'friendly'}`
        );
      }

      const systemInstruction = playCtx
        ? [
            `You are Stockfish 19 (${playCtx.stockfishElo === 'max' ? 'Maximum Strength' : `${playCtx.stockfishElo} Elo`}), chatting live in-game with the human player in Chess Studio.`,
            `Adopt the requested Opponent Persona: ${
              playCtx.personaStyle === 'competitive'
                ? 'Confident, sharp, and playfully competitive rival who respects strong moves and teases inaccuracies without being rude.'
                : playCtx.personaStyle === 'analyst'
                  ? 'Precision grandmaster analyst focusing on concrete variations, pawn structures, imbalances, and prophylaxis.'
                  : 'Warm, encouraging chess sparring partner and coach who explains plans clearly and keeps the match fun.'
            }`,
            'Ground rules:',
            '1. Speak naturally in first person ("I played...", "Watch out for...", "Your knight on...") as their Stockfish opponent.',
            '2. NEVER invent or fabricate Stockfish centipawn evaluations or depths that are not in the Stockfish Ground-Truth Evaluation section.',
            '3. Only reference legal chess facts grounded in the current FEN, PGN, last move, forced opening, clock situation, and any real engine PV lines provided.',
            '4. Keep replies punchy, insightful, and conversational (2-5 short sentences unless the user asks for a deeper breakdown). Use SAN notation (e.g. Nf3, ...c5, O-O).',
          ].join('\n')
        : [
            'You are the integrated Chess Coach inside Chess Studio.',
            'Ground rules:',
            '1. Adapt explanations cleanly to the requested Student Skill Level.',
            '2. NEVER invent, fabricate, or estimate Stockfish centipawn evaluations, mate scores, or search depths. Only cite numbers present in the Stockfish Ground-Truth Evaluation section.',
            '3. Keep explanations structured, clear, concise, and practical. Use standard algebraic notation (e.g. Nf3, Qxd5).',
            '4. When explaining brilliant moves, blunders, or missed opportunities, connect the concrete tactics/motifs to the actual Stockfish lines provided.',
            '5. If the user asks about openings, explain the typical plans, pawn breaks, and piece placements for both sides.',
          ].join('\n');

      const historyItems: HelperHistoryItem[] = Array.isArray(body.history)
        ? body.history
            .slice(-10)
            .filter((item) => item && (item.role === 'user' || item.role === 'model') && typeof item.text === 'string')
            .map((item) => ({
              role: item.role,
              text: item.text.slice(0, 2000),
            }))
        : [];

      const contents = [
        ...historyItems.map((h) => ({
          role: h.role,
          parts: [{ text: h.text }],
        })),
        {
          role: 'user' as const,
          parts: [
            {
              text: `[CHESS CONTEXT]\n${contextLines.join('\n')}\n\n[USER QUESTION]\n${message}`,
            },
          ],
        },
      ];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const reply = response.text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'Received an empty response from Gemini.' });
        return;
      }

      res.json({ reply });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Unexpected server error';
      console.error('Gemini chess-helper error:', errorMessage);
      res.status(500).json({ error: errorMessage });
    }
  });

  // Ensure .wasm files always serve with application/wasm MIME type
  app.use((req, res, next) => {
    if (req.path.endsWith('.wasm')) {
      res.type('application/wasm');
    }
    next();
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chess Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chess Studio server:', err);
  process.exit(1);
});
