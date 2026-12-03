import React, { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Activity,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FlipVertical2,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Save,
  SlidersHorizontal,
  MessageSquareCode,
  Square,
  Swords,
  Upload,
  Waves,
  ClipboardCheck,
} from 'lucide-react';
import type { EngineConfig, EngineLine, MoveTree, StudioSettings, WorkspaceTab } from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { ChessPieceSvg, ClassificationIcon } from '../board/ChessPieceSvg';
import { EvalBar } from '../board/EvalBar';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { BoardEditorModal } from '../board/BoardEditorModal';
import { BoardThemeQuickButton } from '../board/BoardThemePopover';
import { MoveTreePanel } from './MoveTreePanel';
import { evaluateThreatMove, threatEngine } from '../../services/stockfishService';
import {
  createTreeFromFen,
  exportTreeToPgn,
  getEndOfMainlineFrom,
  getPathToNode,
  importPgnToTree,
  INITIAL_FEN,
} from '../../utils/chessTree';
import { identifyOpeningByMoves } from '../../data/openings';
import { CLASSIFICATION_META } from '../../utils/moveClassifier';
import { getMaterialSummary } from '../../utils/material';
import { getPositionMetrics } from '../../utils/positionMetrics';

interface AnalysisWorkspaceProps {
  tab: WorkspaceTab;
  settings: StudioSettings;
  engineName: string;
  onUpdateTab: (updater: (prev: WorkspaceTab) => WorkspaceTab) => void;
  onUpdateSettings: (updates: Partial<StudioSettings>) => void;
  onPlayMove: (move: { from: string; to: string; promotion?: string }) => void;
  onSelectNode: (nodeId: string) => void;
  onToggleEngine: () => void;
  onUpdateEngineConfig: (updates: Partial<EngineConfig>) => void;
  onToggleWaterRipple: () => void;
  onSaveToLibrary: (tree: MoveTree) => Promise<void>;
  onSendToReview: (pgn: string) => void;
  onPlayFromFen: (fen: string) => void;
  onAskGemini: (prompt: string) => void;
}

