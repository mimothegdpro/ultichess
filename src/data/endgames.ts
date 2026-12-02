export type EndgameCategory = 'Rook' | 'Pawn' | 'Minor Piece' | 'Queen' | 'Study';
export type EndgameGoal = 'win' | 'draw';

export interface EndgameScenario {
  id: string;
  title: string;
  category: EndgameCategory;
  goal: EndgameGoal;
  difficulty: 'Fundamental' | 'Club' | 'Master';
  playerColor: 'w' | 'b';
  fen: string;
  goalSummary: string;
  keyIdea: string;
}

export const ENDGAME_SCENARIOS: EndgameScenario[] = [
  {
    id: 'eg_lucena',
    title: 'Lucena Position — Building the Bridge',
    category: 'Rook',
    goal: 'win',
    difficulty: 'Club',
    playerColor: 'w',
    fen: '1K6/1P1k4/8/8/8/8/r7/3R4 w - - 0 1',
    goalSummary: 'Win as White by promoting the b7 pawn.',
    keyIdea: 'Cut off the Black king on the d-file or lift your rook to the 4th rank to shield your king from vertical checks.',
  },
  {
    id: 'eg_philidor',
    title: 'Philidor 3rd-Rank Rook Defense',
    category: 'Rook',
    goal: 'draw',
    difficulty: 'Club',
    playerColor: 'b',
    fen: '4k3/8/8/4P3/4K3/8/R7/4r3 b - - 0 1',
    goalSummary: 'Hold a draw as Black against White’s extra central pawn.',
    keyIdea: 'Post your rook passively on the 6th rank to deny the White king entry; only switch to back-rank checks once the pawn reaches e6.',
  },
  {
    id: 'eg_vancura',
    title: 'Vancura Defense (Rook vs Rook + a-Pawn)',
    category: 'Rook',
    goal: 'draw',
    difficulty: 'Master',
    playerColor: 'b',
    fen: 'R7/P4k2/8/8/8/8/r5K1/8 b - - 0 1',
    goalSummary: 'Hold a draw as Black when White’s pawn has reached a7.',
    keyIdea: 'Attack the a7 pawn laterally from behind or the side rather than checking from below, tying the White rook down.',
  },
  {
    id: 'eg_opposition',
    title: 'Key Squares & King Opposition',
    category: 'Pawn',
    goal: 'win',
    difficulty: 'Fundamental',
    playerColor: 'w',
    fen: '8/8/4k3/8/4P3/4K3/8/8 w - - 0 1',
    goalSummary: 'Win as White by escorting the e-pawn to promotion.',
    keyIdea: 'Lead with your King, not the pawn! Claim direct opposition on the 5th/6th rank to seize the key squares d6, e6, f6.',
  },
  {
    id: 'eg_reti',
    title: 'Réti Endgame Study (1921)',
    category: 'Study',
    goal: 'draw',
    difficulty: 'Master',
    playerColor: 'w',
    fen: '7K/8/k1P5/7p/8/8/8/8 w - - 0 1',
    goalSummary: 'Hold the draw as White despite trailing two tempos in the race.',
    keyIdea: 'March diagonally toward the center (Kg7-f6-e5) so your king simultaneously threatens to catch the h-pawn and support c6-c7.',
  },
  {
    id: 'eg_saavedra',
    title: 'Saavedra Study — Underpromotion to Rook',
    category: 'Study',
    goal: 'win',
    difficulty: 'Master',
    playerColor: 'w',
    fen: '8/2P5/8/8/3r4/8/2K5/k7 w - - 0 1',
    goalSummary: 'Win cleanly as White against the stubborn Black rook.',
    keyIdea: 'Watch out for stalemate traps when Black sacrifices the rook; choose c8=R when needed and cut the king down on the b-file.',
  },
  {
    id: 'eg_queen_vs_cpawn',
    title: 'Queen vs 7th-Rank c-Pawn',
    category: 'Queen',
    goal: 'win',
    difficulty: 'Club',
    playerColor: 'w',
    fen: '8/8/8/8/4Q3/8/2p5/1k1K4 w - - 0 1',
    goalSummary: 'Convert the Queen vs Bishop-file pawn advantage as White.',
    keyIdea: 'Give checks to force the Black king onto c1 in front of its pawn, creating a free tempo to bring the White king closer.',
  },
  {
    id: 'eg_bishop_knight',
    title: 'Bishop & Knight Checkmate',
    category: 'Minor Piece',
    goal: 'win',
    difficulty: 'Master',
    playerColor: 'w',
    fen: '8/8/8/3k4/8/3KB3/3N4/8 w - - 0 1',
    goalSummary: 'Deliver forced checkmate inside the 50-move rule as White.',
    keyIdea: 'Drive the Black king into a corner matching your dark-squared bishop (a1 or h8) using the W-maneuver with your knight.',
  },
  {
    id: 'eg_queen_vs_rook',
    title: 'Queen vs Rook Endgame Technique',
    category: 'Queen',
    goal: 'win',
    difficulty: 'Master',
    playerColor: 'w',
    fen: '4k3/4r3/8/8/8/8/4Q3/4K3 w - - 0 1',
    goalSummary: 'Separate the Black king and rook and convert Queen vs Rook.',
    keyIdea: 'Force the enemy pieces to the edge of the board and use triangulation and double-attack checks on the rook.',
  },
  {
    id: 'eg_rb_vs_r_draw',
    title: 'Rook vs Rook (f + h Pawns Cut-Off)',
    category: 'Rook',
    goal: 'draw',
    difficulty: 'Club',
    playerColor: 'b',
    fen: '8/8/6pk/7p/5K2/7R/5r2/8 b - - 0 1',
    goalSummary: 'Convert as Black or verify rook technique with connected kingside pawns.',
    keyIdea: 'Use your king actively alongside rook checks behind the pawns to avoid letting the defending king blockade f5.',
  },
];
