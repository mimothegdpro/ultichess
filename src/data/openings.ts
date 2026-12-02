import { Chess } from 'chess.js';

export interface OpeningEntry {
  eco: string;
  name: string;
  moves: string[];
  description: string;
}

export const CURATED_OPENINGS: OpeningEntry[] = [
  { eco: 'C50', name: 'Italian Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], description: 'Classical open game targeting f7 and central control.' },
  { eco: 'C53', name: 'Italian Game: Classical Variation (Giuoco Piano)', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4'], description: 'White builds a classical pawn center with c3 and d4.' },
  { eco: 'C55', name: 'Italian Game: Two Knights Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], description: 'Sharp counterattacking defense aiming for d5.' },
  { eco: 'C60', name: 'Ruy Lopez (Spanish Opening)', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], description: 'Enduring strategic pressure against e5 and the c6 knight.' },
  { eco: 'C65', name: 'Ruy Lopez: Berlin Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'], description: 'Ultra-solid grandmaster defense leading to technical endgames.' },
  { eco: 'C78', name: 'Ruy Lopez: Morphy Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O'], description: 'The main classical battleground of the Spanish Opening.' },
  { eco: 'C42', name: 'Petrov Defense', moves: ['e4', 'e5', 'Nf3', 'Nf6'], description: 'Symmetrical counterattack on the e4 pawn.' },
  { eco: 'C44', name: 'Scotch Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], description: 'Immediate central confrontation on move three.' },
  { eco: 'C41', name: 'Philidor Defense', moves: ['e4', 'e5', 'Nf3', 'd6'], description: 'Solid pawn chain defending e5 while keeping flexibility.' },
  { eco: 'C30', name: 'King\'s Gambit', moves: ['e4', 'e5', 'f4'], description: 'Romantic pawn sacrifice for rapid development and f-file pressure.' },
  { eco: 'C25', name: 'Vienna Game', moves: ['e4', 'e5', 'Nc3'], description: 'Flexible setup preparing f4 or Bc4 without committing Nf3 early.' },
  { eco: 'B20', name: 'Sicilian Defense', moves: ['e4', 'c5'], description: 'Asymmetrical counterattacking defense fighting for the d4 square.' },
  { eco: 'B22', name: 'Sicilian Defense: Alapin Variation', moves: ['e4', 'c5', 'c3'], description: 'Anti-Sicilian aiming for a broad d4 center.' },
  { eco: 'B23', name: 'Sicilian Defense: Closed Sicilian', moves: ['e4', 'c5', 'Nc3'], description: 'Positional kingside buildup avoiding main Open Sicilian theory.' },
  { eco: 'B30', name: 'Sicilian Defense: Rossolimo Variation', moves: ['e4', 'c5', 'Nf3', 'Nc6', 'Bb5'], description: 'Positional pin seeking structural imbalances.' },
  { eco: 'B33', name: 'Sicilian Defense: Sveshnikov Variation', moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5'], description: 'Dynamic, aggressive fight for dark squares and piece activity.' },
  { eco: 'B54', name: 'Sicilian Defense: Open Sicilian', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4'], description: 'Rich asymmetrical open battleground.' },
  { eco: 'B70', name: 'Sicilian Defense: Dragon Variation', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6'], description: 'Fianchetto bishop firing down the h8-a1 diagonal.' },
  { eco: 'B90', name: 'Sicilian Defense: Najdorf Variation', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'], description: 'The Cadillac of chess openings; endlessly sharp and flexible.' },
  { eco: 'C00', name: 'French Defense', moves: ['e4', 'e6'], description: 'Resilient structure preparing ...d5 to challenge White\'s center.' },
  { eco: 'C02', name: 'French Defense: Advance Variation', moves: ['e4', 'e6', 'd4', 'd5', 'e5'], description: 'Space advantage for White vs. c5/f6 counterplay for Black.' },
  { eco: 'C11', name: 'French Defense: Classical Variation', moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6'], description: 'Central tension with active piece play.' },
  { eco: 'C15', name: 'French Defense: Winawer Variation', moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4'], description: 'Sharp structural battle with doubled c-pawns and dark-square play.' },
  { eco: 'B10', name: 'Caro-Kann Defense', moves: ['e4', 'c6'], description: 'Solid defense preparing ...d5 while keeping the c8 bishop free.' },
  { eco: 'B12', name: 'Caro-Kann Defense: Advance Variation', moves: ['e4', 'c6', 'd4', 'd5', 'e5'], description: 'White claims space; Black develops ...Bf5 outside the pawn chain.' },
  { eco: 'B18', name: 'Caro-Kann Defense: Classical Variation', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'], description: 'Harmonious development and rock-solid endgame structure.' },
  { eco: 'B01', name: 'Scandinavian Defense', moves: ['e4', 'd5'], description: 'Immediate central challenge forcing resolution on d5.' },
  { eco: 'B06', name: 'Modern Defense', moves: ['e4', 'g6'], description: 'Hypermodern flank setup striking the center later.' },
  { eco: 'B07', name: 'Pirc Defense', moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6'], description: 'Counterattacking hypermodern setup inviting White to overextend.' },
  { eco: 'B02', name: 'Alekhine Defense', moves: ['e4', 'Nf6'], description: 'Provoking White\'s center pawns forward to undermine them.' },
  { eco: 'D00', name: 'Queen\'s Pawn Game', moves: ['d4', 'd5'], description: 'Direct symmetrical contest for central squares.' },
  { eco: 'D02', name: 'London System', moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4'], description: 'Dependable pyramid setup with dark-square bishop outside the chain.' },
  { eco: 'D06', name: 'Queen\'s Gambit', moves: ['d4', 'd5', 'c4'], description: 'Classic flank wing-pawn offer to deflect Black\'s center.' },
  { eco: 'D10', name: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6'], description: 'Supports d5 solidly while preserving the light-squared bishop.' },
  { eco: 'D30', name: 'Queen\'s Gambit Declined', moves: ['d4', 'd5', 'c4', 'e6'], description: 'Classical defense maintaining the d5 anchor.' },
  { eco: 'D37', name: 'Queen\'s Gambit Declined: Classical', moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3'], description: 'Mainline strategic struggle in the Queen\'s Gambit.' },
  { eco: 'D20', name: 'Queen\'s Gambit Accepted', moves: ['d4', 'd5', 'c4', 'dxc4'], description: 'Black relinquishes the center temporarily for active piece play.' },
  { eco: 'D80', name: 'Grunfeld Defense', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5'], description: 'Hypermodern counterattack against White\'s broad pawn center.' },
  { eco: 'E20', name: 'Nimzo-Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], description: 'Control of e4 and structural pressure via the b4 pin.' },
  { eco: 'E12', name: 'Queen\'s Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6'], description: 'Hypermodern control of e4 and dark squares via ...Bb7.' },
  { eco: 'E00', name: 'Catalan Opening', moves: ['d4', 'Nf6', 'c4', 'e6', 'g3'], description: 'Combines Queen\'s Gambit pressure with a powerful g2 fianchetto.' },
  { eco: 'E60', name: 'King\'s Indian Defense', moves: ['d4', 'Nf6', 'c4', 'g6'], description: 'Dynamic kingside counterattack after allowing White central space.' },
  { eco: 'E90', name: 'King\'s Indian Defense: Classical Variation', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2'], description: 'Sharp opposite-wing attacks: White on the queenside, Black on the kingside.' },
  { eco: 'A60', name: 'Benoni Defense', moves: ['d4', 'Nf6', 'c4', 'c5', 'd5'], description: 'Imbalanced pawn structure favoring Black\'s queenside majority.' },
  { eco: 'A57', name: 'Benko Gambit', moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5'], description: 'Positional wing-pawn sacrifice for long-term open files.' },
  { eco: 'A80', name: 'Dutch Defense', moves: ['d4', 'f5'], description: 'Asymmetrical fight for e4 and kingside attacking chances.' },
  { eco: 'A10', name: 'English Opening', moves: ['c4'], description: 'Flexible flank opening controlling d5 from the side.' },
  { eco: 'A20', name: 'English Opening: Reversed Sicilian', moves: ['c4', 'e5'], description: 'White plays a Sicilian Defense with an extra tempo.' },
  { eco: 'A04', name: 'Reti Opening', moves: ['Nf3', 'd5', 'c4'], description: 'Hypermodern control over central light squares.' },
  { eco: 'A00', name: 'Bird Opening', moves: ['f4'], description: 'Flank opening clamping down on e5.' },
  { eco: 'C50', name: 'Italian Game: Fried Liver / Evans Gambit Setup', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4'], description: 'Evans Gambit: classic pawn sacrifice for rapid central momentum.' },
  { eco: 'C20', name: 'King\'s Pawn Opening', moves: ['e4', 'e5'], description: 'Open game with rapid piece development.' },
  { eco: 'D00', name: 'Queen\'s Pawn Opening: Colle System', moves: ['d4', 'd5', 'Nf3', 'Nf6', 'e3'], description: 'Compact setup preparing an eventual e4 break.' },
];

export interface OpeningNodeIndex {
  fenKey: string;
  eco: string;
  name: string;
  description: string;
  depth: number;
}

const fenIndex = new Map<string, OpeningNodeIndex>();

function normalizeFenPosition(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

function buildOpeningIndex(): void {
  if (fenIndex.size > 0) return;
  for (const entry of CURATED_OPENINGS) {
    const chess = new Chess();
    let valid = true;
    for (const san of entry.moves) {
      try {
        chess.move(san);
      } catch {
        valid = false;
        break;
      }
    }
    if (valid) {
      const key = normalizeFenPosition(chess.fen());
      const existing = fenIndex.get(key);
      if (!existing || entry.moves.length >= existing.depth) {
        fenIndex.set(key, {
          fenKey: key,
          eco: entry.eco,
          name: entry.name,
          description: entry.description,
          depth: entry.moves.length,
        });
      }
    }
  }
}

export function identifyOpeningByMoves(movesSan: string[]): { eco: string; name: string; description: string; bookPly: number } {
  buildOpeningIndex();
  const chess = new Chess();
  let bestMatch: { eco: string; name: string; description: string; bookPly: number } = {
    eco: 'A00',
    name: 'Starting Position',
    description: 'Initial chess position.',
    bookPly: 0,
  };

  for (let i = 0; i < movesSan.length && i < 24; i++) {
    try {
      chess.move(movesSan[i]);
      const match = fenIndex.get(normalizeFenPosition(chess.fen()));
      if (match) {
        bestMatch = {
          eco: match.eco,
          name: match.name,
          description: match.description,
          bookPly: i + 1,
        };
      }
    } catch {
      break;
    }
  }

  return bestMatch;
}

export function identifyOpeningByFen(fen: string): { eco: string; name: string; description: string } | null {
  buildOpeningIndex();
  const match = fenIndex.get(normalizeFenPosition(fen));
  if (!match) return null;
  return { eco: match.eco, name: match.name, description: match.description };
}

export function getBookNextMoves(fen: string): Array<{ san: string; uci: string; resultingName: string; eco: string }> {
  buildOpeningIndex();
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  const results: Array<{ san: string; uci: string; resultingName: string; eco: string }> = [];
  const seen = new Set<string>();

  for (const entry of CURATED_OPENINGS) {
    const sim = new Chess();
    for (let i = 0; i < entry.moves.length; i++) {
      if (normalizeFenPosition(sim.fen()) === normalizeFenPosition(fen)) {
        const nextSan = entry.moves[i];
        const moveObj = legal.find((m) => m.san === nextSan);
        if (moveObj && !seen.has(moveObj.san)) {
          seen.add(moveObj.san);
          results.push({
            san: moveObj.san,
            uci: `${moveObj.from}${moveObj.to}${moveObj.promotion ?? ''}`,
            resultingName: entry.name,
            eco: entry.eco,
          });
        }
        break;
      }
      try {
        sim.move(entry.moves[i]);
      } catch {
        break;
      }
    }
  }
  return results;
}
