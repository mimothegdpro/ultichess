import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type {
  ChatMessage,
  ClosedTabEntry,
  EngineConfig,
  EngineLine,
  GameCollection,
  GameReviewReport,
  MoveTree,
  PuzzleItem,
  PuzzleStats,
  RepertoireLine,
  StoredGame,
  StudioSettings,
  WorkspaceSection,
  WorkspaceTab,
} from './types/chess';
import {
  clearAllStudioData,
  DEFAULT_PUZZLE_STATS,
  DEFAULT_SETTINGS,
  deleteCollection,
  deleteCustomPuzzle,
  deleteGame,
  deleteRepertoireLine,
  getAllCollections,
  getAllGames,
  getAllRepertoireLines,
  getAllReviews,
  getCustomPuzzles,
  getPuzzleStats,
  initializeStudioDatabase,
  loadDefaultEngineConfig,
  loadSettings,
  loadWorkspaceTabs,
  saveCollection,
  saveCustomPuzzle,
  saveDefaultEngineConfig,
  saveGame,
  savePuzzleStats,
  saveRepertoireLine,
  saveReviewReport,
  saveSettings,
  saveWorkspaceTabs,
} from './services/db';
import { analysisEngine, DEFAULT_ENGINE_CONFIG } from './services/stockfishService';
import {
  addMoveToTree,
  createTreeFromFen,
  exportTreeToPgn,
  getEndOfMainlineFrom,
  getMainline,
  importPgnToTree,
  INITIAL_FEN,
} from './utils/chessTree';
import { identifyOpeningByMoves } from './data/openings';
import { playChessSound } from './utils/sound';
import { Sidebar } from './components/layout/Sidebar';
import { WorkspaceTabBar } from './components/layout/WorkspaceTabBar';
import { AnalysisWorkspace } from './components/analysis/AnalysisWorkspace';
import { GameReviewWorkspace } from './components/review/GameReviewWorkspace';
import { PuzzleCenterWorkspace } from './components/puzzles/PuzzleCenterWorkspace';
import { EndgameTrainerWorkspace } from './components/endgames/EndgameTrainerWorkspace';
import { OpeningRepertoireWorkspace } from './components/openings/OpeningRepertoireWorkspace';
import { OpeningExplorerWorkspace } from './components/openings/OpeningExplorerWorkspace';
import { GameLibraryWorkspace } from './components/library/GameLibraryWorkspace';
import { PositionSearchWorkspace } from './components/search/PositionSearchWorkspace';
import { ChessHelperPanel } from './components/helper/ChessHelperPanel';
import { HomeDashboard } from './components/home/HomeDashboard';
import { PlayVsStockfishWorkspace } from './components/play/PlayVsStockfishWorkspace';
import { Online1v1Workspace } from './components/online/Online1v1Workspace';
import { EngineManagerWorkspace } from './components/system/EngineManagerWorkspace';
import { DatabaseManagerWorkspace } from './components/system/DatabaseManagerWorkspace';
import { SettingsWorkspace } from './components/system/SettingsWorkspace';

