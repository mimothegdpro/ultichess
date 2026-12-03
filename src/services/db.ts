import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type {
  ClosedTabEntry,
  EngineConfig,
  GameCollection,
  GameReviewReport,
  PuzzleItem,
  PuzzleStats,
  RepertoireLine,
  StoredGame,
  StudioSettings,
  WorkspaceTab,
} from '../types/chess';
import { DEFAULT_ENGINE_CONFIG } from './stockfishService';
import { buildSampleGames } from '../data/sampleGames';

export const DEFAULT_SETTINGS: StudioSettings = {
  boardTheme: 'slate',
  pieceTheme: 'cburnett',
  waterRippleEnabled: true,
  rippleAccent: 'teal',
  soundEnabled: true,
  soundVolume: 80,
  showCoordinates: true,
  showEvalBar: true,
  showClassificationBadges: true,
  showMoveHints: true,
  premovesEnabled: true,
  autoQueen: false,
  confirmResign: true,
  moveInputMode: 'both',
  animationSpeed: 'normal',
  showLegalMoves: true,
  highlightLastMove: true,
  aiSkillLevel: 'Intermediate (1000-1600)',
  keyboardShortcutsEnabled: true,
  reviewDepth: 12,
};

export const DEFAULT_PUZZLE_STATS: PuzzleStats = {
  rating: 1400,
  streak: 0,
  bestStreak: 0,
  rushBestScore: 0,
  visionBestScore: 0,
  solvedIds: [],
  history: [],
};

interface ChessStudioDBSchema extends DBSchema {
  games: {
    key: string;
    value: StoredGame;
    indexes: {
      'by-collection': string;
      'by-date': string;
      'by-eco': string;
    };
  };
  collections: {
    key: string;
    value: GameCollection;
  };
  customPuzzles: {
    key: string;
    value: PuzzleItem;
  };
  repertoire: {
    key: string;
    value: RepertoireLine;
    indexes: {
      'by-side': 'white' | 'black';
    };
  };
  reviews: {
    key: string;
    value: GameReviewReport;
  };
  kv: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<ChessStudioDBSchema>> | null = null;

async function getDb(): Promise<IDBPDatabase<ChessStudioDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ChessStudioDBSchema>('chess_studio_db_v1', 1, {
      upgrade(db) {
        const gamesStore = db.createObjectStore('games', { keyPath: 'id' });
        gamesStore.createIndex('by-collection', 'collectionId');
        gamesStore.createIndex('by-date', 'date');
        gamesStore.createIndex('by-eco', 'eco');

        db.createObjectStore('collections', { keyPath: 'id' });
        db.createObjectStore('customPuzzles', { keyPath: 'id' });

        const repStore = db.createObjectStore('repertoire', { keyPath: 'id' });
        repStore.createIndex('by-side', 'side');

        db.createObjectStore('reviews', { keyPath: 'id' });
        db.createObjectStore('kv');
      },
    });
  }
  return dbPromise;
}

export async function initializeStudioDatabase(): Promise<void> {
  const db = await getDb();
  const initialized = await db.get('kv', 'seeded_v1');
  if (!initialized) {
    const collections: GameCollection[] = [
      {
        id: 'col_classics',
        name: 'Classic Masterpieces',
        description: 'Historical master games included for analysis and review.',
        createdAt: Date.now(),
      },
      {
        id: 'col_personal',
        name: 'My Games',
        description: 'Imported and analyzed personal games.',
        createdAt: Date.now(),
      },
    ];
    for (const c of collections) {
      await db.put('collections', c);
    }

    const sampleGames = buildSampleGames();
    for (const g of sampleGames) {
      await db.put('games', g);
    }

    const starterRepertoire: RepertoireLine[] = [
      {
        id: 'rep_italian_giuoco',
        side: 'white',
        name: 'Italian Game: Giuoco Piano',
        eco: 'C53',
        movesSan: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4'],
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2BPP3/2P2N2/PP3PPP/RNBQK2R b KQkq - 0 5',
        notes: 'Aim for a classic center with c3 and d4, contesting e5 and opening lines for the c1 bishop.',
        easeFactor: 2.5,
        intervalDays: 1,
        nextReviewAt: Date.now(),
        attempts: 0,
        correct: 0,
        createdAt: Date.now(),
      },
      {
        id: 'rep_caro_classical',
        side: 'black',
        name: 'Caro-Kann: Classical Variation',
        eco: 'B18',
        movesSan: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'],
        fen: 'rn1qkbnr/pp2pppp/2p5/5b2/3PN3/8/PPP2PPP/R1BQKBNR w KQkq - 1 5',
        notes: 'Develop the light-squared bishop cleanly to f5 before playing ...e6.',
        easeFactor: 2.5,
        intervalDays: 1,
        nextReviewAt: Date.now(),
        attempts: 0,
        correct: 0,
        createdAt: Date.now(),
      },
    ];
    for (const line of starterRepertoire) {
      await db.put('repertoire', line);
    }

    await db.put('kv', true, 'seeded_v1');
  }
}

