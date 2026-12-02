import { Chess } from 'chess.js';

export type PieceTypeCode = 'q' | 'r' | 'b' | 'n' | 'p';

export interface MaterialSummary {
  /** Captured black pieces shown on White's bar (White captured these) */
  capturedByWhite: Array<{ type: PieceTypeCode; glyph: string }>;
  /** Captured white pieces shown on Black's bar (Black captured these) */
  capturedByBlack: Array<{ type: PieceTypeCode; glyph: string }>;
  /** White material advantage in pawns (positive = White up, negative = Black up) */
  whiteAdvantage: number;
  whiteMaterial: number;
  blackMaterial: number;
}

const PIECE_VALUES: Record<PieceTypeCode, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

const START_COUNTS: Record<PieceTypeCode, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const PIECE_ORDER: PieceTypeCode[] = ['q', 'r', 'b', 'n', 'p'];

const GLYPHS_WHITE: Record<PieceTypeCode, string> = {
  q: '♕',
  r: '♖',
  b: '♗',
  n: '♘',
  p: '♙',
};

const GLYPHS_BLACK: Record<PieceTypeCode, string> = {
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
};

export function getMaterialSummary(fen: string): MaterialSummary {
  const whiteCounts: Record<PieceTypeCode, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const blackCounts: Record<PieceTypeCode, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };

  try {
    const chess = new Chess(fen);
    const board = chess.board();
    for (const row of board) {
      for (const sq of row) {
        if (!sq || sq.type === 'k') continue;
        const t = sq.type as PieceTypeCode;
        if (sq.color === 'w') whiteCounts[t] += 1;
        else blackCounts[t] += 1;
      }
    }
  } catch {
    return {
      capturedByWhite: [],
      capturedByBlack: [],
      whiteAdvantage: 0,
      whiteMaterial: 39,
      blackMaterial: 39,
    };
  }

  let whiteMaterial = 0;
  let blackMaterial = 0;
  const capturedByWhite: Array<{ type: PieceTypeCode; glyph: string }> = [];
  const capturedByBlack: Array<{ type: PieceTypeCode; glyph: string }> = [];

  for (const t of PIECE_ORDER) {
    whiteMaterial += whiteCounts[t] * PIECE_VALUES[t];
    blackMaterial += blackCounts[t] * PIECE_VALUES[t];

    const missingBlack = Math.max(0, START_COUNTS[t] - blackCounts[t]);
    for (let i = 0; i < missingBlack; i++) {
      capturedByWhite.push({ type: t, glyph: GLYPHS_BLACK[t] });
    }

    const missingWhite = Math.max(0, START_COUNTS[t] - whiteCounts[t]);
    for (let i = 0; i < missingWhite; i++) {
      capturedByBlack.push({ type: t, glyph: GLYPHS_WHITE[t] });
    }
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteMaterial - blackMaterial,
    whiteMaterial,
    blackMaterial,
  };
}