function createAnalysisTab(indexNum: number, engineConfig: EngineConfig, title?: string): WorkspaceTab {
  const tree = createTreeFromFen(INITIAL_FEN);
  return {
    id: `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: title || `Analysis ${indexNum}`,
    section: 'analysis',
    tree,
    currentNodeId: tree.rootId,
    orientation: 'white',
    engineRunning: false,
    engineConfig: { ...engineConfig },
    engineLines: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('analysis');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1360 : false
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [helperDrawerOpen, setHelperDrawerOpen] = useState(false);

  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [defaultEngineConfig, setDefaultEngineConfig] = useState<EngineConfig>(DEFAULT_ENGINE_CONFIG);
  const [engineName, setEngineName] = useState<string>('Stockfish 19 Lite WASM');

  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => [createAnalysisTab(1, DEFAULT_ENGINE_CONFIG)]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [closedTabs, setClosedTabs] = useState<ClosedTabEntry[]>([]);

  const [games, setGames] = useState<StoredGame[]>([]);
  const [collections, setCollections] = useState<GameCollection[]>([]);
  const [reviews, setReviews] = useState<GameReviewReport[]>([]);
  const [puzzleStats, setPuzzleStats] = useState<PuzzleStats>(DEFAULT_PUZZLE_STATS);
  const [customPuzzles, setCustomPuzzles] = useState<PuzzleItem[]>([]);
  const [repertoireLines, setRepertoireLines] = useState<RepertoireLine[]>([]);

  const [pendingReviewPgn, setPendingReviewPgn] = useState<string | null>(null);
  const [pendingPlayFen, setPendingPlayFen] = useState<string | null>(null);
  const [pendingOnlineRoom, setPendingOnlineRoom] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const code = new URLSearchParams(window.location.search).get('room');
    return code ? code.trim().toUpperCase() : null;
  });

  useEffect(() => {
    if (pendingOnlineRoom) {
      setActiveSection('online');
    }
  }, [pendingOnlineRoom]);

  // Gemini Chess Helper state
  const [helperMessages, setHelperMessages] = useState<ChatMessage[]>([]);
  const [helperLoading, setHelperLoading] = useState(false);
  const [helperError, setHelperError] = useState<string | null>(null);
  const [helperOverrideContext, setHelperOverrideContext] = useState<{
    fen?: string;
    extra?: string;
    puzzleContext?: { themes: string[]; rating: number; hintStep: number };
  } | null>(null);

  const tabCounterRef = useRef(2);

  const refreshLibraryData = useCallback(async () => {
    const [g, cols, revs, pStats, cPuz, reps] = await Promise.all([
      getAllGames(),
      getAllCollections(),
      getAllReviews(),
      getPuzzleStats(),
      getCustomPuzzles(),
      getAllRepertoireLines(),
    ]);
    setGames(g);
    setCollections(cols);
    setReviews(revs);
    setPuzzleStats(pStats);
    setCustomPuzzles(cPuz);
    setRepertoireLines(reps);
  }, []);

  // Boot sequence: IndexedDB + Stockfish WASM
  useEffect(() => {
    let mounted = true;
    (async () => {
      await initializeStudioDatabase();
      const [loadedSettings, loadedEng, savedTabs] = await Promise.all([
        loadSettings(),
        loadDefaultEngineConfig(),
        loadWorkspaceTabs(),
      ]);
      if (!mounted) return;

      setSettings(loadedSettings);
      setDefaultEngineConfig(loadedEng);

      if (savedTabs && savedTabs.tabs.length > 0) {
        // Restore saved tabs with engine paused on boot so user explicitly controls search
        const restored = savedTabs.tabs.map((t) => ({ ...t, engineRunning: false }));
        setTabs(restored);
        setActiveTabId(
          savedTabs.activeTabId && restored.some((t) => t.id === savedTabs.activeTabId)
            ? savedTabs.activeTabId
            : restored[0].id
        );
        setClosedTabs(savedTabs.closedTabs || []);
        tabCounterRef.current = restored.length + 1;
      } else {
        const initialTab = createAnalysisTab(1, loadedEng);
        setTabs([initialTab]);
        setActiveTabId(initialTab.id);
      }

      await refreshLibraryData();
      if (mounted) setReady(true);

      // Warm up Stockfish WASM worker in background
      analysisEngine
        .init()
        .then((name) => {
          if (mounted && name) setEngineName(name);
        })
        .catch(() => {});
    })();

    return () => {
      mounted = false;
    };
  }, [refreshLibraryData]);

  // Persist tabs to IndexedDB whenever they change
  useEffect(() => {
    if (!ready || tabs.length === 0) return;
    const timer = window.setTimeout(() => {
      void saveWorkspaceTabs(tabs, activeTabId, closedTabs);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [ready, tabs, activeTabId, closedTabs]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const activeNode = useMemo(() => {
    if (!activeTab) return null;
    return activeTab.tree.nodes[activeTab.currentNodeId] || activeTab.tree.nodes[activeTab.tree.rootId];
  }, [activeTab]);

  // Sync Stockfish WASM analysis with active tab's position & running state
  const activeTabFen = activeNode?.fen || INITIAL_FEN;
  const activeEngineRunning = Boolean(activeTab?.engineRunning) && activeSection === 'analysis';
  const activeEngineConfig = activeTab?.engineConfig || defaultEngineConfig;
  const activeTabKey = activeTab?.id || '';

  useEffect(() => {
    if (!ready || !activeTabKey) return;
    if (!activeEngineRunning) {
      analysisEngine.stop();
      return;
    }

    const targetTabId = activeTabKey;
    const targetNodeId = activeTab?.currentNodeId;
    void analysisEngine.analyzePosition(activeTabFen, activeEngineConfig, (lines: EngineLine[], bestMove?: string) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== targetTabId) return t;
          // Store latest eval snapshot on the analyzed node
          const top = lines[0];
          const node = targetNodeId ? t.tree.nodes[targetNodeId] : undefined;
          const nextNodes =
            top && node
              ? {
                  ...t.tree.nodes,
                  [node.id]: {
                    ...node,
                    eval: {
                      cp: top.scoreCp,
                      mate: top.scoreMate,
                      depth: top.depth,
                      bestMoveUci: bestMove || top.pvUci[0],
                    },
                  },
                }
              : t.tree.nodes;

          return {
            ...t,
            engineLines: lines,
            tree: nextNodes === t.tree.nodes ? t.tree : { ...t.tree, nodes: nextNodes },
          };
        })
      );
    });
  }, [
    ready,
    activeTabKey,
    activeTabFen,
    activeEngineRunning,
    activeEngineConfig.multiPv,
    activeEngineConfig.depthLimit,
    activeEngineConfig.hashMb,
    activeEngineConfig.skillLevel,
    activeEngineConfig.limitStrength,
    activeEngineConfig.uciElo,
    activeTab?.currentNodeId,
  ]);

  const updateActiveTab = useCallback(
    (updater: (prev: WorkspaceTab) => WorkspaceTab) => {
      if (!activeTab) return;
      const targetId = activeTab.id;
      setTabs((prev) =>
        prev.map((t) => (t.id === targetId ? { ...updater(t), updatedAt: Date.now() } : t))
      );
    },
    [activeTab]
  );

  const handlePlayMoveOnActiveTab = useCallback(
    (move: { from: string; to: string; promotion?: string }) => {
      if (!activeTab) return;
      const res = addMoveToTree(activeTab.tree, activeTab.currentNodeId, move);
      if (!res) return;

      const c = new Chess(res.node.fen);
      const isCastle = Boolean(res.node.flags?.includes('k') || res.node.flags?.includes('q'));
      playChessSound(
        c.inCheck()
          ? 'check'
          : isCastle
            ? 'castle'
            : res.node.promotion
              ? 'promote'
              : res.node.captured
                ? 'capture'
                : 'move',
        settings.soundEnabled,
        settings.soundVolume
      );

      updateActiveTab((prev) => ({
        ...prev,
        tree: res.tree,
        currentNodeId: res.node.id,
        engineLines: [],
      }));
    },
    [activeTab, settings.soundEnabled, settings.soundVolume, updateActiveTab]
  );

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      updateActiveTab((prev) => {
        const node = prev.tree.nodes[nodeId];
        if (!node) return prev;
        if (nodeId !== prev.currentNodeId && nodeId !== prev.tree.rootId) {
          playChessSound(node.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
        }
        return {
          ...prev,
          currentNodeId: nodeId,
          engineLines: [],
        };
      });
    },
    [settings.soundEnabled, settings.soundVolume, updateActiveTab]
  );

  const handleNewTab = useCallback(
    (title?: string, tree?: MoveTree, targetNodeId?: string) => {
      const num = tabCounterRef.current++;
      const newTab = createAnalysisTab(num, defaultEngineConfig, title);
      if (tree) {
        newTab.tree = tree;
        newTab.currentNodeId = targetNodeId || tree.rootId;
      }
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
      setActiveSection('analysis');
    },
    [defaultEngineConfig]
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === tabId);
        if (idx === -1) return prev;
        const closing = prev[idx];
        setClosedTabs((closed) => [{ tab: closing, closedAt: Date.now() }, ...closed].slice(0, 12));
        const nextTabs = prev.filter((t) => t.id !== tabId);
        if (activeTabId === tabId) {
          const fallback = nextTabs[Math.max(0, idx - 1)] || nextTabs[0];
          setActiveTabId(fallback.id);
        }
        return nextTabs;
      });
    },
    [activeTabId]
  );

  const handleReopenClosedTab = useCallback((index: number = 0) => {
    setClosedTabs((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const restored: WorkspaceTab = {
        ...target.tab,
        engineRunning: false,
        updatedAt: Date.now(),
      };
      setTabs((cur) => [...cur, restored]);
      setActiveTabId(restored.id);
      setActiveSection('analysis');
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    if (!settings.keyboardShortcutsEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleNewTab();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleReopenClosedTab(0);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        if (activeTab && tabs.length > 1) handleCloseTab(activeTab.id);
        return;
      }

      if (activeSection === 'analysis' && activeTab && activeNode) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (activeNode.parentId) handleSelectNode(activeNode.parentId);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (activeNode.childrenIds[0]) handleSelectNode(activeNode.childrenIds[0]);
        } else if (e.key === 'Home') {
          e.preventDefault();
          handleSelectNode(activeTab.tree.rootId);
        } else if (e.key === 'End') {
          e.preventDefault();
          handleSelectNode(getEndOfMainlineFrom(activeTab.tree, activeNode.id));
        } else if (e.key.toLowerCase() === 'f') {
          e.preventDefault();
          updateActiveTab((prev) => ({
            ...prev,
            orientation: prev.orientation === 'white' ? 'black' : 'white',
          }));
        } else if (e.key === ' ') {
          e.preventDefault();
          updateActiveTab((prev) => ({ ...prev, engineRunning: !prev.engineRunning }));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    settings.keyboardShortcutsEnabled,
    activeSection,
    activeTab,
    activeNode,
    tabs.length,
    handleNewTab,
    handleCloseTab,
    handleReopenClosedTab,
    handleSelectNode,
    updateActiveTab,
  ]);

  const handleUpdateSettings = useCallback((updates: Partial<StudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...updates };
      void saveSettings(next);
      return next;
    });
  }, []);

  const handleOpenGameInAnalysis = useCallback(
    (pgn: string, title: string, targetPly?: number) => {
      try {
        const parsed = importPgnToTree(pgn);
        const mainline = getMainline(parsed.tree);
        let nodeId = parsed.tree.rootId;
        if (typeof targetPly === 'number' && targetPly > 0) {
          nodeId = mainline[targetPly - 1]?.id || parsed.lastNodeId;
        }
        handleNewTab(title, parsed.tree, nodeId);
      } catch {
        handleNewTab(title);
      }
    },
    [handleNewTab]
  );

  const handleSendToReview = useCallback((pgn: string) => {
    setPendingReviewPgn(pgn);
    setActiveSection('review');
  }, []);

  const handleSaveTreeToLibrary = useCallback(
    async (tree: MoveTree) => {
      const mainline = getMainline(tree);
      const op = identifyOpeningByMoves(mainline.map((m) => m.san));
      const h = tree.headers;
      const pgn = exportTreeToPgn(tree);
      const fens = [tree.nodes[tree.rootId].fen, ...mainline.map((m) => m.fen)];
      const result = (
        h.Result === '1-0' || h.Result === '0-1' || h.Result === '1/2-1/2' ? h.Result : '*'
      ) as StoredGame['result'];
      const game: StoredGame = {
        id: `game_${Date.now().toString(36)}`,
        white: h.White || 'White',
        black: h.Black || 'Black',
        result,
        date: h.Date || new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
        event: h.Event || 'Analysis Session',
        eco: h.ECO || op.eco,
        opening: h.Opening || op.name,
        pgn,
        collectionId: collections[1]?.id || collections[0]?.id || 'col_personal',
        fens,
        reviewed: false,
        createdAt: Date.now(),
      };
      await saveGame(game);
      await refreshLibraryData();
    },
    [collections, refreshLibraryData]
  );

  const sendGeminiMessage = useCallback(
    async (
      text: string,
      override?: {
        fen?: string;
        extra?: string;
        puzzleContext?: { themes: string[]; rating: number; hintStep: number };
      }
    ) => {
      const ctx = override || helperOverrideContext;
      const targetFen = ctx?.fen || activeTabFen;
      const userMsg: ChatMessage = {
        id: `msg_${Date.now().toString(36)}_u`,
        role: 'user',
        text,
        timestamp: Date.now(),
        fenContext: targetFen,
      };
      const nextHistory = [...helperMessages, userMsg];
      setHelperMessages(nextHistory);
      setHelperLoading(true);
      setHelperError(null);

      try {
        const res = await fetch('/api/chess-helper', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: ctx?.extra ? `${text}\n\nAdditional context: ${ctx.extra}` : text,
            fen: targetFen,
            pgn: activeTab ? exportTreeToPgn(activeTab.tree) : '',
            lastMoveSan: activeNode && activeNode.id !== activeTab?.tree.rootId ? activeNode.san : undefined,
            classification: activeNode?.classification,
            classificationReason: activeNode?.classificationReason,
            skillLevel: settings.aiSkillLevel,
            mode: activeSection,
            engineEval: activeTab?.engineLines[0]?.scoreText,
            engineDepth: activeTab?.engineLines[0]?.depth,
            engineLines: (activeTab?.engineLines || []).map((l) => ({
              multipv: l.multipv,
              scoreText: l.scoreText,
              pvSan: l.pvSan,
            })),
            puzzleContext: ctx?.puzzleContext,
            history: helperMessages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          }),
        });

        const data = (await res.json()) as { reply?: string; error?: string };
        if (!res.ok || !data.reply) {
          throw new Error(data.error || `Request failed with status ${res.status}`);
        }

        const aiMsg: ChatMessage = {
          id: `msg_${Date.now().toString(36)}_a`,
          role: 'model',
          text: data.reply,
          timestamp: Date.now(),
          fenContext: targetFen,
        };
        setHelperMessages((prev) => [...prev, aiMsg]);
      } catch (err: unknown) {
        setHelperError(
          err instanceof Error ? err.message : 'Unable to reach Gemini Chess Helper.'
        );
      } finally {
        setHelperLoading(false);
      }
    },
    [activeNode, activeSection, activeTab, activeTabFen, helperMessages, helperOverrideContext, settings.aiSkillLevel]
  );

  const openGeminiWithPrompt = useCallback(
    (
      prompt: string,
      fen?: string,
      extra?: string,
      puzzleContext?: { themes: string[]; rating: number; hintStep: number }
    ) => {
      const ctx = { fen, extra, puzzleContext };
      setHelperOverrideContext(ctx);
      if (activeSection !== 'helper') {
        setHelperDrawerOpen(true);
      }
      void sendGeminiMessage(prompt, ctx);
    },
    [activeSection, sendGeminiMessage]
  );

  if (!ready || !activeTab) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-[#0A0B0E] text-zinc-300">
        <div className="text-center space-y-2 px-4">
          <div className="font-display text-lg font-semibold text-zinc-100">Chess Studio</div>
          <div className="font-mono text-xs text-zinc-500">Initializing workspace and local database...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#0A0B0E] text-zinc-100">
      <Sidebar
        activeSection={activeSection}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (sec === 'helper') setHelperDrawerOpen(false);
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <WorkspaceTabBar
          tabs={tabs}
          activeTabId={activeTab.id}
          closedTabs={closedTabs}
          helperOpen={helperDrawerOpen}
          soundEnabled={settings.soundEnabled}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onSelectTab={(id) => {
            setActiveTabId(id);
            setActiveSection('analysis');
          }}
          onNewTab={() => handleNewTab()}
          onCloseTab={handleCloseTab}
          onRenameTab={(id, title) =>
            setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)))
          }
          onReopenClosedTab={handleReopenClosedTab}
          onToggleHelper={() => {
            if (activeSection === 'helper') {
              setActiveSection('analysis');
            } else {
              setHelperDrawerOpen((o) => !o);
            }
          }}
          onToggleSound={() => handleUpdateSettings({ soundEnabled: !settings.soundEnabled })}
        />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <main className="min-w-0 flex-1 overflow-hidden">
            {activeSection === 'home' && (
              <HomeDashboard
                tabs={tabs}
                games={games}
                reviews={reviews}
                puzzleStats={puzzleStats}
                repertoireLines={repertoireLines}
                onNavigate={setActiveSection}
                onSelectTab={(id) => {
                  setActiveTabId(id);
                  setActiveSection('analysis');
                }}
                onNewAnalysisTab={() => handleNewTab()}
                onOpenGameInAnalysis={handleOpenGameInAnalysis}
                onOpenGameInReview={handleSendToReview}
              />
            )}

            {activeSection === 'play' && (
              <PlayVsStockfishWorkspace
                settings={settings}
                engineName={engineName}
                pendingFen={pendingPlayFen}
                onConsumePendingFen={() => setPendingPlayFen(null)}
                onUpdateSettings={handleUpdateSettings}
                onOpenInAnalysis={handleOpenGameInAnalysis}
                onOpenInReview={handleSendToReview}
                onSaveToLibrary={handleSaveTreeToLibrary}
              />
            )}

            {activeSection === 'online' && (
              <Online1v1Workspace
                settings={settings}
                initialRoomCode={pendingOnlineRoom}
                onConsumeInitialRoomCode={() => setPendingOnlineRoom(null)}
                onUpdateSettings={handleUpdateSettings}
                onOpenInAnalysis={handleOpenGameInAnalysis}
                onOpenInReview={handleSendToReview}
                onSaveToLibrary={handleSaveTreeToLibrary}
              />
            )}

            {activeSection === 'analysis' && (
              <AnalysisWorkspace
                tab={activeTab}
                settings={settings}
                engineName={engineName}
                onUpdateTab={updateActiveTab}
                onUpdateSettings={handleUpdateSettings}
                onPlayMove={handlePlayMoveOnActiveTab}
                onSelectNode={handleSelectNode}
                onToggleEngine={() =>
                  updateActiveTab((prev) => ({ ...prev, engineRunning: !prev.engineRunning }))
                }
                onUpdateEngineConfig={(updates) =>
                  updateActiveTab((prev) => ({
                    ...prev,
                    engineConfig: { ...prev.engineConfig, ...updates },
                  }))
                }
                onToggleWaterRipple={() =>
                  handleUpdateSettings({ waterRippleEnabled: !settings.waterRippleEnabled })
                }
                onSaveToLibrary={handleSaveTreeToLibrary}
                onSendToReview={handleSendToReview}
                onPlayFromFen={(fen) => {
                  setPendingPlayFen(fen);
                  setActiveSection('play');
                }}
                onAskGemini={(prompt) => openGeminiWithPrompt(prompt, activeTabFen)}
              />
            )}

            {activeSection === 'review' && (
              <GameReviewWorkspace
                settings={settings}
                games={games}
                reviews={reviews}
                pendingPgn={pendingReviewPgn}
                onConsumePendingPgn={() => setPendingReviewPgn(null)}
                onSaveReview={async (report) => {
                  await saveReviewReport(report);
                  await refreshLibraryData();
                }}
                onOpenInAnalysis={handleOpenGameInAnalysis}
                onAskGemini={(prompt, fen, extra) => openGeminiWithPrompt(prompt, fen, extra)}
              />
            )}

            {activeSection === 'puzzles' && (
              <PuzzleCenterWorkspace
                settings={settings}
                stats={puzzleStats}
                customPuzzles={customPuzzles}
                onUpdateStats={async (next) => {
                  setPuzzleStats(next);
                  await savePuzzleStats(next);
                }}
                onSaveCustomPuzzle={async (p) => {
                  await saveCustomPuzzle(p);
                  await refreshLibraryData();
                }}
                onDeleteCustomPuzzle={async (id) => {
                  await deleteCustomPuzzle(id);
                  await refreshLibraryData();
                }}
                onAskGeminiPuzzle={(prompt, fen, themes, rating, hintStep) =>
                  openGeminiWithPrompt(prompt, fen, undefined, { themes, rating, hintStep })
                }
                onOpenInAnalysis={handleOpenGameInAnalysis}
              />
            )}

            {activeSection === 'endgames' && (
              <EndgameTrainerWorkspace
                settings={settings}
                stats={puzzleStats}
                onUpdateStats={async (next) => {
                  setPuzzleStats(next);
                  await savePuzzleStats(next);
                }}
                onOpenInAnalysis={handleOpenGameInAnalysis}
              />
            )}

            {activeSection === 'repertoire' && (
              <OpeningRepertoireWorkspace
                settings={settings}
                lines={repertoireLines}
                onSaveLine={async (line) => {
                  await saveRepertoireLine(line);
                  await refreshLibraryData();
                }}
                onDeleteLine={async (id) => {
                  await deleteRepertoireLine(id);
                  await refreshLibraryData();
                }}
              />
            )}

            {activeSection === 'explorer' && (
              <OpeningExplorerWorkspace
                settings={settings}
                games={games}
                onSaveToRepertoire={async (line) => {
                  await saveRepertoireLine(line);
                  await refreshLibraryData();
                }}
                onAskGemini={(prompt, fen) => openGeminiWithPrompt(prompt, fen)}
              />
            )}

            {activeSection === 'library' && (
              <GameLibraryWorkspace
                games={games}
                collections={collections}
                onImportGames={async (newGames) => {
                  for (const g of newGames) {
                    await saveGame(g);
                  }
                  await refreshLibraryData();
                }}
                onDeleteGame={async (id) => {
                  await deleteGame(id);
                  await refreshLibraryData();
                }}
                onSaveCollection={async (col) => {
                  await saveCollection(col);
                  await refreshLibraryData();
                }}
                onDeleteCollection={async (id) => {
                  await deleteCollection(id);
                  await refreshLibraryData();
                }}
                onOpenInAnalysis={handleOpenGameInAnalysis}
                onOpenInReview={handleSendToReview}
              />
            )}

            {activeSection === 'search' && (
              <PositionSearchWorkspace
                settings={settings}
                games={games}
                onOpenGameInAnalysis={handleOpenGameInAnalysis}
              />
            )}

            {activeSection === 'helper' && (
              <div className="h-full bg-[#0A0B0E] p-0 sm:p-4">
                <ChessHelperPanel
                  variant="workspace"
                  messages={helperMessages}
                  isLoading={helperLoading}
                  error={helperError}
                  currentFen={helperOverrideContext?.fen || activeTabFen}
                  activeSection={activeSection}
                  engineLines={activeTab.engineLines}
                  settings={settings}
                  onUpdateSkillLevel={(aiSkillLevel) => handleUpdateSettings({ aiSkillLevel })}
                  onSendMessage={(text) => void sendGeminiMessage(text)}
                  onClearMessages={() => {
                    setHelperMessages([]);
                    setHelperError(null);
                  }}
                />
              </div>
            )}

            {activeSection === 'engines' && (
              <EngineManagerWorkspace
                engineName={engineName}
                defaultConfig={defaultEngineConfig}
                onSaveDefaultConfig={async (cfg) => {
                  setDefaultEngineConfig(cfg);
                  await saveDefaultEngineConfig(cfg);
                  updateActiveTab((prev) => ({ ...prev, engineConfig: cfg }));
                }}
              />
            )}

            {activeSection === 'databases' && (
              <DatabaseManagerWorkspace
                games={games}
                collections={collections}
                repertoireLines={repertoireLines}
                customPuzzles={customPuzzles}
                reviews={reviews}
                onRefreshAll={refreshLibraryData}
                onResetDatabase={async () => {
                  await clearAllStudioData();
                  await refreshLibraryData();
                }}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsWorkspace
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
              />
            )}
          </main>

          {/* Slide-Over Gemini Chess Helper Drawer (overlays below 2xl so board is never crushed) */}
          {helperDrawerOpen && activeSection !== 'helper' && (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/50 2xl:hidden"
                onClick={() => setHelperDrawerOpen(false)}
              />
              <div className="fixed inset-y-0 right-0 z-40 w-[min(100vw,390px)] shadow-2xl 2xl:static 2xl:z-auto 2xl:h-full 2xl:w-[390px] 2xl:shrink-0">
                <ChessHelperPanel
                  variant="drawer"
                  messages={helperMessages}
                  isLoading={helperLoading}
                  error={helperError}
                  currentFen={helperOverrideContext?.fen || activeTabFen}
                  activeSection={activeSection}
                  engineLines={activeTab.engineLines}
                  settings={settings}
                  onUpdateSkillLevel={(aiSkillLevel) => handleUpdateSettings({ aiSkillLevel })}
                  onSendMessage={(text) => void sendGeminiMessage(text)}
                  onClearMessages={() => {
                    setHelperMessages([]);
                    setHelperError(null);
                  }}
                  onCloseDrawer={() => setHelperDrawerOpen(false)}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
