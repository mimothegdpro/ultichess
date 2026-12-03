import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cpu,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  FlipVertical2,
  Handshake,
  Lightbulb,
  Maximize2,
  MessageSquare,
  Microscope,
  Minimize2,
  Play,
  RotateCcw,
  Save,
  Send,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  MessageSquareCode,
  Swords,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import type { ChatMessage, EngineLine, MoveTree, StudioSettings } from '../../types/chess';
import { CURATED_OPENINGS, identifyOpeningByMoves } from '../../data/openings';
import { playEngine } from '../../services/stockfishService';
import {
  addMoveToTree,
  createTreeFromFen,
  exportTreeToPgn,
  INITIAL_FEN,
  isLegalFen,
} from '../../utils/chessTree';
import { getMaterialSummary } from '../../utils/material';
import { playChessSound } from '../../utils/sound';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { ChessPieceSvg } from '../board/ChessPieceSvg';
import { EvalBar } from '../board/EvalBar';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { BoardEditorModal } from '../board/BoardEditorModal';
import { BoardThemeQuickButton } from '../board/BoardThemePopover';

interface PlayVsStockfishWorkspaceProps {
  settings: StudioSettings;
  engineName: string;
  pendingFen?: string | null;
  onConsumePendingFen?: () => void;
  onUpdateSettings: (updates: Partial<StudioSettings>) => void;
  onOpenInAnalysis: (pgn: string, title: string) => void;
  onOpenInReview: (pgn: string) => void;
  onSaveToLibrary: (tree: MoveTree) => Promise<void>;
}

type TimeControlMode = 'clock' | 'movetime' | 'depth' | 'unlimited';
type OpeningSource = 'standard' | 'curated' | 'custom-moves' | 'custom-fen';
type OpeningBehavior = 'jump-to-end' | 'force-book';
type PersonaStyle = 'friendly' | 'competitive' | 'analyst';
type MaterialOddsId =
  | 'none'
  | 'player_plus_q'
  | 'player_plus_r'
  | 'player_plus_n'
  | 'player_plus_f'
  | 'engine_plus_q'
  | 'engine_plus_r'
  | 'engine_plus_n';

interface BotProfile {
  id: string;
  name: string;
  elo: number | 'max';
  persona: PersonaStyle;
  tagline: string;
}

const BOT_PROFILES: BotProfile[] = [
  { id: 'patzer', name: 'Club Rookie', elo: 550, persona: 'friendly', tagline: 'Casual blunders' },
  { id: 'casual', name: 'Weekend Spar', elo: 1000, persona: 'friendly', tagline: 'Solid basics' },
  { id: 'tactician', name: 'Sharp Club', elo: 1550, persona: 'competitive', tagline: 'Tactical traps' },
  { id: 'im', name: 'IM Positional', elo: 2150, persona: 'analyst', tagline: 'Clean technique' },
  { id: 'gm', name: 'GM Endgame', elo: 2650, persona: 'analyst', tagline: 'Master grind' },
  { id: 'max', name: 'SF Unchained', elo: 'max', persona: 'competitive', tagline: 'Full strength' },
];

const MATERIAL_ODDS_OPTIONS: Array<{ id: MaterialOddsId; label: string }> = [
  { id: 'none', label: 'Fair Game (Standard)' },
  { id: 'player_plus_f', label: 'You +f-Pawn Odds' },
  { id: 'player_plus_n', label: 'You +Knight Odds' },
  { id: 'player_plus_r', label: 'You +Rook Odds' },
  { id: 'player_plus_q', label: 'You +Queen Odds' },
  { id: 'engine_plus_n', label: 'Stockfish +Knight' },
  { id: 'engine_plus_r', label: 'Stockfish +Rook' },
  { id: 'engine_plus_q', label: 'Stockfish +Queen' },
];

function buildOddsFen(odds: MaterialOddsId, playerColor: 'w' | 'b'): string {
  if (odds === 'none') return INITIAL_FEN;
  const chess = new Chess(INITIAL_FEN);
  const sideToHandicap: 'w' | 'b' = odds.startsWith('player_plus_')
    ? playerColor === 'w'
      ? 'b'
      : 'w'
    : playerColor;

  if (odds.endsWith('_q')) {
    chess.remove(sideToHandicap === 'w' ? 'd1' : 'd8');
  } else if (odds.endsWith('_r')) {
    chess.remove(sideToHandicap === 'w' ? 'a1' : 'a8');
  } else if (odds.endsWith('_n')) {
    chess.remove(sideToHandicap === 'w' ? 'b1' : 'b8');
  } else if (odds.endsWith('_f')) {
    chess.remove(sideToHandicap === 'w' ? 'f2' : 'f7');
  }
  return chess.fen();
}

interface TimePreset {
  id: string;
  label: string;
  mode: TimeControlMode;
  baseMin: number;
  incSec: number;
  moveTimeMs: number;
  depth: number;
}

const TIME_PRESETS: TimePreset[] = [
  { id: 'bullet_1_0', label: '1+0 Bullet', mode: 'clock', baseMin: 1, incSec: 0, moveTimeMs: 1000, depth: 12 },
  { id: 'bullet_2_1', label: '2+1 Bullet', mode: 'clock', baseMin: 2, incSec: 1, moveTimeMs: 1000, depth: 12 },
  { id: 'blitz_3_0', label: '3+0 Blitz', mode: 'clock', baseMin: 3, incSec: 0, moveTimeMs: 1200, depth: 14 },
  { id: 'blitz_3_2', label: '3+2 Blitz', mode: 'clock', baseMin: 3, incSec: 2, moveTimeMs: 1200, depth: 14 },
  { id: 'blitz_5_0', label: '5+0 Blitz', mode: 'clock', baseMin: 5, incSec: 0, moveTimeMs: 1400, depth: 15 },
  { id: 'rapid_10_0', label: '10+0 Rapid', mode: 'clock', baseMin: 10, incSec: 0, moveTimeMs: 1600, depth: 16 },
  { id: 'rapid_15_10', label: '15+10 Rapid', mode: 'clock', baseMin: 15, incSec: 10, moveTimeMs: 1800, depth: 16 },
  { id: 'classical_30_0', label: '30+0 Classical', mode: 'clock', baseMin: 30, incSec: 0, moveTimeMs: 2000, depth: 18 },
  { id: 'fixed_time', label: 'Fixed Move Time', mode: 'movetime', baseMin: 10, incSec: 0, moveTimeMs: 1200, depth: 16 },
  { id: 'fixed_depth', label: 'Fixed Depth', mode: 'depth', baseMin: 10, incSec: 0, moveTimeMs: 1200, depth: 10 },
  { id: 'unlimited', label: 'No Clock (Casual)', mode: 'unlimited', baseMin: 10, incSec: 0, moveTimeMs: 1200, depth: 14 },
];

const ELO_PRESETS: Array<{ label: string; value: number | 'max' }> = [
  { label: '400', value: 400 },
  { label: '800', value: 800 },
  { label: '1200', value: 1200 },
  { label: '1500', value: 1500 },
  { label: '1800', value: 1800 },
  { label: '2200', value: 2200 },
  { label: '2600', value: 2600 },
  { label: '3000', value: 3000 },
  { label: 'Max', value: 'max' },
];

interface PlayedMoveRecord {
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  flags?: string;
  fen: string;
  isBook?: boolean;
}

