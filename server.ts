import 'dotenv/config';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { Chess } from 'chess.js';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const distPath = path.resolve(__dirname, 'dist');
const distIndexPath = path.join(distPath, 'index.html');
const isTsxRuntime = process.execArgv.some((arg) => arg.includes('tsx'));
const isDevCommand = process.env.npm_lifecycle_event === 'dev' || isTsxRuntime;
const serveBuiltFrontend =
  process.env.NODE_ENV === 'production' ||
  (!isDevCommand && fs.existsSync(distIndexPath));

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

// ============================================================================
// SERVER-AUTHORITATIVE 1v1 ONLINE CHESS ROOMS (WebSocket + REST)
// ============================================================================
type SeatColor = 'w' | 'b';

interface OnlineMoveRecord {
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  flags?: string;
  fen: string;
}

interface OnlineChatEntry {
  id: string;
  senderColor: SeatColor | 'system' | 'spectator';
  senderName: string;
  text: string;
  timestamp: number;
}

interface OnlineRoom {
  code: string;
  createdAt: number;
  updatedAt: number;
  isPublic: boolean;
  variantLabel: string;
  allowTakebacks: boolean;
  startFen: string;
  fen: string;
  moves: OnlineMoveRecord[];
  status: 'waiting' | 'playing' | 'ended';
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  resultReason: string;
  timeControl: {
    mode: 'clock' | 'unlimited';
    baseMs: number;
    incMs: number;
  };
  whiteMs: number | null;
  blackMs: number | null;
  clockActive: boolean;
  lastTickAt: number;
  whiteName: string;
  blackName: string;
  whiteToken: string | null;
  blackToken: string | null;
  hostToken: string | null;
  hostScore: number;
  guestScore: number;
  seriesRecorded: boolean;
  whiteConnected: boolean;
  blackConnected: boolean;
  drawOfferBy: SeatColor | null;
  takebackOfferBy: SeatColor | null;
  rematchVotes: { w: boolean; b: boolean };
  chat: OnlineChatEntry[];
  subscribers: Map<WebSocket, { token: string; name: string }>;
}

function resolveSeatForToken(room: OnlineRoom, token: string): SeatColor | 'spectator' {
  if (token && token === room.whiteToken) return 'w';
  if (token && token === room.blackToken) return 'b';
  return 'spectator';
}

function recomputePresence(room: OnlineRoom): void {
  let wConn = false;
  let bConn = false;
  for (const [sock, meta] of room.subscribers.entries()) {
    if (sock.readyState !== WebSocket.OPEN) continue;
    if (meta.token && meta.token === room.whiteToken) wConn = true;
    else if (meta.token && meta.token === room.blackToken) bConn = true;
  }
  room.whiteConnected = wConn;
  room.blackConnected = bConn;
}

