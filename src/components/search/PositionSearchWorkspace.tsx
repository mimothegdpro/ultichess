import React, { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Grid3x3, Maximize2, Microscope, Minimize2, RotateCcw, Search, Upload } from 'lucide-react';
import type { StoredGame, StudioSettings } from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { BoardEditorModal } from '../board/BoardEditorModal';
import { INITIAL_FEN, importPgnToTree, splitMultiPgn } from '../../utils/chessTree';
import { playChessSound } from '../../utils/sound';

interface PositionSearchWorkspaceProps {
  settings: StudioSettings;
  games: StoredGame[];
  onOpenGameInAnalysis: (pgn: string, title: string, targetPly?: number) => void;
}

interface SearchMatch {
  id: string;
  white: string;
  black: string;
  date: string;
  result: string;
  opening: string;
  source: 'Library' | 'Imported PGN';
  matchedPly: number;
  pgn: string;
}

function normalizePos(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export const PositionSearchWorkspace: React.FC<PositionSearchWorkspaceProps> = ({
  settings,
  games,
  onOpenGameInAnalysis,
}) => {
  const [fenInput, setFenInput] = useState<string>(INITIAL_FEN);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [matchSideToMove, setMatchSideToMove] = useState(true);
  const [externalGames, setExternalGames] = useState<
    Array<{ id: string; white: string; black: string; date: string; result: string; opening: string; pgn: string; fens: string[] }>
  >([]);
  const [fenError, setFenError] = useState<string | null>(null);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const validFen = useMemo(() => {
    try {
      const c = new Chess(fenInput);
      return c.fen();
    } catch {
      return null;
    }
  }, [fenInput]);

  const handleBoardMove = (move: { from: string; to: string; promotion?: string }) => {
    if (!validFen) return;
    const c = new Chess(validFen);
    try {
      const r = c.move(move);
      if (!r) return;
      playChessSound(r.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
      setFenInput(c.fen());
      setLastMove([r.from, r.to]);
      setFenError(null);
    } catch {
      // ignore
    }
  };

  const handleUploadPgnDb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const chunks = splitMultiPgn(reader.result);
      const parsedList = chunks
        .map((pgn, idx) => {
          try {
            const p = importPgnToTree(pgn);
            const h = p.tree.headers;
            return {
              id: `ext_${idx}`,
              white: h.White || 'White',
              black: h.Black || 'Black',
              date: h.Date || '',
              result: h.Result || '*',
              opening: h.Opening || h.ECO || 'PGN Database',
              pgn,
              fens: p.fens,
            };
          } catch {
            return null;
          }
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      setExternalGames(parsedList);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const matches = useMemo<SearchMatch[]>(() => {
    if (!validFen) return [];
    const targetFull = normalizePos(validFen);
    const targetBoardOnly = validFen.split(' ')[0];

    const checkList = (
      list: Array<{
        id: string;
        white: string;
        black: string;
        date: string;
        result: string;
        opening: string;
        pgn: string;
        fens: string[];
      }>,
      source: 'Library' | 'Imported PGN'
    ): SearchMatch[] => {
      const out: SearchMatch[] = [];
      for (const g of list) {
        const idx = g.fens.findIndex((f) =>
          matchSideToMove ? normalizePos(f) === targetFull : f.split(' ')[0] === targetBoardOnly
        );
        if (idx !== -1) {
          out.push({
            id: g.id,
            white: g.white,
            black: g.black,
            date: g.date,
            result: g.result,
            opening: g.opening,
            source,
            matchedPly: idx,
            pgn: g.pgn,
          });
        }
      }
      return out;
    };

    return [...checkList(games, 'Library'), ...checkList(externalGames, 'Imported PGN')];
  }, [validFen, matchSideToMove, games, externalGames]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Interactive Search Board */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        <FittedBoardFrame
          showEvalBar={false}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-display text-sm font-semibold text-zinc-100">
                Target Position Builder
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditorOpen(true)}
                  className="flex items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                >
                  <Grid3x3 className="h-3 w-3 text-teal-400" />
                  <span>Board Editor</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFenInput(INITIAL_FEN);
                    setLastMove(null);
                    setFenError(null);
                  }}
                  className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFocusExpanded((f) => !f)}
                  title={focusExpanded ? 'Show search results' : 'Expand board'}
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
              fen={validFen || INITIAL_FEN}
              orientation="white"
              lastMove={lastMove}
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
              rippleTriggerKey={`search_${validFen || ''}`}
            />
          }
          bottomSlot={
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-zinc-400">
                Search FEN (edit FEN directly or play moves above)
              </label>
              <input
                type="text"
                value={fenInput}
                onChange={(e) => {
                  setFenInput(e.target.value);
                  try {
                    new Chess(e.target.value);
                    setFenError(null);
                  } catch {
                    setFenError('Invalid FEN string.');
                  }
                }}
                className="w-full rounded-md border border-white/10 bg-[#111318] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
              />
              {fenError && <p className="text-xs text-red-400">{fenError}</p>}
            </div>
          }
        />
      </div>

      {/* Results & External PGN Database Search */}
      {!focusExpanded && (
      <aside className="flex w-full lg:w-[310px] xl:w-[355px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
        <div className="border-b border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Position Search Results
              </h2>
              <p className="text-xs text-zinc-400">
                Matches across {games.length} library games
                {externalGames.length > 0 ? ` + ${externalGames.length} PGN file games` : ''}
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".pgn,.txt"
              onChange={handleUploadPgnDb}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex h-8 items-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2.5 text-xs text-zinc-200 hover:bg-[#1E222D]"
            >
              <Upload className="h-3.5 w-3.5 text-teal-400" />
              <span>Scan .pgn</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={matchSideToMove}
              onChange={(e) => setMatchSideToMove(e.target.checked)}
              className="accent-teal-400"
            />
            <span>Require exact side-to-move &amp; castling rights match</span>
          </label>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {matches.length === 0 ? (
            <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-6 text-center space-y-2">
              <Search className="mx-auto h-6 w-6 text-zinc-500" />
              <div className="text-xs font-medium text-zinc-300">No games reached this position</div>
              <p className="text-[11px] text-zinc-500">
                Try navigating back to an earlier move or scanning an external PGN database file.
              </p>
            </div>
          ) : (
            matches.map((m) => (
              <div
                key={`${m.source}_${m.id}`}
                className="flex items-center justify-between gap-2 rounded-md border border-white/[0.07] bg-[#0D0F14] p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-zinc-100">
                    {m.white} vs {m.black}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    {m.source} · Ply {m.matchedPly} (Move {Math.ceil(m.matchedPly / 2) || 1}) · {m.result}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenGameInAnalysis(m.pgn, `${m.white} vs ${m.black}`, m.matchedPly)
                  }
                  className="flex h-8 shrink-0 items-center gap-1 rounded border border-teal-400/30 bg-teal-500/15 px-2.5 text-xs font-medium text-teal-200 hover:bg-teal-500/25"
                >
                  <Microscope className="h-3.5 w-3.5" />
                  <span>Open</span>
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
      )}

      {editorOpen && (
        <BoardEditorModal
          initialFen={validFen || INITIAL_FEN}
          onClose={() => setEditorOpen(false)}
          onApplyFen={(fen) => {
            setFenInput(fen);
            setLastMove(null);
            setFenError(null);
            setEditorOpen(false);
          }}
        />
      )}
    </div>
  );
};
