import React from 'react';
import {
  ClipboardCheck,
  Compass,
  Crown,
  GitBranch,
  Library,
  Microscope,
  Plus,
  Puzzle,
  Swords,
  Target,
  Trophy,
  Users,
} from 'lucide-react';
import { CURATED_PUZZLES } from '../../data/puzzles';
import type {
  GameReviewReport,
  PuzzleStats,
  RepertoireLine,
  StoredGame,
  WorkspaceSection,
  WorkspaceTab,
} from '../../types/chess';

interface HomeDashboardProps {
  tabs: WorkspaceTab[];
  games: StoredGame[];
  reviews: GameReviewReport[];
  puzzleStats: PuzzleStats;
  repertoireLines: RepertoireLine[];
  onNavigate: (section: WorkspaceSection) => void;
  onSelectTab: (tabId: string) => void;
  onNewAnalysisTab: () => void;
  onOpenGameInAnalysis: (pgn: string, title: string) => void;
  onOpenGameInReview: (pgn: string) => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  tabs,
  games,
  reviews,
  puzzleStats,
  repertoireLines,
  onNavigate,
  onSelectTab,
  onNewAnalysisTab,
  onOpenGameInAnalysis,
  onOpenGameInReview,
}) => {
  const dueCount = repertoireLines.filter((l) => l.nextReviewAt <= Date.now()).length;
  const whiteRepCount = repertoireLines.filter((l) => l.side === 'white').length;
  const blackRepCount = repertoireLines.filter((l) => l.side === 'black').length;

  const weakestRepertoire = [...repertoireLines]
    .filter((l) => l.attempts > 0)
    .sort((a, b) => a.correct / a.attempts - b.correct / b.attempts)[0];

  const unreviewedGame = games.find((g) => !g.reviewed);

  return (
    <div className="h-full overflow-y-auto bg-[#0A0B0E] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6 sm:space-y-8">
        {/* Top Welcome & Quick Start */}
        <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-zinc-100">
              Chess Studio
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-zinc-400">
              Local Stockfish 19 analysis, game review, opening repertoire, and tactical training.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('play')}
              className="flex h-9 items-center gap-1.5 rounded-md bg-teal-500 px-4 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
            >
              <Swords className="h-4 w-4" />
              <span>Play vs Stockfish</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('online')}
              className="flex h-9 items-center gap-1.5 rounded-md border border-teal-400/35 bg-teal-500/10 px-3.5 text-xs font-medium text-teal-200 hover:bg-teal-500/20 whitespace-nowrap"
            >
              <Users className="h-4 w-4 text-teal-300" />
              <span>1v1 Online</span>
            </button>
            <button
              type="button"
              onClick={onNewAnalysisTab}
              className="flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#141720] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1B1F2B] whitespace-nowrap"
            >
              <Plus className="h-4 w-4 text-teal-400" />
              <span>New Analysis Board</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#141720] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1B1F2B] whitespace-nowrap"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-teal-400" />
              <span>Game Review</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('puzzles')}
              className="flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#141720] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1B1F2B] whitespace-nowrap"
            >
              <Puzzle className="h-3.5 w-3.5 text-amber-300" />
              <span>Tactical Puzzles</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('endgames')}
              className="flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#141720] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1B1F2B] whitespace-nowrap"
            >
              <Crown className="h-3.5 w-3.5 text-amber-300" />
              <span>Endgame & Vision Lab</span>
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-white/[0.07] rounded-md border border-white/[0.08] bg-[#111318]">
          <div className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Puzzle Rating</span>
              <Trophy className="h-3.5 w-3.5 text-teal-400" />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-zinc-100">
              {puzzleStats.rating}
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              Streak {puzzleStats.streak} · {puzzleStats.solvedIds.length} solved
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Opening Repertoire</span>
              <GitBranch className="h-3.5 w-3.5 text-teal-400" />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-zinc-100">
              {repertoireLines.length} lines
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              {whiteRepCount} White · {blackRepCount} Black · {dueCount} due
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Game Library</span>
              <Library className="h-3.5 w-3.5 text-teal-400" />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-zinc-100">{games.length}</div>
            <div className="mt-1 text-xs text-zinc-500">
              {reviews.length} engine review{reviews.length === 1 ? '' : 's'} saved
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Open Sessions</span>
              <Microscope className="h-3.5 w-3.5 text-teal-400" />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-zinc-100">{tabs.length}</div>
            <div className="mt-1 text-xs text-zinc-500">Independent board tabs</div>
          </div>
        </div>

        {/* Tactical Mastery Breakdown */}
        <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Tactical & Speed Mastery
              </h2>
              <p className="text-[11px] text-zinc-500">
                {CURATED_PUZZLES.length} curated combinations · Best Rush {puzzleStats.rushBestScore ?? 0} · Best Vision {puzzleStats.visionBestScore ?? 0}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('puzzles')}
                className="rounded border border-white/10 px-2.5 py-1 text-[11px] text-teal-300 hover:border-teal-400/40"
              >
                Open Puzzles
              </button>
              <button
                type="button"
                onClick={() => onNavigate('endgames')}
                className="rounded border border-white/10 px-2.5 py-1 text-[11px] text-amber-300 hover:border-amber-400/40"
              >
                Endgame Lab
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {(
              [
                { label: 'Warmup (<1400)', filter: (r: number) => r < 1400, color: 'bg-zinc-400' },
                { label: 'Club (1400–1799)', filter: (r: number) => r >= 1400 && r < 1800, color: 'bg-sky-400' },
                { label: 'Expert (1800–2099)', filter: (r: number) => r >= 1800 && r < 2100, color: 'bg-teal-400' },
                { label: 'Master (2100–2299)', filter: (r: number) => r >= 2100 && r < 2300, color: 'bg-amber-400' },
                { label: 'GM (2300+)', filter: (r: number) => r >= 2300, color: 'bg-rose-400' },
              ] as const
            ).map((tier) => {
              const items = CURATED_PUZZLES.filter((p) => tier.filter(p.rating));
              const solvedCount = items.filter((p) => puzzleStats.solvedIds.includes(p.id)).length;
              const pct = items.length > 0 ? Math.round((solvedCount / items.length) * 100) : 0;
              return (
                <div key={tier.label} className="rounded border border-white/[0.06] bg-[#0D0F14] p-2.5">
                  <div className="truncate text-[11px] text-zinc-400">{tier.label}</div>
                  <div className="mt-1 flex items-baseline justify-between font-mono text-xs">
                    <span className="font-semibold text-zinc-100 tabular-nums">
                      {solvedCount}/{items.length}
                    </span>
                    <span className="text-[11px] text-zinc-500 tabular-nums">{pct}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div className={`h-full ${tier.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Main 2-Column Workspace Overview */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Open Analysis Sessions */}
          <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Active Analysis Sessions
              </h2>
              <button
                type="button"
                onClick={onNewAnalysisTab}
                className="text-xs text-teal-300 hover:text-teal-200"
              >
                New Tab
              </button>
            </div>
            <div className="space-y-2">
              {tabs.map((t) => {
                const node = t.tree.nodes[t.currentNodeId] || t.tree.nodes[t.tree.rootId];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectTab(t.id)}
                    className="flex w-full items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2.5 text-left hover:border-teal-400/35"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">{t.title}</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                        Ply {node.ply} · {t.engineRunning ? 'Engine active' : 'Engine idle'}
                      </div>
                    </div>
                    <span className="ml-3 shrink-0 font-mono text-[11px] text-teal-300">Resume</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Training Recommendations */}
          <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Training Queue
              </h2>
              <Target className="h-4 w-4 text-teal-400" />
            </div>
            <div className="space-y-2">
              {dueCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('repertoire')}
                  className="flex w-full items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2.5 text-left hover:border-teal-400/35"
                >
                  <div>
                    <div className="text-xs font-medium text-zinc-100">
                      Practice {dueCount} Due Opening Line{dueCount > 1 ? 's' : ''}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Spaced-repetition drills ready in Opening Repertoire
                    </div>
                  </div>
                  <GitBranch className="h-4 w-4 text-teal-400 shrink-0" />
                </button>
              )}

              {weakestRepertoire && (
                <button
                  type="button"
                  onClick={() => onNavigate('repertoire')}
                  className="flex w-full items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2.5 text-left hover:border-amber-400/35"
                >
                  <div>
                    <div className="text-xs font-medium text-zinc-100">
                      Reinforce {weakestRepertoire.name}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Recall rate {Math.round((weakestRepertoire.correct / weakestRepertoire.attempts) * 100)}% across {weakestRepertoire.attempts} drills
                    </div>
                  </div>
                  <span className="font-mono text-xs text-amber-300">Drill</span>
                </button>
              )}

              {unreviewedGame && (
                <button
                  type="button"
                  onClick={() => onOpenGameInReview(unreviewedGame.pgn)}
                  className="flex w-full items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2.5 text-left hover:border-teal-400/35"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-zinc-100">
                      Review {unreviewedGame.white} vs {unreviewedGame.black}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Run Stockfish accuracy &amp; blunder detection
                    </div>
                  </div>
                  <ClipboardCheck className="h-4 w-4 text-teal-400 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('explorer')}
                className="flex w-full items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2.5 text-left hover:border-white/20"
              >
                <div>
                  <div className="text-xs font-medium text-zinc-100">
                    Explore Master Opening Lines
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Browse ECO theory and save lines directly to your repertoire
                  </div>
                </div>
                <Compass className="h-4 w-4 text-zinc-400 shrink-0" />
              </button>
            </div>
          </section>

          {/* Recent Games */}
          <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-zinc-100">Recent Games</h2>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="text-xs text-teal-300 hover:text-teal-200"
              >
                Open Library
              </button>
            </div>
            <div className="space-y-1.5">
              {games.slice(0, 5).map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-zinc-100">
                      {g.white} vs {g.black}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500">
                      {g.eco} · {g.opening} · {g.result}
                    </div>
                  </div>
                  <div className="ml-2 flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenGameInAnalysis(g.pgn, `${g.white} vs ${g.black}`)}
                      className="rounded border border-white/10 px-2 py-1 text-[11px] text-zinc-200 hover:border-teal-400/40"
                    >
                      Analyze
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Recent Game Reviews */}
          <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Recent Game Reviews
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('review')}
                className="text-xs text-teal-300 hover:text-teal-200"
              >
                New Review
              </button>
            </div>
            {reviews.length === 0 ? (
              <div className="rounded border border-white/[0.05] bg-[#0D0F14] p-4 text-xs text-zinc-400">
                No completed Stockfish reviews yet. Open Game Review to evaluate a PGN and generate an accuracy report.
              </div>
            ) : (
              <div className="space-y-1.5">
                {reviews.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded-md border border-white/[0.06] bg-[#0D0F14] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">{r.title}</div>
                      <div className="text-[11px] text-zinc-500">
                        {r.eco} · Depth {r.depth} · {r.criticalMoments.length} critical moments
                      </div>
                    </div>
                    <div className="ml-2 font-mono text-xs text-teal-300 shrink-0">
                      {r.whiteAccuracy}% / {r.blackAccuracy}%
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