function formatClockDisplay(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '∞';
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (clamped < 20_000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function parseSanLineToMoves(text: string): { valid: boolean; movesSan: string[]; movesUci: string[]; finalFen: string; error?: string } {
  const cleaned = text
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, ' ')
    .trim();

  if (!cleaned) {
    return { valid: false, movesSan: [], movesUci: [], finalFen: INITIAL_FEN, error: 'Enter at least one move in SAN (e.g. 1. e4 c5 2. Nf3 d6).' };
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const c = new Chess();
  const movesSan: string[] = [];
  const movesUci: string[] = [];

  for (const tok of tokens) {
    try {
      const m = c.move(tok);
      if (!m) {
        return { valid: false, movesSan: [], movesUci: [], finalFen: INITIAL_FEN, error: `Illegal move: "${tok}"` };
      }
      movesSan.push(m.san);
      movesUci.push(`${m.from}${m.to}${m.promotion ?? ''}`);
    } catch {
      return { valid: false, movesSan: [], movesUci: [], finalFen: INITIAL_FEN, error: `Invalid or illegal move: "${tok}"` };
    }
  }

  return { valid: true, movesSan, movesUci, finalFen: c.fen() };
}

export const PlayVsStockfishWorkspace: React.FC<PlayVsStockfishWorkspaceProps> = ({
  settings,
  engineName,
  pendingFen,
  onConsumePendingFen,
  onUpdateSettings,
  onOpenInAnalysis,
  onOpenInReview,
  onSaveToLibrary,
}) => {
  // Config state
  const [eloMode, setEloMode] = useState<'numeric' | 'max'>('numeric');
  const [eloValue, setEloValue] = useState<number>(1500);
  const [sideChoice, setSideChoice] = useState<'white' | 'black' | 'random'>('white');
  const [timePresetId, setTimePresetId] = useState<string>('blitz_5_0');
  const [timeMode, setTimeMode] = useState<TimeControlMode>('clock');
  const [baseMinutes, setBaseMinutes] = useState<number>(5);
  const [useTimeOdds, setUseTimeOdds] = useState<boolean>(false);
  const [engineBaseMinutes, setEngineBaseMinutes] = useState<number>(5);
  const [incrementSec, setIncrementSec] = useState<number>(0);
  const [moveTimeMs, setMoveTimeMs] = useState<number>(1200);
  const [depthCap, setDepthCap] = useState<number>(0); // 0 = auto
  const [moveOverheadMs, setMoveOverheadMs] = useState<number>(25);
  const [hashMb, setHashMb] = useState<number>(32);

  const [openingSource, setOpeningSource] = useState<OpeningSource>('standard');
  const [materialOdds, setMaterialOdds] = useState<MaterialOddsId>('none');
  const [openingFilter, setOpeningFilter] = useState<string>('');
  const [selectedOpeningIndex, setSelectedOpeningIndex] = useState<number>(0);
  const [customOpeningText, setCustomOpeningText] = useState<string>('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6');
  const [customFenText, setCustomFenText] = useState<string>(INITIAL_FEN);
  const [openingBehavior, setOpeningBehavior] = useState<OpeningBehavior>('force-book');

  const [persona, setPersona] = useState<PersonaStyle>('friendly');
  const [allowTakebacks, setAllowTakebacks] = useState<boolean>(true);
  const [showLiveEval, setShowLiveEval] = useState<boolean>(false);
  const [focusExpanded, setFocusExpanded] = useState<boolean>(false);
  const [blindfoldMode, setBlindfoldMode] = useState<boolean>(false);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);

  // Active match state
  const [rightTab, setRightTab] = useState<'moves' | 'setup' | 'chat'>('moves');
  const [playerColor, setPlayerColor] = useState<'w' | 'b'>('w');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [startFen, setStartFen] = useState<string>(INITIAL_FEN);
  const [currentFen, setCurrentFen] = useState<string>(INITIAL_FEN);
  const [moves, setMoves] = useState<PlayedMoveRecord[]>([]);
  const [previewMoveIdx, setPreviewMoveIdx] = useState<number | null>(null);
  const [forcedLineMovesUci, setForcedLineMovesUci] = useState<string[]>([]);
  const [forcedOpeningTitle, setForcedOpeningTitle] = useState<string>('Standard Starting Position');
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [lastMoveMeta, setLastMoveMeta] = useState<{ isCapture?: boolean; isPromotion?: boolean; isCastle?: boolean }>({});
  const [gameStatus, setGameStatus] = useState<'playing' | 'ended'>('playing');
  const [gameResult, setGameResult] = useState<'1-0' | '0-1' | '1/2-1/2' | '*'>('*');
  const [resultReason, setResultReason] = useState<string>('');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [drawStatusMsg, setDrawStatusMsg] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [confirmingResign, setConfirmingResign] = useState<boolean>(false);
  const [queuedPremove, setQueuedPremove] = useState<[string, string] | null>(null);
  const [premoveResetKey, setPremoveResetKey] = useState<number>(0);
  const [sessionScore, setSessionScore] = useState<{ wins: number; draws: number; losses: number }>({
    wins: 0,
    draws: 0,
    losses: 0,
  });

  // Clock state
  const [whiteClockMs, setWhiteClockMs] = useState<number | null>(5 * 60_000);
  const [blackClockMs, setBlackClockMs] = useState<number | null>(5 * 60_000);
  const [clockRunning, setClockRunning] = useState<boolean>(false);

  // Engine thinking & eval state
  const [engineThinking, setEngineThinking] = useState<boolean>(false);
  const [engineLines, setEngineLines] = useState<EngineLine[]>([]);
  const [hintMoveUci, setHintMoveUci] = useState<string | undefined>(undefined);
  const [hintLoading, setHintLoading] = useState<boolean>(false);
  const [evalCp, setEvalCp] = useState<number | null>(null);
  const [evalMate, setEvalMate] = useState<number | null>(null);

  // Talk to Stockfish state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'sf_welcome',
      role: 'model',
      text: 'Ready whenever you are! Configure my Elo, pick any time or material odds, force an opening line in Setup & Options, or ask me about any move right here.',
      timestamp: Date.now(),
    },
  ]);
  const [chatInput, setChatInput] = useState<string>('');
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Concurrency & timer guards
  const gameEpochRef = useRef<number>(1);
  const bookTimeoutRef = useRef<number | null>(null);
  const clockIntervalRef = useRef<number | null>(null);
  const resultRecordedRef = useRef<boolean>(false);

  const engineColor: 'w' | 'b' = playerColor === 'w' ? 'b' : 'w';
  const effectiveElo: number | 'max' = eloMode === 'max' ? 'max' : eloValue;

  const currentTurn = useMemo<'w' | 'b'>(() => {
    try {
      return new Chess(currentFen).turn();
    } catch {
      return 'w';
    }
  }, [currentFen]);

  const detectedOpening = useMemo(
    () => identifyOpeningByMoves(moves.map((m) => m.san)),
    [moves]
  );

  const filteredOpenings = useMemo(() => {
    const q = openingFilter.trim().toLowerCase();
    if (!q) return CURATED_OPENINGS;
    return CURATED_OPENINGS.filter(
      (op) =>
        op.name.toLowerCase().includes(q) ||
        op.eco.toLowerCase().includes(q) ||
        op.moves.join(' ').toLowerCase().includes(q)
    );
  }, [openingFilter]);

  const timeControlLabel = useMemo(() => {
    if (timeMode === 'unlimited') return 'Casual (No Clock)';
    if (timeMode === 'movetime') return `Fixed ${(moveTimeMs / 1000).toFixed(1)}s/move`;
    if (timeMode === 'depth') return `Fixed Depth ${depthCap || 10}`;
    return `${baseMinutes}+${incrementSec}`;
  }, [timeMode, moveTimeMs, depthCap, baseMinutes, incrementSec]);

  const clearTimersAndStopEngine = useCallback(() => {
    gameEpochRef.current += 1;
    if (bookTimeoutRef.current !== null) {
      window.clearTimeout(bookTimeoutRef.current);
      bookTimeoutRef.current = null;
    }
    setEngineThinking(false);
    playEngine.stop();
  }, []);

  useEffect(() => {
    return () => {
      clearTimersAndStopEngine();
      if (clockIntervalRef.current !== null) {
        window.clearInterval(clockIntervalRef.current);
      }
    };
  }, [clearTimersAndStopEngine]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatLoading]);

  useEffect(() => {
    if (!pendingFen) return;
    const leg = isLegalFen(pendingFen);
    if (leg.valid) {
      clearTimersAndStopEngine();
      const norm = new Chess(pendingFen).fen();
      const turn = new Chess(norm).turn();
      setOpeningSource('custom-fen');
      setCustomFenText(norm);
      setPlayerColor(turn);
      setOrientation(turn === 'w' ? 'white' : 'black');
      setStartFen(norm);
      setCurrentFen(norm);
      setMoves([]);
      setPreviewMoveIdx(null);
      setForcedLineMovesUci([]);
      setForcedOpeningTitle('Custom Analysis Position');
      setLastMove(null);
      setLastMoveMeta({});
      setGameStatus('playing');
      setGameResult('*');
      setResultReason('');
      resultRecordedRef.current = false;
      const pMs = timeMode === 'clock' ? Math.round(baseMinutes * 60_000) : null;
      const eMs = timeMode === 'clock' ? Math.round((useTimeOdds ? engineBaseMinutes : baseMinutes) * 60_000) : null;
      setWhiteClockMs(turn === 'w' ? pMs : eMs);
      setBlackClockMs(turn === 'b' ? pMs : eMs);
      setClockRunning(false);
    }
    onConsumePendingFen?.();
  }, [pendingFen, onConsumePendingFen, clearTimersAndStopEngine, timeMode, baseMinutes, useTimeOdds, engineBaseMinutes]);

  // Update session W/D/L whenever game transitions to ended
  useEffect(() => {
    if (gameStatus !== 'ended' || resultRecordedRef.current || gameResult === '*') return;
    resultRecordedRef.current = true;
    setSessionScore((prev) => {
      if (gameResult === '1/2-1/2') return { ...prev, draws: prev.draws + 1 };
      const playerWon = (gameResult === '1-0' && playerColor === 'w') || (gameResult === '0-1' && playerColor === 'b');
      return playerWon ? { ...prev, wins: prev.wins + 1 } : { ...prev, losses: prev.losses + 1 };
    });
  }, [gameStatus, gameResult, playerColor]);

  // Evaluate natural chess game-over conditions
  const checkAndHandleGameOver = useCallback(
    (chess: Chess): boolean => {
      if (!chess.isGameOver()) return false;
      setGameStatus('ended');
      setClockRunning(false);
      if (chess.isCheckmate()) {
        const res = chess.turn() === 'b' ? '1-0' : '0-1';
        setGameResult(res);
        setResultReason(
          chess.turn() === 'b' ? 'White wins by checkmate' : 'Black wins by checkmate'
        );
        playChessSound('success', settings.soundEnabled, settings.soundVolume);
      } else if (chess.isStalemate()) {
        setGameResult('1/2-1/2');
        setResultReason('Draw by stalemate');
      } else if (chess.isThreefoldRepetition()) {
        setGameResult('1/2-1/2');
        setResultReason('Draw by threefold repetition');
      } else if (chess.isInsufficientMaterial()) {
        setGameResult('1/2-1/2');
        setResultReason('Draw by insufficient material');
      } else {
        setGameResult('1/2-1/2');
        setResultReason('Draw by 50-move rule');
      }
      return true;
    },
    [settings.soundEnabled, settings.soundVolume]
  );

  useEffect(() => {
    if (!confirmingResign) return;
    const t = window.setTimeout(() => setConfirmingResign(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmingResign]);

  // Real ticking clock while game is active & clockRunning is true
  useEffect(() => {
    if (clockIntervalRef.current !== null) {
      window.clearInterval(clockIntervalRef.current);
      clockIntervalRef.current = null;
    }
    if (gameStatus !== 'playing' || timeMode !== 'clock' || !clockRunning) return;

    let lastTick = performance.now();
    clockIntervalRef.current = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - lastTick;
      lastTick = now;

      if (currentTurn === 'w') {
        setWhiteClockMs((prev) => {
          if (prev === null) return prev;
          const next = prev - elapsed;
          if (next <= 0) {
            setGameStatus('ended');
            setGameResult('0-1');
            setResultReason('Black wins on time');
            setClockRunning(false);
            clearTimersAndStopEngine();
            return 0;
          }
          return next;
        });
      } else {
        setBlackClockMs((prev) => {
          if (prev === null) return prev;
          const next = prev - elapsed;
          if (next <= 0) {
            setGameStatus('ended');
            setGameResult('1-0');
            setResultReason('White wins on time');
            setClockRunning(false);
            clearTimersAndStopEngine();
            return 0;
          }
          return next;
        });
      }
    }, 100);

    return () => {
      if (clockIntervalRef.current !== null) {
        window.clearInterval(clockIntervalRef.current);
        clockIntervalRef.current = null;
      }
    };
  }, [gameStatus, timeMode, clockRunning, currentTurn, clearTimersAndStopEngine]);

  // Trigger Stockfish move whenever it becomes Stockfish's turn
  useEffect(() => {
    if (gameStatus !== 'playing') return;
    if (currentTurn !== engineColor) return;

    const myEpoch = gameEpochRef.current;
    setEngineThinking(true);
    setHintMoveUci(undefined);

    // Check if Stockfish is forced to play a book move at this exact prefix
    let forcedNextUci: string | null = null;
    if (
      startFen === INITIAL_FEN &&
      forcedLineMovesUci.length > moves.length
    ) {
      const matchesPrefix = moves.every((m, idx) => m.uci === forcedLineMovesUci[idx]);
      if (matchesPrefix) {
        forcedNextUci = forcedLineMovesUci[moves.length];
      }
    }

    const commitEngineMove = (
      moveUci: string,
      opts?: { isBook?: boolean; lines?: EngineLine[]; scoreCp?: number | null; scoreMate?: number | null }
    ) => {
      if (myEpoch !== gameEpochRef.current) return;
      const c = new Chess(currentFen);
      let played;
      try {
        played = c.move({
          from: moveUci.slice(0, 2),
          to: moveUci.slice(2, 4),
          promotion: moveUci[4],
        });
      } catch {
        played = null;
      }

      if (!played) {
        const fallback = c.moves({ verbose: true })[0];
        if (!fallback) {
          setEngineThinking(false);
          checkAndHandleGameOver(c);
          return;
        }
        played = c.move(fallback);
      }

      const nextRecord: PlayedMoveRecord = {
        san: played.san,
        uci: `${played.from}${played.to}${played.promotion ?? ''}`,
        from: played.from,
        to: played.to,
        promotion: played.promotion,
        captured: played.captured,
        flags: played.flags,
        fen: c.fen(),
        isBook: opts?.isBook,
      };

      const isCastle = Boolean(played.flags?.includes('k') || played.flags?.includes('q'));
      playChessSound(
        c.inCheck()
          ? 'check'
          : isCastle
            ? 'castle'
            : played.promotion
              ? 'promote'
              : played.captured
                ? 'capture'
                : 'move',
        settings.soundEnabled,
        settings.soundVolume
      );

      setMoves((prev) => [...prev, nextRecord]);
      setCurrentFen(c.fen());
      setLastMove([played.from, played.to]);
      setLastMoveMeta({
        isCapture: Boolean(played.captured),
        isPromotion: Boolean(played.promotion),
        isCastle,
      });
      setEngineThinking(false);
      setClockRunning(true);

      if (opts?.lines) setEngineLines(opts.lines);
      if (opts?.scoreCp !== undefined) setEvalCp(opts.scoreCp);
      if (opts?.scoreMate !== undefined) setEvalMate(opts.scoreMate);

      // Apply clock increment after engine's move
      if (timeMode === 'clock' && incrementSec > 0) {
        if (engineColor === 'w') {
          setWhiteClockMs((prev) => (prev !== null ? prev + incrementSec * 1000 : prev));
        } else {
          setBlackClockMs((prev) => (prev !== null ? prev + incrementSec * 1000 : prev));
        }
      }

      checkAndHandleGameOver(c);
    };

    if (forcedNextUci) {
      bookTimeoutRef.current = window.setTimeout(() => {
        bookTimeoutRef.current = null;
        commitEngineMove(forcedNextUci!, { isBook: true });
      }, 340);
      return;
    }

    (async () => {
      const result = await playEngine.getBestMoveForPlay(currentFen, {
        elo: effectiveElo,
        timeMode,
        wtimeMs: whiteClockMs ?? 60_000,
        btimeMs: blackClockMs ?? 60_000,
        wincMs: incrementSec * 1000,
        bincMs: incrementSec * 1000,
        moveTimeMs,
        depth: depthCap > 0 ? depthCap : timeMode === 'depth' ? 10 : undefined,
        moveOverheadMs,
        hashMb,
      });

      if (myEpoch !== gameEpochRef.current) return;
      if (!result || !result.bestMoveUci) {
        setEngineThinking(false);
        return;
      }

      commitEngineMove(result.bestMoveUci, {
        isBook: false,
        lines: result.lines,
        scoreCp: result.scoreCp,
        scoreMate: result.scoreMate,
      });
    })();
    // Intentionally trigger when turn/fen/gameStatus changes cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFen, currentTurn, engineColor, gameStatus]);

  const handleApplyPreset = (preset: TimePreset) => {
    setTimePresetId(preset.id);
    setTimeMode(preset.mode);
    setBaseMinutes(preset.baseMin);
    setIncrementSec(preset.incSec);
    setMoveTimeMs(preset.moveTimeMs);
    if (preset.mode === 'depth') {
      setDepthCap(preset.depth);
    } else if (depthCap > 0 && timeMode === 'depth') {
      setDepthCap(0);
    }
  };

  const handleStartNewGame = (
    switchToMovesTab = true,
    overrides?: {
      sideChoice?: 'white' | 'black' | 'random';
      eloDelta?: number;
      customFen?: string;
    }
  ) => {
    setSetupError(null);
    setDrawStatusMsg(null);
    setSaveNotice(null);
    setConfirmingResign(false);
    setPremoveResetKey((k) => k + 1);
    setQueuedPremove(null);
    setPreviewMoveIdx(null);
    resultRecordedRef.current = false;

    if (overrides?.eloDelta) {
      setEloMode('numeric');
      setEloValue((v) => Math.max(400, Math.min(3190, v + overrides.eloDelta!)));
    }
    if (overrides?.sideChoice) {
      setSideChoice(overrides.sideChoice);
    }

    const activeSideChoice = overrides?.sideChoice ?? sideChoice;
    const chosenPlayerColor: 'w' | 'b' =
      activeSideChoice === 'random'
        ? Math.random() < 0.5
          ? 'w'
          : 'b'
        : activeSideChoice === 'white'
          ? 'w'
          : 'b';

    let initialStartFen = INITIAL_FEN;
    let initialMoves: PlayedMoveRecord[] = [];
    let forcedUci: string[] = [];
    let opLabel = 'Standard Starting Position';

    if (overrides?.customFen) {
      initialStartFen = new Chess(overrides.customFen).fen();
      opLabel = 'Custom Board Position';
      setOpeningSource('custom-fen');
      setCustomFenText(initialStartFen);
    } else if (openingSource === 'standard') {
      if (materialOdds !== 'none') {
        initialStartFen = buildOddsFen(materialOdds, chosenPlayerColor);
        opLabel = MATERIAL_ODDS_OPTIONS.find((o) => o.id === materialOdds)?.label || 'Material Odds';
      }
    } else if (openingSource === 'curated') {
      const entry = CURATED_OPENINGS[selectedOpeningIndex] || CURATED_OPENINGS[0];
      opLabel = `${entry.eco} · ${entry.name}`;
      const c = new Chess();
      const built: PlayedMoveRecord[] = [];
      const ucilist: string[] = [];
      for (const san of entry.moves) {
        const res = c.move(san);
        if (res) {
          const uci = `${res.from}${res.to}${res.promotion ?? ''}`;
          ucilist.push(uci);
          built.push({
            san: res.san,
            uci,
            from: res.from,
            to: res.to,
            promotion: res.promotion,
            captured: res.captured,
            flags: res.flags,
            fen: c.fen(),
            isBook: true,
          });
        }
      }
      if (openingBehavior === 'jump-to-end') {
        initialMoves = built;
        initialStartFen = INITIAL_FEN;
      } else {
        forcedUci = ucilist;
      }
    } else if (openingSource === 'custom-moves') {
      const parsed = parseSanLineToMoves(customOpeningText);
      if (!parsed.valid) {
        setSetupError(parsed.error || 'Invalid opening move sequence.');
        setRightTab('setup');
        return;
      }
      opLabel = identifyOpeningByMoves(parsed.movesSan).name;
      if (openingBehavior === 'jump-to-end') {
        const c = new Chess();
        initialMoves = parsed.movesSan.map((san) => {
          const res = c.move(san)!;
          return {
            san: res.san,
            uci: `${res.from}${res.to}${res.promotion ?? ''}`,
            from: res.from,
            to: res.to,
            promotion: res.promotion,
            captured: res.captured,
            flags: res.flags,
            fen: c.fen(),
            isBook: true,
          };
        });
      } else {
        forcedUci = parsed.movesUci;
      }
    } else if (openingSource === 'custom-fen') {
      const leg = isLegalFen(customFenText.trim());
      if (!leg.valid) {
        setSetupError(leg.reason || 'Invalid or illegal starting FEN.');
        setRightTab('setup');
        return;
      }
      initialStartFen = new Chess(customFenText.trim()).fen();
      opLabel = 'Custom FEN Position';
    }

    clearTimersAndStopEngine();

    const lastPlayed = initialMoves[initialMoves.length - 1];
    const nextFen = lastPlayed ? lastPlayed.fen : initialStartFen;

    setPlayerColor(chosenPlayerColor);
    setOrientation(chosenPlayerColor === 'w' ? 'white' : 'black');
    setStartFen(initialStartFen);
    setMoves(initialMoves);
    setCurrentFen(nextFen);
    setForcedLineMovesUci(forcedUci);
    setForcedOpeningTitle(opLabel);
    setLastMove(lastPlayed ? [lastPlayed.from, lastPlayed.to] : null);
    setLastMoveMeta(
      lastPlayed
        ? {
            isCapture: Boolean(lastPlayed.captured),
            isPromotion: Boolean(lastPlayed.promotion),
            isCastle: Boolean(lastPlayed.flags?.includes('k') || lastPlayed.flags?.includes('q')),
          }
        : {}
    );

    const playerClockMs = timeMode === 'clock' ? Math.round(baseMinutes * 60_000) : null;
    const engClockMs =
      timeMode === 'clock' ? Math.round((useTimeOdds ? engineBaseMinutes : baseMinutes) * 60_000) : null;
    setWhiteClockMs(chosenPlayerColor === 'w' ? playerClockMs : engClockMs);
    setBlackClockMs(chosenPlayerColor === 'b' ? playerClockMs : engClockMs);
    setClockRunning(initialMoves.length > 0 || chosenPlayerColor === 'b');
    setGameStatus('playing');
    setGameResult('*');
    setResultReason('');
    setHintMoveUci(undefined);
    setEngineLines([]);
    setEvalCp(null);
    setEvalMate(null);

    if (switchToMovesTab) {
      setRightTab('moves');
    }
  };

  const handlePlayerMove = (move: { from: string; to: string; promotion?: string }) => {
    if (gameStatus !== 'playing' || engineThinking || currentTurn !== playerColor) return;

    let c: Chess;
    try {
      c = new Chess(currentFen);
    } catch {
      return;
    }

    let played;
    try {
      played = c.move(move);
    } catch {
      return;
    }
    if (!played) return;

    const rec: PlayedMoveRecord = {
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion ?? ''}`,
      from: played.from,
      to: played.to,
      promotion: played.promotion,
      captured: played.captured,
      flags: played.flags,
      fen: c.fen(),
    };

    const isCastle = Boolean(played.flags?.includes('k') || played.flags?.includes('q'));
    playChessSound(
      c.inCheck()
        ? 'check'
        : isCastle
          ? 'castle'
          : played.promotion
            ? 'promote'
            : played.captured
              ? 'capture'
              : 'move',
      settings.soundEnabled,
      settings.soundVolume
    );

    setMoves((prev) => [...prev, rec]);
    setCurrentFen(c.fen());
    setLastMove([played.from, played.to]);
    setLastMoveMeta({
      isCapture: Boolean(played.captured),
      isPromotion: Boolean(played.promotion),
      isCastle,
    });
    setHintMoveUci(undefined);
    setDrawStatusMsg(null);
    setClockRunning(true);

    if (timeMode === 'clock' && incrementSec > 0) {
      if (playerColor === 'w') {
        setWhiteClockMs((prev) => (prev !== null ? prev + incrementSec * 1000 : prev));
      } else {
        setBlackClockMs((prev) => (prev !== null ? prev + incrementSec * 1000 : prev));
      }
    }

    checkAndHandleGameOver(c);
  };

  const handleTakeback = () => {
    if (!allowTakebacks || moves.length === 0) return;
    clearTimersAndStopEngine();
    setPremoveResetKey((k) => k + 1);
    setQueuedPremove(null);
    setConfirmingResign(false);
    setGameStatus('playing');
    setGameResult('*');
    setResultReason('');
    setHintMoveUci(undefined);
    setDrawStatusMsg(null);

    // Undo back until it's the player's turn again (or root if player started)
    let targetIdx = moves.length - 1;
    while (targetIdx > 0) {
      const fenAtTarget = moves[targetIdx - 1]?.fen || startFen;
      if (new Chess(fenAtTarget).turn() === playerColor) break;
      targetIdx -= 1;
    }
    const checkFen = targetIdx > 0 ? moves[targetIdx - 1].fen : startFen;
    if (new Chess(checkFen).turn() !== playerColor) return;
    const nextMoves = moves.slice(0, targetIdx);
    const nextLast = nextMoves[nextMoves.length - 1];
    setMoves(nextMoves);
    setCurrentFen(nextLast ? nextLast.fen : startFen);
    setLastMove(nextLast ? [nextLast.from, nextLast.to] : null);
    setLastMoveMeta({});
  };

  const handleRequestHint = async () => {
    if (gameStatus !== 'playing' || engineThinking || hintLoading) return;
    setHintLoading(true);
    try {
      const lines = await playEngine.evaluateOnce(currentFen, 12, 2);
      const top = lines[0];
      if (top?.pvUci[0]) {
        setHintMoveUci(top.pvUci[0]);
        setEngineLines(lines);
        setEvalCp(top.scoreCp);
        setEvalMate(top.scoreMate);
      }
    } finally {
      setHintLoading(false);
    }
  };

  const handleOfferDraw = async () => {
    if (gameStatus !== 'playing') return;
    if (moves.length < 16) {
      setDrawStatusMsg('Stockfish declined: play at least 8 full moves first.');
      return;
    }
    const lines = await playEngine.evaluateOnce(currentFen, 10, 1);
    const top = lines[0];
    if (!top) return;
    // Perspective of engine: > 0 means engine is better
    const engineSign = engineColor === 'w' ? 1 : -1;
    const engineScore =
      top.scoreMate !== null
        ? top.scoreMate * engineSign * 10000
        : (top.scoreCp ?? 0) * engineSign;

    if (engineScore <= 25) {
      clearTimersAndStopEngine();
      setGameStatus('ended');
      setGameResult('1/2-1/2');
      setResultReason('Draw agreed with Stockfish');
      setClockRunning(false);
    } else {
      setDrawStatusMsg('Stockfish declined the draw offer and wants to play on.');
    }
  };

  const handleResign = () => {
    if (gameStatus !== 'playing') return;
    if (settings.confirmResign && !confirmingResign) {
      setConfirmingResign(true);
      return;
    }
    setConfirmingResign(false);
    setPremoveResetKey((k) => k + 1);
    setQueuedPremove(null);
    clearTimersAndStopEngine();
    setGameStatus('ended');
    const winner = playerColor === 'w' ? '0-1' : '1-0';
    setGameResult(winner);
    setResultReason(playerColor === 'w' ? 'White resigned' : 'Black resigned');
    setClockRunning(false);
  };

  const buildCurrentTree = useCallback((): MoveTree => {
    const eloLabel = effectiveElo === 'max' ? 'Max' : String(effectiveElo);
    let tree = createTreeFromFen(startFen, {
      Event: `Play vs Stockfish (${eloLabel})`,
      Site: 'Chess Studio',
      White: playerColor === 'w' ? 'Player' : `Stockfish 19 (${eloLabel})`,
      Black: playerColor === 'b' ? 'Player' : `Stockfish 19 (${eloLabel})`,
      Result: gameResult,
      ECO: detectedOpening.eco,
      Opening: forcedOpeningTitle !== 'Standard Starting Position' ? forcedOpeningTitle : detectedOpening.name,
      TimeControl: timeControlLabel,
    });
    let cursorId = tree.rootId;
    for (const m of moves) {
      const added = addMoveToTree(tree, cursorId, m.san);
      if (!added) break;
      tree = added.tree;
      cursorId = added.node.id;
    }
    return tree;
  }, [startFen, effectiveElo, playerColor, gameResult, detectedOpening, forcedOpeningTitle, timeControlLabel, moves]);

  const currentPgn = useMemo(() => exportTreeToPgn(buildCurrentTree()), [buildCurrentTree]);

  const handleSaveMatch = async () => {
    await onSaveToLibrary(buildCurrentTree());
    setSaveNotice('Saved to Game Library');
    window.setTimeout(() => setSaveNotice(null), 2000);
  };

  const handleDownloadPgn = () => {
    const blob = new Blob([currentPgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockfish-${effectiveElo}-${Date.now()}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSendChat = async (textToSend?: string) => {
    const prompt = (textToSend ?? chatInput).trim();
    if (!prompt || chatLoading) return;

    if (!textToSend) setChatInput('');
    setChatError(null);

    const userMsg: ChatMessage = {
      id: `sf_u_${Date.now().toString(36)}`,
      role: 'user',
      text: prompt,
      timestamp: Date.now(),
      fenContext: currentFen,
    };

    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatLoading(true);

    try {
      const lastPlayed = moves[moves.length - 1];
      const topLine = engineLines[0];
      const res = await fetch('/api/chess-helper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: prompt,
          fen: currentFen,
          pgn: currentPgn,
          lastMoveSan: lastPlayed?.san,
          mode: 'play-stockfish',
          skillLevel: settings.aiSkillLevel,
          engineEval: topLine?.scoreText,
          engineDepth: topLine?.depth,
          engineLines: engineLines.slice(0, 3).map((l) => ({
            multipv: l.multipv,
            scoreText: l.scoreText,
            pvSan: l.pvSan,
          })),
          playContext: {
            stockfishElo: effectiveElo,
            engineColor,
            openingName:
              forcedOpeningTitle !== 'Standard Starting Position'
                ? forcedOpeningTitle
                : detectedOpening.name,
            openingEco: detectedOpening.eco,
            timeControlLabel,
            userClockMs: playerColor === 'w' ? whiteClockMs ?? undefined : blackClockMs ?? undefined,
            engineClockMs: engineColor === 'w' ? whiteClockMs ?? undefined : blackClockMs ?? undefined,
            personaStyle: persona,
            gameStatus: gameStatus === 'ended' ? `${gameResult} (${resultReason})` : 'In progress',
            movesCount: moves.length,
          },
          history: chatMessages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      setChatMessages((prev) => [
        ...prev,
        {
          id: `sf_a_${Date.now().toString(36)}`,
          role: 'model',
          text: data.reply!,
          timestamp: Date.now(),
          fenContext: currentFen,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach Stockfish AI chat.');
    } finally {
      setChatLoading(false);
    }
  };

  // Format move pairs for compact 2-column list
  const moveRows = useMemo(() => {
    const startTurnW = new Chess(startFen).turn() === 'w';
    const startNum = Number(startFen.split(' ')[5]) || 1;
    const rows: Array<{ moveNumber: number; white?: string; black?: string; whiteIdx?: number; blackIdx?: number }> = [];

    let idx = 0;
    let moveNum = startNum;
    if (!startTurnW && moves.length > 0) {
      rows.push({ moveNumber: moveNum, black: moves[0].san, blackIdx: 0 });
      idx = 1;
      moveNum += 1;
    }

    while (idx < moves.length) {
      const w = moves[idx];
      const b = moves[idx + 1];
      rows.push({
        moveNumber: moveNum,
        white: w?.san,
        whiteIdx: w ? idx : undefined,
        black: b?.san,
        blackIdx: b ? idx + 1 : undefined,
      });
      idx += 2;
      moveNum += 1;
    }
    return rows;
  }, [moves, startFen]);

  const displayMoveRecord =
    previewMoveIdx !== null && previewMoveIdx >= 0 && previewMoveIdx < moves.length
      ? moves[previewMoveIdx]
      : null;
  const displayedFen =
    previewMoveIdx === -1
      ? startFen
      : displayMoveRecord
        ? displayMoveRecord.fen
        : currentFen;
  const displayedLastMove: [string, string] | null =
    previewMoveIdx === -1
      ? null
      : displayMoveRecord
        ? [displayMoveRecord.from, displayMoveRecord.to]
        : lastMove;
  const isPreviewingHistory = previewMoveIdx !== null;

  const material = useMemo(() => getMaterialSummary(displayedFen), [displayedFen]);

  const topIsEngine =
    (orientation === 'white' && engineColor === 'b') ||
    (orientation === 'black' && engineColor === 'w');

  const topColor: 'w' | 'b' = orientation === 'white' ? 'b' : 'w';
  const bottomColor: 'w' | 'b' = orientation === 'white' ? 'w' : 'b';
  const topClock = topColor === 'w' ? whiteClockMs : blackClockMs;
  const bottomClock = bottomColor === 'w' ? whiteClockMs : blackClockMs;
  const eloLabel = effectiveElo === 'max' ? 'Max (~3500)' : `${effectiveElo} Elo`;

  const renderPlayerBar = (isEngineSeat: boolean, seatColor: 'w' | 'b', clockMs: number | null, showOpeningChip?: boolean) => {
    const isActiveTurn = gameStatus === 'playing' && currentTurn === seatColor && !isPreviewingHistory;
    const isLowTime = clockMs !== null && clockMs < 20_000;
    const capturedList = seatColor === 'w' ? material.capturedByWhite : material.capturedByBlack;
    const advantage =
      seatColor === 'w'
        ? material.whiteAdvantage > 0
          ? material.whiteAdvantage
          : 0
        : material.whiteAdvantage < 0
          ? Math.abs(material.whiteAdvantage)
          : 0;

    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-2.5 py-1">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className={`h-2.5 w-2.5 shrink-0 rounded-sm border ${
              seatColor === 'w' ? 'border-white/30 bg-zinc-100' : 'border-white/20 bg-zinc-800'
            }`}
          />
          {isEngineSeat ? <Bot className="h-3.5 w-3.5 shrink-0 text-teal-400" /> : null}
          <span className="truncate font-display text-xs font-semibold text-zinc-100">
            {isEngineSeat ? `Stockfish 19 · ${eloLabel}` : 'You'}
          </span>
          {capturedList.length > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              <span className="inline-flex items-center -space-x-1">
                {capturedList.map((p, i) => (
                  <ChessPieceSvg
                    key={`${p.type}_${i}`}
                    color={seatColor === 'w' ? 'b' : 'w'}
                    type={p.type}
                    className="h-3.5 w-3.5"
                  />
                ))}
              </span>
              {advantage > 0 && <span className="text-teal-300 font-semibold">+{advantage}</span>}
            </span>
          )}
          {isEngineSeat && engineThinking && (
            <span className="shrink-0 font-mono text-[11px] text-teal-300 animate-pulse">
              thinking...
            </span>
          )}
          {showOpeningChip && (
            <span className="hidden md:inline truncate text-[11px] text-zinc-500">
              · {forcedOpeningTitle !== 'Standard Starting Position' ? forcedOpeningTitle : `${detectedOpening.eco} ${detectedOpening.name}`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {showOpeningChip && (
            <span className="hidden sm:inline font-mono text-[10px] text-zinc-500">
              {timeControlLabel}
            </span>
          )}
          <div
            className={`rounded px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
              isActiveTurn
                ? isLowTime
                  ? 'bg-red-500/20 text-red-300 ring-1 ring-red-400/40'
                  : 'bg-teal-500/15 text-teal-200 ring-1 ring-teal-400/35'
                : 'bg-[#0B0D11] text-zinc-400'
            }`}
          >
            {formatClockDisplay(clockMs)}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Left Board Arena */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        <FittedBoardFrame
          showEvalBar={showLiveEval}
          maxSizePx={960}
          expanded={focusExpanded}
          evalBarSlot={
            showLiveEval ? (
              <EvalBar
                scoreCp={evalCp}
                scoreMate={evalMate}
                orientation={orientation}
                hasEvaluation={engineLines.length > 0 || evalCp !== null || evalMate !== null}
              />
            ) : undefined
          }
          topSlot={renderPlayerBar(topIsEngine, topColor, topClock, true)}
          boardSlot={
            <ChessBoardStage
              fen={displayedFen}
              orientation={orientation}
              lastMove={displayedLastMove}
              lastMoveMeta={isPreviewingHistory ? {} : lastMoveMeta}
              bestMoveUci={!isPreviewingHistory ? hintMoveUci : undefined}
              showBestMoveArrow={!isPreviewingHistory && Boolean(hintMoveUci)}
              boardTheme={settings.boardTheme}
              pieceTheme={settings.pieceTheme}
              waterRippleEnabled={settings.waterRippleEnabled}
              rippleAccent={settings.rippleAccent}
              showCoordinates={settings.showCoordinates}
              premovesEnabled={settings.premovesEnabled}
              allowPremove={
                !isPreviewingHistory &&
                gameStatus === 'playing' &&
                (currentTurn !== playerColor || engineThinking)
              }
              autoQueen={settings.autoQueen}
              animationSpeed={settings.animationSpeed}
              moveInputMode={settings.moveInputMode}
              showLegalMoves={settings.showLegalMoves}
              highlightLastMove={settings.highlightLastMove}
              premoveResetKey={premoveResetKey}
              onPremoveChange={setQueuedPremove}
              blindfoldMode={blindfoldMode}
              interactive={!isPreviewingHistory && gameStatus === 'playing' && currentTurn === playerColor && !engineThinking}
              allowedTurnColor={playerColor === 'w' ? 'white' : 'black'}
              onMove={(move) => {
                setPreviewMoveIdx(null);
                handlePlayerMove(move);
              }}
              rippleTriggerKey={`play_${moves.length}_${displayedFen}`}
            />
          }
          bottomSlot={
            <div className="space-y-1">
              {renderPlayerBar(!topIsEngine, bottomColor, bottomClock)}
              <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-white/[0.08] bg-[#111319] px-2 py-1">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStartNewGame(false)}
                    className="flex h-7 items-center gap-1 rounded bg-teal-500 px-2.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>New</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusExpanded(false);
                      setRightTab('setup');
                    }}
                    className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-teal-400" />
                    <span>Options</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleTakeback}
                    disabled={!allowTakebacks || moves.length === 0 || engineThinking}
                    title="Takeback to your previous turn"
                    className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Undo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRequestHint()}
                    disabled={gameStatus !== 'playing' || engineThinking || hintLoading || currentTurn !== playerColor}
                    className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-amber-300 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    <span>{hintLoading ? '...' : 'Hint'}</span>
                  </button>
                  {isPreviewingHistory && (
                    <button
                      type="button"
                      onClick={() => setPreviewMoveIdx(null)}
                      className="flex h-7 items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 text-xs font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap"
                    >
                      Live Board
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <BoardThemeQuickButton
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    compact
                  />
                  <button
                    type="button"
                    onClick={() => void handleOfferDraw()}
                    disabled={gameStatus !== 'playing'}
                    title="Offer draw to Stockfish"
                    className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-300 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                  >
                    <Handshake className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Draw</span>
                  </button>
                  {queuedPremove && (
                    <button
                      type="button"
                      onClick={() => setPremoveResetKey((k) => k + 1)}
                      title="Cancel queued premove (Esc)"
                      className="flex h-7 items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 text-xs text-amber-200 hover:bg-amber-500/25 whitespace-nowrap"
                    >
                      <X className="h-3 w-3" />
                      <span>Premove {queuedPremove[0]}-{queuedPremove[1]}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResign}
                    disabled={gameStatus !== 'playing'}
                    title="Resign match"
                    className={`flex h-7 items-center gap-1 rounded border px-2 text-xs disabled:opacity-40 whitespace-nowrap transition-colors ${
                      confirmingResign
                        ? 'border-red-400 bg-red-500/30 font-semibold text-red-100'
                        : 'border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{confirmingResign ? 'Confirm?' : 'Resign'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlindfoldMode((b) => !b)}
                    title="Toggle blindfold mode"
                    className={`flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                      blindfoldMode
                        ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                        : 'border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
                    }`}
                  >
                    {blindfoldMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                    title="Flip board"
                    className="flex h-7 w-7 items-center justify-center rounded border border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]"
                  >
                    <FlipVertical2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusExpanded(false);
                      setRightTab('chat');
                    }}
                    className="flex h-7 items-center gap-1 rounded border border-teal-400/30 bg-teal-500/10 px-2 text-xs text-teal-200 hover:bg-teal-500/20 whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Talk</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusExpanded((f) => !f)}
                    title={focusExpanded ? 'Show side panel' : 'Expand board (Focus mode)'}
                    className={`hidden lg:flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                      focusExpanded
                        ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                        : 'border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
                    }`}
                  >
                    {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          }
          footerSlot={
            gameStatus === 'ended' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-medium text-teal-100">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-300" />
                  <span>
                    {gameResult} · {resultReason}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStartNewGame(true)}
                    className="rounded bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
                  >
                    Rematch
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStartNewGame(true, {
                        sideChoice: playerColor === 'w' ? 'black' : 'white',
                      })
                    }
                    className="rounded border border-white/15 bg-[#141720] px-2 py-1 text-[11px] text-zinc-100 hover:bg-[#1D212D] whitespace-nowrap"
                  >
                    Swap Sides
                  </button>
                  {eloMode === 'numeric' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartNewGame(true, { eloDelta: 50 })}
                        className="rounded border border-white/15 bg-[#141720] px-2 py-1 font-mono text-[11px] text-teal-300 hover:bg-[#1D212D] whitespace-nowrap"
                      >
                        +50 Elo
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartNewGame(true, { eloDelta: -50 })}
                        className="rounded border border-white/15 bg-[#141720] px-2 py-1 font-mono text-[11px] text-amber-300 hover:bg-[#1D212D] whitespace-nowrap"
                      >
                        -50 Elo
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenInReview(currentPgn)}
                    className="rounded border border-white/15 bg-[#141720] px-2 py-1 text-[11px] text-zinc-100 hover:bg-[#1D212D] whitespace-nowrap"
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenInAnalysis(currentPgn, `vs Stockfish ${eloLabel}`)}
                    className="rounded border border-white/15 bg-[#141720] px-2 py-1 text-[11px] text-zinc-100 hover:bg-[#1D212D] whitespace-nowrap"
                  >
                    Analyze
                  </button>
                </div>
              </div>
            ) : drawStatusMsg ? (
              <div className="rounded-md border border-amber-400/25 bg-amber-500/10 px-3 py-1 text-xs text-amber-200">
                {drawStatusMsg}
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Right Control, Setup, Moves & Talk-to-Stockfish Panel */}
      {!focusExpanded && (
      <aside className="flex w-full lg:w-[320px] xl:w-[365px] 2xl:w-[410px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
        {/* Right Panel Tabs */}
        <div className="flex shrink-0 border-b border-white/[0.08] bg-[#0D0F14] p-1.5 gap-1">
          {(
            [
              { id: 'moves', label: 'Moves', icon: Swords },
              { id: 'setup', label: 'Setup & Options', icon: Settings2 },
              { id: 'chat', label: 'Talk', icon: MessageSquare },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = rightTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRightTab(tab.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded py-1.5 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1B1F2A] text-teal-300 ring-1 ring-inset ring-teal-400/25'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Moves & Match */}
        {rightTab === 'moves' && (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Compact Match Summary + Session W/D/L Scoreboard */}
            <div className="border-b border-white/[0.08] bg-[#0F1117] px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-200 truncate">{engineName}</span>
                <span className="font-mono text-teal-300 shrink-0">{eloLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span className="truncate">
                  {detectedOpening.eco} · {detectedOpening.name}
                </span>
                {forcedLineMovesUci.length > 0 && moves.length < forcedLineMovesUci.length && (
                  <span className="shrink-0 font-mono text-amber-300">
                    Book {moves.length}/{forcedLineMovesUci.length}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between pt-1 text-[11px]">
                <label className="flex cursor-pointer items-center gap-2 text-zinc-400">
                  <input
                    type="checkbox"
                    checked={showLiveEval}
                    onChange={(e) => setShowLiveEval(e.target.checked)}
                    className="rounded border-white/20 bg-[#0A0B0E] accent-teal-400"
                  />
                  <span>Live eval bar</span>
                </label>
                <span className="flex items-center gap-1 font-mono text-zinc-400 tabular-nums">
                  <Trophy className="h-3 w-3 text-teal-400" />
                  <span>
                    {sessionScore.wins}W-{sessionScore.draws}D-{sessionScore.losses}L
                  </span>
                </span>
              </div>
              {saveNotice && (
                <div className="text-[11px] text-emerald-400">{saveNotice}</div>
              )}
            </div>

            {/* Interactive Move Table (Click any move to inspect board history) */}
            <div className="flex-1 overflow-y-auto p-3">
              {moveRows.length === 0 ? (
                <div className="rounded-md border border-white/[0.06] bg-[#0D0F14] p-4 text-center text-xs text-zinc-500">
                  {currentTurn === playerColor
                    ? 'Make your move on the board, or open Setup & Options to pick Elo, time/material odds, or force an opening.'
                    : 'Stockfish is calculating its opening move...'}
                </div>
              ) : (
                <div className="space-y-0.5 font-mono text-xs">
                  {moveRows.map((row) => (
                    <div
                      key={row.moveNumber}
                      className="grid grid-cols-[34px_1fr_1fr] items-center rounded px-1 py-0.5 hover:bg-white/[0.02]"
                    >
                      <span className="text-zinc-500 tabular-nums">{row.moveNumber}.</span>
                      {row.white ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewMoveIdx(
                              row.whiteIdx === moves.length - 1 ? null : (row.whiteIdx ?? null)
                            )
                          }
                          className={`rounded px-1.5 py-0.5 text-left transition-colors ${
                            previewMoveIdx === row.whiteIdx
                              ? 'bg-teal-500/20 text-teal-200'
                              : 'text-zinc-100 hover:bg-white/[0.06]'
                          }`}
                        >
                          {row.white}
                        </button>
                      ) : (
                        <span />
                      )}
                      {row.black ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewMoveIdx(
                              row.blackIdx === moves.length - 1 ? null : (row.blackIdx ?? null)
                            )
                          }
                          className={`rounded px-1.5 py-0.5 text-left transition-colors ${
                            previewMoveIdx === row.blackIdx
                              ? 'bg-teal-500/20 text-teal-200'
                              : 'text-zinc-300 hover:bg-white/[0.06]'
                          }`}
                        >
                          {row.black}
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer Export Actions */}
            <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] bg-[#0D0F14] p-3">
              <button
                type="button"
                onClick={() => void handleSaveMatch()}
                className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5 text-teal-400" />
                <span>Save Game</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPgn}
                className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-zinc-400" />
                <span>Export PGN</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenInAnalysis(currentPgn, `vs Stockfish ${eloLabel}`)}
                className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <Microscope className="h-3.5 w-3.5 text-teal-400" />
                <span>Analyze Tab</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenInReview(currentPgn)}
                className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-amber-300" />
                <span>Game Review</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: Setup & Advanced Options */}
        {rightTab === 'setup' && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
              {/* 0. Quick Bot Profiles */}
              <section className="space-y-2">
                <div className="font-display text-xs font-semibold text-zinc-100">
                  Sparring Profiles
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {BOT_PROFILES.map((bot) => {
                    const selected =
                      (bot.elo === 'max' && eloMode === 'max') ||
                      (typeof bot.elo === 'number' && eloMode === 'numeric' && eloValue === bot.elo);
                    return (
                      <button
                        key={bot.id}
                        type="button"
                        onClick={() => {
                          if (bot.elo === 'max') setEloMode('max');
                          else {
                            setEloMode('numeric');
                            setEloValue(bot.elo);
                          }
                          setPersona(bot.persona);
                        }}
                        className={`rounded border p-2 text-left transition-colors ${
                          selected
                            ? 'border-teal-400/50 bg-teal-500/15'
                            : 'border-white/10 bg-[#0D0F14] hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-zinc-100">
                          <span className="truncate">{bot.name}</span>
                          <span className="font-mono text-teal-300 shrink-0">
                            {bot.elo === 'max' ? 'MAX' : bot.elo}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-zinc-400 truncate">{bot.tagline}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 1. Specific Elo Selector */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-display text-xs font-semibold text-zinc-100">
                    <Cpu className="h-3.5 w-3.5 text-teal-400" />
                    <span>Stockfish Rating (Elo)</span>
                  </div>
                  <span className="font-mono text-xs font-bold text-teal-300">
                    {eloMode === 'max' ? 'MAX (~3500+)' : `${eloValue} Elo`}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {ELO_PRESETS.map((p) => {
                    const selected =
                      (p.value === 'max' && eloMode === 'max') ||
                      (typeof p.value === 'number' && eloMode === 'numeric' && eloValue === p.value);
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          if (p.value === 'max') {
                            setEloMode('max');
                          } else {
                            setEloMode('numeric');
                            setEloValue(p.value);
                          }
                        }}
                        className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                          selected
                            ? 'border-teal-400/50 bg-teal-500/20 text-teal-200'
                            : 'border-white/10 bg-[#0D0F14] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {eloMode === 'numeric' && (
                  <div className="flex items-center gap-2.5">
                    <input
                      type="range"
                      min={400}
                      max={3190}
                      step={10}
                      value={eloValue}
                      onChange={(e) => setEloValue(Number(e.target.value))}
                      className="flex-1 accent-teal-400"
                    />
                    <input
                      type="number"
                      min={400}
                      max={3190}
                      step={10}
                      value={eloValue}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) setEloValue(Math.max(400, Math.min(3190, v)));
                      }}
                      className="w-20 rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                    />
                  </div>
                )}

                <p className="text-[11px] text-zinc-500">
                  {eloMode === 'max'
                    ? 'Full Stockfish 19 search strength without Elo throttling.'
                    : eloValue >= 1320
                      ? 'Uses native Stockfish UCI_LimitStrength and UCI_Elo calibration.'
                      : 'Uses calibrated Skill Level + MultiPV human inaccuracy modeling for <1320 play.'}
                </p>
              </section>

              {/* 2. Side & Persona */}
              <section className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-display text-xs font-semibold text-zinc-200">Play As</label>
                  <div className="flex gap-1 rounded bg-[#0B0D11] p-1">
                    {(['white', 'random', 'black'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSideChoice(s)}
                        className={`flex-1 rounded py-1 text-[11px] capitalize ${
                          sideChoice === s
                            ? 'bg-[#1E2330] font-semibold text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-display text-xs font-semibold text-zinc-200">Chat Persona</label>
                  <select
                    value={persona}
                    onChange={(e) => setPersona(e.target.value as PersonaStyle)}
                    className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="friendly">Friendly Coach</option>
                    <option value="competitive">Competitive Rival</option>
                    <option value="analyst">GM Analyst</option>
                  </select>
                </div>
              </section>

              {/* 3. Time Control (+ Asymmetric Time Odds) */}
              <section className="space-y-2">
                <div className="flex items-center gap-1.5 font-display text-xs font-semibold text-zinc-100">
                  <Clock className="h-3.5 w-3.5 text-teal-400" />
                  <span>Time Control</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TIME_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className={`rounded border px-2 py-1.5 text-[11px] transition-colors truncate ${
                        timePresetId === preset.id
                          ? 'border-teal-400/50 bg-teal-500/15 font-medium text-teal-200'
                          : 'border-white/10 bg-[#0D0F14] text-zinc-300 hover:border-white/20'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {timeMode === 'clock' && (
                  <div className="space-y-2 rounded border border-white/[0.06] bg-[#0D0F14] p-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">
                          {useTimeOdds ? 'Your Minutes' : 'Minutes'}
                        </label>
                        <input
                          type="number"
                          min={0.5}
                          max={120}
                          step={0.5}
                          value={baseMinutes}
                          onChange={(e) => setBaseMinutes(Math.max(0.5, Math.min(120, Number(e.target.value) || 5)))}
                          className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 font-mono text-xs text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Increment (sec)</label>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          step={1}
                          value={incrementSec}
                          onChange={(e) => setIncrementSec(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                          className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 font-mono text-xs text-zinc-100"
                        />
                      </div>
                    </div>
                    <label className="flex cursor-pointer items-center justify-between text-[11px] text-zinc-300">
                      <span>Time Odds (custom SF clock)</span>
                      <input
                        type="checkbox"
                        checked={useTimeOdds}
                        onChange={(e) => setUseTimeOdds(e.target.checked)}
                        className="accent-teal-400"
                      />
                    </label>
                    {useTimeOdds && (
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Stockfish Minutes</label>
                        <input
                          type="number"
                          min={0.5}
                          max={120}
                          step={0.5}
                          value={engineBaseMinutes}
                          onChange={(e) =>
                            setEngineBaseMinutes(Math.max(0.5, Math.min(120, Number(e.target.value) || 2)))
                          }
                          className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 font-mono text-xs text-zinc-100"
                        />
                      </div>
                    )}
                  </div>
                )}

                {timeMode === 'movetime' && (
                  <div className="rounded border border-white/[0.06] bg-[#0D0F14] p-2.5 space-y-1">
                    <div className="flex justify-between text-[11px] text-zinc-400">
                      <span>Stockfish Think Time</span>
                      <span className="font-mono text-zinc-200">{(moveTimeMs / 1000).toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={200}
                      max={10000}
                      step={200}
                      value={moveTimeMs}
                      onChange={(e) => setMoveTimeMs(Number(e.target.value))}
                      className="w-full accent-teal-400"
                    />
                  </div>
                )}
              </section>

              {/* 4. Force Opening / Custom Position / Material Odds */}
              <section className="space-y-2.5">
                <div className="font-display text-xs font-semibold text-zinc-100">
                  Opening, Odds &amp; Position
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'standard', label: 'Standard / Odds' },
                      { id: 'curated', label: 'Force Opening' },
                      { id: 'custom-moves', label: 'Custom Moves' },
                      { id: 'custom-fen', label: 'Custom FEN' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOpeningSource(opt.id)}
                      className={`rounded border py-1.5 px-2 text-[11px] font-medium ${
                        openingSource === opt.id
                          ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
                          : 'border-white/10 bg-[#0D0F14] text-zinc-300 hover:border-white/20'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {openingSource === 'standard' && (
                  <div className="rounded border border-white/[0.06] bg-[#0D0F14] p-2.5 space-y-1.5">
                    <label className="block text-[11px] text-zinc-400">Material Odds</label>
                    <select
                      value={materialOdds}
                      onChange={(e) => setMaterialOdds(e.target.value as MaterialOddsId)}
                      className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1.5 text-xs text-zinc-100"
                    >
                      {MATERIAL_ODDS_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {openingSource === 'curated' && (
                  <div className="space-y-2 rounded border border-white/[0.06] bg-[#0D0F14] p-2.5">
                    <input
                      type="text"
                      value={openingFilter}
                      onChange={(e) => setOpeningFilter(e.target.value)}
                      placeholder="Filter openings (e.g. Najdorf, Gambit, London)..."
                      className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                    />
                    <select
                      value={selectedOpeningIndex}
                      onChange={(e) => setSelectedOpeningIndex(Number(e.target.value))}
                      className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1.5 text-xs text-zinc-100"
                    >
                      {filteredOpenings.map((op) => {
                        const realIdx = CURATED_OPENINGS.indexOf(op);
                        return (
                          <option key={`${op.eco}_${op.name}`} value={realIdx}>
                            [{op.eco}] {op.name} ({op.moves.join(' ')})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {openingSource === 'custom-moves' && (
                  <div className="space-y-1.5 rounded border border-white/[0.06] bg-[#0D0F14] p-2.5">
                    <label className="block text-[11px] text-zinc-400">
                      Enter opening moves in SAN / PGN
                    </label>
                    <textarea
                      value={customOpeningText}
                      onChange={(e) => setCustomOpeningText(e.target.value)}
                      rows={2}
                      className="w-full rounded border border-white/10 bg-[#0A0B0E] p-2 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                    />
                  </div>
                )}

                {openingSource === 'custom-fen' && (
                  <div className="space-y-2 rounded border border-white/[0.06] bg-[#0D0F14] p-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] text-zinc-400">Starting FEN</label>
                      <button
                        type="button"
                        onClick={() => setEditorOpen(true)}
                        className="flex items-center gap-1 text-[11px] text-teal-300 hover:text-teal-200"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Visual Board Editor</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={customFenText}
                      onChange={(e) => setCustomFenText(e.target.value)}
                      className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                    />
                  </div>
                )}

                {(openingSource === 'curated' || openingSource === 'custom-moves') && (
                  <div className="space-y-1">
                    <span className="block text-[11px] text-zinc-400">How to apply the opening:</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setOpeningBehavior('force-book')}
                        className={`rounded border px-2 py-1.5 text-[11px] ${
                          openingBehavior === 'force-book'
                            ? 'border-teal-400/45 bg-teal-500/15 text-teal-200'
                            : 'border-white/10 bg-[#0D0F14] text-zinc-400'
                        }`}
                      >
                        Force Engine Book Moves
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpeningBehavior('jump-to-end')}
                        className={`rounded border px-2 py-1.5 text-[11px] ${
                          openingBehavior === 'jump-to-end'
                            ? 'border-teal-400/45 bg-teal-500/15 text-teal-200'
                            : 'border-white/10 bg-[#0D0F14] text-zinc-400'
                        }`}
                      >
                        Start at Opening End
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* 5. Advanced Engine Options */}
              <section className="space-y-2.5 rounded-md border border-white/[0.07] bg-[#0D0F14] p-3">
                <div className="font-display text-xs font-semibold text-zinc-200">
                  Advanced Stockfish Settings
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Depth Cap ({depthCap === 0 ? 'Auto' : `Depth ${depthCap}`})
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={22}
                      value={depthCap}
                      onChange={(e) => setDepthCap(Number(e.target.value))}
                      className="w-full accent-teal-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Hash Memory ({hashMb} MB)
                    </label>
                    <select
                      value={hashMb}
                      onChange={(e) => setHashMb(Number(e.target.value))}
                      className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 text-xs text-zinc-200"
                    >
                      <option value={16}>16 MB</option>
                      <option value={32}>32 MB</option>
                      <option value={64}>64 MB</option>
                      <option value={128}>128 MB</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                    <span>Move Overhead</span>
                    <span className="font-mono text-zinc-200">{moveOverheadMs} ms</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={500}
                    step={25}
                    value={moveOverheadMs}
                    onChange={(e) => setMoveOverheadMs(Number(e.target.value))}
                    className="w-full accent-teal-400"
                  />
                </div>

                <label className="flex cursor-pointer items-center justify-between text-xs text-zinc-300 pt-1">
                  <span>Allow move takebacks</span>
                  <input
                    type="checkbox"
                    checked={allowTakebacks}
                    onChange={(e) => setAllowTakebacks(e.target.checked)}
                    className="accent-teal-400"
                  />
                </label>
              </section>

              {setupError && (
                <div className="flex items-start gap-2 rounded border border-red-400/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{setupError}</span>
                </div>
              )}
            </div>

            <div className="border-t border-white/[0.08] bg-[#0D0F14] p-3">
              <button
                type="button"
                onClick={() => handleStartNewGame(true)}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-teal-500 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
              >
                <Play className="h-4 w-4" />
                <span>Start Match ({eloLabel} · {timeControlLabel})</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: Talk to Stockfish */}
        {rightTab === 'chat' && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-white/[0.08] bg-[#0F1117] px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquareCode className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                <span className="truncate text-xs font-semibold text-zinc-100">
                  Stockfish {eloLabel} ({persona})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setChatMessages([])}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 shrink-0"
              >
                Clear
              </button>
            </div>

            {/* Quick Conversation Prompts */}
            <div className="flex flex-wrap gap-1.5 border-b border-white/[0.08] px-3 py-2 bg-[#0C0E13]">
              {[
                'Why did you play that last move?',
                'What am I threatening or missing?',
                'Give me advice on this opening',
                'How do you evaluate the game so far?',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={chatLoading}
                  onClick={() => void handleSendChat(q)}
                  className="rounded border border-white/10 bg-[#151923] px-2 py-1 text-[11px] text-zinc-300 hover:border-teal-400/40 hover:text-teal-200 disabled:opacity-40"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Chat Messages */}
            <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-md border p-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'ml-6 border-teal-400/25 bg-teal-500/10 text-zinc-100'
                      : 'mr-4 border-white/[0.08] bg-[#0D0F14] text-zinc-200'
                  }`}
                >
                  <div className="mb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    {msg.role === 'user' ? 'You' : `Stockfish (${eloLabel})`}
                  </div>
                  {msg.text}
                </div>
              ))}
              {chatLoading && (
                <div className="mr-4 rounded-md border border-white/[0.08] bg-[#0D0F14] p-2.5 text-xs text-zinc-400 animate-pulse">
                  Stockfish is formulating a reply...
                </div>
              )}
              {chatError && (
                <div className="rounded border border-red-400/30 bg-red-500/10 p-2 text-xs text-red-300">
                  {chatError}
                </div>
              )}
            </div>

            {/* Message Input */}
            <div className="border-t border-white/[0.08] bg-[#0D0F14] p-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendChat();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask Stockfish about moves, threats, or banter..."
                  className="flex-1 rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim() || chatLoading}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-teal-500 text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          </div>
        )}
      </aside>
      )}

      {editorOpen && (
        <BoardEditorModal
          initialFen={customFenText}
          onClose={() => setEditorOpen(false)}
          onApplyFen={(fen) => {
            setCustomFenText(fen);
            setOpeningSource('custom-fen');
            setEditorOpen(false);
            handleStartNewGame(true, { customFen: fen });
          }}
        />
      )}
    </div>
  );
};