export const AnalysisWorkspace: React.FC<AnalysisWorkspaceProps> = ({
  tab,
  settings,
  engineName,
  onUpdateTab,
  onUpdateSettings,
  onPlayMove,
  onSelectNode,
  onToggleEngine,
  onUpdateEngineConfig,
  onToggleWaterRipple,
  onSaveToLibrary,
  onSendToReview,
  onPlayFromFen,
  onAskGemini,
}) => {
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<'fen' | 'pgn'>('pgn');
  const [importInput, setImportInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [showEngineOpts, setShowEngineOpts] = useState(false);
  const [copiedBanner, setCopiedBanner] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [blindfoldMode, setBlindfoldMode] = useState(false);
  const [showPositionRadar, setShowPositionRadar] = useState(false);
  const [threatMoveUci, setThreatMoveUci] = useState<string | undefined>(undefined);

  const currentNode = tab.tree.nodes[tab.currentNodeId] || tab.tree.nodes[tab.tree.rootId];
  const currentFen = currentNode.fen;
  const pathNodes = useMemo(() => getPathToNode(tab.tree, currentNode.id).slice(1), [tab.tree, currentNode.id]);
  const openingInfo = useMemo(() => identifyOpeningByMoves(pathNodes.map((n) => n.san)), [pathNodes]);
  const material = useMemo(() => getMaterialSummary(currentFen), [currentFen]);
  const posMetrics = useMemo(() => getPositionMetrics(currentFen), [currentFen]);

  useEffect(() => {
    let active = true;
    if (!tab.engineRunning || !tab.engineConfig.showThreatArrow) {
      setThreatMoveUci(undefined);
      threatEngine.stop();
      return;
    }
    setThreatMoveUci(undefined);
    void evaluateThreatMove(currentFen).then((uci) => {
      if (active) setThreatMoveUci(uci);
    });
    return () => {
      active = false;
      threatEngine.stop();
    };
  }, [currentFen, tab.engineRunning, tab.engineConfig.showThreatArrow]);

  const topLine: EngineLine | undefined = tab.engineLines[0];
  const bestMoveUci = topLine?.pvUci[0];
  const bestScoreCp = topLine ? topLine.scoreCp : currentNode.eval?.cp ?? null;
  const bestScoreMate = topLine ? topLine.scoreMate : currentNode.eval?.mate ?? null;
  const hasEval = Boolean(topLine) || Boolean(currentNode.eval);

  const showNotice = (msg: string) => {
    setCopiedBanner(msg);
    window.setTimeout(() => setCopiedBanner(null), 1800);
  };

  const handleCopyFen = async () => {
    try {
      await navigator.clipboard.writeText(currentFen);
      showNotice('FEN copied to clipboard');
    } catch {
      showNotice('Clipboard unavailable');
    }
  };

  const handleCopyPgn = async () => {
    try {
      await navigator.clipboard.writeText(exportTreeToPgn(tab.tree));
      showNotice('PGN copied to clipboard');
    } catch {
      showNotice('Clipboard unavailable');
    }
  };

  const handleDownloadPgn = () => {
    const pgn = exportTreeToPgn(tab.tree);
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tab.title.replace(/[^a-z0-9_-]/gi, '_')}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyImport = () => {
    setImportError(null);
    const trimmed = importInput.trim();
    if (!trimmed) {
      setImportError('Please paste a FEN or PGN string.');
      return;
    }

    if (importMode === 'fen') {
      try {
        const c = new Chess(trimmed);
        const newTree = createTreeFromFen(c.fen());
        onUpdateTab((prev) => ({
          ...prev,
          tree: newTree,
          currentNodeId: newTree.rootId,
          engineLines: [],
        }));
        setImportModalOpen(false);
        setImportInput('');
      } catch {
        setImportError('Invalid FEN string. Check piece placement and turn fields.');
      }
    } else {
      try {
        const parsed = importPgnToTree(trimmed);
        const mainlineTitle =
          parsed.tree.headers.White && parsed.tree.headers.Black && parsed.tree.headers.White !== 'White'
            ? `${parsed.tree.headers.White} vs ${parsed.tree.headers.Black}`
            : undefined;
        onUpdateTab((prev) => ({
          ...prev,
          title: mainlineTitle || prev.title,
          tree: parsed.tree,
          currentNodeId: parsed.tree.rootId,
          engineLines: [],
        }));
        setImportModalOpen(false);
        setImportInput('');
      } catch {
        setImportError('Unable to parse PGN. Verify move notation.');
      }
    }
  };

  const handleResetBoard = () => {
    const newTree = createTreeFromFen(INITIAL_FEN);
    onUpdateTab((prev) => ({
      ...prev,
      tree: newTree,
      currentNodeId: newTree.rootId,
      engineLines: [],
    }));
  };

  const handlePlayPvLine = (pvUci: string[]) => {
    if (!pvUci.length) return;
    const first = pvUci[0];
    if (first.length < 4) return;
    onPlayMove({
      from: first.slice(0, 2),
      to: first.slice(2, 4),
      promotion: first.length > 4 ? first[4] : undefined,
    });
  };

  const goFirst = () => onSelectNode(tab.tree.rootId);
  const goPrev = () => {
    if (currentNode.parentId) onSelectNode(currentNode.parentId);
  };
  const goNext = () => {
    if (currentNode.childrenIds[0]) onSelectNode(currentNode.childrenIds[0]);
  };
  const goLast = () => onSelectNode(getEndOfMainlineFrom(tab.tree, currentNode.id));

  const formatNodes = (n: number): string => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(n);
  };

  const currentTurnLabel = useMemo(() => {
    try {
      const c = new Chess(currentFen);
      if (c.isCheckmate()) return `Checkmate · ${c.turn() === 'w' ? 'Black' : 'White'} wins`;
      if (c.isStalemate()) return 'Stalemate · Draw';
      if (c.isDraw()) return 'Draw';
      return `${c.turn() === 'w' ? 'White' : 'Black'} to move`;
    } catch {
      return 'Invalid position';
    }
  }, [currentFen]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Left / Center Stage: Auto-fitted Board + Eval Bar + Controls */}
      <div className="lg:flex-1 lg:min-h-0 lg:min-w-0">
        <FittedBoardFrame
          showEvalBar={settings.showEvalBar}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-zinc-400 shrink-0">{openingInfo.eco}</span>
                <span className="text-zinc-600 shrink-0">·</span>
                <span className="truncate font-medium text-zinc-200">{openingInfo.name}</span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                {(material.capturedByWhite.length > 0 || material.capturedByBlack.length > 0) && (
                  <div className="hidden sm:flex items-center gap-2.5 font-mono text-[11px] text-zinc-300">
                    {material.capturedByWhite.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-zinc-400" title="Captured by White">
                        <span className="inline-flex items-center -space-x-1">
                          {material.capturedByWhite.map((p, i) => (
                            <ChessPieceSvg key={`w_${p.type}_${i}`} color="b" type={p.type} className="h-3.5 w-3.5" />
                          ))}
                        </span>
                        {material.whiteAdvantage > 0 && (
                          <span className="text-teal-300 font-semibold">+{material.whiteAdvantage}</span>
                        )}
                      </span>
                    )}
                    {material.capturedByBlack.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-zinc-300" title="Captured by Black">
                        <span className="inline-flex items-center -space-x-1">
                          {material.capturedByBlack.map((p, i) => (
                            <ChessPieceSvg key={`b_${p.type}_${i}`} color="w" type={p.type} className="h-3.5 w-3.5" />
                          ))}
                        </span>
                        {material.whiteAdvantage < 0 && (
                          <span className="text-amber-300 font-semibold">+{Math.abs(material.whiteAdvantage)}</span>
                        )}
                      </span>
                    )}
                  </div>
                )}
                <span className="font-mono text-zinc-400">{currentTurnLabel}</span>
              </div>
            </div>
          }
          evalBarSlot={
            <EvalBar
              scoreCp={bestScoreCp}
              scoreMate={bestScoreMate}
              orientation={tab.orientation}
              hasEvaluation={hasEval}
            />
          }
          boardSlot={
            <ChessBoardStage
              fen={currentFen}
              orientation={tab.orientation}
              lastMove={
                currentNode.id !== tab.tree.rootId && currentNode.from && currentNode.to
                  ? [currentNode.from, currentNode.to]
                  : null
              }
              lastMoveMeta={{
                isCapture: Boolean(currentNode.captured),
                isPromotion: Boolean(currentNode.promotion),
                isCastle: currentNode.flags?.includes('k') || currentNode.flags?.includes('q'),
                classification: currentNode.classification,
              }}
              bestMoveUci={tab.engineRunning ? bestMoveUci : undefined}
              threatMoveUci={tab.engineRunning && tab.engineConfig.showThreatArrow ? threatMoveUci : undefined}
              showBestMoveArrow={tab.engineConfig.showBestMoveArrow}
              showThreatArrow={tab.engineConfig.showThreatArrow}
              boardTheme={settings.boardTheme}
              pieceTheme={settings.pieceTheme}
              waterRippleEnabled={settings.waterRippleEnabled}
              rippleAccent={settings.rippleAccent}
              showCoordinates={settings.showCoordinates}
              showClassificationBadge={settings.showClassificationBadges}
              autoQueen={settings.autoQueen}
              animationSpeed={settings.animationSpeed}
              moveInputMode={settings.moveInputMode}
              showLegalMoves={settings.showLegalMoves}
              highlightLastMove={settings.highlightLastMove}
              blindfoldMode={blindfoldMode}
              onMove={onPlayMove}
              rippleTriggerKey={tab.id}
            />
          }
          bottomSlot={
            <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-white/[0.08] bg-[#111319] px-1.5 py-1 sm:px-2">
              {/* Move Navigation */}
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={goFirst}
                  disabled={currentNode.id === tab.tree.rootId}
                  title="Start of game (Home)"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronFirst className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={!currentNode.parentId}
                  title="Previous move (Left Arrow)"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={currentNode.childrenIds.length === 0}
                  title="Next move (Right Arrow)"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goLast}
                  disabled={currentNode.childrenIds.length === 0}
                  title="End of mainline (End)"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronLast className="h-4 w-4" />
                </button>
              </div>

              {/* Utility Controls */}
              <div className="flex flex-wrap items-center gap-0.5 sm:gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTab((prev) => ({
                      ...prev,
                      orientation: prev.orientation === 'white' ? 'black' : 'white',
                    }))
                  }
                  title="Flip board (F)"
                  className="flex h-7 items-center gap-1 rounded px-2 text-xs text-zinc-300 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Flip</span>
                </button>

                <button
                  type="button"
                  onClick={() => setEditorModalOpen(true)}
                  title="Open visual Board Position Editor"
                  className="flex h-7 items-center gap-1 rounded px-2 text-xs text-zinc-300 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5 text-teal-400" />
                  <span className="hidden md:inline">Editor</span>
                </button>

                <BoardThemeQuickButton settings={settings} onUpdateSettings={onUpdateSettings} />

                <button
                  type="button"
                  onClick={onToggleWaterRipple}
                  title="Toggle water ripple animation"
                  className={`flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors whitespace-nowrap ${
                    settings.waterRippleEnabled
                      ? 'bg-teal-500/12 text-teal-300'
                      : 'text-zinc-400 hover:bg-white/[0.06]'
                  }`}
                >
                  <Waves className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setBlindfoldMode((b) => !b)}
                  title="Toggle Blindfold Mode"
                  className={`flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors whitespace-nowrap ${
                    blindfoldMode
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'text-zinc-400 hover:bg-white/[0.06]'
                  }`}
                >
                  {blindfoldMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  title="Import FEN or PGN"
                  className="flex h-7 items-center gap-1 rounded px-2 text-xs text-zinc-300 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Import</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyFen}
                  title="Copy current FEN"
                  className="flex h-7 items-center gap-1 rounded px-1.5 text-xs text-zinc-300 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <Copy className="h-3 w-3" />
                  <span>FEN</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyPgn}
                  title="Copy full PGN"
                  className="flex h-7 items-center gap-1 rounded px-1.5 text-xs text-zinc-300 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <Copy className="h-3 w-3" />
                  <span>PGN</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPgn}
                  title="Export PGN file"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06]"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onPlayFromFen(currentFen)}
                  title="Play vs Stockfish from this position"
                  className="flex h-7 items-center gap-1 rounded px-2 text-xs text-teal-300 hover:bg-teal-500/10 whitespace-nowrap"
                >
                  <Swords className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Play</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetBoard}
                  title="Reset to starting position"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setFocusExpanded((f) => !f)}
                  title={focusExpanded ? 'Show side panel' : 'Expand board (Focus mode)'}
                  className={`hidden lg:flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors whitespace-nowrap ${
                    focusExpanded
                      ? 'bg-teal-500/15 text-teal-200 border border-teal-400/30'
                      : 'text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          }
          footerSlot={
            copiedBanner ? (
              <div className="text-center font-mono text-xs text-teal-300">{copiedBanner}</div>
            ) : undefined
          }
        />
      </div>

      {/* Right Analysis Panel */}
      {!focusExpanded && (
      <aside className="flex w-full lg:w-[310px] xl:w-[355px] 2xl:w-[400px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
        {/* Stockfish Engine Section */}
        <div className="border-b border-white/[0.08] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onToggleEngine}
                className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  tab.engineRunning
                    ? 'bg-red-500/15 text-red-300 border border-red-400/30 hover:bg-red-500/25'
                    : 'bg-teal-500/15 text-teal-200 border border-teal-400/30 hover:bg-teal-500/25'
                }`}
              >
                {tab.engineRunning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{tab.engineRunning ? 'Stop Engine' : 'Run Stockfish'}</span>
              </button>
              <div className="min-w-0">
                <div className="truncate font-display text-xs font-semibold text-zinc-200">
                  {engineName}
                </div>
                <div className="font-mono text-[11px] text-zinc-500">
                  {topLine
                    ? `Depth ${topLine.depth}/${tab.engineConfig.depthLimit || '∞'} · ${formatNodes(topLine.nodes)} · ${formatNodes(topLine.nps)}/s`
                    : tab.engineRunning
                      ? 'Searching position...'
                      : 'Engine paused'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowEngineOpts((prev) => !prev)}
              title="Configure analysis engine"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                showEngineOpts
                  ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                  : 'border-white/10 text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>

          {showEngineOpts && (
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2 rounded-md border border-white/[0.08] bg-[#0B0D11] p-2.5 text-xs">
              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Multi-PV</span>
                <select
                  value={tab.engineConfig.multiPv}
                  onChange={(e) => onUpdateEngineConfig({ multiPv: Number(e.target.value) })}
                  className="w-full rounded border border-white/10 bg-[#151820] px-2 py-1 font-mono text-xs text-zinc-100"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'Line' : 'Lines'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Depth Limit</span>
                <select
                  value={tab.engineConfig.depthLimit}
                  onChange={(e) => onUpdateEngineConfig({ depthLimit: Number(e.target.value) })}
                  className="w-full rounded border border-white/10 bg-[#151820] px-2 py-1 font-mono text-xs text-zinc-100"
                >
                  {[12, 16, 18, 20, 24, 0].map((d) => (
                    <option key={d} value={d}>
                      {d === 0 ? 'Infinite' : `Depth ${d}`}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Best Arrow</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateEngineConfig({ showBestMoveArrow: !tab.engineConfig.showBestMoveArrow })
                  }
                  className={`w-full rounded border px-2 py-1 text-xs font-medium ${
                    tab.engineConfig.showBestMoveArrow
                      ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                      : 'border-white/10 bg-[#151820] text-zinc-400'
                  }`}
                >
                  {tab.engineConfig.showBestMoveArrow ? 'Shown' : 'Hidden'}
                </button>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Threat Arrow</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateEngineConfig({ showThreatArrow: !tab.engineConfig.showThreatArrow })
                  }
                  className={`w-full rounded border px-2 py-1 text-xs font-medium ${
                    tab.engineConfig.showThreatArrow
                      ? 'border-red-400/40 bg-red-500/15 text-red-200'
                      : 'border-white/10 bg-[#151820] text-zinc-400'
                  }`}
                >
                  {tab.engineConfig.showThreatArrow ? 'Shown' : 'Hidden'}
                </button>
              </label>
            </div>
          )}

          {/* Principal Variations List */}
          <div className="mt-2.5 space-y-1">
            {tab.engineLines.length === 0 ? (
              <div className="rounded border border-white/[0.05] bg-[#0D0F14] px-2.5 py-2 text-xs text-zinc-500">
                {tab.engineRunning
                  ? 'Computing Stockfish principal variations...'
                  : 'Start Stockfish to view live evaluations and best lines.'}
              </div>
            ) : (
              tab.engineLines.map((line) => {
                const isPositive =
                  (line.scoreMate !== null && line.scoreMate > 0) ||
                  (line.scoreMate === null && (line.scoreCp ?? 0) >= 0);
                return (
                  <button
                    key={line.multipv}
                    type="button"
                    onClick={() => handlePlayPvLine(line.pvUci)}
                    title="Click to play the top move of this engine line"
                    className="flex w-full items-baseline gap-2.5 rounded border border-white/[0.05] bg-[#0D0F14] px-2.5 py-1.5 text-left transition-colors hover:border-teal-400/30 hover:bg-[#141821]"
                  >
                    <span
                      className={`w-12 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[11px] font-bold ${
                        isPositive ? 'bg-zinc-100 text-[#0A0B0E]' : 'bg-[#20242E] text-zinc-100'
                      }`}
                    >
                      {line.scoreText}
                    </span>
                    <span className="truncate font-mono text-xs text-zinc-300">
                      {line.pvSan.length > 0 ? line.pvSan.join(' ') : 'Terminal position'}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Deterministic Position Radar Toggle & Telemetry */}
          <div className="mt-2.5 border-t border-white/[0.06] pt-2">
            <button
              type="button"
              onClick={() => setShowPositionRadar((v) => !v)}
              className="flex w-full items-center justify-between text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
            >
              <span className="flex items-center gap-1.5">
                <Activity className="h-3 w-3 text-teal-400" />
                <span>Position Radar (W / B)</span>
              </span>
              <span className="font-mono text-[10px] text-zinc-500">
                Mob {posMetrics.whiteMobility}/{posMetrics.blackMobility} · Ctr {posMetrics.centerControlWhite}/{posMetrics.centerControlBlack}
              </span>
            </button>
            {showPositionRadar && (
              <div className="mt-2 grid grid-cols-2 gap-1.5 rounded border border-white/[0.06] bg-[#0B0D11] p-2 font-mono text-[11px] text-zinc-300">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Mobility</span>
                  <span>{posMetrics.whiteMobility} / {posMetrics.blackMobility}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Center</span>
                  <span>{posMetrics.centerControlWhite} / {posMetrics.centerControlBlack}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Shield</span>
                  <span>{posMetrics.whiteKingShield} / {posMetrics.blackKingShield}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Doubled</span>
                  <span>{posMetrics.whiteDoubledPawns} / {posMetrics.blackDoubledPawns}</span>
                </div>
                <div className="flex justify-between col-span-2">
                  <span className="text-zinc-500">Isolated Pawns</span>
                  <span>{posMetrics.whiteIsolatedPawns} / {posMetrics.blackIsolatedPawns}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Classification Callout if current move is Brilliant or annotated by review */}
        {currentNode.classification && currentNode.classificationReason && (
          <div className="border-b border-white/[0.08] bg-[#131720] px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 font-display text-xs font-semibold"
                style={{ color: CLASSIFICATION_META[currentNode.classification].color }}
              >
                <ClassificationIcon classification={currentNode.classification} iconClassName="h-3.5 w-3.5" />
                <span>{CLASSIFICATION_META[currentNode.classification].label} Move</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  onAskGemini(
                    `Explain why ${currentNode.san} is classified as ${CLASSIFICATION_META[currentNode.classification!].label} in this position and what tactical or strategic ideas justify it.`
                  )
                }
                className="flex items-center gap-1 text-[11px] font-medium text-teal-300 hover:text-teal-200"
              >
                <MessageSquareCode className="h-3 w-3" />
                <span>Ask Coach</span>
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">{currentNode.classificationReason}</p>
          </div>
        )}

        {/* Move History & Variations */}
        <div className="flex-1 min-h-0">
          <MoveTreePanel
            tree={tab.tree}
            currentNodeId={currentNode.id}
            showClassificationBadges={settings.showClassificationBadges}
            onSelectNode={onSelectNode}
            onPromoteVariation={(nodeId) =>
              onUpdateTab((prev) => ({
                ...prev,
                tree: {
                  ...prev.tree,
                  nodes: (() => {
                    const node = prev.tree.nodes[nodeId];
                    if (!node || !node.parentId) return prev.tree.nodes;
                    const parent = prev.tree.nodes[node.parentId];
                    if (!parent) return prev.tree.nodes;
                    const newChildren = [nodeId, ...parent.childrenIds.filter((id) => id !== nodeId)];
                    return {
                      ...prev.tree.nodes,
                      [parent.id]: { ...parent, childrenIds: newChildren },
                    };
                  })(),
                },
              }))
            }
            onDeleteBranch={(nodeId) => {
              if (nodeId === tab.tree.rootId) return;
              const target = tab.tree.nodes[nodeId];
              if (!target || !target.parentId) return;
              const toDelete = new Set<string>();
              const walk = (id: string) => {
                toDelete.add(id);
                tab.tree.nodes[id]?.childrenIds.forEach(walk);
              };
              walk(nodeId);
              const nextNodes: typeof tab.tree.nodes = {};
              for (const [k, v] of Object.entries(tab.tree.nodes)) {
                if (!toDelete.has(k)) nextNodes[k] = v;
              }
              const p = nextNodes[target.parentId];
              if (p) {
                nextNodes[p.id] = {
                  ...p,
                  childrenIds: p.childrenIds.filter((c) => c !== nodeId),
                };
              }
              onUpdateTab((prev) => ({
                ...prev,
                tree: { ...prev.tree, nodes: nextNodes },
                currentNodeId: target.parentId || prev.tree.rootId,
              }));
            }}
            onUpdateAnnotation={(nodeId, updates) => {
              const target = tab.tree.nodes[nodeId];
              if (!target) return;
              onUpdateTab((prev) => ({
                ...prev,
                tree: {
                  ...prev.tree,
                  nodes: {
                    ...prev.tree.nodes,
                    [nodeId]: { ...target, ...updates },
                  },
                },
              }));
            }}
          />
        </div>

        {/* Bottom Action Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0E1015] px-3 py-2.5">
          <button
            type="button"
            onClick={async () => {
              await onSaveToLibrary(tab.tree);
              setSavedNotice(true);
              window.setTimeout(() => setSavedNotice(false), 1800);
            }}
            className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#161922] px-2.5 text-xs font-medium text-zinc-200 hover:bg-[#1D212D] whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5 text-teal-400" />
            <span>{savedNotice ? 'Saved' : 'Save to Library'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSendToReview(exportTreeToPgn(tab.tree))}
              className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#161922] px-2.5 text-xs font-medium text-zinc-200 hover:bg-[#1D212D] whitespace-nowrap"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-teal-400" />
              <span>Review Game</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onAskGemini(
                  'Analyze this current position. Explain the key strategic plans, tactical threats, and what the Stockfish lines indicate.'
                )
              }
              className="flex h-8 items-center gap-1.5 rounded-md bg-teal-500/15 border border-teal-400/30 px-2.5 text-xs font-medium text-teal-200 hover:bg-teal-500/25 whitespace-nowrap"
            >
              <MessageSquareCode className="h-3.5 w-3.5" />
              <span>Explain</span>
            </button>
          </div>
        </div>
      </aside>
      )}

      {/* Visual Board Position Editor */}
      {editorModalOpen && (
        <BoardEditorModal
          initialFen={currentFen}
          onClose={() => setEditorModalOpen(false)}
          onApplyFen={(fen) => {
            const newTree = createTreeFromFen(fen);
            onUpdateTab((prev) => ({
              ...prev,
              tree: newTree,
              currentNodeId: newTree.rootId,
              engineLines: [],
            }));
            setEditorModalOpen(false);
          }}
          onPlayFromFen={(fen) => {
            setEditorModalOpen(false);
            onPlayFromFen(fen);
          }}
        />
      )}

      {/* FEN / PGN Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-lg border border-white/15 bg-[#13161E] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-sm font-semibold text-zinc-100">
                Import Position or Game
              </h3>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="text-xs text-zinc-400 hover:text-zinc-100"
              >
                Close
              </button>
            </div>

            <div className="mb-3 flex gap-1 rounded-md bg-[#0B0D11] p-1">
              <button
                type="button"
                onClick={() => setImportMode('pgn')}
                className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors ${
                  importMode === 'pgn' ? 'bg-[#1D212D] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                PGN Game
              </button>
              <button
                type="button"
                onClick={() => setImportMode('fen')}
                className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors ${
                  importMode === 'fen' ? 'bg-[#1D212D] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                FEN Position
              </button>
            </div>

            <textarea
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              rows={importMode === 'pgn' ? 8 : 3}
              placeholder={
                importMode === 'pgn'
                  ? 'Paste full PGN moves and headers...'
                  : 'e.g. rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
              }
              className="w-full rounded-md border border-white/10 bg-[#0A0B0E] p-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-teal-400/50"
            />

            {importError && <p className="mt-2 text-xs text-red-400">{importError}</p>}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-md px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyImport}
                className="rounded-md bg-teal-500 px-4 py-1.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
              >
                Load into Board
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
