import React, { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Check, Eraser, FlipVertical2, RotateCcw, ShieldAlert, Trash2, X } from 'lucide-react';
import { INITIAL_FEN, isLegalFen } from '../../utils/chessTree';

interface BoardEditorModalProps {
  initialFen: string;
  onClose: () => void;
  onApplyFen: (fen: string) => void;
  onPlayFromFen?: (fen: string) => void;
}

type PieceDef = { color: 'w' | 'b'; type: 'k' | 'q' | 'r' | 'b' | 'n' | 'p' };
type SquarePiece = PieceDef | null;

const PIECE_GLYPHS: Record<string, string> = {
  w_k: '♔',
  w_q: '♕',
  w_r: '♖',
  w_b: '♗',
  w_n: '♘',
  w_p: '♙',
  b_k: '♚',
  b_q: '♛',
  b_r: '♜',
  b_b: '♝',
  b_n: '♞',
  b_p: '♟',
};

const PALETTE_WHITE: Array<{ color: 'w'; type: 'k' | 'q' | 'r' | 'b' | 'n' | 'p'; label: string }> = [
  { color: 'w', type: 'k', label: 'White King' },
  { color: 'w', type: 'q', label: 'White Queen' },
  { color: 'w', type: 'r', label: 'White Rook' },
  { color: 'w', type: 'b', label: 'White Bishop' },
  { color: 'w', type: 'n', label: 'White Knight' },
  { color: 'w', type: 'p', label: 'White Pawn' },
];

const PALETTE_BLACK: Array<{ color: 'b'; type: 'k' | 'q' | 'r' | 'b' | 'n' | 'p'; label: string }> = [
  { color: 'b', type: 'k', label: 'Black King' },
  { color: 'b', type: 'q', label: 'Black Queen' },
  { color: 'b', type: 'r', label: 'Black Rook' },
  { color: 'b', type: 'b', label: 'Black Bishop' },
  { color: 'b', type: 'n', label: 'Black Knight' },
  { color: 'b', type: 'p', label: 'Black Pawn' },
];

function parseBoardFromFen(fen: string): {
  grid: SquarePiece[][];
  turn: 'w' | 'b';
  castling: { K: boolean; Q: boolean; k: boolean; q: boolean };
} {
  const fallback = new Chess();
  let grid: SquarePiece[][] = fallback.board().map((row) =>
    row.map((sq) => (sq ? { color: sq.color, type: sq.type } : null))
  );
  let turn: 'w' | 'b' = 'w';
  const castling = { K: true, Q: true, k: true, q: true };

  try {
    const parts = fen.trim().split(/\s+/);
    const ranks = (parts[0] || '').split('/');
    if (ranks.length === 8) {
      grid = ranks.map((rankStr) => {
        const row: SquarePiece[] = [];
        for (const ch of rankStr) {
          if (/[1-8]/.test(ch)) {
            for (let i = 0; i < Number(ch); i++) row.push(null);
          } else {
            const lower = ch.toLowerCase();
            if ('kqrbnp'.includes(lower)) {
              row.push({
                color: ch === ch.toUpperCase() ? 'w' : 'b',
                type: lower as 'k' | 'q' | 'r' | 'b' | 'n' | 'p',
              });
            }
          }
        }
        while (row.length < 8) row.push(null);
        return row.slice(0, 8);
      });
    }
    if (parts[1] === 'b') turn = 'b';
    const cField = parts[2] || '-';
    castling.K = cField.includes('K');
    castling.Q = cField.includes('Q');
    castling.k = cField.includes('k');
    castling.q = cField.includes('q');
  } catch {
    // keep default
  }

  return { grid, turn, castling };
}

function buildFen(
  grid: SquarePiece[][],
  turn: 'w' | 'b',
  castling: { K: boolean; Q: boolean; k: boolean; q: boolean }
): string {
  const rankStrings = grid.map((row) => {
    let out = '';
    let empty = 0;
    for (const cell of row) {
      if (!cell) {
        empty += 1;
      } else {
        if (empty > 0) {
          out += String(empty);
          empty = 0;
        }
        out += cell.color === 'w' ? cell.type.toUpperCase() : cell.type;
      }
    }
    if (empty > 0) out += String(empty);
    return out;
  });

  const cStr =
    `${castling.K ? 'K' : ''}${castling.Q ? 'Q' : ''}${castling.k ? 'k' : ''}${castling.q ? 'q' : ''}` || '-';
  return `${rankStrings.join('/')} ${turn} ${cStr} - 0 1`;
}