export async function loadSettings(): Promise<StudioSettings> {
  const db = await getDb();
  const saved = (await db.get('kv', 'studio_settings')) as Partial<StudioSettings> | undefined;
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export async function saveSettings(settings: StudioSettings): Promise<void> {
  const db = await getDb();
  await db.put('kv', settings, 'studio_settings');
}

export async function loadDefaultEngineConfig(): Promise<EngineConfig> {
  const db = await getDb();
  const saved = (await db.get('kv', 'default_engine_config')) as Partial<EngineConfig> | undefined;
  return { ...DEFAULT_ENGINE_CONFIG, ...(saved || {}) };
}

export async function saveDefaultEngineConfig(config: EngineConfig): Promise<void> {
  const db = await getDb();
  await db.put('kv', config, 'default_engine_config');
}

export async function loadWorkspaceTabs(): Promise<{
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  closedTabs: ClosedTabEntry[];
} | null> {
  const db = await getDb();
  const data = (await db.get('kv', 'workspace_tabs')) as
    | { tabs: WorkspaceTab[]; activeTabId: string | null; closedTabs: ClosedTabEntry[] }
    | undefined;
  return data || null;
}

export async function saveWorkspaceTabs(
  tabs: WorkspaceTab[],
  activeTabId: string | null,
  closedTabs: ClosedTabEntry[]
): Promise<void> {
  const db = await getDb();
  // Strip transient live engine lines only if huge, keep recent state intact
  await db.put('kv', { tabs, activeTabId, closedTabs: closedTabs.slice(0, 12) }, 'workspace_tabs');
}

export async function getAllGames(): Promise<StoredGame[]> {
  const db = await getDb();
  const list = await db.getAll('games');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveGame(game: StoredGame): Promise<void> {
  const db = await getDb();
  await db.put('games', game);
}

export async function deleteGame(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('games', id);
}

export async function getAllCollections(): Promise<GameCollection[]> {
  const db = await getDb();
  const list = await db.getAll('collections');
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveCollection(col: GameCollection): Promise<void> {
  const db = await getDb();
  await db.put('collections', col);
}

export async function deleteCollection(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('collections', id);
}

export async function getAllReviews(): Promise<GameReviewReport[]> {
  const db = await getDb();
  const list = await db.getAll('reviews');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveReviewReport(report: GameReviewReport): Promise<void> {
  const db = await getDb();
  await db.put('reviews', report);
}

export async function getPuzzleStats(): Promise<PuzzleStats> {
  const db = await getDb();
  const saved = (await db.get('kv', 'puzzle_stats')) as Partial<PuzzleStats> | undefined;
  return { ...DEFAULT_PUZZLE_STATS, ...(saved || {}) };
}

export async function savePuzzleStats(stats: PuzzleStats): Promise<void> {
  const db = await getDb();
  await db.put('kv', stats, 'puzzle_stats');
}

export async function getCustomPuzzles(): Promise<PuzzleItem[]> {
  const db = await getDb();
  return db.getAll('customPuzzles');
}

export async function saveCustomPuzzle(puzzle: PuzzleItem): Promise<void> {
  const db = await getDb();
  await db.put('customPuzzles', puzzle);
}

export async function deleteCustomPuzzle(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('customPuzzles', id);
}

export async function getAllRepertoireLines(): Promise<RepertoireLine[]> {
  const db = await getDb();
  const list = await db.getAll('repertoire');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveRepertoireLine(line: RepertoireLine): Promise<void> {
  const db = await getDb();
  await db.put('repertoire', line);
}

export async function deleteRepertoireLine(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('repertoire', id);
}

export async function exportEntireDatabaseJson(): Promise<string> {
  const db = await getDb();
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    games: await db.getAll('games'),
    collections: await db.getAll('collections'),
    repertoire: await db.getAll('repertoire'),
    customPuzzles: await db.getAll('customPuzzles'),
    reviews: await db.getAll('reviews'),
    settings: await loadSettings(),
    puzzleStats: await getPuzzleStats(),
  };
  return JSON.stringify(payload, null, 2);
}

export async function importDatabaseJson(jsonText: string): Promise<{ gamesImported: number; linesImported: number }> {
  const db = await getDb();
  const parsed = JSON.parse(jsonText) as {
    games?: StoredGame[];
    collections?: GameCollection[];
    repertoire?: RepertoireLine[];
    customPuzzles?: PuzzleItem[];
    reviews?: GameReviewReport[];
  };
  let gamesImported = 0;
  let linesImported = 0;

  if (Array.isArray(parsed.collections)) {
    for (const c of parsed.collections) {
      if (c && c.id && c.name) await db.put('collections', c);
    }
  }
  if (Array.isArray(parsed.games)) {
    for (const g of parsed.games) {
      if (g && g.id && g.pgn) {
        await db.put('games', g);
        gamesImported++;
      }
    }
  }
  if (Array.isArray(parsed.repertoire)) {
    for (const r of parsed.repertoire) {
      if (r && r.id && Array.isArray(r.movesSan)) {
        await db.put('repertoire', r);
        linesImported++;
      }
    }
  }
  if (Array.isArray(parsed.customPuzzles)) {
    for (const p of parsed.customPuzzles) {
      if (p && p.id && p.fen) await db.put('customPuzzles', p);
    }
  }
  if (Array.isArray(parsed.reviews)) {
    for (const rev of parsed.reviews) {
      if (rev && rev.id) await db.put('reviews', rev);
    }
  }

  return { gamesImported, linesImported };
}

export async function clearAllStudioData(): Promise<void> {
  const db = await getDb();
  await Promise.all([
    db.clear('games'),
    db.clear('collections'),
    db.clear('customPuzzles'),
    db.clear('repertoire'),
    db.clear('reviews'),
    db.clear('kv'),
  ]);
  await initializeStudioDatabase();
}
