import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Globe,
  Lightbulb,
  Maximize2,
  MessageSquareCode,
  Microscope,
  Minimize2,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import type { PuzzleItem, PuzzleStats, StudioSettings } from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { CURATED_PUZZLES } from '../../data/puzzles';
import { playChessSound } from '../../utils/sound';
import { importPgnToTree, isLegalFen } from '../../utils/chessTree';

interface PuzzleCenterWorkspaceProps {
  settings: StudioSettings;
  stats: PuzzleStats;
  customPuzzles: PuzzleItem[];
  onUpdateStats: (next: PuzzleStats) => Promise<void>;
  onSaveCustomPuzzle: (puzzle: PuzzleItem) => Promise<void>;
  onDeleteCustomPuzzle: (id: string) => Promise<void>;
  onAskGeminiPuzzle: (prompt: string, fen: string, themes: string[], rating: number, hintStep: number) => void;
  onOpenInAnalysis?: (pgn: string, title: string) => void;
}

type TierFilter = 'all' | 'warmup' | 'club' | 'expert' | 'master' | 'gm';
type SortMode = 'default' | 'hardest' | 'easiest' | 'adaptive';
type StatusFilter = 'all' | 'unsolved' | 'solved';
type RushVariant = '3m' | '5m' | 'survival';

const TIER_LABELS: Array<{ id: TierFilter; label: string }> = [
  { id: 'all', label: 'All Tiers' },
  { id: 'warmup', label: 'Warmup (<1400)' },
  { id: 'club', label: 'Club (1400–1799)' },
  { id: 'expert', label: 'Expert (1800–2099)' },
  { id: 'master', label: 'Master (2100–2299)' },
  { id: 'gm', label: 'GM (2300+)' },
];

function getTierBadge(rating: number): { label: string; colorClass: string } {
  if (rating >= 2300) return { label: 'GM', colorClass: 'text-rose-300' };
  if (rating >= 2100) return { label: 'Master', colorClass: 'text-amber-300' };
  if (rating >= 1800) return { label: 'Expert', colorClass: 'text-teal-300' };
  if (rating >= 1400) return { label: 'Club', colorClass: 'text-zinc-300' };
  return { label: 'Warmup', colorClass: 'text-zinc-500' };
}

function matchesTier(rating: number, tier: TierFilter): boolean {
  if (tier === 'all') return true;
  if (tier === 'warmup') return rating < 1400;
  if (tier === 'club') return rating >= 1400 && rating < 1800;
  if (tier === 'expert') return rating >= 1800 && rating < 2100;
  if (tier === 'master') return rating >= 2100 && rating < 2300;
  return rating >= 2300;
}