export const BoardEditorModal: React.FC<BoardEditorModalProps> = ({
  initialFen,
  onClose,
  onApplyFen,
  onPlayFromFen,
}) => {
  const parsed = useMemo(() => parseBoardFromFen(initialFen), [initialFen]);
  const [grid, setGrid] = useState<SquarePiece[][]>(parsed.grid);
  const [turn, setTurn] = useState<'w' | 'b'>(parsed.turn);
  const [castling, setCastling] = useState(parsed.castling);
  const [flipped, setFlipped] = useState(false);
  const [brush, setBrush] = useState<PieceDef | 'erase'>({ color: 'w', type: 'q' });

  const currentFen = useMemo(() => buildFen(grid, turn, castling), [grid, turn, castling]);
  const validation = useMemo(() => isLegalFen(currentFen), [currentFen]);

  const handleSquareClick = (r: number, c: number) => {
    setGrid((prev) =>
      prev.map((row, rIdx) =>
        rIdx !== r
          ? row
          : row.map((cell, cIdx) => {
              if (cIdx !== c) return cell;
              if (brush === 'erase') return null;
              if (cell && cell.color === brush.color && cell.type === brush.type) {
                return null; // toggle off same piece for ultra-fast editing
              }
              return { ...brush };
            })
      )
    );
  };

  const handleClearKingsOnly = () => {
    const empty: SquarePiece[][] = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null));
    empty[0][4] = { color: 'b', type: 'k' };
    empty[7][4] = { color: 'w', type: 'k' };
    setGrid(empty);
    setCastling({ K: false, Q: false, k: false, q: false });
  };

  const handleResetStart = () => {
    const init = parseBoardFromFen(INITIAL_FEN);
    setGrid(init.grid);
    setTurn(init.turn);
    setCastling(init.castling);
  };

  const handleLoadManualFen = (val: string) => {
    const next = parseBoardFromFen(val);
    setGrid(next.grid);
    setTurn(next.turn);
    setCastling(next.castling);
  };

  const displayRows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const displayCols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-white/15 bg-[#12151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-zinc-100">Board Position Editor</h3>
            <p className="text-[11px] text-zinc-400">
              Select a piece below and click any square to place or toggle it off.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_220px]">
            {/* 8x8 Interactive Grid */}
            <div className="mx-auto w-full max-w-[340px]">
              <div className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded border border-white/15 shadow-xl select-none">
                {displayRows.map((r) =>
                  displayCols.map((c) => {
                    const isLight = (r + c) % 2 === 0;
                    const piece = grid[r][c];
                    const sqLabel = `${'abcdefgh'[c]}${8 - r}`;
                    return (
                      <button
                        key={sqLabel}
                        type="button"
                        onClick={() => handleSquareClick(r, c)}
                        title={sqLabel}
                        className={`relative flex items-center justify-center text-2xl sm:text-[26px] leading-none transition-colors hover:ring-2 hover:ring-inset hover:ring-teal-400/70 ${
                          isLight ? 'bg-[#b6c0cc]' : 'bg-[#637385]'
                        }`}
                      >
                        {piece ? (
                          <span
                            className={
                              piece.color === 'w'
                                ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                                : 'text-[#111318] drop-shadow-[0_1px_1px_rgba(255,255,255,0.28)]'
                            }
                          >
                            {PIECE_GLYPHS[`${piece.color}_${piece.type}`]}
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Piece Palette & Rules Controls */}
            <div className="space-y-3">
              <div>
                <div className="mb-1 text-[11px] font-medium text-zinc-400">White Pieces</div>
                <div className="grid grid-cols-6 gap-1">
                  {PALETTE_WHITE.map((p) => {
                    const active = brush !== 'erase' && brush.color === p.color && brush.type === p.type;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        title={p.label}
                        onClick={() => setBrush({ color: p.color, type: p.type })}
                        className={`flex h-9 items-center justify-center rounded border text-xl transition-colors ${
                          active
                            ? 'border-teal-400 bg-teal-500/20 text-white'
                            : 'border-white/10 bg-[#0D0F14] text-zinc-100 hover:border-white/25'
                        }`}
                      >
                        {PIECE_GLYPHS[`w_${p.type}`]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium text-zinc-400">Black Pieces</div>
                <div className="grid grid-cols-6 gap-1">
                  {PALETTE_BLACK.map((p) => {
                    const active = brush !== 'erase' && brush.color === p.color && brush.type === p.type;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        title={p.label}
                        onClick={() => setBrush({ color: p.color, type: p.type })}
                        className={`flex h-9 items-center justify-center rounded border text-xl transition-colors ${
                          active
                            ? 'border-teal-400 bg-teal-500/20 text-white'
                            : 'border-white/10 bg-[#0D0F14] text-zinc-200 hover:border-white/25'
                        }`}
                      >
                        {PIECE_GLYPHS[`b_${p.type}`]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setBrush('erase')}
                  className={`flex h-8 items-center justify-center gap-1 rounded border text-xs ${
                    brush === 'erase'
                      ? 'border-red-400/50 bg-red-500/15 text-red-200'
                      : 'border-white/10 bg-[#0D0F14] text-zinc-300 hover:border-white/20'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span>Erase</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearKingsOnly}
                  title="Keep kings only"
                  className="flex h-8 items-center justify-center gap-1 rounded border border-white/10 bg-[#0D0F14] text-xs text-zinc-300 hover:border-white/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetStart}
                  title="Starting position"
                  className="flex h-8 items-center justify-center gap-1 rounded border border-white/10 bg-[#0D0F14] text-xs text-zinc-300 hover:border-white/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Start</span>
                </button>
              </div>

              {/* Side to Move */}
              <div>
                <div className="mb-1 text-[11px] font-medium text-zinc-400">Side to Move</div>
                <div className="grid grid-cols-2 gap-1 rounded bg-[#0B0D11] p-1">
                  <button
                    type="button"
                    onClick={() => setTurn('w')}
                    className={`rounded py-1 text-xs font-medium ${
                      turn === 'w' ? 'bg-[#1D2230] text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    White
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurn('b')}
                    className={`rounded py-1 text-xs font-medium ${
                      turn === 'b' ? 'bg-[#1D2230] text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    Black
                  </button>
                </div>
              </div>

              {/* Castling Rights */}
              <div>
                <div className="mb-1 text-[11px] font-medium text-zinc-400">Castling Rights</div>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {(
                    [
                      { key: 'K', label: 'White O-O' },
                      { key: 'Q', label: 'White O-O-O' },
                      { key: 'k', label: 'Black O-O' },
                      { key: 'q', label: 'Black O-O-O' },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center gap-1.5 rounded border border-white/10 bg-[#0D0F14] px-2 py-1 text-[11px] text-zinc-300"
                    >
                      <input
                        type="checkbox"
                        checked={castling[item.key]}
                        onChange={(e) =>
                          setCastling((prev) => ({ ...prev, [item.key]: e.target.checked }))
                        }
                        className="accent-teal-400"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-white/10 bg-[#0D0F14] text-xs text-zinc-300 hover:bg-white/[0.04]"
              >
                <FlipVertical2 className="h-3.5 w-3.5" />
                <span>Flip Editor Board</span>
              </button>
            </div>
          </div>

          {/* Live FEN Preview + Validation */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-400">FEN String</label>
            <input
              type="text"
              value={currentFen}
              onChange={(e) => handleLoadManualFen(e.target.value)}
              className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-teal-400/50"
            />
            {!validation.valid && (
              <div className="flex items-center gap-1.5 text-xs text-red-400">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>{validation.reason}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.08] bg-[#0D0F14] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
          >
            Cancel
          </button>
          {onPlayFromFen && (
            <button
              type="button"
              disabled={!validation.valid}
              onClick={() => onPlayFromFen(currentFen)}
              className="rounded border border-teal-400/40 bg-teal-500/15 px-3 py-1.5 text-xs font-medium text-teal-200 hover:bg-teal-500/25 disabled:opacity-40"
            >
              Play vs Stockfish
            </button>
          )}
          <button
            type="button"
            disabled={!validation.valid}
            onClick={() => onApplyFen(currentFen)}
            className="flex items-center gap-1.5 rounded bg-teal-500 px-4 py-1.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Load Position</span>
          </button>
        </div>
      </div>
    </div>
  );
};
