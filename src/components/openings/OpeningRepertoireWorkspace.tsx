import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  CheckCircle2,
  GitBranch,
  GraduationCap,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import type { RepertoireLine, StudioSettings } from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { identifyOpeningByMoves } from '../../data/openings';
import { getMainline, importPgnToTree, INITIAL_FEN } from '../../utils/chessTree';
import { playChessSound } from '../../utils/sound';

interface OpeningRepertoireWorkspaceProps {
  settings: StudioSettings;
  lines: RepertoireLine[];
  onSaveLine: (line: RepertoireLine) => Promise<void>;
  onDeleteLine: (id: string) => Promise<void>;
}

export const OpeningRepertoireWorkspace: React.FC<OpeningRepertoireWorkspaceProps> = ({
  settings,
  lines,
  onSaveLine,
  onDeleteLine,
}) => {
  const [activeSide, setActiveSide] = useState<'white' | 'black'>('white');
  const [mode, setMode] = useState<'browse' | 'practice'>('browse');
  const [selectedLineId, setSelectedLineId] = useState<string | null>(lines[0]?.id || null);

  // Interactive browse board state
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [plyIndex, setPlyIndex] = useState<number>(0);
  const [notesDraft, setNotesDraft] = useState<string>('');
  const [nameDraft, setNameDraft] = useState<string>('');
  const [showImport, setShowImport] = useState(false);
  const [pgnInput, setPgnInput] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [focusExpanded, setFocusExpanded] = useState(false);

  // Practice spaced-repetition state
  const [practiceLine, setPracticeLine] = useState<RepertoireLine | null>(null);
  const [practicePly, setPracticePly] = useState<number>(0);
  const [practiceFen, setPracticeFen] = useState<string>(INITIAL_FEN);
  const [practiceLastMove, setPracticeLastMove] = useState<[string, string] | null>(null);
  const [practiceFeedback, setPracticeFeedback] = useState<'ready' | 'wrong' | 'complete'>('ready');
  const [hadMistakeInDrill, setHadMistakeInDrill] = useState(false);
  const practiceReplyTimerRef = useRef<number | null>(null);
  const practiceWrongTimerRef = useRef<number | null>(null);

  const clearPracticeTimers = () => {
    if (practiceReplyTimerRef.current !== null) {
      window.clearTimeout(practiceReplyTimerRef.current);
      practiceReplyTimerRef.current = null;
    }
    if (practiceWrongTimerRef.current !== null) {
      window.clearTimeout(practiceWrongTimerRef.current);
      practiceWrongTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearPracticeTimers();
    };
  }, []);

  const sideLines = useMemo(() => lines.filter((l) => l.side === activeSide), [lines, activeSide]);
  const dueLines = useMemo(
    () => sideLines.filter((l) => l.nextReviewAt <= Date.now()),
    [sideLines]
  );
  const weakestLines = useMemo(
    () =>
      [...sideLines]
        .filter((l) => l.attempts > 0)
        .sort((a, b) => a.correct / a.attempts - b.correct / b.attempts)
        .slice(0, 3),
    [sideLines]
  );

  // Compute current browse board FEN + lastMove
  const browseState = useMemo(() => {
    const c = new Chess();
    let last: [string, string] | null = null;
    for (let i = 0; i < plyIndex && i < movesSan.length; i++) {
      try {
        const res = c.move(movesSan[i]);
        if (res) last = [res.from, res.to];
      } catch {
        break;
      }
    }
    return { fen: c.fen(), lastMove: last };
  }, [movesSan, plyIndex]);

  const detectedOpening = useMemo(() => identifyOpeningByMoves(movesSan), [movesSan]);

  // Build interactive opening tree prefix groups for the current side
  const openingTreeSummary = useMemo(() => {
    const map = new Map<string, RepertoireLine[]>();
    for (const line of sideLines) {
      const rootMove = line.movesSan[0] || 'Custom';
      const arr = map.get(rootMove) || [];
      arr.push(line);
      map.set(rootMove, arr);
    }
    return Array.from(map.entries());
  }, [sideLines]);

  const selectLineForBrowsing = (line: RepertoireLine) => {
    clearPracticeTimers();
    setMode('browse');
    setSelectedLineId(line.id);
    setMovesSan([...line.movesSan]);
    setPlyIndex(line.movesSan.length);
    setNotesDraft(line.notes);
    setNameDraft(line.name);
  };

  const handleBrowseMove = (move: { from: string; to: string; promotion?: string }) => {
    const c = new Chess(browseState.fen);
    try {
      const res = c.move(move);
      if (!res) return;
      playChessSound(res.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
      const nextMoves = [...movesSan.slice(0, plyIndex), res.san];
      setMovesSan(nextMoves);
      setPlyIndex(nextMoves.length);
    } catch {
      // ignore
    }
  };

  const handleSaveCurrentLine = async () => {
    if (movesSan.length === 0) {
      setStatusNotice('Play at least one move before saving.');
      return;
    }
    const existing = lines.find((l) => l.id === selectedLineId && l.side === activeSide);
    const id = existing ? existing.id : `rep_${Date.now().toString(36)}`;
    const line: RepertoireLine = {
      id,
      side: activeSide,
      name: nameDraft.trim() || detectedOpening.name,
      eco: detectedOpening.eco,
      movesSan,
      fen: browseState.fen,
      notes: notesDraft,
      easeFactor: existing?.easeFactor ?? 2.5,
      intervalDays: existing?.intervalDays ?? 1,
      nextReviewAt: existing?.nextReviewAt ?? Date.now(),
      attempts: existing?.attempts ?? 0,
      correct: existing?.correct ?? 0,
      createdAt: existing?.createdAt ?? Date.now(),
    };
    await onSaveLine(line);
    setSelectedLineId(line.id);
    setStatusNotice('Saved to repertoire.');
    window.setTimeout(() => setStatusNotice(null), 1800);
  };

  const handleImportPgnLine = async () => {
    try {
      const parsed = importPgnToTree(pgnInput);
      const main = getMainline(parsed.tree);
      if (main.length === 0) return;
      const sans = main.slice(0, 24).map((m) => m.san);
      const op = identifyOpeningByMoves(sans);
      const newLine: RepertoireLine = {
        id: `rep_${Date.now().toString(36)}`,
        side: activeSide,
        name: parsed.tree.headers.Opening || op.name,
        eco: parsed.tree.headers.ECO || op.eco,
        movesSan: sans,
        fen: main[Math.min(main.length - 1, 23)].fen,
        notes: main[main.length - 1]?.comment || '',
        easeFactor: 2.5,
        intervalDays: 1,
        nextReviewAt: Date.now(),
        attempts: 0,
        correct: 0,
        createdAt: Date.now(),
      };
      await onSaveLine(newLine);
      selectLineForBrowsing(newLine);
      setShowImport(false);
      setPgnInput('');
    } catch {
      setStatusNotice('Invalid PGN.');
    }
  };

  const startPracticeLine = (line: RepertoireLine) => {
    clearPracticeTimers();
    setMode('practice');
    setPracticeLine(line);
    setPracticeFeedback('ready');
    setHadMistakeInDrill(false);

    const c = new Chess();
    let startPly = 0;
    let last: [string, string] | null = null;

    // If practicing Black, play White's first move automatically
    if (line.side === 'black' && line.movesSan.length > 0) {
      const r = c.move(line.movesSan[0]);
      if (r) {
        last = [r.from, r.to];
        startPly = 1;
      }
    }

    setPracticeFen(c.fen());
    setPracticePly(startPly);
    setPracticeLastMove(last);
  };

  const handlePracticeMove = async (move: { from: string; to: string; promotion?: string }) => {
    if (!practiceLine || practiceFeedback === 'complete') return;
    const expectedSan = practiceLine.movesSan[practicePly];
    if (!expectedSan) return;

    const c = new Chess(practiceFen);
    let played;
    try {
      played = c.move(move);
    } catch {
      return;
    }
    if (!played) return;

    if (played.san === expectedSan) {
      playChessSound(played.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
      setPracticeFen(c.fen());
      setPracticeLastMove([played.from, played.to]);
      setPracticeFeedback('ready');

      const nextPly = practicePly + 1;
      if (nextPly >= practiceLine.movesSan.length) {
        setPracticePly(nextPly);
        setPracticeFeedback('complete');
        playChessSound('success', settings.soundEnabled, settings.soundVolume);

        // SM-2 Spaced Repetition Update
        const quality = hadMistakeInDrill ? 3 : 5;
        const prevInterval = practiceLine.intervalDays || 1;
        const nextInterval = hadMistakeInDrill ? 1 : Math.round(prevInterval * practiceLine.easeFactor);
        const nextEase = Math.max(
          1.3,
          practiceLine.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
        );
        await onSaveLine({
          ...practiceLine,
          easeFactor: Number(nextEase.toFixed(2)),
          intervalDays: nextInterval,
          nextReviewAt: Date.now() + nextInterval * 86_400_000,
          attempts: practiceLine.attempts + 1,
          correct: practiceLine.correct + (hadMistakeInDrill ? 0 : 1),
        });
        return;
      }

      // Opponent reply
      setPracticePly(nextPly);
      const oppSan = practiceLine.movesSan[nextPly];
      clearPracticeTimers();
      practiceReplyTimerRef.current = window.setTimeout(() => {
        practiceReplyTimerRef.current = null;
        const oppChess = new Chess(c.fen());
        const r = oppChess.move(oppSan);
        if (r) {
          playChessSound(r.captured ? 'capture' : 'move', settings.soundEnabled, settings.soundVolume);
          setPracticeFen(oppChess.fen());
          setPracticeLastMove([r.from, r.to]);
          const afterOppPly = nextPly + 1;
          setPracticePly(afterOppPly);
          if (afterOppPly >= practiceLine.movesSan.length) {
            setPracticeFeedback('complete');
            playChessSound('success', settings.soundEnabled, settings.soundVolume);
          }
        }
      }, 300);
    } else {
      playChessSound('illegal', settings.soundEnabled, settings.soundVolume);
      setHadMistakeInDrill(true);
      setPracticeFeedback('wrong');
      if (practiceWrongTimerRef.current !== null) {
        window.clearTimeout(practiceWrongTimerRef.current);
      }
      practiceWrongTimerRef.current = window.setTimeout(() => {
        practiceWrongTimerRef.current = null;
        setPracticeFeedback((prev) => (prev === 'wrong' ? 'ready' : prev));
      }, 900);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Board Stage */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        <FittedBoardFrame
          showEvalBar={false}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-display text-sm font-semibold text-zinc-100">
                {mode === 'practice' && practiceLine
                  ? `Practice Drill: ${practiceLine.name}`
                  : `${detectedOpening.eco} · ${detectedOpening.name}`}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-zinc-400">
                  {activeSide === 'white' ? 'White' : 'Black'}
                </span>
                <button
                  type="button"
                  onClick={() => setFocusExpanded((f) => !f)}
                  title={focusExpanded ? 'Show repertoire panel' : 'Expand board'}
                  className={`flex h-6 items-center gap-1 rounded px-1.5 text-[11px] transition-colors ${
                    focusExpanded ? 'bg-teal-500/20 text-teal-200' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          }
          boardSlot={
            <ChessBoardStage
              fen={mode === 'practice' ? practiceFen : browseState.fen}
              orientation={activeSide}
              lastMove={mode === 'practice' ? practiceLastMove : browseState.lastMove}
              boardTheme={settings.boardTheme}
              pieceTheme={settings.pieceTheme}
              waterRippleEnabled={settings.waterRippleEnabled}
              rippleAccent={settings.rippleAccent}
              showCoordinates={settings.showCoordinates}
              autoQueen={settings.autoQueen}
              animationSpeed={settings.animationSpeed}
              moveInputMode={settings.moveInputMode}
              showLegalMoves={settings.showLegalMoves}
              highlightLastMove={settings.highlightLastMove}
              interactive={mode === 'browse' || practiceFeedback !== 'complete'}
              allowedTurnColor={mode === 'practice' ? activeSide : 'both'}
              onMove={mode === 'practice' ? handlePracticeMove : handleBrowseMove}
              rippleTriggerKey={`rep_${mode}_${plyIndex}_${practicePly}`}
            />
          }
          bottomSlot={
            mode === 'browse' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-3 py-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-xs text-zinc-300 overflow-x-auto">
                  {movesSan.length === 0 ? (
                    <span className="text-zinc-500">Play moves on the board to build a line</span>
                  ) : (
                    movesSan.map((m, i) => (
                      <button
                        key={`${m}_${i}`}
                        type="button"
                        onClick={() => setPlyIndex(i + 1)}
                        className={`shrink-0 rounded px-1.5 py-0.5 ${
                          plyIndex === i + 1
                            ? 'bg-teal-500/20 text-teal-200'
                            : 'hover:bg-white/[0.06]'
                        }`}
                      >
                        {i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}
                        {m}
                      </button>
                    ))
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLineId(null);
                    setMovesSan([]);
                    setPlyIndex(0);
                    setNameDraft('');
                    setNotesDraft('');
                  }}
                  className="flex h-8 shrink-0 items-center gap-1 rounded px-2 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-3 py-2 text-xs">
                {practiceFeedback === 'ready' && (
                  <span className="text-zinc-300">
                    Play your repertoire move ({practicePly + 1}/{practiceLine?.movesSan.length})
                  </span>
                )}
                {practiceFeedback === 'wrong' && (
                  <span className="text-red-400 font-medium">
                    Incorrect move — recall your prepared line!
                  </span>
                )}
                {practiceFeedback === 'complete' && (
                  <span className="flex items-center gap-1.5 font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Line mastered! Scheduled next spaced-repetition review.
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    clearPracticeTimers();
                    setMode('browse');
                  }}
                  className="shrink-0 rounded border border-white/10 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  Exit Drill
                </button>
              </div>
            )
          }
        />
      </div>

      {/* Right Repertoire Management & Tree */}
      {!focusExpanded && (
      <aside className="flex w-full lg:w-[310px] xl:w-[355px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
        <div className="border-b border-white/[0.08] p-3 space-y-3">
          {/* White / Black Switch */}
          <div className="flex gap-1 rounded-md bg-[#0B0D11] p-1">
            {(['white', 'black'] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => {
                  clearPracticeTimers();
                  setActiveSide(side);
                  setMode('browse');
                }}
                className={`flex-1 rounded py-1.5 text-xs font-semibold capitalize transition-colors ${
                  activeSide === side
                    ? 'bg-[#1D212D] text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {side} Repertoire
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={sideLines.length === 0}
              onClick={() => startPracticeLine(dueLines[0] || sideLines[0])}
              className="flex flex-1 h-8 items-center justify-center gap-1.5 rounded-md bg-teal-500 px-3 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-40"
            >
              <GraduationCap className="h-3.5 w-3.5" />
              <span>Practice Due ({dueLines.length || sideLines.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setShowImport((p) => !p)}
              className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#171A23] px-2.5 text-xs text-zinc-200 hover:bg-[#1E222D]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import PGN</span>
            </button>
          </div>

          {showImport && (
            <div className="space-y-2 rounded border border-white/10 bg-[#0B0D11] p-2.5">
              <textarea
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                rows={4}
                placeholder="Paste PGN line to add to this repertoire..."
                className="w-full rounded border border-white/10 bg-[#0A0B0E] p-2 font-mono text-[11px] text-zinc-200 outline-none"
              />
              <button
                type="button"
                onClick={handleImportPgnLine}
                className="w-full rounded bg-teal-500 py-1.5 text-xs font-semibold text-[#0A0B0E]"
              >
                Add Line
              </button>
            </div>
          )}
        </div>

        {/* Save / Edit Active Line */}
        <div className="border-b border-white/[0.08] p-3 space-y-2 bg-[#0F1117]">
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder={detectedOpening.name || 'Opening line name'}
            className="w-full rounded border border-white/10 bg-[#14171F] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
          />
          <textarea
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            rows={2}
            placeholder="Personal strategic plans, ideas, and traps to remember..."
            className="w-full rounded border border-white/10 bg-[#14171F] p-2 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-teal-400/50"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-teal-300">{statusNotice || ''}</span>
            <button
              type="button"
              onClick={handleSaveCurrentLine}
              className="flex h-8 items-center gap-1.5 rounded border border-teal-400/30 bg-teal-500/15 px-3 text-xs font-medium text-teal-200 hover:bg-teal-500/25"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{selectedLineId ? 'Update Line' : 'Save New Line'}</span>
            </button>
          </div>
        </div>

        {/* Opening Tree & Weakness List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {weakestLines.length > 0 && (
            <div className="rounded-md border border-amber-400/20 bg-amber-500/5 p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Focus Areas (Lowest Recall)</span>
              </div>
              {weakestLines.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => startPracticeLine(w)}
                  className="flex w-full items-center justify-between text-left text-xs text-zinc-300 hover:text-zinc-100"
                >
                  <span className="truncate">{w.name}</span>
                  <span className="font-mono text-[11px] text-amber-300">
                    {Math.round((w.correct / w.attempts) * 100)}%
                  </span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-display text-xs font-semibold text-zinc-300">
                Opening Tree ({sideLines.length} lines)
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedLineId(null);
                  setMovesSan([]);
                  setPlyIndex(0);
                  setNameDraft('');
                  setNotesDraft('');
                }}
                className="flex items-center gap-1 text-[11px] text-teal-300 hover:text-teal-200"
              >
                <Plus className="h-3 w-3" />
                <span>New Line</span>
              </button>
            </div>

            {openingTreeSummary.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No lines saved for {activeSide} yet. Play moves on the board and click Save New Line.
              </p>
            ) : (
              <div className="space-y-3">
                {openingTreeSummary.map(([rootMove, groupLines]) => (
                  <div key={rootMove} className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-zinc-400">
                      <GitBranch className="h-3.5 w-3.5 text-teal-400" />
                      <span>1. {rootMove}</span>
                    </div>
                    <div className="ml-3 space-y-1 border-l border-white/10 pl-2.5">
                      {groupLines.map((line) => (
                        <div
                          key={line.id}
                          onClick={() => selectLineForBrowsing(line)}
                          className={`group flex cursor-pointer items-center justify-between rounded border p-2 transition-colors ${
                            selectedLineId === line.id
                              ? 'border-teal-400/40 bg-teal-500/10'
                              : 'border-white/[0.06] bg-[#0D0F14] hover:border-white/15'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-zinc-100">
                              {line.eco} · {line.name}
                            </div>
                            <div className="truncate font-mono text-[11px] text-zinc-500">
                              {line.movesSan.join(' ')}
                            </div>
                          </div>
                          <div className="ml-2 flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startPracticeLine(line);
                              }}
                              title="Drill this line"
                              className="rounded px-1.5 py-0.5 text-[11px] text-teal-300 hover:bg-teal-500/15"
                            >
                              Drill
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onDeleteLine(line.id);
                              }}
                              title="Delete line"
                              className="rounded p-1 text-zinc-500 hover:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
      )}
    </div>
  );
};
