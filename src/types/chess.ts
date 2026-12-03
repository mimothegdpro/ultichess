export type WorkspaceSection =
  | 'home'
  | 'play'
  | 'online'
  | 'analysis'
  | 'review'
  | 'puzzles'
  | 'endgames'
  | 'repertoire'
  | 'explorer'
  | 'library'
  | 'search'
  | 'helper'
  | 'engines'
  | 'databases'
  | 'settings';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'book';

export interface EngineEvalSnapshot {
  cp: number | null;
  mate: number | null;
  depth: number;
  bestMoveUci?: string;
  bestMoveSan?: string;
  secondBestCp?: number | null;
  secondBestMate?: number | null;
}

export interface MoveNode {
  id: string;
  parentId: string | null;
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  flags?: string;
  fen: string;
  comment?: string;
  nags?: number[];
  classification?: MoveClassification;
  classificationReason?: string;
  eval?: EngineEvalSnapshot;
  childrenIds: string[];
}

export interface MoveTree {
  rootId: string;
  nodes: Record<string, MoveNode>;
  headers: Record<string, string>;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  seldepth: number;
  nodes: number;
  nps: number;
  scoreCp: number | null;
  scoreMate: number | null;
  scoreText: string;
  pvUci: string[];
  pvSan: string[];
}

export interface EngineConfig {
  id: string;
  name: string;
  hashMb: number;
  multiPv: number;
  depthLimit: number;
  limitStrength: boolean;
  uciElo: number;
  skillLevel: number;
  showBestMoveArrow: boolean;
  showThreatArrow: boolean;
  autoAnalyze: boolean;
}

export interface WorkspaceTab {
  id: string;
  title: string;
  section: WorkspaceSection;
  tree: MoveTree;
  currentNodeId: string;
  orientation: 'white' | 'black';
  engineRunning: boolean;
  engineConfig: EngineConfig;
  engineLines: EngineLine[];
  linkedGameId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ClosedTabEntry {
  tab: WorkspaceTab;
  closedAt: number;
}

export type BoardThemeId = 'slate' | 'walnut' | 'emerald' | 'midnight' | 'obsidian' | 'tournament' | 'rosewood';
export type PieceThemeId = 'cburnett' | 'ivory-onyx' | 'studio-mono';
export type RippleAccentId = 'teal' | 'amber' | 'ice';
export type MoveInputMode = 'both' | 'drag' | 'click';
export type AnimationSpeedId = 'none' | 'fast' | 'normal' | 'smooth';

export interface StudioSettings {
  boardTheme: BoardThemeId;
  pieceTheme: PieceThemeId;
  waterRippleEnabled: boolean;
  rippleAccent: RippleAccentId;
  soundEnabled: boolean;
  soundVolume: number;
  showCoordinates: boolean;
  showEvalBar: boolean;
  showClassificationBadges: boolean;
  showMoveHints: boolean;
  premovesEnabled: boolean;
  autoQueen: boolean;
  confirmResign: boolean;
  moveInputMode: MoveInputMode;
  animationSpeed: AnimationSpeedId;
  showLegalMoves: boolean;
  highlightLastMove: boolean;
  aiSkillLevel: 'Beginner (<1000)' | 'Intermediate (1000-1600)' | 'Advanced (1600-2100)' | 'Master (2100+)';
  keyboardShortcutsEnabled: boolean;
  reviewDepth: number;
}

export interface StoredGame {
  id: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  date: string;
  event: string;
  eco: string;
  opening: string;
  pgn: string;
  collectionId: string;
  fens: string[];
  reviewed: boolean;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  createdAt: number;
}

export interface GameCollection {
  id: string;
  name: string;
  description: string;
  createdAt: number;
}

export interface ReviewMoveSummary {
  ply: number;
  nodeId: string;
  san: string;
  color: 'w' | 'b';
  fenBefore: string;
  fenAfter: string;
  evalBeforeCp: number | null;
  evalBeforeMate: number | null;
  evalAfterCp: number | null;
  evalAfterMate: number | null;
  bestMoveUci?: string;
  bestMoveSan?: string;
  classification: MoveClassification;
  classificationReason: string;
  accuracy: number;
  winPctDrop: number;
  isCritical: boolean;
}

export interface GameReviewReport {
  id: string;
  gameId?: string;
  title: string;
  white: string;
  black: string;
  result: string;
  eco: string;
  opening: string;
  depth: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteCounts: Record<MoveClassification, number>;
  blackCounts: Record<MoveClassification, number>;
  moves: ReviewMoveSummary[];
  criticalMoments: ReviewMoveSummary[];
  createdAt: number;
}

export interface PuzzleItem {
  id: string;
  title: string;
  fen: string;
  movesUci: string[];
  rating: number;
  themes: string[];
  description: string;
  isDaily?: boolean;
  isCustom?: boolean;
  alternativeFirstMoves?: string[];
}

export interface PuzzleStats {
  rating: number;
  streak: number;
  bestStreak: number;
  rushBestScore?: number;
  visionBestScore?: number;
  solvedIds: string[];
  history: Array<{
    puzzleId: string;
    title: string;
    rating: number;
    solved: boolean;
    ratingDelta: number;
    timestamp: number;
  }>;
}

export interface RepertoireLine {
  id: string;
  side: 'white' | 'black';
  name: string;
  eco: string;
  movesSan: string[];
  fen: string;
  notes: string;
  easeFactor: number;
  intervalDays: number;
  nextReviewAt: number;
  attempts: number;
  correct: number;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  fenContext?: string;
}