function recordRoomSeriesOutcome(room: OnlineRoom): void {
  if (room.seriesRecorded || room.status !== 'ended' || room.result === '*') return;
  room.seriesRecorded = true;
  const whiteIsHost = Boolean(room.whiteToken && room.whiteToken === room.hostToken);
  if (room.result === '1-0') {
    if (whiteIsHost) room.hostScore += 1;
    else room.guestScore += 1;
  } else if (room.result === '0-1') {
    if (whiteIsHost) room.guestScore += 1;
    else room.hostScore += 1;
  } else if (room.result === '1/2-1/2') {
    room.hostScore += 0.5;
    room.guestScore += 0.5;
  }
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const onlineRooms = new Map<string, OnlineRoom>();
const MAX_ROOMS = 400;

interface LobbySubscriber {
  ws: WebSocket;
  queueTcId: string | null;
  playerName: string;
  joinedQueueAt: number;
}
const lobbyClients = new Map<WebSocket, LobbySubscriber>();

const QUICK_MATCH_PRESETS: Record<string, { mode: 'clock' | 'unlimited'; baseMin: number; incSec: number }> = {
  '1_0': { mode: 'clock', baseMin: 1, incSec: 0 },
  '3_0': { mode: 'clock', baseMin: 3, incSec: 0 },
  '3_2': { mode: 'clock', baseMin: 3, incSec: 2 },
  '5_0': { mode: 'clock', baseMin: 5, incSec: 0 },
  '10_0': { mode: 'clock', baseMin: 10, incSec: 0 },
  '15_10': { mode: 'clock', baseMin: 15, incSec: 10 },
};

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
    }
    if (!onlineRooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generateSeatToken(): string {
  return crypto.randomBytes(18).toString('hex');
}

function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function getLiveClocks(room: OnlineRoom): { whiteMs: number | null; blackMs: number | null } {
  if (room.timeControl.mode !== 'clock') {
    return { whiteMs: null, blackMs: null };
  }
  if (!room.clockActive || room.status !== 'playing') {
    return { whiteMs: room.whiteMs, blackMs: room.blackMs };
  }
  const elapsed = Math.max(0, Date.now() - room.lastTickAt);
  const turn = new Chess(room.fen).turn();
  return {
    whiteMs: turn === 'w' && room.whiteMs !== null ? Math.max(0, room.whiteMs - elapsed) : room.whiteMs,
    blackMs: turn === 'b' && room.blackMs !== null ? Math.max(0, room.blackMs - elapsed) : room.blackMs,
  };
}

function syncRoomClockAndCheckTimeout(room: OnlineRoom): boolean {
  if (room.timeControl.mode !== 'clock' || !room.clockActive || room.status !== 'playing') {
    return false;
  }
  const now = Date.now();
  const elapsed = Math.max(0, now - room.lastTickAt);
  room.lastTickAt = now;
  const turn = new Chess(room.fen).turn();

  if (turn === 'w' && room.whiteMs !== null) {
    room.whiteMs = Math.max(0, room.whiteMs - elapsed);
    if (room.whiteMs <= 0) {
      room.status = 'ended';
      room.result = '0-1';
      room.resultReason = 'Black wins on time';
      room.clockActive = false;
      room.updatedAt = now;
      recordRoomSeriesOutcome(room);
      return true;
    }
  } else if (turn === 'b' && room.blackMs !== null) {
    room.blackMs = Math.max(0, room.blackMs - elapsed);
    if (room.blackMs <= 0) {
      room.status = 'ended';
      room.result = '1-0';
      room.resultReason = 'White wins on time';
      room.clockActive = false;
      room.updatedAt = now;
      recordRoomSeriesOutcome(room);
      return true;
    }
  }
  return false;
}

function serializeRoomSnapshot(room: OnlineRoom) {
  const clocks = getLiveClocks(room);
  const whiteIsHost = Boolean(room.whiteToken && room.whiteToken === room.hostToken);
  const whiteScore = whiteIsHost ? room.hostScore : room.guestScore;
  const blackScore = whiteIsHost ? room.guestScore : room.hostScore;

  return {
    code: room.code,
    isPublic: room.isPublic,
    variantLabel: room.variantLabel,
    allowTakebacks: room.allowTakebacks,
    startFen: room.startFen,
    fen: room.fen,
    moves: room.moves,
    status: room.status,
    result: room.result,
    resultReason: room.resultReason,
    timeControl: room.timeControl,
    whiteMs: clocks.whiteMs,
    blackMs: clocks.blackMs,
    clockActive: room.clockActive,
    serverNow: Date.now(),
    white: {
      name: room.whiteName,
      joined: Boolean(room.whiteToken),
      connected: room.whiteConnected,
      score: whiteScore,
    },
    black: {
      name: room.blackName,
      joined: Boolean(room.blackToken),
      connected: room.blackConnected,
      score: blackScore,
    },
    drawOfferBy: room.drawOfferBy,
    takebackOfferBy: room.takebackOfferBy,
    rematchVotes: room.rematchVotes,
    chat: room.chat.slice(-60),
    spectators: Math.max(0, room.subscribers.size - (room.whiteConnected ? 1 : 0) - (room.blackConnected ? 1 : 0)),
  };
}

function serializeLobbySnapshot() {
  const rooms: Array<{
    code: string;
    variantLabel: string;
    allowTakebacks: boolean;
    status: 'waiting' | 'playing' | 'ended';
    timeControl: OnlineRoom['timeControl'];
    whiteName: string;
    blackName: string;
    whiteJoined: boolean;
    blackJoined: boolean;
    movesCount: number;
    spectators: number;
    createdAt: number;
  }> = [];

  for (const room of onlineRooms.values()) {
    if (!room.isPublic || room.status === 'ended') continue;
    recomputePresence(room);
    rooms.push({
      code: room.code,
      variantLabel: room.variantLabel,
      allowTakebacks: room.allowTakebacks,
      status: room.status,
      timeControl: room.timeControl,
      whiteName: room.whiteName,
      blackName: room.blackName,
      whiteJoined: Boolean(room.whiteToken),
      blackJoined: Boolean(room.blackToken),
      movesCount: room.moves.length,
      spectators: Math.max(0, room.subscribers.size - (room.whiteConnected ? 1 : 0) - (room.blackConnected ? 1 : 0)),
      createdAt: room.createdAt,
    });
  }

  rooms.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'waiting' ? -1 : 1;
    return b.createdAt - a.createdAt;
  });

  const queueCounts: Record<string, number> = {};
  let totalQueued = 0;
  for (const sub of lobbyClients.values()) {
    if (sub.ws.readyState === WebSocket.OPEN && sub.queueTcId) {
      queueCounts[sub.queueTcId] = (queueCounts[sub.queueTcId] || 0) + 1;
      totalQueued++;
    }
  }

  return {
    rooms: rooms.slice(0, 30),
    queueCounts,
    totalQueued,
    lobbyOnline: lobbyClients.size,
  };
}

