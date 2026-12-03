import { Chess } from 'chess.js';
import type { MoveClassification } from '../types/chess';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3.1,
  r: 5,
  q: 9,
  k: 0,
};

export function cpToWhiteWinPercent(cp: number | null, mate: number | null): number {
  if (mate !== null) {
    return mate > 0 ? 100 : 0;
  }
  if (cp === null) return 50;
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function getPlayerWinPercent(whiteCp: number | null, whiteMate: number | null, color: 'w' | 'b'): number {
  const whitePct = cpToWhiteWinPercent(whiteCp, whiteMate);
  return color === 'w' ? whitePct : 100 - whitePct;
}

export function formatScoreText(whiteCp: number | null, whiteMate: number | null): string {
  if (whiteMate !== null) {
    return whiteMate > 0 ? `M${whiteMate}` : `-M${Math.abs(whiteMate)}`;
  }
  if (whiteCp === null) return '0.0';
  const pawns = whiteCp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function computeMaterialByColor(fen: string): { w: number; b: number } {
  const chess = new Chess(fen);
  const board = chess.board();
  let w = 0;
  let b = 0;
  for (const row of board) {
    for (const sq of row) {
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] ?? 0;
      if (sq.color === 'w') w += val;
      else b += val;
    }
  }
  return { w, b };
}

function isMoveASacrifice(fenBefore: string, fenAfter: string, uci: string, moverColor: 'w' | 'b'): { sacrificed: boolean; pieceName: string; targetSquare: string } {
  const chessAfter = new Chess(fenAfter);
  const toSquare = uci.slice(2, 4);
  const pieceOnDest = chessAfter.get(toSquare as Parameters<Chess['get']>[0]);
  if (!pieceOnDest || pieceOnDest.type === 'p' || pieceOnDest.type === 'k') {
    return { sacrificed: false, pieceName: '', targetSquare: toSquare };
  }

  const matBefore = computeMaterialByColor(fenBefore);
  const matAfter = computeMaterialByColor(fenAfter);
  const moverBefore = moverColor === 'w' ? matBefore.w : matBefore.b;
  const oppBefore = moverColor === 'w' ? matBefore.b : matBefore.w;
  const moverAfter = moverColor === 'w' ? matAfter.w : matAfter.b;
  const oppAfter = moverColor === 'w' ? matAfter.b : matAfter.w;

  const netCaptureGain = (oppBefore - oppAfter) - (moverBefore - moverAfter);
  const movedValue = PIECE_VALUES[pieceOnDest.type] ?? 0;

  // Check if opponent has any legal capture on the destination square
  const oppResponses = chessAfter.moves({ verbose: true });
  const capturesOnDest = oppResponses.filter((m) => m.to === toSquare);

  if (capturesOnDest.length === 0) {
    return { sacrificed: false, pieceName: '', targetSquare: toSquare };
  }

  // Find the lowest-value opponent piece that can capture on destination
  let minAttackerVal = 99;
  for (const cap of capturesOnDest) {
    const capVal = PIECE_VALUES[cap.piece] ?? 9;
    if (capVal < minAttackerVal) minAttackerVal = capVal;
  }

  // If moving piece is worth more than captured material + 1.5, OR opponent can take with lesser piece
  // or take it cleanly when it's not recapturable for equal value
  const chessSim = new Chess(fenAfter);
  const bestCapture = capturesOnDest.sort((a, b) => (PIECE_VALUES[a.piece] ?? 9) - (PIECE_VALUES[b.piece] ?? 9))[0];
  let losesMaterialAfterRecapture = false;
  if (bestCapture) {
    chessSim.move(bestCapture);
    const recaptures = chessSim.moves({ verbose: true }).filter((m) => m.to === toSquare);
    if (recaptures.length === 0 && movedValue - netCaptureGain >= 2.5) {
      losesMaterialAfterRecapture = true;
    } else if (minAttackerVal < movedValue - 0.5 && movedValue - minAttackerVal >= 1.5) {
      losesMaterialAfterRecapture = true;
    }
  }

  const pieceNames: Record<string, string> = {
    n: 'Knight',
    b: 'Bishop',
    r: 'Rook',
    q: 'Queen',
  };

  return {
    sacrificed: losesMaterialAfterRecapture,
    pieceName: pieceNames[pieceOnDest.type] || 'Piece',
    targetSquare: toSquare,
  };
}

export interface ClassificationInput {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  playedSan: string;
  color: 'w' | 'b';
  isBook: boolean;
  bestMoveUci?: string;
  bestMoveSan?: string;
  evalBeforeWhiteCp: number | null;
  evalBeforeWhiteMate: number | null;
  evalAfterWhiteCp: number | null;
  evalAfterWhiteMate: number | null;
  secondBestWhiteCp?: number | null;
  secondBestWhiteMate?: number | null;
}

export interface ClassificationResult {
  classification: MoveClassification;
  reason: string;
  winPctDrop: number;
  accuracy: number;
}

export function moveWinDropToAccuracy(winPctDrop: number): number {
  const drop = Math.max(0, winPctDrop);
  const raw = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

export function classifyPlayedMove(input: ClassificationInput): ClassificationResult {
  const {
    fenBefore,
    fenAfter,
    playedUci,
    playedSan,
    color,
    isBook,
    bestMoveUci,
    bestMoveSan,
    evalBeforeWhiteCp,
    evalBeforeWhiteMate,
    evalAfterWhiteCp,
    evalAfterWhiteMate,
    secondBestWhiteCp,
    secondBestWhiteMate,
  } = input;

  if (isBook) {
    return {
      classification: 'book',
      reason: `${playedSan} follows established opening theory.`,
      winPctDrop: 0,
      accuracy: 100,
    };
  }

  const winBefore = getPlayerWinPercent(evalBeforeWhiteCp, evalBeforeWhiteMate, color);
  const winAfter = getPlayerWinPercent(evalAfterWhiteCp, evalAfterWhiteMate, color);
  const winPctDrop = Math.max(0, winBefore - winAfter);
  const accuracy = moveWinDropToAccuracy(winPctDrop);

  const isTopMove = bestMoveUci ? playedUci === bestMoveUci : winPctDrop <= 1.2;
  const evalAfterLabel = formatScoreText(evalAfterWhiteCp, evalAfterWhiteMate);

  // Check for Brilliant (!!)
  // Criteria:
  // 1. Move is top or near-top engine choice (winPctDrop <= 2.5)
  // 2. Involves a genuine piece sacrifice onto an attacked square
  // 3. Position after move is not losing (winAfter >= 42%) and wasn't already completely trivial mate-in-1
  const alreadyWinningTrivially = evalBeforeWhiteMate !== null && ((color === 'w' && evalBeforeWhiteMate === 1) || (color === 'b' && evalBeforeWhiteMate === -1));
  if (winPctDrop <= 2.5 && winAfter >= 42 && !alreadyWinningTrivially) {
    const sac = isMoveASacrifice(fenBefore, fenAfter, playedUci, color);
    if (sac.sacrificed) {
      return {
        classification: 'brilliant',
        reason: `${playedSan} sacrifices the ${sac.pieceName} on ${sac.targetSquare} while preserving a ${evalAfterLabel} evaluation — a sharp tactical sacrifice approved by Stockfish.`,
        winPctDrop,
        accuracy: Math.max(98, accuracy),
      };
    }
  }

  // Check for Great (!)
  // Criteria: Top engine choice where the 2nd best alternative loses >= 11% win probability,
  // or finds the only move that keeps equality/advantage in a critical position
  if (isTopMove && secondBestWhiteCp !== undefined) {
    const secondWin = getPlayerWinPercent(secondBestWhiteCp ?? null, secondBestWhiteMate ?? null, color);
    const gap = winAfter - secondWin;
    if (gap >= 11 && winAfter >= 45) {
      return {
        classification: 'great',
        reason: `${playedSan} is the unique critical move (${evalAfterLabel}); the second-best continuation drops ${gap.toFixed(1)}% winning chances.`,
        winPctDrop,
        accuracy: Math.max(97, accuracy),
      };
    }
  }

  if (isTopMove || winPctDrop <= 1.5) {
    return {
      classification: 'best',
      reason: `${playedSan} matches Stockfish's top choice (${evalAfterLabel}).`,
      winPctDrop,
      accuracy,
    };
  }

  if (winPctDrop <= 4.5) {
    return {
      classification: 'excellent',
      reason: `${playedSan} keeps nearly full advantage (only ${winPctDrop.toFixed(1)}% win-chance difference vs ${bestMoveSan || 'best'}).`,
      winPctDrop,
      accuracy,
    };
  }

  if (winPctDrop <= 9.5) {
    return {
      classification: 'good',
      reason: `${playedSan} is a solid practical move (${winPctDrop.toFixed(1)}% win-chance loss vs ${bestMoveSan || 'engine line'}).`,
      winPctDrop,
      accuracy,
    };
  }

  if (winPctDrop <= 16) {
    return {
      classification: 'inaccuracy',
      reason: `${playedSan} concedes ${winPctDrop.toFixed(1)}% winning chances. ${bestMoveSan ? `${bestMoveSan} was more accurate.` : ''}`.trim(),
      winPctDrop,
      accuracy,
    };
  }

  if (winPctDrop <= 26) {
    return {
      classification: 'mistake',
      reason: `${playedSan} loses ${winPctDrop.toFixed(1)}% winning chances (eval shifts to ${evalAfterLabel}). ${bestMoveSan ? `${bestMoveSan} kept control.` : ''}`.trim(),
      winPctDrop,
      accuracy,
    };
  }

  return {
    classification: 'blunder',
    reason: `${playedSan} drops ${winPctDrop.toFixed(1)}% winning chances, swinging evaluation to ${evalAfterLabel}. ${bestMoveSan ? `${bestMoveSan} was required.` : ''}`.trim(),
    winPctDrop,
    accuracy,
  };
}

export const CLASSIFICATION_META: Record<
  MoveClassification,
  { label: string; symbol: string; color: string; bg: string; border: string }
> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.14)',
    border: 'rgba(45, 212, 191, 0.35)',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#60A5FA',
    bg: 'rgba(96, 165, 250, 0.14)',
    border: 'rgba(96, 165, 250, 0.35)',
  },
  best: {
    label: 'Best',
    symbol: '*',
    color: '#34D399',
    bg: 'rgba(52, 211, 153, 0.12)',
    border: 'rgba(52, 211, 153, 0.3)',
  },
  excellent: {
    label: 'Excellent',
    symbol: '+',
    color: '#6EE7B7',
    bg: 'rgba(110, 231, 183, 0.1)',
    border: 'rgba(110, 231, 183, 0.25)',
  },
  good: {
    label: 'Good',
    symbol: '·',
    color: '#A1A1AA',
    bg: 'rgba(161, 161, 170, 0.1)',
    border: 'rgba(161, 161, 170, 0.2)',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#FBBF24',
    bg: 'rgba(251, 191, 36, 0.12)',
    border: 'rgba(251, 191, 36, 0.32)',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#FB923C',
    bg: 'rgba(251, 146, 60, 0.14)',
    border: 'rgba(251, 146, 60, 0.35)',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#F87171',
    bg: 'rgba(248, 113, 113, 0.15)',
    border: 'rgba(248, 113, 113, 0.38)',
  },
  book: {
    label: 'Book',
    symbol: 'B',
    color: '#C084FC',
    bg: 'rgba(192, 132, 252, 0.12)',
    border: 'rgba(192, 132, 252, 0.28)',
  },
};