export const PuzzleCenterWorkspace: React.FC<PuzzleCenterWorkspaceProps> = ({
  settings,
  stats,
  customPuzzles,
  onUpdateStats,
  onSaveCustomPuzzle,
  onDeleteCustomPuzzle,
  onAskGeminiPuzzle,
  onOpenInAnalysis,
}) => {
  const [liveImportedPuzzles, setLiveImportedPuzzles] = useState<PuzzleItem[]>([]);
  const allPuzzles = useMemo(
    () => [...liveImportedPuzzles, ...customPuzzles, ...CURATED_PUZZLES],
    [liveImportedPuzzles, customPuzzles]
  );

  const dailyPuzzle = useMemo(() => {
    const daySeed = Math.floor(Date.now() / 86_400_000);
    return CURATED_PUZZLES[daySeed % CURATED_PUZZLES.length];
  }, []);

  const allThemes = useMemo(() => {
    const set = new Set<string>();
    allPuzzles.forEach((p) => p.themes.forEach((t) => set.add(t)));
    return ['All', ...Array.from(set).sort()];
  }, [allPuzzles]);

  const [selectedTheme, setSelectedTheme] = useState<string>('All');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('hardest');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [activePuzzleId, setActivePuzzleId] = useState<string>(() => {
    const hardDefault = CURATED_PUZZLES.find((p) => p.rating >= 2100);
    return hardDefault ? hardDefault.id : dailyPuzzle.id;
  });
  const [currentFen, setCurrentFen] = useState<string>(() => {
    const hardDefault = CURATED_PUZZLES.find((p) => p.rating >= 2100) || dailyPuzzle;
    return hardDefault.fen;
  });
  const [moveStep, setMoveStep] = useState<number>(0);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [lastMoveMeta, setLastMoveMeta] = useState<{ isCapture?: boolean; isPromotion?: boolean }>({});
  const [status, setStatus] = useState<'solving' | 'wrong' | 'solved' | 'revealed'>('solving');
  const [isWaitingReply, setIsWaitingReply] = useState(false);
  const [hintStep, setHintStep] = useState<number>(0);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [blindfoldMode, setBlindfoldMode] = useState(false);

  // Lichess Daily live fetch
  const [lichessLoading, setLichessLoading] = useState(false);
  const [lichessError, setLichessError] = useState<string | null>(null);

  // Puzzle Rush & Survival (3m / 5m / Survival Endless)
  const [rushVariant, setRushVariant] = useState<RushVariant>('3m');
  const [rushActive, setRushActive] = useState(false);
  const [rushEnded, setRushEnded] = useState(false);
  const [rushTimeMs, setRushTimeMs] = useState(180_000);
  const [rushScore, setRushScore] = useState(0);
  const [rushStrikes, setRushStrikes] = useState(0);
  const [rushIndex, setRushIndex] = useState(0);

  const replyTimerRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);
  const rushNextTimerRef = useRef<number | null>(null);

  const rushPool = useMemo(() => {
    const sorted = [...CURATED_PUZZLES].sort((a, b) => a.rating - b.rating);
    if (rushVariant === '5m') {
      const deep = sorted.filter((p) => p.rating >= 1350);
      return deep.length > 0 ? deep : sorted;
    }
    return sorted;
  }, [rushVariant]);

  const clearPendingTimers = () => {
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    if (rushNextTimerRef.current !== null) {
      window.clearTimeout(rushNextTimerRef.current);
      rushNextTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearPendingTimers();
    };
  }, []);

  // Countdown tick for timed Rush variants
  useEffect(() => {
    if (!rushActive || rushVariant === 'survival') return;
    let lastTick = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const dt = now - lastTick;
      lastTick = now;
      setRushTimeMs((prev) => {
        const next = Math.max(0, prev - dt);
        if (next <= 0) {
          setRushActive(false);
          setRushEnded(true);
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [rushActive, rushVariant]);

  // Persist rushBestScore cleanly whenever a Rush run finishes
  useEffect(() => {
    if (!rushEnded) return;
    const prevBest = stats.rushBestScore ?? 0;
    if (rushScore > prevBest) {
      void onUpdateStats({ ...stats, rushBestScore: rushScore });
    }
  }, [rushEnded, rushScore, stats, onUpdateStats]);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'fen' | 'pgn'>('fen');
  const [newTitle, setNewTitle] = useState('');
  const [newFenOrPgn, setNewFenOrPgn] = useState('');
  const [newSolutionSan, setNewSolutionSan] = useState('');
  const [newThemes, setNewThemes] = useState('Tactics');
  const [createError, setCreateError] = useState<string | null>(null);

  const activePuzzle = useMemo(
    () => allPuzzles.find((p) => p.id === activePuzzleId) || dailyPuzzle,
    [allPuzzles, activePuzzleId, dailyPuzzle]
  );

  const filteredPuzzles = useMemo(() => {
    let list = allPuzzles.filter((p) => {
      if (selectedTheme !== 'All' && !p.themes.includes(selectedTheme)) return false;
      if (!matchesTier(p.rating, tierFilter)) return false;
      const isSolved = stats.solvedIds.includes(p.id);
      if (statusFilter === 'unsolved' && isSolved) return false;
      if (statusFilter === 'solved' && !isSolved) return false;
      return true;
    });

    if (sortMode === 'hardest') {
      list = [...list].sort((a, b) => b.rating - a.rating);
    } else if (sortMode === 'easiest') {
      list = [...list].sort((a, b) => a.rating - b.rating);
    } else if (sortMode === 'adaptive') {
      list = [...list].sort(
        (a, b) => Math.abs(a.rating - stats.rating) - Math.abs(b.rating - stats.rating)
      );
    }
    return list;
  }, [allPuzzles, selectedTheme, tierFilter, statusFilter, sortMode, stats.solvedIds, stats.rating]);

  const playerTurn = useMemo(() => {
    try {
      return new Chess(activePuzzle.fen).turn() === 'w' ? 'white' : 'black';
    } catch {
      return 'white';
    }
  }, [activePuzzle.fen]);

  const loadPuzzle = (p: PuzzleItem) => {
    clearPendingTimers();
    setIsWaitingReply(false);
    setActivePuzzleId(p.id);
    setCurrentFen(p.fen);
    setMoveStep(0);
    setLastMove(null);
    setLastMoveMeta({});
    setStatus('solving');
    setHintStep(0);
  };

  const startPuzzleRush = (variant: RushVariant = rushVariant) => {
    clearPendingTimers();
    setRushVariant(variant);
    const pool =
      variant === '5m'
        ? [...CURATED_PUZZLES].filter((p) => p.rating >= 1350).sort((a, b) => a.rating - b.rating)
        : [...CURATED_PUZZLES].sort((a, b) => a.rating - b.rating);
    const first = pool[0] || dailyPuzzle;
    setRushScore(0);
    setRushStrikes(0);
    setRushIndex(0);
    setRushTimeMs(variant === '5m' ? 300_000 : 180_000);
    setRushEnded(false);
    setRushActive(true);
    loadPuzzle(first);
  };

  const stopPuzzleRush = () => {
    clearPendingTimers();
    setRushActive(false);
    setRushEnded(false);
  };

  const handleNextPuzzle = () => {
    const pool = filteredPuzzles.length > 0 ? filteredPuzzles : allPuzzles;
    const idx = pool.findIndex((p) => p.id === activePuzzle.id);
    const next = pool[(idx + 1) % pool.length];
    loadPuzzle(next);
  };

  const handleFetchLichessDaily = async () => {
    if (lichessLoading) return;
    setLichessLoading(true);
    setLichessError(null);
    try {
      const resp = await fetch('https://lichess.org/api/daily-puzzle');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as {
        puzzle?: {
          id: string;
          rating: number;
          solution: string[];
          themes: string[];
          initialPly: number;
        };
        game?: { pgn: string };
      };
      if (!data.puzzle || !data.game?.pgn || !Array.isArray(data.puzzle.solution)) {
        throw new Error('Malformed puzzle payload.');
      }

      const sim = new Chess();
      sim.loadPgn(data.game.pgn);
      const historyMoves = sim.history({ verbose: true });
      const replay = new Chess();
      const targetPly = Math.min(data.puzzle.initialPly + 1, historyMoves.length);
      for (let i = 0; i < targetPly; i++) {
        replay.move(historyMoves[i].san);
      }
      const startFen = replay.fen();
      const checkSim = new Chess(startFen);
      const validUci: string[] = [];
      for (const uci of data.puzzle.solution) {
        const res = checkSim.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4],
        });
        if (!res) throw new Error('Illegal move in Lichess solution.');
        validUci.push(uci);
      }

      const imported: PuzzleItem = {
        id: `lichess_${data.puzzle.id}`,
        title: `Lichess Daily #${data.puzzle.id}`,
        fen: startFen,
        movesUci: validUci,
        rating: data.puzzle.rating || 1800,
        themes: (data.puzzle.themes || ['Tactics']).map((t) =>
          t.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim()
        ),
        description: `${replay.turn() === 'w' ? 'White' : 'Black'} to move. Live daily puzzle from Lichess.`,
        isDaily: true,
      };
      setLiveImportedPuzzles((prev) => [
        imported,
        ...prev.filter((item) => item.id !== imported.id),
      ]);
      stopPuzzleRush();
      loadPuzzle(imported);
    } catch (err) {
      setLichessError(
        err instanceof Error ? `Live puzzle unavailable (${err.message}).` : 'Live puzzle unavailable.'
      );
    } finally {
      setLichessLoading(false);
    }
  };

  const handleAnalyzeActivePuzzle = () => {
    if (!onOpenInAnalysis) return;
    const c = new Chess(activePuzzle.fen);
    const sans: string[] = [];
    for (const uci of activePuzzle.movesUci) {
      try {
        const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        if (m) sans.push(m.san);
      } catch {
        break;
      }
    }
    const pgn = `[FEN "${activePuzzle.fen}"]\n[SetUp "1"]\n[Event "${activePuzzle.title}"]\n\n${sans.join(' ') || '*'}`;
    onOpenInAnalysis(pgn, activePuzzle.title);
  };

  const recordOutcome = async (solved: boolean) => {
    // Expected-score Glicko-style rating delta
    const expected = 1 / (1 + Math.pow(10, (activePuzzle.rating - stats.rating) / 400));
    const k = solved && hintStep > 0 ? 14 : 28;
    const rawDelta = Math.round(k * ((solved ? 1 : 0) - expected));
    const delta = solved ? Math.max(3, rawDelta) : Math.min(-3, rawDelta);

    const nextStreak = solved ? stats.streak + 1 : 0;
    const nextBest = Math.max(stats.bestStreak, nextStreak);
    const nextSolved =
      solved && !stats.solvedIds.includes(activePuzzle.id)
        ? [...stats.solvedIds, activePuzzle.id]
        : stats.solvedIds;

    await onUpdateStats({
      ...stats,
      rating: Math.max(400, stats.rating + delta),
      streak: nextStreak,
      bestStreak: nextBest,
      solvedIds: nextSolved,
      history: [
        {
          puzzleId: activePuzzle.id,
          title: activePuzzle.title,
          rating: activePuzzle.rating,
          solved,
          ratingDelta: delta,
          timestamp: Date.now(),
        },
        ...stats.history.slice(0, 29),
      ],
    });
  };

  const handleBoardMove = async (move: { from: string; to: string; promotion?: string }) => {
    if (isWaitingReply || status === 'solved' || status === 'revealed') return;

    let chess: Chess;
    try {
      chess = new Chess(currentFen);
    } catch {
      return;
    }
    let played;
    try {
      played = chess.move(move);
    } catch {
      return;
    }
    if (!played) return;

    const playedUci = `${played.from}${played.to}${played.promotion ?? ''}`;
    const expectedUci = activePuzzle.movesUci[moveStep];
    const isAltMatch =
      moveStep === 0 && activePuzzle.alternativeFirstMoves?.includes(playedUci);
    const isMateWin = chess.isCheckmate();

    if (playedUci === expectedUci || isAltMatch || isMateWin) {
      clearPendingTimers();
      playChessSound(
        played.captured ? 'capture' : chess.inCheck() ? 'check' : 'move',
        settings.soundEnabled,
        settings.soundVolume
      );
      setCurrentFen(chess.fen());
      setLastMove([played.from, played.to]);
      setLastMoveMeta({
        isCapture: Boolean(played.captured),
        isPromotion: Boolean(played.promotion),
      });

      const nextStep = moveStep + 1;
      if (nextStep >= activePuzzle.movesUci.length || isMateWin) {
        setStatus('solved');
        setIsWaitingReply(false);
        playChessSound('success', settings.soundEnabled, settings.soundVolume);
        await recordOutcome(true);
        if (rushActive) {
          setRushScore((s) => s + 1);
          const nextIdx = (rushIndex + 1) % rushPool.length;
          setRushIndex(nextIdx);
          rushNextTimerRef.current = window.setTimeout(() => {
            rushNextTimerRef.current = null;
            loadPuzzle(rushPool[nextIdx]);
          }, 340);
        }
        return;
      }

      setMoveStep(nextStep);
      setIsWaitingReply(true);
      const replyUci = activePuzzle.movesUci[nextStep];
      const expectedPuzzleId = activePuzzle.id;
      replyTimerRef.current = window.setTimeout(() => {
        replyTimerRef.current = null;
        setIsWaitingReply(false);
        const replyChess = new Chess(chess.fen());
        try {
          const r = replyChess.move({
            from: replyUci.slice(0, 2),
            to: replyUci.slice(2, 4),
            promotion: replyUci[4],
          });
          if (r) {
            playChessSound(r.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
            setCurrentFen(replyChess.fen());
            setLastMove([r.from, r.to]);
            setLastMoveMeta({ isCapture: Boolean(r.captured), isPromotion: Boolean(r.promotion) });
            setMoveStep((prev) => (activePuzzle.id === expectedPuzzleId ? nextStep + 1 : prev));
          }
        } catch {
          // ignore
        }
      }, 320);
    } else {
      playChessSound('illegal', settings.soundEnabled, settings.soundVolume);
      setStatus('wrong');
      if (hintStep === 0) {
        await recordOutcome(false);
      }
      if (rushActive) {
        const nextStrikes = rushStrikes + 1;
        setRushStrikes(nextStrikes);
        if (nextStrikes >= 3) {
          setRushActive(false);
          setRushEnded(true);
        } else {
          const nextIdx = (rushIndex + 1) % rushPool.length;
          setRushIndex(nextIdx);
          rushNextTimerRef.current = window.setTimeout(() => {
            rushNextTimerRef.current = null;
            loadPuzzle(rushPool[nextIdx]);
          }, 550);
        }
        return;
      }
      if (wrongTimerRef.current !== null) {
        window.clearTimeout(wrongTimerRef.current);
      }
      wrongTimerRef.current = window.setTimeout(() => {
        wrongTimerRef.current = null;
        setStatus((prev) => (prev === 'wrong' ? 'solving' : prev));
      }, 900);
    }
  };

  const handleRequestHint = () => {
    setHintStep((prev) => Math.min(2, prev + 1));
  };

  const handleRevealSolution = () => {
    clearPendingTimers();
    setIsWaitingReply(false);
    setStatus('revealed');
    setHintStep(3);
  };

  const hintMessage = useMemo(() => {
    if (hintStep === 0) return null;
    const expected = activePuzzle.movesUci[moveStep];
    if (!expected) return null;
    try {
      const c = new Chess(currentFen);
      const piece = c.get(expected.slice(0, 2) as Parameters<Chess['get']>[0]);
      const pieceNames: Record<string, string> = {
        p: 'Pawn',
        n: 'Knight',
        b: 'Bishop',
        r: 'Rook',
        q: 'Queen',
        k: 'King',
      };

      if (hintStep === 1) {
        return `Hint 1: Look for a ${activePuzzle.themes[0] || 'tactical'} motif using your ${piece ? pieceNames[piece.type] : 'piece'}.`;
      }
      if (hintStep === 2) {
        return `Hint 2: Consider moving the ${piece ? pieceNames[piece.type] : 'piece'} currently on ${expected.slice(0, 2)}.`;
      }
      const solSans: string[] = [];
      const sim = new Chess(activePuzzle.fen);
      for (const uci of activePuzzle.movesUci) {
        const res = sim.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        if (res) solSans.push(res.san);
      }
      return `Full Solution: ${solSans.join(' ')}`;
    } catch {
      return null;
    }
  }, [hintStep, activePuzzle, moveStep, currentFen]);

  const handleCreateCustomPuzzle = async () => {
    setCreateError(null);
    if (!newTitle.trim()) {
      setCreateError('Please provide a puzzle title.');
      return;
    }

    try {
      let fen = '';
      let movesUci: string[] = [];

      if (createMode === 'fen') {
        const leg = isLegalFen(newFenOrPgn.trim());
        if (!leg.valid) {
          setCreateError(leg.reason || 'Invalid or illegal starting FEN.');
          return;
        }
        const c = new Chess(newFenOrPgn.trim());
        fen = c.fen();
        const tokens = newSolutionSan.trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) {
          setCreateError('Enter at least one solution move in SAN (e.g. Qxf7+ Kxf7 Ng5+).');
          return;
        }
        for (const san of tokens) {
          const m = c.move(san);
          if (!m) {
            setCreateError(`Illegal move in solution: ${san}`);
            return;
          }
          movesUci.push(`${m.from}${m.to}${m.promotion ?? ''}`);
        }
      } else {
        const parsed = importPgnToTree(newFenOrPgn.trim());
        const root = parsed.tree.nodes[parsed.tree.rootId];
        const leg = isLegalFen(root.fen);
        if (!leg.valid) {
          setCreateError(leg.reason || 'PGN starting FEN is illegal.');
          return;
        }
        fen = root.fen;
        const line: string[] = [];
        let cursor = root;
        while (cursor.childrenIds.length > 0) {
          const next = parsed.tree.nodes[cursor.childrenIds[0]];
          if (!next) break;
          line.push(next.uci);
          cursor = next;
        }
        if (line.length === 0) {
          setCreateError('PGN must include solution moves.');
          return;
        }
        movesUci = line;
      }

      const puzzle: PuzzleItem = {
        id: `custom_puz_${Date.now().toString(36)}`,
        title: newTitle.trim(),
        fen,
        movesUci,
        rating: 1700,
        themes: newThemes.split(',').map((s) => s.trim()).filter(Boolean),
        description: 'Custom user puzzle.',
        isCustom: true,
      };
      await onSaveCustomPuzzle(puzzle);
      setCreateModalOpen(false);
      setNewTitle('');
      setNewFenOrPgn('');
      setNewSolutionSan('');
      loadPuzzle(puzzle);
    } catch {
      setCreateError('Invalid FEN or PGN provided.');
    }
  };

  const activeTier = getTierBadge(activePuzzle.rating);
  const totalPliesToSolve = Math.ceil(activePuzzle.movesUci.length / 2);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Board Stage */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        <FittedBoardFrame
          showEvalBar={false}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-display text-sm font-semibold text-zinc-100">
                  {activePuzzle.title}
                </span>
                {activePuzzle.id === dailyPuzzle.id && !rushActive && (
                  <span className="shrink-0 font-mono text-[11px] text-amber-300">Daily Puzzle</span>
                )}
                {rushActive && (
                  <span className="inline-flex items-center gap-1.5 shrink-0 font-mono text-xs font-semibold text-teal-300 tabular-nums">
                    <span>
                      {rushVariant === 'survival'
                        ? 'Survival'
                        : `Rush ${Math.floor(rushTimeMs / 60000)}:${String(Math.floor((rushTimeMs % 60000) / 1000)).padStart(2, '0')}`}{' '}
                      · {rushScore} pts ·
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      {[0, 1, 2].map((idx) =>
                        idx < rushStrikes ? (
                          <X key={idx} className="h-3 w-3 text-red-400" strokeWidth={2.75} />
                        ) : (
                          <span key={idx} className="h-1.5 w-1.5 rounded-full bg-zinc-600" />
                        )
                      )}
                    </span>
                  </span>
                )}
              </div>
              <span className="shrink-0 font-mono text-zinc-400 tabular-nums">
                <span className={activeTier.colorClass}>{activeTier.label}</span> · {activePuzzle.rating} ·{' '}
                {totalPliesToSolve} {totalPliesToSolve === 1 ? 'move' : 'moves'} ·{' '}
                {playerTurn === 'white' ? 'White' : 'Black'}
              </span>
            </div>
          }
          boardSlot={
            <ChessBoardStage
              fen={currentFen}
              orientation={playerTurn}
              lastMove={lastMove}
              lastMoveMeta={lastMoveMeta}
              bestMoveUci={hintStep >= 2 ? activePuzzle.movesUci[moveStep] : undefined}
              showBestMoveArrow={status === 'revealed' || hintStep >= 2}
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
              interactive={!isWaitingReply && (status === 'solving' || status === 'wrong')}
              allowedTurnColor={playerTurn}
              onMove={handleBoardMove}
              rippleTriggerKey={`puz_${activePuzzle.id}_${moveStep}`}
            />
          }
          bottomSlot={
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-3 py-2">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                {status === 'solving' && (
                  <span className="text-zinc-300">{activePuzzle.description}</span>
                )}
                {status === 'wrong' && (
                  <span className="flex items-center gap-1.5 font-medium text-red-400">
                    <XCircle className="h-4 w-4 shrink-0" />
                    Not the best move — calculate deeper and try again.
                  </span>
                )}
                {status === 'solved' && (
                  <span className="flex items-center gap-1.5 font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Solved cleanly!
                  </span>
                )}
                {status === 'revealed' && (
                  <span className="text-amber-300">Solution revealed. Try the next puzzle.</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleRequestHint}
                  disabled={status === 'solved' || status === 'revealed' || hintStep >= 2}
                  className="flex h-8 items-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2.5 text-xs text-zinc-200 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                >
                  <Lightbulb className="h-3.5 w-3.5 text-amber-300" />
                  <span>Hint ({Math.min(hintStep, 2)}/2)</span>
                </button>
                <button
                  type="button"
                  onClick={handleRevealSolution}
                  disabled={status === 'solved' || status === 'revealed'}
                  className="flex h-8 items-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2.5 text-xs text-zinc-300 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Solution</span>
                </button>
                {onOpenInAnalysis && (
                  <button
                    type="button"
                    onClick={handleAnalyzeActivePuzzle}
                    title="Inspect this puzzle in Stockfish Analysis"
                    className="flex h-8 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                  >
                    <Microscope className="h-3.5 w-3.5 text-teal-400" />
                    <span className="hidden sm:inline">Analyze</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBlindfoldMode((b) => !b)}
                  title="Blindfold mode"
                  className={`flex h-8 w-8 items-center justify-center rounded border transition-colors ${
                    blindfoldMode
                      ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                      : 'border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
                  }`}
                >
                  {blindfoldMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => loadPuzzle(activePuzzle)}
                  title="Retry puzzle"
                  className="flex h-8 w-8 items-center justify-center rounded border border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFocusExpanded((f) => !f)}
                  title={focusExpanded ? 'Show puzzle sidebar' : 'Expand board (Focus mode)'}
                  className={`flex h-8 items-center gap-1 rounded border px-2 text-xs transition-colors whitespace-nowrap ${
                    focusExpanded
                      ? 'border-teal-400/35 bg-teal-500/20 text-teal-200'
                      : 'border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
                  }`}
                >
                  {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleNextPuzzle}
                  className="flex h-8 items-center rounded bg-teal-500 px-3 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
                >
                  Next Puzzle
                </button>
              </div>
            </div>
          }
          footerSlot={
            hintMessage ? (
              <div className="rounded-md border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {hintMessage}
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Right Puzzle Stats, Modes & Browser */}
      {!focusExpanded && (
        <aside className="flex w-full lg:w-[325px] xl:w-[375px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
          {/* Metrics Header */}
          <div className="grid grid-cols-3 gap-2 border-b border-white/[0.08] p-3">
            <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2">
              <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                <Trophy className="h-3 w-3 text-teal-400" />
                <span>Rating</span>
              </div>
              <div className="mt-0.5 font-mono text-base font-bold text-zinc-100 tabular-nums">{stats.rating}</div>
            </div>
            <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2">
              <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                <Flame className="h-3 w-3 text-amber-400" />
                <span>Streak</span>
              </div>
              <div className="mt-0.5 font-mono text-base font-bold text-zinc-100 tabular-nums">
                {stats.streak} <span className="text-[11px] font-normal text-zinc-500">/ {stats.bestStreak}</span>
              </div>
            </div>
            <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-2">
              <div className="text-[11px] text-zinc-400">Solved · Rush</div>
              <div className="mt-0.5 font-mono text-base font-bold text-zinc-100 tabular-nums">
                {stats.solvedIds.length} <span className="text-[11px] font-normal text-teal-300">({stats.rushBestScore ?? 0})</span>
              </div>
            </div>
          </div>

          {/* Rush Modes & Tools */}
          <div className="border-b border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => (rushActive ? stopPuzzleRush() : startPuzzleRush('3m'))}
                className={`flex h-7 flex-1 items-center justify-center gap-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  rushActive && rushVariant === '3m'
                    ? 'border-red-400/40 bg-red-500/15 text-red-200'
                    : 'border-teal-400/35 bg-teal-500/15 text-teal-200 hover:bg-teal-500/25'
                }`}
              >
                <Timer className="h-3 w-3" />
                <span>{rushActive && rushVariant === '3m' ? 'End 3m' : 'Rush 3m'}</span>
              </button>
              <button
                type="button"
                onClick={() => (rushActive ? stopPuzzleRush() : startPuzzleRush('5m'))}
                className={`flex h-7 flex-1 items-center justify-center gap-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  rushActive && rushVariant === '5m'
                    ? 'border-red-400/40 bg-red-500/15 text-red-200'
                    : 'border-white/10 bg-[#171A23] text-zinc-200 hover:bg-[#1E222E]'
                }`}
              >
                <span>{rushActive && rushVariant === '5m' ? 'End 5m' : 'Deep 5m'}</span>
              </button>
              <button
                type="button"
                onClick={() => (rushActive ? stopPuzzleRush() : startPuzzleRush('survival'))}
                className={`flex h-7 flex-1 items-center justify-center gap-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  rushActive && rushVariant === 'survival'
                    ? 'border-red-400/40 bg-red-500/15 text-red-200'
                    : 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                }`}
              >
                <span>{rushActive && rushVariant === 'survival' ? 'End Run' : 'Survival'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleFetchLichessDaily()}
                disabled={lichessLoading}
                className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-[#1E222E] disabled:opacity-50 whitespace-nowrap"
              >
                <Globe className="h-3 w-3 text-teal-300" />
                <span>{lichessLoading ? 'Fetching...' : 'Live Daily'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onAskGeminiPuzzle(
                    'Give me a helpful progressive hint for this puzzle without giving away the answer immediately.',
                    currentFen,
                    activePuzzle.themes,
                    activePuzzle.rating,
                    hintStep
                  )
                }
                className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2.5 text-[11px] text-teal-300 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <MessageSquareCode className="h-3 w-3" />
                <span>AI Hint</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2.5 text-[11px] text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <Plus className="h-3 w-3" />
                <span>Custom</span>
              </button>
            </div>

            {lichessError && (
              <div className="rounded border border-red-400/25 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
                {lichessError}
              </div>
            )}

            {rushEnded && (
              <div className="flex items-center justify-between rounded border border-teal-400/30 bg-teal-500/10 px-2.5 py-2 text-xs">
                <div>
                  <div className="font-semibold text-teal-200">
                    {rushVariant === 'survival' ? 'Survival' : 'Rush'} Complete — {rushScore} Solved
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Strikes: {rushStrikes}/3 · Best: {Math.max(rushScore, stats.rushBestScore ?? 0)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => startPuzzleRush(rushVariant)}
                  className="rounded bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-[#0A0B0E] hover:bg-teal-400"
                >
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* Tier, Theme, Sort & Status Filters */}
          <div className="border-b border-white/[0.08] p-3 space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value as TierFilter)}
                className="w-full rounded border border-white/10 bg-[#0D0F14] px-2 py-1.5 text-xs text-zinc-200"
              >
                {TIER_LABELS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="w-full rounded border border-white/10 bg-[#0D0F14] px-2 py-1.5 text-xs text-zinc-200"
              >
                <option value="hardest">Hardest First</option>
                <option value="adaptive">Match My Rating</option>
                <option value="easiest">Easiest First</option>
                <option value="default">Curated Order</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={selectedTheme}
                onChange={(e) => setSelectedTheme(e.target.value)}
                className="w-full rounded border border-white/10 bg-[#0D0F14] px-2 py-1.5 text-xs text-zinc-200"
              >
                {allThemes.map((t) => (
                  <option key={t} value={t}>
                    {t === 'All' ? 'All Motifs' : t}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="w-full rounded border border-white/10 bg-[#0D0F14] px-2 py-1.5 text-xs text-zinc-200"
              >
                <option value="all">All ({allPuzzles.length})</option>
                <option value="unsolved">Unsolved Only</option>
                <option value="solved">Solved Only</option>
              </select>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {filteredPuzzles.map((p) => {
              const isSolved = stats.solvedIds.includes(p.id);
              const isCurrent = p.id === activePuzzle.id;
              const tier = getTierBadge(p.rating);
              return (
                <div
                  key={p.id}
                  onClick={() => loadPuzzle(p)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border p-2.5 transition-colors ${
                    isCurrent
                      ? 'border-teal-400/40 bg-teal-500/10'
                      : 'border-white/[0.06] bg-[#0D0F14] hover:border-white/15'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-zinc-100">{p.title}</span>
                      {isSolved && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500 truncate">
                      {p.themes.join(' · ')}
                    </div>
                  </div>
                  <div className="ml-2 flex items-center gap-2 shrink-0">
                    <span className={`font-mono text-xs tabular-nums ${tier.colorClass}`}>{p.rating}</span>
                    {p.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteCustomPuzzle(p.id);
                        }}
                        className="text-zinc-500 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredPuzzles.length === 0 && (
              <div className="rounded border border-white/[0.06] bg-[#0D0F14] p-4 text-center text-xs text-zinc-500">
                No puzzles match the selected filters.
              </div>
            )}

            {stats.history.length > 0 && (
              <div className="pt-4">
                <div className="mb-1.5 text-[11px] font-medium text-zinc-500">Recent Attempts</div>
                <div className="space-y-1">
                  {stats.history.slice(0, 6).map((h, i) => (
                    <div
                      key={`${h.puzzleId}_${i}`}
                      className="flex items-center justify-between text-[11px] text-zinc-400"
                    >
                      <span className="truncate">{h.title}</span>
                      <span
                        className={`font-mono ${h.solved ? 'text-emerald-400' : 'text-red-400'}`}
                      >
                        {h.ratingDelta >= 0 ? `+${h.ratingDelta}` : h.ratingDelta}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Custom Puzzle Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-lg border border-white/15 bg-[#13161E] p-5 shadow-2xl space-y-3">
            <h3 className="font-display text-sm font-semibold text-zinc-100">
              Create Custom Puzzle
            </h3>
            <div className="flex gap-1 rounded bg-[#0B0D11] p-1">
              <button
                type="button"
                onClick={() => setCreateMode('fen')}
                className={`flex-1 rounded py-1 text-xs ${
                  createMode === 'fen' ? 'bg-[#1D212D] text-zinc-100' : 'text-zinc-400'
                }`}
              >
                FEN + Solution
              </button>
              <button
                type="button"
                onClick={() => setCreateMode('pgn')}
                className={`flex-1 rounded py-1 text-xs ${
                  createMode === 'pgn' ? 'bg-[#1D212D] text-zinc-100' : 'text-zinc-400'
                }`}
              >
                PGN Line
              </button>
            </div>

            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Puzzle title (e.g. Back Rank Tactic)"
              className="w-full rounded border border-white/10 bg-[#0A0B0E] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
            />

            <textarea
              value={newFenOrPgn}
              onChange={(e) => setNewFenOrPgn(e.target.value)}
              rows={3}
              placeholder={createMode === 'fen' ? 'Starting FEN' : 'Paste PGN with FEN header and solution moves'}
              className="w-full rounded border border-white/10 bg-[#0A0B0E] p-2.5 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
            />

            {createMode === 'fen' && (
              <input
                type="text"
                value={newSolutionSan}
                onChange={(e) => setNewSolutionSan(e.target.value)}
                placeholder="Solution moves in SAN (e.g. Qxf7+ Kxf7 Ng5+)"
                className="w-full rounded border border-white/10 bg-[#0A0B0E] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
              />
            )}

            <input
              type="text"
              value={newThemes}
              onChange={(e) => setNewThemes(e.target.value)}
              placeholder="Themes (comma-separated, e.g. Fork, Sacrifice)"
              className="w-full rounded border border-white/10 bg-[#0A0B0E] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
            />

            {createError && <p className="text-xs text-red-400">{createError}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateCustomPuzzle}
                className="rounded bg-teal-500 px-4 py-1.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
              >
                Save Puzzle
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
