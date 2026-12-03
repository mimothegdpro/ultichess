import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  FlipVertical2,
  Maximize2,
  MessageSquareCode,
  Microscope,
  Minimize2,
  Play,
  Square,
  Upload,
} from 'lucide-react';
import type {
  GameReviewReport,
  MoveClassification,
  ReviewMoveSummary,
  StoredGame,
  StudioSettings,
} from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { ClassificationIcon } from '../board/ChessPieceSvg';
import { EvalBar } from '../board/EvalBar';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { reviewEngine } from '../../services/stockfishService';
import { getMainline, importPgnToTree, uciToSanSingle } from '../../utils/chessTree';
import { identifyOpeningByMoves } from '../../data/openings';
import { getMaterialSummary } from '../../utils/material';
import {
  CLASSIFICATION_META,
  classifyPlayedMove,
  cpToWhiteWinPercent,
  formatScoreText,
} from '../../utils/moveClassifier';

interface GameReviewWorkspaceProps {
  settings: StudioSettings;
  games: StoredGame[];
  reviews: GameReviewReport[];
  pendingPgn?: string | null;
  onConsumePendingPgn: () => void;
  onSaveReview: (report: GameReviewReport) => Promise<void>;
  onOpenInAnalysis: (pgn: string, title: string) => void;
  onAskGemini: (prompt: string, fen?: string, extra?: string) => void;
}

const CLASSIFICATION_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
  'book',
];

function createEmptyCounts(): Record<MoveClassification, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    book: 0,
  };
}

