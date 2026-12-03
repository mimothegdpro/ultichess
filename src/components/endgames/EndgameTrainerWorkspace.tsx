import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  FlipVertical2,
  Lightbulb,
  Maximize2,
  Microscope,
  Minimize2,
  Play,
  RotateCcw,
  Target,
  Timer,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { PuzzleStats, StudioSettings } from '../../types/chess';
import { ENDGAME_SCENARIOS, type EndgameScenario } from '../../data/endgames';
import { playEngine } from '../../services/stockfishService';
import { playChessSound } from '../../utils/sound';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { ChessPieceSvg, type SvgPieceType } from '../board/ChessPieceSvg';
import { EvalBar } from '../board/EvalBar';
import { FittedBoardFrame } from '../board/FittedBoardFrame';

interface EndgameTrainerWorkspaceProps {
  settings: StudioSettings;
  stats: PuzzleStats;
  onUpdateStats: (next: PuzzleStats) => Promise<void>;
  onOpenInAnalysis: (pgn: string, title: string) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function randomSquare(exclude?: string): string {
  let sq = 'e4';
  do {
    sq = `${FILES[Math.floor(Math.random() * 8)]}${RANKS[Math.floor(Math.random() * 8)]}`;
  } while (sq === exclude);
  return sq;
}

export const EndgameTrainerWorkspace: React.FC<EndgameTrainerWorkspaceProps> = ({
  settings,
  stats,
  onUpdateStats,
  onOpenInAnalysis,
}) => {
  const [labTab, setLabTab] = useState<'endgames' | 'vision'>('endgames');
  const [focusExpanded, setFocusExpanded] = useState(false);

  // ---------------- ENDGAME GAUNTLET STATE ----------------
  const [selectedId, setSelectedId] = useState<string>(ENDGAME_SCENARIOS[0].id);
  const scenario: EndgameScenario = useMemo(
    () => ENDGAME_SCENARIOS.find((s) => s.id === selectedId) || ENDGAME_SCENARIOS[0],
    [selectedId]
  );

  const [fen, setFen] = useState<string>(scenario.fen);
  const [orientation, setOrientation] = useState<'white' | 'black'>(
    scenario.playerColor === 'w' ? 'white' : 'black'
  );
  const [engineElo, setEngineElo] = useState<number | 'max'>(2200);
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [lastMoveMeta, setLastMoveMeta] = useState<{ isCapture?: boolean; isPromotion?: boolean }>({});
  const [status, setStatus] = useState<'playing' | 'won' | 'drawn' | 'lost'>('playing');
  const [statusMessage, setStatusMessage] = useState<string>(scenario.goalSummary);
  const [engineThinking, setEngineThinking] = useState(false);
  const [evalCp, setEvalCp] = useState<number | null>(null);
  const [evalMate, setEvalMate] = useState<number | null>(null);
  const [hintMoveUci, setHintMoveUci] = useState<string | undefined>(undefined);
  const [showEval, setShowEval] = useState(true);
  const [blindfoldMode, setBlindfoldMode] = useState(false);

  const epochRef = useRef(1);

  const loadScenario = useCallback((next: EndgameScenario) => {
    epochRef.current += 1;
    playEngine.stop();
    setSelectedId(next.id);
    setFen(next.fen);
    setOrientation(next.playerColor === 'w' ? 'white' : 'black');
    setMovesSan([]);
    setLastMove(null);
    setLastMoveMeta({});
    setStatus('playing');
    setStatusMessage(next.goalSummary);
    setEngineThinking(false);
    setEvalCp(null);
    setEvalMate(null);
    setHintMoveUci(undefined);
  }, []);

  useEffect(() => {
    return () => {
      epochRef.current += 1;
      playEngine.stop();
    };
  }, []);

  const currentTurn = useMemo<'w' | 'b'>(() => {
    try {
      return new Chess(fen).turn();
    } catch {
      return 'w';
    }
  }, [fen]);

  const handleCheckTerminal = useCallback(
    (c: Chess): boolean => {
      if (!c.isGameOver()) return false;
      if (c.isCheckmate()) {
        const winner: 'w' | 'b' = c.turn() === 'b' ? 'w' : 'b';
        if (winner === scenario.playerColor) {
          setStatus('won');
          setStatusMessage('Goal achieved — checkmate delivered!');
          playChessSound('success', settings.soundEnabled, settings.soundVolume);
        } else {
          setStatus('lost');
          setStatusMessage('Stockfish converted the endgame win.');
        }
      } else {
        setStatus('drawn');
        setStatusMessage(
          scenario.goal === 'draw'
            ? 'Goal achieved — draw held against Stockfish!'
            : 'Game ended in a draw.'
        );
        if (scenario.goal === 'draw') {
          playChessSound('success', settings.soundEnabled, settings.soundVolume);
        }
      }
      return true;
    },
    [scenario.goal, scenario.playerColor, settings.soundEnabled, settings.soundVolume]
  );

  // Engine automatic reply in Endgame Gauntlet
  useEffect(() => {
    if (labTab !== 'endgames' || status !== 'playing') return;
    if (currentTurn === scenario.playerColor) return;

    const myEpoch = epochRef.current;
    setEngineThinking(true);
    setHintMoveUci(undefined);

    (async () => {
      const res = await playEngine.getBestMoveForPlay(fen, {
        elo: engineElo,
        timeMode: 'movetime',
        wtimeMs: 30_000,
        btimeMs: 30_000,
        wincMs: 0,
        bincMs: 0,
        moveTimeMs: 750,
        moveOverheadMs: 20,
        hashMb: 32,
      });

      if (myEpoch !== epochRef.current || !res?.bestMoveUci) {
        if (myEpoch === epochRef.current) setEngineThinking(false);
        return;
      }

      try {
        const c = new Chess(fen);
        const m = c.move({
          from: res.bestMoveUci.slice(0, 2),
          to: res.bestMoveUci.slice(2, 4),
          promotion: res.bestMoveUci[4],
        });
        if (m) {
          playChessSound(
            m.captured ? 'capture' : c.inCheck() ? 'check' : 'move',
            settings.soundEnabled,
            settings.soundVolume
          );
          setFen(c.fen());
          setMovesSan((prev) => [...prev, m.san]);
          setLastMove([m.from, m.to]);
          setLastMoveMeta({ isCapture: Boolean(m.captured), isPromotion: Boolean(m.promotion) });
          if (res.scoreCp !== null) setEvalCp(res.scoreCp);
          if (res.scoreMate !== null) setEvalMate(res.scoreMate);
          handleCheckTerminal(c);
        }
      } finally {
        setEngineThinking(false);
      }
    })();
  }, [labTab, status, currentTurn, scenario.playerColor, fen, engineElo, settings.soundEnabled, settings.soundVolume, handleCheckTerminal]);

  const handleEndgameMove = (move: { from: string; to: string; promotion?: string }) => {
    if (status !== 'playing' || engineThinking || currentTurn !== scenario.playerColor) return;
    try {
      const c = new Chess(fen);
      const played = c.move(move);
      if (!played) return;
      playChessSound(
        c.inCheck() ? 'check' : played.promotion ? 'promote' : played.captured ? 'capture' : 'move',
        settings.soundEnabled,
        settings.soundVolume
      );
      setFen(c.fen());
      setMovesSan((prev) => [...prev, played.san]);
      setLastMove([played.from, played.to]);
      setLastMoveMeta({ isCapture: Boolean(played.captured), isPromotion: Boolean(played.promotion) });
      setHintMoveUci(undefined);
      handleCheckTerminal(c);
    } catch {
      // ignore illegal
    }
  };

  const handleCoachHint = async () => {
    if (status !== 'playing' || engineThinking) return;
    const lines = await playEngine.evaluateOnce(fen, 13, 1);
    const top = lines[0];
    if (top?.pvUci[0]) {
      setHintMoveUci(top.pvUci[0]);
      setEvalCp(top.scoreCp);
      setEvalMate(top.scoreMate);
    }
  };

  const handleOpenEndgameInAnalysis = () => {
    const pgnHeader = `[FEN "${scenario.fen}"]\n[SetUp "1"]\n[Event "Endgame Lab: ${scenario.title}"]\n\n`;
    const body = movesSan.join(' ');
    onOpenInAnalysis(`${pgnHeader}${body || '*'}`, scenario.title);
  };

  // ---------------- BOARD VISION 60s DRILL STATE ----------------
  const [visionActive, setVisionActive] = useState(false);
  const [visionEnded, setVisionEnded] = useState(false);
  const [visionOrientation, setVisionOrientation] = useState<'white' | 'black'>('white');
  const [visionShowPieces, setVisionShowPieces] = useState(false);
  const [visionShowCoords, setVisionShowCoords] = useState(false);
  const [visionTimeMs, setVisionTimeMs] = useState(60_000);
  const [targetSquare, setTargetSquare] = useState<string>('e4');
  const [visionScore, setVisionScore] = useState(0);
  const [visionAttempts, setVisionAttempts] = useState(0);
  const [visionStreak, setVisionStreak] = useState(0);
  const [visionFlash, setVisionFlash] = useState<{ sq: string; ok: boolean } | null>(null);
  const targetStartRef = useRef<number>(Date.now());
  const [reactionSamples, setReactionSamples] = useState<number[]>([]);

  useEffect(() => {
    if (!visionActive) return;
    let last = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      setVisionTimeMs((prev) => {
        const next = Math.max(0, prev - dt);
        if (next <= 0) {
          setVisionActive(false);
          setVisionEnded(true);
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [visionActive]);

  // Persist Vision best score when session finishes
  useEffect(() => {
    if (!visionEnded) return;
    const prevBest = stats.visionBestScore ?? 0;
    if (visionScore > prevBest) {
      void onUpdateStats({ ...stats, visionBestScore: visionScore });
    }
  }, [visionEnded, visionScore, stats, onUpdateStats]);

  const startVisionDrill = () => {
    setVisionScore(0);
    setVisionAttempts(0);
    setVisionStreak(0);
    setReactionSamples([]);
    setVisionFlash(null);
    setVisionTimeMs(60_000);
    setVisionEnded(false);
    setVisionActive(true);
    setTargetSquare(randomSquare());
    targetStartRef.current = Date.now();
  };

  const handleVisionSquareClick = (sq: string) => {
    if (!visionActive) return;
    const isHit = sq === targetSquare;
    setVisionAttempts((a) => a + 1);
    setVisionFlash({ sq, ok: isHit });
    window.setTimeout(() => setVisionFlash((prev) => (prev?.sq === sq ? null : prev)), 260);

    if (isHit) {
      playChessSound('move', settings.soundEnabled, settings.soundVolume);
      const dt = Date.now() - targetStartRef.current;
      setReactionSamples((prev) => [...prev, dt]);
      setVisionScore((s) => s + 1);
      setVisionStreak((st) => st + 1);
      setTargetSquare(randomSquare(sq));
      targetStartRef.current = Date.now();
    } else {
      playChessSound('illegal', settings.soundEnabled, settings.soundVolume);
      setVisionStreak(0);
    }
  };

  const visionFiles = visionOrientation === 'white' ? FILES : [...FILES].reverse();
  const visionRanks = visionOrientation === 'white' ? RANKS : [...RANKS].reverse();
  const avgReactionMs =
    reactionSamples.length > 0
      ? Math.round(reactionSamples.reduce((a, b) => a + b, 0) / reactionSamples.length)
      : 0;
  const visionAccuracy =
    visionAttempts > 0 ? Math.round((visionScore / visionAttempts) * 100) : 100;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Left Board Stage */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        {labTab === 'endgames' ? (
          <FittedBoardFrame
            showEvalBar={showEval}
            maxSizePx={960}
            expanded={focusExpanded}
            topSlot={
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span className="truncate font-display text-sm font-semibold text-zinc-100">
                    {scenario.title}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-zinc-400 tabular-nums">
                  {scenario.goal === 'win' ? 'Goal: Convert Win' : 'Goal: Hold Draw'} · vs SF{' '}
                  {engineElo === 'max' ? 'Max' : engineElo}
                </span>
              </div>
            }
            evalBarSlot={
              showEval ? (
                <EvalBar
                  scoreCp={evalCp}
                  scoreMate={evalMate}
                  orientation={orientation}
                  hasEvaluation={evalCp !== null || evalMate !== null}
                />
              ) : undefined
            }
            boardSlot={
              <ChessBoardStage
                fen={fen}
                orientation={orientation}
                lastMove={lastMove}
                lastMoveMeta={lastMoveMeta}
                bestMoveUci={hintMoveUci}
                showBestMoveArrow={Boolean(hintMoveUci)}
                boardTheme={settings.boardTheme}
                pieceTheme={settings.pieceTheme}
                waterRippleEnabled={settings.waterRippleEnabled}
                rippleAccent={settings.rippleAccent}
                showCoordinates={settings.showCoordinates}
                autoQueen={settings.autoQueen}
                animationSpeed={settings.animationSpeed}
                moveInputMode={settings.moveInputMode}
                showLegalMoves={settings.showLegalMoves}
                highlightLastMove={settings.highlightLastMove}
                blindfoldMode={blindfoldMode}
                interactive={status === 'playing' && !engineThinking && currentTurn === scenario.playerColor}
                allowedTurnColor={scenario.playerColor === 'w' ? 'white' : 'black'}
                onMove={handleEndgameMove}
                rippleTriggerKey={`eg_${scenario.id}_${movesSan.length}`}
              />
            }
            bottomSlot={
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-3 py-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  {status === 'playing' && (
                    <span className="text-zinc-300 truncate">
                      {engineThinking ? 'Stockfish is calculating defense...' : statusMessage}
                    </span>
                  )}
                  {(status === 'won' || (status === 'drawn' && scenario.goal === 'draw')) && (
                    <span className="flex items-center gap-1.5 font-medium text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      {statusMessage}
                    </span>
                  )}
                  {(status === 'lost' || (status === 'drawn' && scenario.goal === 'win')) && (
                    <span className="flex items-center gap-1.5 font-medium text-amber-300">
                      <XCircle className="h-4 w-4 shrink-0" />
                      {statusMessage}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCoachHint()}
                    disabled={status !== 'playing' || engineThinking}
                    className="flex h-8 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2.5 text-xs text-amber-300 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    <span>Best Move</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlindfoldMode((b) => !b)}
                    title="Toggle blindfold mode"
                    className={`flex h-8 items-center gap-1 rounded border px-2 text-xs transition-colors whitespace-nowrap ${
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
                    className="flex h-8 w-8 items-center justify-center rounded border border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]"
                  >
                    <FlipVertical2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenEndgameInAnalysis}
                    title="Open in Analysis"
                    className="flex h-8 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2.5 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                  >
                    <Microscope className="h-3.5 w-3.5 text-teal-400" />
                    <span className="hidden sm:inline">Analyze</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => loadScenario(scenario)}
                    className="flex h-8 items-center gap-1 rounded bg-teal-500 px-3 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusExpanded((f) => !f)}
                    className="hidden lg:flex h-8 w-8 items-center justify-center rounded border border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]"
                  >
                    {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            }
          />
        ) : (
          /* Coordinate & Board Vision Drill Stage */
          <div className="flex h-full w-full flex-col items-center justify-center p-4 sm:p-6">
            <div className="w-full max-w-[min(86vh,680px)] space-y-3">
              <div className="flex items-center justify-between rounded-md border border-white/[0.08] bg-[#111319] px-4 py-2.5">
                <div className="flex items-center gap-3">
                  <Target className="h-4 w-4 text-teal-400" />
                  <div>
                    <div className="font-display text-xs text-zinc-400">Click Target Square</div>
                    <div className="font-mono text-2xl font-bold tracking-wider text-zinc-100">
                      {visionActive ? targetSquare.toUpperCase() : 'READY'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-right font-mono tabular-nums">
                  <div>
                    <div className="text-[11px] text-zinc-500">Score</div>
                    <div className="text-lg font-bold text-teal-300">{visionScore}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">Time</div>
                    <div className={`text-lg font-bold ${visionTimeMs < 10_000 && visionActive ? 'text-red-400' : 'text-zinc-100'}`}>
                      {Math.ceil(visionTimeMs / 1000)}s
                    </div>
                  </div>
                </div>
              </div>

              {/* Crisp Interactive 8x8 Coordinate Board */}
              <div className="relative aspect-square w-full overflow-hidden rounded-md border border-white/15 shadow-2xl select-none">
                <div className="grid h-full w-full grid-cols-8 grid-rows-8">
                  {visionRanks.map((rank, rIdx) =>
                    visionFiles.map((file, fIdx) => {
                      const sq = `${file}${rank}`;
                      const isLight = (FILES.indexOf(file) + Number(rank)) % 2 !== 0;
                      const flashed = visionFlash?.sq === sq ? visionFlash : null;
                      return (
                        <button
                          key={sq}
                          type="button"
                          onClick={() => handleVisionSquareClick(sq)}
                          className={`relative flex items-center justify-center transition-colors ${
                            flashed
                              ? flashed.ok
                                ? 'bg-emerald-500/75'
                                : 'bg-red-500/75'
                              : isLight
                                ? 'bg-[#b6c0cc] hover:brightness-105'
                                : 'bg-[#637385] hover:brightness-110'
                          }`}
                        >
                          {visionShowCoords && rIdx === 7 && (
                            <span className="pointer-events-none absolute bottom-0.5 right-1 font-mono text-[10px] font-bold text-black/60">
                              {file}
                            </span>
                          )}
                          {visionShowCoords && fIdx === 0 && (
                            <span className="pointer-events-none absolute top-0.5 left-1 font-mono text-[10px] font-bold text-black/60">
                              {rank}
                            </span>
                          )}
                          {visionShowPieces && (rank === '1' || rank === '2' || rank === '7' || rank === '8') && (() => {
                            const backMap: Record<string, SvgPieceType> = {
                              a: 'r',
                              b: 'n',
                              c: 'b',
                              d: 'q',
                              e: 'k',
                              f: 'b',
                              g: 'n',
                              h: 'r',
                            };
                            const pieceType: SvgPieceType =
                              rank === '2' || rank === '7' ? 'p' : backMap[file] || 'p';
                            const pieceColor = rank === '1' || rank === '2' ? 'w' : 'b';
                            return (
                              <ChessPieceSvg
                                color={pieceColor}
                                type={pieceType}
                                className="pointer-events-none h-[68%] w-[68%] opacity-45"
                              />
                            );
                          })()}
                        </button>
                      );
                    })
                  )}
                </div>

                {!visionActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/65 backdrop-blur-[2px] p-6 text-center">
                    <div className="font-display text-lg font-semibold text-zinc-100">
                      {visionEnded ? `Time Up — ${visionScore} Squares` : '60-Second Board Vision Sprint'}
                    </div>
                    <p className="mt-1 max-w-sm text-xs text-zinc-300">
                      {visionEnded
                        ? `Accuracy ${visionAccuracy}% · Avg reaction ${avgReactionMs} ms · Best ${Math.max(visionScore, stats.visionBestScore ?? 0)}`
                        : 'Click each called square as quickly and accurately as possible from either White or Black perspective.'}
                    </p>
                    <button
                      type="button"
                      onClick={startVisionDrill}
                      className="mt-4 flex h-9 items-center gap-1.5 rounded-md bg-teal-500 px-5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{visionEnded ? 'Run Again' : 'Start 60s Drill'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right Control Sidebar */}
      {!focusExpanded && (
        <aside className="flex w-full lg:w-[320px] xl:w-[360px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1 border-b border-white/[0.08] p-2.5">
            <button
              type="button"
              onClick={() => setLabTab('endgames')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition-colors ${
                labTab === 'endgames'
                  ? 'bg-teal-500/15 text-teal-200 border border-teal-400/30'
                  : 'text-zinc-400 hover:bg-white/[0.04]'
              }`}
            >
              <Crown className="h-3.5 w-3.5" />
              <span>Endgames</span>
            </button>
            <button
              type="button"
              onClick={() => setLabTab('vision')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition-colors ${
                labTab === 'vision'
                  ? 'bg-teal-500/15 text-teal-200 border border-teal-400/30'
                  : 'text-zinc-400 hover:bg-white/[0.04]'
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              <span>Board Vision</span>
            </button>
          </div>

          {labTab === 'endgames' ? (
            <>
              <div className="border-b border-white/[0.08] p-3 space-y-2.5">
                <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-medium text-teal-300">
                    <span>Key Technique</span>
                    <span className="font-mono text-zinc-500">{scenario.difficulty}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-300">{scenario.keyIdea}</p>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex-1 space-y-1">
                    <span className="block text-[11px] text-zinc-400">Stockfish Defense</span>
                    <select
                      value={engineElo}
                      onChange={(e) => setEngineElo(e.target.value === 'max' ? 'max' : Number(e.target.value))}
                      className="w-full rounded border border-white/10 bg-[#0D0F14] px-2 py-1.5 font-mono text-xs text-zinc-100"
                    >
                      <option value={1400}>1400 Elo</option>
                      <option value={1800}>1800 Elo</option>
                      <option value={2200}>2200 Elo</option>
                      <option value={2600}>2600 Elo</option>
                      <option value="max">Max Strength</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-zinc-400">Eval Bar</span>
                    <button
                      type="button"
                      onClick={() => setShowEval((v) => !v)}
                      className={`h-[30px] rounded border px-3 text-xs font-medium ${
                        showEval
                          ? 'border-teal-400/35 bg-teal-500/15 text-teal-200'
                          : 'border-white/10 bg-[#0D0F14] text-zinc-400'
                      }`}
                    >
                      {showEval ? 'Shown' : 'Hidden'}
                    </button>
                  </label>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {ENDGAME_SCENARIOS.map((item) => {
                  const active = item.id === scenario.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => loadScenario(item)}
                      className={`flex w-full items-center justify-between rounded-md border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-teal-400/40 bg-teal-500/10'
                          : 'border-white/[0.06] bg-[#0D0F14] hover:border-white/15'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate text-xs font-medium text-zinc-100">{item.title}</div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {item.category} · {item.goal === 'win' ? 'Win' : 'Hold Draw'} · Play {item.playerColor === 'w' ? 'White' : 'Black'}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-400">{item.difficulty}</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2.5">
                  <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                    <Trophy className="h-3 w-3 text-amber-300" />
                    <span>Best Score</span>
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-zinc-100">
                    {Math.max(visionScore, stats.visionBestScore ?? 0)}
                  </div>
                </div>
                <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2.5">
                  <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                    <Timer className="h-3 w-3 text-teal-400" />
                    <span>Avg Reaction</span>
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-zinc-100">
                    {avgReactionMs > 0 ? `${avgReactionMs}ms` : '—'}
                  </div>
                </div>
                <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2.5">
                  <div className="text-[11px] text-zinc-400">Accuracy</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-zinc-100">{visionAccuracy}%</div>
                </div>
                <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2.5">
                  <div className="text-[11px] text-zinc-400">Live Streak</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-teal-300">{visionStreak}</div>
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-white/[0.07] bg-[#0D0F14] p-3 text-xs">
                <div className="font-display text-xs font-semibold text-zinc-200">Drill Options</div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Perspective</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setVisionOrientation('white')}
                      className={`rounded px-2.5 py-1 text-xs ${
                        visionOrientation === 'white'
                          ? 'bg-teal-500/20 text-teal-200 border border-teal-400/35'
                          : 'bg-[#171A23] text-zinc-400'
                      }`}
                    >
                      White
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisionOrientation('black')}
                      className={`rounded px-2.5 py-1 text-xs ${
                        visionOrientation === 'black'
                          ? 'bg-teal-500/20 text-teal-200 border border-teal-400/35'
                          : 'bg-[#171A23] text-zinc-400'
                      }`}
                    >
                      Black
                    </button>
                  </div>
                </div>
                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-zinc-400">Show Coordinates</span>
                  <input
                    type="checkbox"
                    checked={visionShowCoords}
                    onChange={(e) => setVisionShowCoords(e.target.checked)}
                    className="accent-teal-400"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-zinc-400">Reference Ranks/Pieces</span>
                  <input
                    type="checkbox"
                    checked={visionShowPieces}
                    onChange={(e) => setVisionShowPieces(e.target.checked)}
                    className="accent-teal-400"
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={startVisionDrill}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-teal-500 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{visionActive ? 'Restart 60s Sprint' : 'Start 60s Sprint'}</span>
              </button>
            </div>
          )}
        </aside>
      )}
    </div>
  );
};
