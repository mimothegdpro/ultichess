import React, { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { BookmarkPlus, ChevronLeft, Globe, Maximize2, MessageSquareCode, Minimize2, RotateCcw } from 'lucide-react';
import type { RepertoireLine, StoredGame, StudioSettings } from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { getBookNextMoves, identifyOpeningByMoves } from '../../data/openings';
import { playChessSound } from '../../utils/sound';

interface OpeningExplorerWorkspaceProps {
  settings: StudioSettings;
  games: StoredGame[];
  onSaveToRepertoire: (line: RepertoireLine) => Promise<void>;
  onAskGemini: (prompt: string, fen: string) => void;
}

interface LichessMasterMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
}

export const OpeningExplorerWorkspace: React.FC<OpeningExplorerWorkspaceProps> = ({
  settings,
  games,
  onSaveToRepertoire,
  onAskGemini,
}) => {
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [saveSide, setSaveSide] = useState<'white' | 'black'>('white');
  const [savedNotice, setSavedNotice] = useState(false);
  const [focusExpanded, setFocusExpanded] = useState(false);

  // Optional live Lichess Masters API lookup (real external data, never fabricated)
  const [mastersMoves, setMastersMoves] = useState<LichessMasterMove[] | null>(null);
  const [mastersLoading, setMastersLoading] = useState(false);
  const [mastersError, setMastersError] = useState<string | null>(null);

  const boardState = useMemo(() => {
    const c = new Chess();
    let lastMove: [string, string] | null = null;
    for (const san of movesSan) {
      try {
        const m = c.move(san);
        if (m) lastMove = [m.from, m.to];
      } catch {
        break;
      }
    }
    return { fen: c.fen(), lastMove };
  }, [movesSan]);

  const opening = useMemo(() => identifyOpeningByMoves(movesSan), [movesSan]);
  const bookNext = useMemo(() => getBookNextMoves(boardState.fen), [boardState.fen]);

  // Compute real opening stats from the user's IndexedDB Game Library!
  const localStats = useMemo(() => {
    const targetPrefix = boardState.fen.split(' ').slice(0, 4).join(' ');
    const moveBuckets = new Map<
      string,
      { san: string; total: number; white: number; draws: number; black: number }
    >();
    let totalMatching = 0;

    for (const g of games) {
      const idx = g.fens.findIndex((f) => f.split(' ').slice(0, 4).join(' ') === targetPrefix);
      if (idx === -1) continue;
      totalMatching++;
      const nextFen = g.fens[idx + 1];
      if (!nextFen) continue;

      const c = new Chess(g.fens[idx]);
      const nextPrefix = nextFen.split(' ').slice(0, 4).join(' ');
      const legal = c.moves({ verbose: true });
      const played = legal.find((m) => {
        const sim = new Chess(g.fens[idx]);
        sim.move(m);
        return sim.fen().split(' ').slice(0, 4).join(' ') === nextPrefix;
      });
      if (!played) continue;

      const bucket = moveBuckets.get(played.san) || {
        san: played.san,
        total: 0,
        white: 0,
        draws: 0,
        black: 0,
      };
      bucket.total += 1;
      if (g.result === '1-0') bucket.white += 1;
      else if (g.result === '0-1') bucket.black += 1;
      else if (g.result === '1/2-1/2') bucket.draws += 1;
      moveBuckets.set(played.san, bucket);
    }

    return {
      totalMatching,
      moves: Array.from(moveBuckets.values()).sort((a, b) => b.total - a.total),
    };
  }, [games, boardState.fen]);

  const playSan = (san: string) => {
    const c = new Chess(boardState.fen);
    try {
      const res = c.move(san);
      if (!res) return;
      playChessSound(res.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
      setMovesSan((prev) => [...prev, res.san]);
      setMastersMoves(null);
      setMastersError(null);
    } catch {
      // ignore
    }
  };

  const handleBoardMove = (move: { from: string; to: string; promotion?: string }) => {
    const c = new Chess(boardState.fen);
    try {
      const res = c.move(move);
      if (!res) return;
      playChessSound(res.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
      setMovesSan((prev) => [...prev, res.san]);
      setMastersMoves(null);
      setMastersError(null);
    } catch {
      // ignore
    }
  };

  const queryLichessMasters = async () => {
    setMastersLoading(true);
    setMastersError(null);
    try {
      const url = `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(boardState.fen)}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Lichess API returned status ${res.status}`);
      }
      const data = (await res.json()) as { moves?: LichessMasterMove[] };
      setMastersMoves(Array.isArray(data.moves) ? data.moves.slice(0, 10) : []);
    } catch (err: unknown) {
      setMastersError(
        err instanceof Error
          ? `Unable to reach Lichess Masters Explorer (${err.message}). Local ECO and Library stats remain active.`
          : 'Network error contacting Lichess Explorer.'
      );
    } finally {
      setMastersLoading(false);
    }
  };

  const handleSaveCurrentToRepertoire = async () => {
    if (movesSan.length === 0) return;
    await onSaveToRepertoire({
      id: `rep_${Date.now().toString(36)}`,
      side: saveSide,
      name: opening.name,
      eco: opening.eco,
      movesSan,
      fen: boardState.fen,
      notes: opening.description,
      easeFactor: 2.5,
      intervalDays: 1,
      nextReviewAt: Date.now(),
      attempts: 0,
      correct: 0,
      createdAt: Date.now(),
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        <FittedBoardFrame
          showEvalBar={false}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center">
                <span className="shrink-0 font-mono text-teal-300">{opening.eco}</span>
                <span className="mx-2 shrink-0 text-zinc-600">·</span>
                <span className="truncate font-display font-semibold text-zinc-100">{opening.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                  className="text-zinc-400 hover:text-zinc-100 whitespace-nowrap"
                >
                  Flip Board
                </button>
                <button
                  type="button"
                  onClick={() => setFocusExpanded((f) => !f)}
                  title={focusExpanded ? 'Show explorer panel' : 'Expand board'}
                  className={`flex h-6 items-center gap-1 rounded px-1.5 text-[11px] transition-colors ${
                    focusExpanded ? 'bg-teal-500/20 text-teal-200' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          }
          boardSlot={
            <ChessBoardStage
              fen={boardState.fen}
              orientation={orientation}
              lastMove={boardState.lastMove}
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
              onMove={handleBoardMove}
              rippleTriggerKey={`exp_${movesSan.length}`}
            />
          }
          bottomSlot={
            <div className="flex items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-3 py-2 text-xs">
              <div className="flex min-w-0 flex-1 items-center gap-2 font-mono text-zinc-300 overflow-x-auto">
                {movesSan.length === 0 ? (
                  <span className="text-zinc-500">Initial position</span>
                ) : (
                  movesSan.map((m, i) => (
                    <button
                      key={`${m}_${i}`}
                      type="button"
                      onClick={() => {
                        setMovesSan(movesSan.slice(0, i + 1));
                        setMastersMoves(null);
                      }}
                      className="shrink-0 rounded px-1.5 py-0.5 hover:bg-white/[0.06]"
                    >
                      {i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}
                      {m}
                    </button>
                  ))
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={movesSan.length === 0}
                  onClick={() => {
                    setMovesSan((prev) => prev.slice(0, -1));
                    setMastersMoves(null);
                  }}
                  className="flex h-7 items-center gap-1 rounded px-2 text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30 whitespace-nowrap"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMovesSan([]);
                    setMastersMoves(null);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.06]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          }
        />
      </div>

      {/* Right Explorer Panel */}
      {!focusExpanded && (
      <aside className="flex w-full lg:w-[310px] xl:w-[360px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
        <div className="border-b border-white/[0.08] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Opening Explorer
              </h2>
              <p className="text-xs text-zinc-400">{opening.description}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                onAskGemini(
                  `Explain the strategic plans, pawn structures, and typical traps of ${opening.name} (${opening.eco}).`,
                  boardState.fen
                )
              }
              className="flex h-8 shrink-0 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2.5 text-xs text-teal-300 hover:bg-[#1E222D]"
            >
              <MessageSquareCode className="h-3.5 w-3.5" />
              <span>AI Guide</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={saveSide}
              onChange={(e) => setSaveSide(e.target.value as 'white' | 'black')}
              className="h-8 rounded border border-white/10 bg-[#161922] px-2 text-xs text-zinc-200"
            >
              <option value="white">Save for White</option>
              <option value="black">Save for Black</option>
            </select>
            <button
              type="button"
              disabled={movesSan.length === 0}
              onClick={handleSaveCurrentToRepertoire}
              className="flex flex-1 h-8 items-center justify-center gap-1.5 rounded bg-teal-500/15 border border-teal-400/30 px-3 text-xs font-medium text-teal-200 hover:bg-teal-500/25 disabled:opacity-40"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>{savedNotice ? 'Saved to Repertoire' : 'Save Line to Repertoire'}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Curated ECO Theory Continuations */}
          <div className="space-y-2">
            <h3 className="font-display text-xs font-semibold text-zinc-300">
              ECO Encyclopedia Continuations ({bookNext.length})
            </h3>
            {bookNext.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No further curated ECO branches indexed past this move. Play moves manually or query Lichess Masters below.
              </p>
            ) : (
              <div className="space-y-1">
                {bookNext.map((m) => (
                  <button
                    key={m.san}
                    type="button"
                    onClick={() => playSan(m.san)}
                    className="flex w-full items-center justify-between rounded border border-white/[0.06] bg-[#0D0F14] px-3 py-2 text-left text-xs hover:border-teal-400/35"
                  >
                    <span className="font-mono font-semibold text-zinc-100">{m.san}</span>
                    <span className="truncate ml-3 text-zinc-400">
                      {m.eco} · {m.resultingName}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Local Library Statistics (real games in IndexedDB) */}
          <div className="space-y-2">
            <h3 className="font-display text-xs font-semibold text-zinc-300">
              Your Game Library Stats ({localStats.totalMatching} matching games)
            </h3>
            {localStats.moves.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No continuation moves found in your local IndexedDB game library for this position.
              </p>
            ) : (
              <div className="space-y-1.5">
                {localStats.moves.map((m) => {
                  const wPct = Math.round((m.white / m.total) * 100);
                  const dPct = Math.round((m.draws / m.total) * 100);
                  const bPct = Math.max(0, 100 - wPct - dPct);
                  return (
                    <button
                      key={m.san}
                      type="button"
                      onClick={() => playSan(m.san)}
                      className="w-full rounded border border-white/[0.06] bg-[#0D0F14] p-2.5 text-left hover:border-white/20"
                    >
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-mono font-semibold text-zinc-100">{m.san}</span>
                        <span className="font-mono text-[11px] text-zinc-400">{m.total} games</span>
                      </div>
                      <div className="flex h-2 w-full overflow-hidden rounded-sm bg-white/5">
                        <div style={{ width: `${wPct}%` }} className="bg-zinc-200" title={`White ${wPct}%`} />
                        <div style={{ width: `${dPct}%` }} className="bg-zinc-500" title={`Draw ${dPct}%`} />
                        <div style={{ width: `${bPct}%` }} className="bg-zinc-800" title={`Black ${bPct}%`} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional External Lichess Masters Database */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xs font-semibold text-zinc-300">
                Lichess Masters Database
              </h3>
              <button
                type="button"
                onClick={queryLichessMasters}
                disabled={mastersLoading}
                className="flex items-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[#1E222D] disabled:opacity-50"
              >
                <Globe className="h-3 w-3 text-teal-400" />
                <span>{mastersLoading ? 'Querying...' : 'Query Live API'}</span>
              </button>
            </div>

            {mastersError && <p className="text-xs text-amber-300">{mastersError}</p>}

            {mastersMoves === null && !mastersLoading && !mastersError && (
              <p className="text-xs text-zinc-500">
                Click Query Live API to fetch real master game statistics from explorer.lichess.ovh for this position.
              </p>
            )}

            {mastersMoves && mastersMoves.length === 0 && (
              <p className="text-xs text-zinc-500">No master games recorded in Lichess Masters for this position.</p>
            )}

            {mastersMoves && mastersMoves.length > 0 && (
              <div className="space-y-1.5">
                {mastersMoves.map((m) => {
                  const total = m.white + m.draws + m.black || 1;
                  const wPct = Math.round((m.white / total) * 100);
                  const dPct = Math.round((m.draws / total) * 100);
                  const bPct = Math.max(0, 100 - wPct - dPct);
                  return (
                    <button
                      key={m.uci}
                      type="button"
                      onClick={() => playSan(m.san)}
                      className="w-full rounded border border-white/[0.06] bg-[#0D0F14] p-2 text-left hover:border-teal-400/30"
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-mono font-semibold text-zinc-100">{m.san}</span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {total.toLocaleString()} games ({wPct}% / {dPct}% / {bPct}%)
                        </span>
                      </div>
                      <div className="flex h-1.5 w-full overflow-hidden rounded-sm">
                        <div style={{ width: `${wPct}%` }} className="bg-zinc-200" />
                        <div style={{ width: `${dPct}%` }} className="bg-zinc-500" />
                        <div style={{ width: `${bPct}%` }} className="bg-zinc-800" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>
      )}
    </div>
  );
};