function broadcastLobbyState() {
  if (lobbyClients.size === 0) return;
  const payload = JSON.stringify({
    type: 'lobby:state',
    ...serializeLobbySnapshot(),
  });
  for (const [sock] of lobbyClients.entries()) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(payload);
    }
  }
}

function broadcastRoomState(room: OnlineRoom, type: string = 'room:state') {
  recomputePresence(room);
  const snapshot = serializeRoomSnapshot(room);
  for (const [client, meta] of room.subscribers.entries()) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify({
          type,
          room: snapshot,
          yourSeat: resolveSeatForToken(room, meta.token),
        })
      );
    }
  }
}

function appendSystemChat(room: OnlineRoom, text: string) {
  room.chat.push({
    id: `sys_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    senderColor: 'system',
    senderName: 'Match Arbiter',
    text,
    timestamp: Date.now(),
  });
  if (room.chat.length > 80) {
    room.chat = room.chat.slice(-80);
  }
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

  // ============================================================================
  // 1v1 ONLINE CHESS REST ROUTES
  // ============================================================================
  app.get('/api/online/rooms', (_req: Request, res: Response) => {
    res.json(serializeLobbySnapshot());
  });

  app.post('/api/online/rooms', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      playerName?: unknown;
      colorChoice?: unknown;
      mode?: unknown;
      baseMinutes?: unknown;
      incrementSec?: unknown;
      isPublic?: unknown;
      allowTakebacks?: unknown;
      startFen?: unknown;
      variantLabel?: unknown;
    };

    if (onlineRooms.size >= MAX_ROOMS) {
      // Prune oldest ended or stale room first
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, r] of onlineRooms.entries()) {
        if (r.updatedAt < oldestTime) {
          oldestTime = r.updatedAt;
          oldestKey = k;
        }
      }
      if (oldestKey) onlineRooms.delete(oldestKey);
    }

    const playerName = sanitizeShortString(body.playerName, 24) || 'Player 1';
    const rawColor = body.colorChoice;
    const hostSeat: SeatColor =
      rawColor === 'black' ? 'b' : rawColor === 'white' ? 'w' : crypto.randomInt(0, 2) === 0 ? 'w' : 'b';

    const mode: 'clock' | 'unlimited' = body.mode === 'unlimited' ? 'unlimited' : 'clock';
    const rawBase = Number(body.baseMinutes);
    const rawInc = Number(body.incrementSec);
    const baseMin = Number.isFinite(rawBase) ? Math.max(0.5, Math.min(120, rawBase)) : 5;
    const incSec = Number.isFinite(rawInc) ? Math.max(0, Math.min(60, Math.round(rawInc))) : 0;
    const baseMs = Math.round(baseMin * 60_000);
    const incMs = incSec * 1000;

    const isPublic = body.isPublic !== false;
    const allowTakebacks = body.allowTakebacks !== false;
    const variantLabel = sanitizeShortString(body.variantLabel, 36) || 'Standard';

    let startFen = new Chess().fen();
    const rawStartFen = sanitizeShortString(body.startFen, 140);
    if (rawStartFen) {
      try {
        const validator = new Chess(rawStartFen);
        if (validator.isGameOver()) {
          res.status(400).json({ error: 'Starting FEN is already game over.' });
          return;
        }
        startFen = validator.fen();
      } catch {
        res.status(400).json({ error: 'Invalid starting FEN provided.' });
        return;
      }
    }

    const code = generateRoomCode();
    const token = generateSeatToken();
    const now = Date.now();

    const room: OnlineRoom = {
      code,
      createdAt: now,
      updatedAt: now,
      isPublic,
      variantLabel,
      allowTakebacks,
      startFen,
      fen: startFen,
      moves: [],
      status: 'waiting',
      result: '*',
      resultReason: '',
      timeControl: { mode, baseMs, incMs },
      whiteMs: mode === 'clock' ? baseMs : null,
      blackMs: mode === 'clock' ? baseMs : null,
      clockActive: false,
      lastTickAt: now,
      whiteName: hostSeat === 'w' ? playerName : 'Waiting for opponent...',
      blackName: hostSeat === 'b' ? playerName : 'Waiting for opponent...',
      whiteToken: hostSeat === 'w' ? token : null,
      blackToken: hostSeat === 'b' ? token : null,
      hostToken: token,
      hostScore: 0,
      guestScore: 0,
      seriesRecorded: false,
      whiteConnected: false,
      blackConnected: false,
      drawOfferBy: null,
      takebackOfferBy: null,
      rematchVotes: { w: false, b: false },
      chat: [],
      subscribers: new Map(),
    };

    appendSystemChat(
      room,
      `${playerName} opened ${isPublic ? 'public' : 'private'} room ${code} · ${variantLabel} (${mode === 'clock' ? `${baseMin}+${incSec}` : 'Unlimited'}).`
    );
    onlineRooms.set(code, room);
    broadcastLobbyState();

    res.json({
      code,
      seat: hostSeat,
      playerToken: token,
      room: serializeRoomSnapshot(room),
    });
  });

  app.post('/api/online/rooms/:code/join', (req: Request, res: Response) => {
    const code = normalizeRoomCode(req.params.code);
    const room = onlineRooms.get(code);
    if (!room) {
      res.status(404).json({ error: `Room "${code || '?'}" was not found or has expired.` });
      return;
    }

    const body = (req.body ?? {}) as { playerName?: unknown; existingToken?: unknown };
    const existingToken = typeof body.existingToken === 'string' ? body.existingToken.trim() : '';
    const playerName = sanitizeShortString(body.playerName, 24) || 'Challenger';

    syncRoomClockAndCheckTimeout(room);

    if (existingToken && existingToken === room.whiteToken) {
      res.json({
        code: room.code,
        seat: 'w' as const,
        playerToken: room.whiteToken,
        room: serializeRoomSnapshot(room),
      });
      return;
    }
    if (existingToken && existingToken === room.blackToken) {
      res.json({
        code: room.code,
        seat: 'b' as const,
        playerToken: room.blackToken,
        room: serializeRoomSnapshot(room),
      });
      return;
    }

    let assignedSeat: SeatColor | 'spectator' = 'spectator';
    let token = '';

    if (!room.whiteToken) {
      assignedSeat = 'w';
      token = generateSeatToken();
      room.whiteToken = token;
      room.whiteName = playerName;
    } else if (!room.blackToken) {
      assignedSeat = 'b';
      token = generateSeatToken();
      room.blackToken = token;
      room.blackName = playerName;
    }

    if (assignedSeat !== 'spectator') {
      if (room.whiteToken && room.blackToken && room.status === 'waiting') {
        room.status = 'playing';
        room.lastTickAt = Date.now();
        appendSystemChat(room, `${playerName} joined as ${assignedSeat === 'w' ? 'White' : 'Black'}. Match ready!`);
      }
      room.updatedAt = Date.now();
      broadcastRoomState(room, 'room:state');
      broadcastLobbyState();
    }

    res.json({
      code: room.code,
      seat: assignedSeat,
      playerToken: token || null,
      room: serializeRoomSnapshot(room),
    });
  });

  app.get('/api/online/rooms/:code', (req: Request, res: Response) => {
    const code = normalizeRoomCode(req.params.code);
    const room = onlineRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (syncRoomClockAndCheckTimeout(room)) {
      broadcastRoomState(room, 'room:state');
      broadcastLobbyState();
    }
    res.json({ room: serializeRoomSnapshot(room) });
  });

  // Ensure .wasm files always serve with application/wasm MIME type
  app.use((req, res, next) => {
    if (req.path.endsWith('.wasm')) {
      res.type('application/wasm');
    }
    next();
  });

  if (!serveBuiltFrontend) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      if (fs.existsSync(distIndexPath)) {
        res.sendFile(distIndexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const server = http.createServer(app);
  const wssMatch = new WebSocketServer({ noServer: true });
  const wssLobby = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname === '/ws/match') {
        wssMatch.handleUpgrade(request, socket, head, (ws) => {
          wssMatch.emit('connection', ws, request);
        });
      } else if (url.pathname === '/ws/lobby') {
        wssLobby.handleUpgrade(request, socket, head, (ws) => {
          wssLobby.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  // ----------------------------------------------------------------------------
  // LIVE LOBBY & REAL QUICK-MATCH QUEUE (/ws/lobby)
  // ----------------------------------------------------------------------------
  wssLobby.on('connection', (ws: WebSocket) => {
    const sub: LobbySubscriber = {
      ws,
      queueTcId: null,
      playerName: 'Player',
      joinedQueueAt: 0,
    };
    lobbyClients.set(ws, sub);
    ws.send(JSON.stringify({ type: 'lobby:state', ...serializeLobbySnapshot() }));
    broadcastLobbyState();

    let isAlive = true;
    ws.on('pong', () => {
      isAlive = true;
    });
    const pingTimer = setInterval(() => {
      if (!isAlive) {
        ws.terminate();
        return;
      }
      isAlive = false;
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }, 25000);

    ws.on('message', (raw) => {
      let msg: { type?: string; tcId?: unknown; playerName?: unknown };
      try {
        msg = JSON.parse(raw.toString()) as typeof msg;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'queue:join') {
        const tcId = typeof msg.tcId === 'string' && QUICK_MATCH_PRESETS[msg.tcId] ? msg.tcId : '5_0';
        const pName = sanitizeShortString(msg.playerName, 24) || 'Challenger';

        // Look for another waiting opponent in the same time control
        let opponent: LobbySubscriber | null = null;
        for (const candidate of lobbyClients.values()) {
          if (
            candidate.ws !== ws &&
            candidate.ws.readyState === WebSocket.OPEN &&
            candidate.queueTcId === tcId
          ) {
            opponent = candidate;
            break;
          }
        }

        if (opponent) {
          opponent.queueTcId = null;
          sub.queueTcId = null;

          const preset = QUICK_MATCH_PRESETS[tcId];
          const baseMs = Math.round(preset.baseMin * 60_000);
          const incMs = preset.incSec * 1000;
          const code = generateRoomCode();
          const hostWhite = crypto.randomInt(0, 2) === 0;
          const oppToken = generateSeatToken();
          const selfToken = generateSeatToken();
          const startFen = new Chess().fen();
          const now = Date.now();

          const room: OnlineRoom = {
            code,
            createdAt: now,
            updatedAt: now,
            isPublic: true,
            variantLabel: 'Quick Match',
            allowTakebacks: false,
            startFen,
            fen: startFen,
            moves: [],
            status: 'playing',
            result: '*',
            resultReason: '',
            timeControl: { mode: preset.mode, baseMs, incMs },
            whiteMs: baseMs,
            blackMs: baseMs,
            clockActive: false,
            lastTickAt: now,
            whiteName: hostWhite ? opponent.playerName : pName,
            blackName: hostWhite ? pName : opponent.playerName,
            whiteToken: hostWhite ? oppToken : selfToken,
            blackToken: hostWhite ? selfToken : oppToken,
            hostToken: oppToken,
            hostScore: 0,
            guestScore: 0,
            seriesRecorded: false,
            whiteConnected: false,
            blackConnected: false,
            drawOfferBy: null,
            takebackOfferBy: null,
            rematchVotes: { w: false, b: false },
            chat: [],
            subscribers: new Map(),
          };
          appendSystemChat(
            room,
            `Quick Match paired (${preset.baseMin}+${preset.incSec}): ${room.whiteName} vs ${room.blackName}`
          );
          onlineRooms.set(code, room);

          const snap = serializeRoomSnapshot(room);
          opponent.ws.send(
            JSON.stringify({
              type: 'queue:matched',
              code,
              seat: hostWhite ? 'w' : 'b',
              playerToken: oppToken,
              playerName: opponent.playerName,
              room: snap,
            })
          );
          ws.send(
            JSON.stringify({
              type: 'queue:matched',
              code,
              seat: hostWhite ? 'b' : 'w',
              playerToken: selfToken,
              playerName: pName,
              room: snap,
            })
          );
          broadcastLobbyState();
        } else {
          sub.queueTcId = tcId;
          sub.playerName = pName;
          sub.joinedQueueAt = Date.now();
          broadcastLobbyState();
        }
      } else if (msg.type === 'queue:leave') {
        if (sub.queueTcId !== null) {
          sub.queueTcId = null;
          broadcastLobbyState();
        }
      }
    });

    ws.on('close', () => {
      clearInterval(pingTimer);
      const wasQueued = sub.queueTcId !== null;
      lobbyClients.delete(ws);
      if (wasQueued || lobbyClients.size > 0) {
        broadcastLobbyState();
      }
    });
  });

  // ----------------------------------------------------------------------------
  // LIVE MATCH ROOM (/ws/match)
  // ----------------------------------------------------------------------------
  wssMatch.on('connection', (ws: WebSocket, request: http.IncomingMessage) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const code = normalizeRoomCode(url.searchParams.get('code'));
    const token = (url.searchParams.get('token') || '').trim();
    const displayName = sanitizeShortString(url.searchParams.get('name'), 24) || 'Spectator';

    const room = onlineRooms.get(code);
    if (!room) {
      ws.send(JSON.stringify({ type: 'room:error', error: 'Room not found or expired.' }));
      ws.close(1008, 'Room not found');
      return;
    }

    room.subscribers.set(ws, { token, name: displayName });
    room.updatedAt = Date.now();

    if (syncRoomClockAndCheckTimeout(room)) {
      broadcastLobbyState();
    }
    broadcastRoomState(room, 'room:state');

    let isAlive = true;
    ws.on('pong', () => {
      isAlive = true;
    });

    const pingTimer = setInterval(() => {
      if (!isAlive) {
        ws.terminate();
        return;
      }
      isAlive = false;
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }, 25000);

    ws.on('message', (raw) => {
      let msg: {
        type?: string;
        from?: unknown;
        to?: unknown;
        promotion?: unknown;
        text?: unknown;
        clientTs?: unknown;
        seconds?: unknown;
      };
      try {
        msg = JSON.parse(raw.toString()) as typeof msg;
      } catch {
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;
      room.updatedAt = Date.now();

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', serverNow: Date.now(), clientTs: msg.clientTs ?? null }));
        return;
      }

      const seat = resolveSeatForToken(room, token);

      if (msg.type === 'chat:send') {
        const text = sanitizeShortString(msg.text, 300);
        if (!text) return;
        const meta = room.subscribers.get(ws);
        room.chat.push({
          id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          senderColor: seat === 'spectator' ? 'spectator' : seat,
          senderName:
            seat === 'w'
              ? room.whiteName
              : seat === 'b'
                ? room.blackName
                : meta?.name || 'Spectator',
          text,
          timestamp: Date.now(),
        });
        if (room.chat.length > 80) room.chat = room.chat.slice(-80);
        broadcastRoomState(room, 'room:state');
        return;
      }

      if (seat === 'spectator') {
        ws.send(JSON.stringify({ type: 'room:error', error: 'Spectators cannot modify the match.' }));
        return;
      }

      if (msg.type === 'move') {
        if (room.status !== 'playing' || !room.whiteToken || !room.blackToken) {
          ws.send(JSON.stringify({ type: 'room:state', room: serializeRoomSnapshot(room) }));
          return;
        }
        if (syncRoomClockAndCheckTimeout(room)) {
          broadcastRoomState(room, 'room:state');
          broadcastLobbyState();
          return;
        }

        const chess = new Chess(room.fen);
        if (chess.turn() !== seat) {
          ws.send(JSON.stringify({ type: 'room:state', room: serializeRoomSnapshot(room) }));
          return;
        }

        const from = sanitizeShortString(msg.from, 4);
        const to = sanitizeShortString(msg.to, 4);
        const promotion = typeof msg.promotion === 'string' ? msg.promotion.slice(0, 1) : undefined;

        let played;
        try {
          played = chess.move({ from, to, promotion });
        } catch {
          played = null;
        }
        if (!played) {
          ws.send(JSON.stringify({ type: 'room:state', room: serializeRoomSnapshot(room) }));
          return;
        }

        if (room.timeControl.mode === 'clock') {
          if (room.clockActive && room.timeControl.incMs > 0) {
            if (seat === 'w' && room.whiteMs !== null) room.whiteMs += room.timeControl.incMs;
            if (seat === 'b' && room.blackMs !== null) room.blackMs += room.timeControl.incMs;
          }
          room.clockActive = true;
          room.lastTickAt = Date.now();
        }

        room.moves.push({
          san: played.san,
          uci: `${played.from}${played.to}${played.promotion ?? ''}`,
          from: played.from,
          to: played.to,
          promotion: played.promotion,
          captured: played.captured,
          flags: played.flags,
          fen: chess.fen(),
        });
        room.fen = chess.fen();
        room.drawOfferBy = null;
        room.takebackOfferBy = null;

        if (chess.isGameOver()) {
          room.status = 'ended';
          room.clockActive = false;
          if (chess.isCheckmate()) {
            room.result = chess.turn() === 'b' ? '1-0' : '0-1';
            room.resultReason = chess.turn() === 'b' ? 'White wins by checkmate' : 'Black wins by checkmate';
          } else if (chess.isStalemate()) {
            room.result = '1/2-1/2';
            room.resultReason = 'Draw by stalemate';
          } else if (chess.isThreefoldRepetition()) {
            room.result = '1/2-1/2';
            room.resultReason = 'Draw by threefold repetition';
          } else if (chess.isInsufficientMaterial()) {
            room.result = '1/2-1/2';
            room.resultReason = 'Draw by insufficient material';
          } else {
            room.result = '1/2-1/2';
            room.resultReason = 'Draw by 50-move rule';
          }
          recordRoomSeriesOutcome(room);
          appendSystemChat(room, `Game over (${room.result}): ${room.resultReason}`);
          broadcastLobbyState();
        }

        broadcastRoomState(room, 'room:state');
        return;
      }

      if (msg.type === 'abort' && room.status === 'playing' && room.moves.length < 2) {
        room.status = 'ended';
        room.clockActive = false;
        room.drawOfferBy = null;
        room.takebackOfferBy = null;
        room.result = '*';
        room.resultReason = `${seat === 'w' ? room.whiteName : room.blackName} aborted the game`;
        appendSystemChat(room, room.resultReason);
        broadcastRoomState(room, 'room:state');
        broadcastLobbyState();
        return;
      }

      if (msg.type === 'room:cancel' && room.status === 'waiting') {
        room.status = 'ended';
        room.result = '*';
        room.resultReason = 'Room closed by host';
        onlineRooms.delete(room.code);
        broadcastLobbyState();
        return;
      }

      if (msg.type === 'clock:giveTime' && room.status === 'playing' && room.timeControl.mode === 'clock') {
        const addMs = 15_000;
        if (seat === 'w' && room.blackMs !== null) {
          room.blackMs += addMs;
          appendSystemChat(room, `${room.whiteName} added +15s to ${room.blackName}'s clock.`);
        } else if (seat === 'b' && room.whiteMs !== null) {
          room.whiteMs += addMs;
          appendSystemChat(room, `${room.blackName} added +15s to ${room.whiteName}'s clock.`);
        }
        broadcastRoomState(room, 'room:state');
        return;
      }

      if (msg.type === 'takeback:offer' && room.status === 'playing' && room.allowTakebacks && room.moves.length > 0) {
        if (room.takebackOfferBy !== seat) {
          room.takebackOfferBy = seat;
          appendSystemChat(room, `${seat === 'w' ? room.whiteName : room.blackName} requested a takeback.`);
          broadcastRoomState(room, 'room:state');
        }
        return;
      }

      if (msg.type === 'takeback:accept' && room.status === 'playing' && room.allowTakebacks) {
        const requester = room.takebackOfferBy;
        if (requester && requester !== seat && room.moves.length > 0) {
          const currentTurn = new Chess(room.fen).turn();
          // If it's currently requester's turn and >=2 moves exist, pop 2 plies so requester replays their move; otherwise pop 1 ply
          const pliesToPop = currentTurn === requester && room.moves.length >= 2 ? 2 : 1;
          room.moves = room.moves.slice(0, room.moves.length - pliesToPop);
          room.fen = room.moves.length > 0 ? room.moves[room.moves.length - 1].fen : room.startFen;
          room.takebackOfferBy = null;
          room.drawOfferBy = null;
          room.lastTickAt = Date.now();
          appendSystemChat(room, 'Takeback accepted.');
          broadcastRoomState(room, 'room:state');
        }
        return;
      }

      if (msg.type === 'takeback:decline' && room.status === 'playing') {
        if (room.takebackOfferBy && room.takebackOfferBy !== seat) {
          room.takebackOfferBy = null;
          appendSystemChat(room, `${seat === 'w' ? room.whiteName : room.blackName} declined the takeback.`);
          broadcastRoomState(room, 'room:state');
        }
        return;
      }

      if (msg.type === 'resign' && room.status === 'playing') {
        room.status = 'ended';
        room.clockActive = false;
        room.drawOfferBy = null;
        room.takebackOfferBy = null;
        room.result = seat === 'w' ? '0-1' : '1-0';
        room.resultReason = seat === 'w' ? 'White resigned' : 'Black resigned';
        recordRoomSeriesOutcome(room);
        appendSystemChat(room, room.resultReason);
        broadcastRoomState(room, 'room:state');
        broadcastLobbyState();
        return;
      }

      if (msg.type === 'draw:offer' && room.status === 'playing') {
        if (room.drawOfferBy !== seat) {
          room.drawOfferBy = seat;
          appendSystemChat(room, `${seat === 'w' ? room.whiteName : room.blackName} offered a draw.`);
          broadcastRoomState(room, 'room:state');
        }
        return;
      }

      if (msg.type === 'draw:accept' && room.status === 'playing') {
        if (room.drawOfferBy && room.drawOfferBy !== seat) {
          room.status = 'ended';
          room.clockActive = false;
          room.drawOfferBy = null;
          room.takebackOfferBy = null;
          room.result = '1/2-1/2';
          room.resultReason = 'Draw by mutual agreement';
          recordRoomSeriesOutcome(room);
          appendSystemChat(room, 'Draw agreed.');
          broadcastRoomState(room, 'room:state');
          broadcastLobbyState();
        }
        return;
      }

      if (msg.type === 'draw:decline' && room.status === 'playing') {
        if (room.drawOfferBy && room.drawOfferBy !== seat) {
          room.drawOfferBy = null;
          appendSystemChat(room, `${seat === 'w' ? room.whiteName : room.blackName} declined the draw offer.`);
          broadcastRoomState(room, 'room:state');
        }
        return;
      }

      if (msg.type === 'rematch:request' && room.status === 'ended') {
        room.rematchVotes[seat] = true;
        if (room.rematchVotes.w && room.rematchVotes.b) {
          // Swap sides for a fair rematch
          const prevWhiteName = room.whiteName;
          const prevWhiteToken = room.whiteToken;
          const prevWhiteConn = room.whiteConnected;

          room.whiteName = room.blackName;
          room.whiteToken = room.blackToken;
          room.whiteConnected = room.blackConnected;

          room.blackName = prevWhiteName;
          room.blackToken = prevWhiteToken;
          room.blackConnected = prevWhiteConn;

          room.fen = room.startFen;
          room.moves = [];
          room.status = 'playing';
          room.result = '*';
          room.resultReason = '';
          room.seriesRecorded = false;
          room.drawOfferBy = null;
          room.takebackOfferBy = null;
          room.rematchVotes = { w: false, b: false };
          room.clockActive = false;
          room.lastTickAt = Date.now();
          room.whiteMs = room.timeControl.mode === 'clock' ? room.timeControl.baseMs : null;
          room.blackMs = room.timeControl.mode === 'clock' ? room.timeControl.baseMs : null;
          appendSystemChat(room, 'Rematch started with swapped colors!');
          broadcastLobbyState();
        } else {
          appendSystemChat(room, `${seat === 'w' ? room.whiteName : room.blackName} wants a rematch.`);
        }
        broadcastRoomState(room, 'room:state');
      }
    });

    ws.on('close', () => {
      clearInterval(pingTimer);
      room.subscribers.delete(ws);
      broadcastRoomState(room, 'room:state');
    });
  });

  // Periodically check active room clocks and clean up stale rooms (>2 hours inactive)
  setInterval(() => {
    const now = Date.now();
    let lobbyChanged = false;
    for (const [code, room] of onlineRooms.entries()) {
      if (syncRoomClockAndCheckTimeout(room)) {
        broadcastRoomState(room, 'room:state');
        lobbyChanged = true;
      }
      if (now - room.updatedAt > 2 * 60 * 60 * 1000 && room.subscribers.size === 0) {
        onlineRooms.delete(code);
        lobbyChanged = true;
      }
    }
    if (lobbyChanged) broadcastLobbyState();
  }, 1000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Chess Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chess Studio server:', err);
  process.exit(1);
});