export const GameReviewWorkspace: React.FC<GameReviewWorkspaceProps> = ({
  settings,
  games,
  reviews,
  pendingPgn,
  onConsumePendingPgn,
  onSaveReview,
  onOpenInAnalysis,
  onAskGemini,
}) => {
  const [pgnInput, setPgnInput] = useState<string>(games[0]?.pgn || '');
  const [selectedDepth, setSelectedDepth] = useState<number>(settings.reviewDepth || 12);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; label: string }>({
    current: 0,
    total: 0,
    label: '',
  });
  const [activeReport, setActiveReport] = useState<GameReviewReport | null>(reviews[0] || null);
  const [selectedPly, setSelectedPly] = useState<number>(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [showImportBox, setShowImportBox] = useState(false);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef(false);

  useEffect(() => {
    if (pendingPgn) {
      setPgnInput(pendingPgn);
      onConsumePendingPgn();
      void runFullAnalysis(pendingPgn, selectedDepth);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPgn]);

  const parsedPreview = useMemo(() => {
    try {
      const res = importPgnToTree(pgnInput);
      const line = getMainline(res.tree);
      return { tree: res.tree, mainline: line, error: null as string | null };
    } catch {
      return { tree: null, mainline: [], error: 'Unable to parse PGN.' };
    }
  }, [pgnInput]);

  const runFullAnalysis = async (sourcePgn: string, depth: number) => {
    setErrorMsg(null);
    let parsed;
    try {
      parsed = importPgnToTree(sourcePgn);
    } catch {
      setErrorMsg('Invalid PGN format. Please verify move notation.');
      return;
    }

    const mainline = getMainline(parsed.tree);
    if (mainline.length === 0) {
      setErrorMsg('No moves found in this PGN to analyze.');
      return;
    }

    abortRef.current = false;
    setIsAnalyzing(true);
    setActiveReport(null);
    setSelectedPly(0);

    try {
      const opening = identifyOpeningByMoves(mainline.map((m) => m.san));
      const rootNode = parsed.tree.nodes[parsed.tree.rootId];
      const positions: string[] = [rootNode.fen, ...mainline.map((m) => m.fen)];

      const evalResults: Array<{
        cp: number | null;
        mate: number | null;
        bestMoveUci?: string;
        secondBestCp?: number | null;
        secondBestMate?: number | null;
      }> = [];

      for (let i = 0; i < positions.length; i++) {
        if (abortRef.current) {
          setIsAnalyzing(false);
          return;
        }
        const moveLabel = i === 0 ? 'Starting position' : `${mainline[i - 1].moveNumber}${mainline[i - 1].color === 'w' ? '.' : '...'} ${mainline[i - 1].san}`;
        setProgress({
          current: i + 1,
          total: positions.length,
          label: `Stockfish evaluating ply ${i}/${mainline.length} (${moveLabel})`,
        });

        const lines = await reviewEngine.evaluateOnce(positions[i], depth, 2);
        const top = lines[0];
        const second = lines[1];
        evalResults.push({
          cp: top ? top.scoreCp : 0,
          mate: top ? top.scoreMate : null,
          bestMoveUci: top?.pvUci[0],
          secondBestCp: second ? second.scoreCp : undefined,
          secondBestMate: second ? second.scoreMate : undefined,
        });
      }

      const moveSummaries: ReviewMoveSummary[] = [];
      const whiteCounts = createEmptyCounts();
      const blackCounts = createEmptyCounts();
      const whiteAccs: number[] = [];
      const blackAccs: number[] = [];

      for (let idx = 0; idx < mainline.length; idx++) {
        const node = mainline[idx];
        const fenBefore = positions[idx];
        const fenAfter = positions[idx + 1];
        const beforeEval = evalResults[idx];
        const afterEval = evalResults[idx + 1];
        const isBook = idx < opening.bookPly;

        const bestMoveSan = uciToSanSingle(fenBefore, beforeEval.bestMoveUci);
        const cls = classifyPlayedMove({
          fenBefore,
          fenAfter,
          playedUci: node.uci,
          playedSan: node.san,
          color: node.color,
          isBook,
          bestMoveUci: beforeEval.bestMoveUci,
          bestMoveSan,
          evalBeforeWhiteCp: beforeEval.cp,
          evalBeforeWhiteMate: beforeEval.mate,
          evalAfterWhiteCp: afterEval.cp,
          evalAfterWhiteMate: afterEval.mate,
          secondBestWhiteCp: beforeEval.secondBestCp,
          secondBestWhiteMate: beforeEval.secondBestMate,
        });

        const isCritical =
          cls.classification === 'brilliant' ||
          cls.classification === 'great' ||
          cls.classification === 'blunder' ||
          cls.classification === 'mistake' ||
          cls.winPctDrop >= 12;

        if (node.color === 'w') {
          whiteCounts[cls.classification] += 1;
          whiteAccs.push(cls.accuracy);
        } else {
          blackCounts[cls.classification] += 1;
          blackAccs.push(cls.accuracy);
        }

        moveSummaries.push({
          ply: node.ply,
          nodeId: node.id,
          san: node.san,
          color: node.color,
          fenBefore,
          fenAfter,
          evalBeforeCp: beforeEval.cp,
          evalBeforeMate: beforeEval.mate,
          evalAfterCp: afterEval.cp,
          evalAfterMate: afterEval.mate,
          bestMoveUci: beforeEval.bestMoveUci,
          bestMoveSan,
          classification: cls.classification,
          classificationReason: cls.reason,
          accuracy: cls.accuracy,
          winPctDrop: cls.winPctDrop,
          isCritical,
        });
      }

      const avg = (arr: number[]) =>
        arr.length === 0 ? 0 : Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

      const white = parsed.tree.headers.White || 'White';
      const black = parsed.tree.headers.Black || 'Black';
      const report: GameReviewReport = {
        id: `rev_${Date.now().toString(36)}`,
        title: `${white} vs ${black}`,
        white,
        black,
        result: parsed.tree.headers.Result || '*',
        eco: parsed.tree.headers.ECO || opening.eco,
        opening: opening.name,
        depth,
        whiteAccuracy: avg(whiteAccs),
        blackAccuracy: avg(blackAccs),
        whiteCounts,
        blackCounts,
        moves: moveSummaries,
        criticalMoments: moveSummaries.filter((m) => m.isCritical),
        createdAt: Date.now(),
      };

      setActiveReport(report);
      setSelectedPly(moveSummaries[0]?.ply || 0);
      await onSaveReview(report);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Stockfish review failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const stopAnalysis = () => {
    abortRef.current = true;
    reviewEngine.stop();
    setIsAnalyzing(false);
  };

  // Determine active board FEN and move summary based on activeReport or parsedPreview
  const activeMoveSummary = activeReport?.moves.find((m) => m.ply === selectedPly) || null;
  const displayFen = useMemo(() => {
    if (activeReport) {
      if (selectedPly === 0 && activeReport.moves[0]) {
        return activeReport.moves[0].fenBefore;
      }
      if (activeMoveSummary) return activeMoveSummary.fenAfter;
    }
    if (parsedPreview.tree) {
      if (selectedPly === 0) return parsedPreview.tree.nodes[parsedPreview.tree.rootId].fen;
      const m = parsedPreview.mainline[selectedPly - 1];
      if (m) return m.fen;
    }
    return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  }, [activeReport, activeMoveSummary, parsedPreview, selectedPly]);

  const displayLastMove = useMemo((): [string, string] | null => {
    if (selectedPly === 0) return null;
    const node = parsedPreview.mainline[selectedPly - 1];
    if (node && node.from && node.to) return [node.from, node.to];
    return null;
  }, [parsedPreview.mainline, selectedPly]);

  const materialSummary = useMemo(() => getMaterialSummary(displayFen), [displayFen]);

  const totalPlies = activeReport ? activeReport.moves.length : parsedPreview.mainline.length;

  const exportReportMarkdown = () => {
    if (!activeReport) return;
    const lines = [
      `# Chess Studio Game Review: ${activeReport.white} vs ${activeReport.black}`,
      `Result: ${activeReport.result} | Opening: ${activeReport.eco} ${activeReport.opening} | Engine Depth: ${activeReport.depth}`,
      `White Accuracy: ${activeReport.whiteAccuracy}% | Black Accuracy: ${activeReport.blackAccuracy}%`,
      '',
      '## Critical Moments',
      ...activeReport.criticalMoments.map(
        (m) =>
          `- Ply ${m.ply} (${m.color === 'w' ? 'White' : 'Black'}): ${m.san} [${CLASSIFICATION_META[m.classification].label}] — ${m.classificationReason}`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `review_${activeReport.white}_${activeReport.black}.md`.replace(/\s+/g, '_');
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Left Board + Replay Stage */}
      <div className="lg:flex-1 lg:min-h-0 lg:min-w-0">
        <FittedBoardFrame
          showEvalBar={true}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0 truncate">
                <span className="font-display font-semibold text-zinc-100">
                  {activeReport ? `${activeReport.white} vs ${activeReport.black}` : 'Game Review Stage'}
                </span>
                {activeReport && (
                  <span className="ml-2 text-zinc-400">
                    {activeReport.eco} · {activeReport.opening}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {materialSummary.whiteAdvantage !== 0 && (
                  <span className="font-mono text-[11px] font-semibold text-teal-300 tabular-nums">
                    {materialSummary.whiteAdvantage > 0
                      ? `W +${materialSummary.whiteAdvantage}`
                      : `B +${Math.abs(materialSummary.whiteAdvantage)}`}
                  </span>
                )}
                {activeReport && (
                  <span className="font-mono text-zinc-400 tabular-nums">D{activeReport.depth}</span>
                )}
              </div>
            </div>
          }
          evalBarSlot={
            <EvalBar
              scoreCp={activeMoveSummary ? activeMoveSummary.evalAfterCp : 0}
              scoreMate={activeMoveSummary ? activeMoveSummary.evalAfterMate : null}
              orientation={orientation}
              hasEvaluation={Boolean(activeMoveSummary)}
            />
          }
          boardSlot={
            <ChessBoardStage
              fen={displayFen}
              orientation={orientation}
              lastMove={displayLastMove}
              lastMoveMeta={{
                classification: activeMoveSummary?.classification,
              }}
              bestMoveUci={activeMoveSummary?.bestMoveUci}
              showBestMoveArrow={
                Boolean(activeMoveSummary) &&
                activeMoveSummary?.classification !== 'best' &&
                activeMoveSummary?.classification !== 'book'
              }
              boardTheme={settings.boardTheme}
              pieceTheme={settings.pieceTheme}
              waterRippleEnabled={settings.waterRippleEnabled}
              rippleAccent={settings.rippleAccent}
              showCoordinates={settings.showCoordinates}
              animationSpeed={settings.animationSpeed}
              showLegalMoves={settings.showLegalMoves}
              highlightLastMove={settings.highlightLastMove}
              showClassificationBadge={true}
              interactive={false}
              onMove={() => {}}
              rippleTriggerKey={`review_${selectedPly}`}
            />
          }
          bottomSlot={
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-2.5 py-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedPly(0)}
                  disabled={selectedPly === 0}
                  className="flex h-8 w-8 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronFirst className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPly((p) => Math.max(0, p - 1))}
                  disabled={selectedPly === 0}
                  className="flex h-8 w-8 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPly((p) => Math.min(totalPlies, p + 1))}
                  disabled={selectedPly >= totalPlies}
                  className="flex h-8 w-8 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPly(totalPlies)}
                  disabled={selectedPly >= totalPlies}
                  className="flex h-8 w-8 items-center justify-center rounded text-zinc-300 hover:bg-white/[0.06] disabled:opacity-30"
                >
                  <ChevronLast className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                  className="flex h-8 items-center gap-1.5 rounded px-2 text-xs text-zinc-300 hover:bg-white/[0.06]"
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                  <span>Flip</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFocusExpanded((f) => !f)}
                  title={focusExpanded ? 'Show review report panel' : 'Expand board (Focus mode)'}
                  className={`flex h-8 items-center gap-1 rounded px-2 text-xs transition-colors whitespace-nowrap ${
                    focusExpanded
                      ? 'bg-teal-500/20 text-teal-200 border border-teal-400/35'
                      : 'text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{focusExpanded ? 'Panel' : 'Focus'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenInAnalysis(pgnInput, activeReport?.title || 'Reviewed Game')
                  }
                  className="flex h-8 items-center gap-1.5 rounded border border-white/10 bg-[#171B24] px-2.5 text-xs text-zinc-200 hover:bg-[#1E2330] whitespace-nowrap"
                >
                  <Microscope className="h-3.5 w-3.5 text-teal-400" />
                  <span>Analyze</span>
                </button>
              </div>
            </div>
          }
          footerSlot={
            activeMoveSummary ? (
              <div className="rounded-md border border-white/[0.08] bg-[#111318] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs sm:text-sm font-semibold text-zinc-100">
                      {Math.ceil(activeMoveSummary.ply / 2)}
                      {activeMoveSummary.color === 'w' ? '.' : '...'} {activeMoveSummary.san}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 font-display text-xs font-semibold"
                      style={{ color: CLASSIFICATION_META[activeMoveSummary.classification].color }}
                    >
                      <ClassificationIcon
                        classification={activeMoveSummary.classification}
                        iconClassName="h-3 w-3"
                      />
                      <span>{CLASSIFICATION_META[activeMoveSummary.classification].label}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs text-zinc-400">
                    <span>
                      {formatScoreText(activeMoveSummary.evalAfterCp, activeMoveSummary.evalAfterMate)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAskGemini(
                          `Explain move ${activeMoveSummary.san} (${CLASSIFICATION_META[activeMoveSummary.classification].label}) and compare it with Stockfish's best move ${activeMoveSummary.bestMoveSan || ''}.`,
                          activeMoveSummary.fenBefore,
                          activeMoveSummary.classificationReason
                        )
                      }
                      className="flex items-center gap-1 font-sans font-medium text-teal-300 hover:text-teal-200 whitespace-nowrap"
                    >
                      <MessageSquareCode className="h-3 w-3" />
                      <span>Explain</span>
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-300 line-clamp-2">
                  {activeMoveSummary.classificationReason}
                </p>
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Right Report & Controls Panel */}
      {!focusExpanded && (
        <aside className="flex w-full lg:w-[330px] xl:w-[375px] 2xl:w-[420px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
        {/* Top Action Header */}
        <div className="border-b border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Game Review &amp; Accuracy Report
              </h2>
              <p className="text-xs text-zinc-400">
                Real Stockfish 19 WASM ply-by-ply analysis
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImportBox((prev) => !prev)}
              className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#171A22] px-2.5 text-xs font-medium text-zinc-200 hover:bg-[#1E222D]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{showImportBox ? 'Hide PGN' : 'Load PGN'}</span>
            </button>
          </div>

          {showImportBox && (
            <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#0B0D11] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-400">Quick Load from Library</span>
                <select
                  onChange={(e) => {
                    const g = games.find((item) => item.id === e.target.value);
                    if (g) setPgnInput(g.pgn);
                  }}
                  defaultValue=""
                  className="max-w-[230px] rounded border border-white/10 bg-[#151820] px-2 py-1 text-xs text-zinc-200"
                >
                  <option value="" disabled>
                    Select a saved game...
                  </option>
                  {games.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.white} vs {g.black} ({g.result})
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                rows={5}
                placeholder="Paste PGN here to review..."
                className="w-full rounded border border-white/10 bg-[#0A0B0E] p-2 font-mono text-[11px] text-zinc-200 outline-none focus:border-teal-400/50"
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <select
              value={selectedDepth}
              onChange={(e) => setSelectedDepth(Number(e.target.value))}
              disabled={isAnalyzing}
              className="h-9 rounded-md border border-white/10 bg-[#161922] px-2.5 font-mono text-xs text-zinc-200"
            >
              <option value={8}>Fast (Depth 8)</option>
              <option value={12}>Standard (Depth 12)</option>
              <option value={15}>Deep (Depth 15)</option>
              <option value={18}>Master (Depth 18)</option>
            </select>

            {isAnalyzing ? (
              <button
                type="button"
                onClick={stopAnalysis}
                className="flex flex-1 h-9 items-center justify-center gap-1.5 rounded-md border border-red-400/30 bg-red-500/15 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/25"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop Review</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => runFullAnalysis(pgnInput, selectedDepth)}
                className="flex flex-1 h-9 items-center justify-center gap-1.5 rounded-md bg-teal-500 px-3 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Full Game Review</span>
              </button>
            )}

            {activeReport && !isAnalyzing && (
              <button
                type="button"
                onClick={exportReportMarkdown}
                title="Download Markdown Report"
                className="flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-[#161922] text-zinc-300 hover:bg-[#1E222E]"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
          </div>

          {isAnalyzing && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-300">
                <span className="truncate">{progress.label}</span>
                <span className="shrink-0 ml-2">
                  {progress.current}/{progress.total}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-teal-400 transition-[width] duration-150"
                  style={{
                    width: `${progress.total ? Math.round((progress.current / progress.total) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
        </div>

        {/* Report Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {!activeReport && !isAnalyzing && (
            <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-6 text-center space-y-2">
              <ClipboardCheck className="mx-auto h-7 w-7 text-zinc-500" />
              <h3 className="font-display text-sm font-semibold text-zinc-200">
                No Review Computed Yet
              </h3>
              <p className="text-xs leading-relaxed text-zinc-400">
                Load any game from your library or paste a PGN, then click Run Full Game Review. Accuracy and move classifications are calculated strictly from real Stockfish evaluations.
              </p>
              {reviews.length > 0 && (
                <div className="pt-3 text-left">
                  <div className="mb-1.5 text-[11px] font-medium text-zinc-500">Previous Reports</div>
                  <div className="space-y-1">
                    {reviews.slice(0, 4).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setActiveReport(r);
                          setSelectedPly(r.moves[0]?.ply || 0);
                        }}
                        className="flex w-full items-center justify-between rounded border border-white/[0.06] bg-[#13161F] px-2.5 py-1.5 text-xs text-zinc-300 hover:border-teal-400/30"
                      >
                        <span className="truncate">{r.title}</span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {r.whiteAccuracy}% / {r.blackAccuracy}%
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeReport && (
            <>
              {/* Accuracy Header */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-white/[0.08] bg-[#0D0F14] p-3">
                  <div className="text-xs text-zinc-400 truncate">{activeReport.white} (White)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-zinc-100">
                    {activeReport.whiteAccuracy.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-md border border-white/[0.08] bg-[#0D0F14] p-3">
                  <div className="text-xs text-zinc-400 truncate">{activeReport.black} (Black)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-zinc-100">
                    {activeReport.blackAccuracy.toFixed(1)}%
                  </div>
                </div>
              </div>

              {/* Interactive SVG Evaluation Graph */}
              <div className="rounded-md border border-white/[0.08] bg-[#0D0F14] p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-display font-semibold text-zinc-200">Evaluation Graph</span>
                  <span className="font-mono text-[11px] text-zinc-500">Click any ply to jump</span>
                </div>
                <div className="h-28 w-full">
                  <svg viewBox="0 0 400 100" className="h-full w-full overflow-visible">
                    <rect x="0" y="0" width="400" height="50" fill="rgba(255,255,255,0.03)" />
                    <rect x="0" y="50" width="400" height="50" fill="rgba(0,0,0,0.28)" />
                    <line x1="0" y1="50" x2="400" y2="50" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
                    {(() => {
                      const moves = activeReport.moves;
                      if (moves.length === 0) return null;
                      const pts = moves.map((m, i) => {
                        const x = moves.length === 1 ? 200 : (i / (moves.length - 1)) * 400;
                        const winPct = cpToWhiteWinPercent(m.evalAfterCp, m.evalAfterMate);
                        const y = 100 - winPct;
                        return { x, y, m };
                      });
                      const poly = `0,50 ${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} 400,50`;
                      const linePath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                      return (
                        <>
                          <polygon points={poly} fill="rgba(244, 244, 245, 0.16)" />
                          <path d={linePath} fill="none" stroke="#E4E4E7" strokeWidth="1.5" />
                          {pts.map(({ x, y, m }) => {
                            const isCurrent = m.ply === selectedPly;
                            const highlightColor =
                              m.classification === 'brilliant'
                                ? '#2DD4BF'
                                : m.classification === 'blunder'
                                  ? '#F87171'
                                  : m.classification === 'mistake'
                                    ? '#FB923C'
                                    : null;
                            return (
                              <g key={m.ply} onClick={() => setSelectedPly(m.ply)} className="cursor-pointer">
                                <circle cx={x} cy={y} r={isCurrent ? 4.5 : highlightColor ? 3.2 : 2.5} fill={isCurrent ? '#2DD4BF' : highlightColor || 'transparent'} />
                                <rect x={x - 4} y="0" width="8" height="100" fill="transparent" />
                              </g>
                            );
                          })}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              </div>

              {/* Classification Breakdown Table */}
              <div className="rounded-md border border-white/[0.08] bg-[#0D0F14] overflow-hidden">
                <div className="border-b border-white/[0.07] px-3 py-2 flex items-center justify-between">
                  <span className="font-display text-xs font-semibold text-zinc-200">
                    Move Quality Breakdown
                  </span>
                  <span className="text-[11px] text-zinc-500">White / Black</span>
                </div>
                <div className="divide-y divide-white/[0.05]">
                  {CLASSIFICATION_ORDER.map((cls) => {
                    const meta = CLASSIFICATION_META[cls];
                    const wCount = activeReport.whiteCounts[cls];
                    const bCount = activeReport.blackCounts[cls];
                    return (
                      <div key={cls} className="flex items-center justify-between px-3 py-1.5 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex w-5 items-center justify-center font-mono font-bold" style={{ color: meta.color }}>
                            <ClassificationIcon classification={cls} iconClassName="h-3 w-3" />
                          </span>
                          <span className="text-zinc-300">{meta.label}</span>
                        </div>
                        <div className="flex items-center gap-6 font-mono tabular-nums text-zinc-200">
                          <span className="w-6 text-right">{wCount}</span>
                          <span className="w-6 text-right">{bCount}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Critical Moments & Brilliant Moves */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-xs font-semibold text-zinc-200">
                    Critical Moments &amp; Mistakes ({activeReport.criticalMoments.length})
                  </h3>
                </div>
                {activeReport.criticalMoments.length === 0 ? (
                  <p className="text-xs text-zinc-500">No major swings or blunders detected in this game.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeReport.criticalMoments.map((m) => {
                      const meta = CLASSIFICATION_META[m.classification];
                      return (
                        <button
                          key={m.ply}
                          type="button"
                          onClick={() => setSelectedPly(m.ply)}
                          className={`w-full rounded-md border p-2.5 text-left transition-colors ${
                            m.ply === selectedPly
                              ? 'border-teal-400/40 bg-teal-500/10'
                              : 'border-white/[0.07] bg-[#0D0F14] hover:border-white/15'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-semibold text-zinc-100">
                              {Math.ceil(m.ply / 2)}
                              {m.color === 'w' ? '.' : '...'} {m.san}
                            </span>
                            <span className="inline-flex items-center gap-1 font-display text-[11px] font-semibold" style={{ color: meta.color }}>
                              <ClassificationIcon classification={m.classification} iconClassName="h-2.5 w-2.5" />
                              <span>{meta.label}</span>
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                            {m.classificationReason}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Documented Methodology Note */}
              <div className="rounded-md border border-white/[0.06] bg-[#0B0D11] p-3 text-[11px] leading-relaxed text-zinc-400">
                <span className="font-semibold text-zinc-300">Methodology:</span> Evaluations use Stockfish 19 WASM (Multi-PV 2, Depth {activeReport.depth}). Centipawn scores convert to win probability via logistic scaling, and move accuracy is computed from win-percentage drop (<code className="font-mono text-zinc-300">103.17·exp(-0.0435·ΔW) - 3.17</code>). Brilliant (<code className="font-mono text-teal-300">!!</code>) requires a verified piece sacrifice onto an attacked square that preserves top engine evaluation.
              </div>
            </>
          )}
        </div>
      </aside>
      )}
    </div>
  );
};
