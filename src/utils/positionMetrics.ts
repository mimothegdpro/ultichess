import { Chess, type Square } from 'chess.js';

export interface PositionMetrics {
  whiteMobility: number;
  blackMobility: number;
  centerControlWhite: number;
  centerControlBlack: number;
  whiteDoubledPawns: number;
  blackDoubledPawns: number;
  whiteIsolatedPawns: number;
  blackIsolatedPawns: number;
  whiteKingShield: number;
  blackKingShield: number;
  pawnCountWhite: number;
  pawnCountBlack: number;
}

const CENTER_SQUARES: Square[] = ['d4', 'e4', 'd5', 'e5'];

const EMPTY_METRICS: PositionMetrics = {
  whiteMobility: 0,
  blackMobility: 0,
  centerControlWhite: 0,
  centerControlBlack: 0,
  whiteDoubledPawns: 0,
  blackDoubledPawns: 0,
  whiteIsolatedPawns: 0,
  blackIsolatedPawns: 0,
  whiteKingShield: 0,
  blackKingShield: 0,
  pawnCountWhite: 0,
  pawnCountBlack: 0,
};

function countMobilityForColor(fen: string, color: 'w' | 'b'): number {
  try {
    const parts = fen.split(' ');
    if (parts.length < 4) return 0;
    if (parts[1] === color) {
      return new Chess(fen).moves().length;
    }
    const flipped = [parts[0], color, parts[2], '-', parts[4] || '0', parts[5] || '1'].join(' ');
    const c = new Chess(flipped);
    return c.moves().length;
  } catch {
    return 0;
  }
}

export function getPositionMetrics(fen: string): PositionMetrics {
  try {
    const chess = new Chess(fen);
    const board = chess.board();

    const whitePawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];
    const blackPawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];
    let whiteKingPos: { r: number; f: number } | null = null;
    let blackKingPos: { r: number; f: number } | null = null;
    let pawnCountWhite = 0;
    let pawnCountBlack = 0;

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        if (piece.type === 'p') {
          if (piece.color === 'w') {
            whitePawnFiles[f] += 1;
            pawnCountWhite += 1;
          } else {
            blackPawnFiles[f] += 1;
            pawnCountBlack += 1;
          }
        } else if (piece.type === 'k') {
          if (piece.color === 'w') whiteKingPos = { r, f };
          else blackKingPos = { r, f };
        }
      }
    }

    let whiteDoubledPawns = 0;
    let blackDoubledPawns = 0;
    let whiteIsolatedPawns = 0;
    let blackIsolatedPawns = 0;

    for (let f = 0; f < 8; f++) {
      if (whitePawnFiles[f] > 1) whiteDoubledPawns += whitePawnFiles[f] - 1;
      if (blackPawnFiles[f] > 1) blackDoubledPawns += blackPawnFiles[f] - 1;

      if (whitePawnFiles[f] > 0) {
        const hasNeighbor = (f > 0 && whitePawnFiles[f - 1] > 0) || (f < 7 && whitePawnFiles[f + 1] > 0);
        if (!hasNeighbor) whiteIsolatedPawns += whitePawnFiles[f];
      }
      if (blackPawnFiles[f] > 0) {
        const hasNeighbor = (f > 0 && blackPawnFiles[f - 1] > 0) || (f < 7 && blackPawnFiles[f + 1] > 0);
        if (!hasNeighbor) blackIsolatedPawns += blackPawnFiles[f];
      }
    }

    let centerControlWhite = 0;
    let centerControlBlack = 0;
    for (const sq of CENTER_SQUARES) {
      centerControlWhite += chess.attackers(sq, 'w').length;
      centerControlBlack += chess.attackers(sq, 'b').length;
    }

    // King pawn shield: friendly pawns in the 1–2 ranks ahead of king on adjacent files
    let whiteKingShield = 0;
    if (whiteKingPos) {
      for (let df = -1; df <= 1; df++) {
        const nf = whiteKingPos.f + df;
        if (nf < 0 || nf > 7) continue;
        for (const dr of [-1, -2]) {
          const nr = whiteKingPos.r + dr;
          if (nr >= 0 && nr < 8 && board[nr][nf]?.type === 'p' && board[nr][nf]?.color === 'w') {
            whiteKingShield += 1;
          }
        }
      }
    }

    let blackKingShield = 0;
    if (blackKingPos) {
      for (let df = -1; df <= 1; df++) {
        const nf = blackKingPos.f + df;
        if (nf < 0 || nf > 7) continue;
        for (const dr of [1, 2]) {
          const nr = blackKingPos.r + dr;
          if (nr >= 0 && nr < 8 && board[nr][nf]?.type === 'p' && board[nr][nf]?.color === 'b') {
            blackKingShield += 1;
          }
        }
      }
    }

    return {
      whiteMobility: countMobilityForColor(fen, 'w'),
      blackMobility: countMobilityForColor(fen, 'b'),
      centerControlWhite,
      centerControlBlack,
      whiteDoubledPawns,
      blackDoubledPawns,
      whiteIsolatedPawns,
      blackIsolatedPawns,
      whiteKingShield,
      blackKingShield,
      pawnCountWhite,
      pawnCountBlack,
    };
  } catch {
    return EMPTY_METRICS;
  }
}
