import React, { useState } from 'react';
import { Keyboard, Sliders, Volume2, Waves } from 'lucide-react';
import type {
  AnimationSpeedId,
  BoardThemeId,
  MoveInputMode,
  PieceThemeId,
  RippleAccentId,
  StudioSettings,
} from '../../types/chess';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { playChessSound } from '../../utils/sound';

interface SettingsWorkspaceProps {
  settings: StudioSettings;
  onUpdateSettings: (updates: Partial<StudioSettings>) => void;
}

const BOARD_THEMES: Array<{ id: BoardThemeId; name: string; light: string; dark: string }> = [
  { id: 'slate', name: 'Studio Slate', light: '#b6c0cc', dark: '#637385' },
  { id: 'tournament', name: 'Tournament Green', light: '#eeeed2', dark: '#769656' },
  { id: 'walnut', name: 'Classic Walnut', light: '#e8d0b0', dark: '#a67853' },
  { id: 'emerald', name: 'Tournament Felt', light: '#d7e2d9', dark: '#4b7462' },
  { id: 'rosewood', name: 'Deep Rosewood', light: '#e6d2c0', dark: '#8b4c42' },
  { id: 'midnight', name: 'Midnight Blue', light: '#899bb2', dark: '#334358' },
  { id: 'obsidian', name: 'Obsidian Gray', light: '#525866', dark: '#282c35' },
];

const PIECE_THEMES: Array<{ id: PieceThemeId; name: string }> = [
  { id: 'cburnett', name: 'Cburnett Classic' },
  { id: 'ivory-onyx', name: 'Ivory & Onyx' },
  { id: 'studio-mono', name: 'Monochrome Slate' },
];

const INPUT_MODES: Array<{ id: MoveInputMode; label: string }> = [
  { id: 'both', label: 'Drag & Click' },
  { id: 'drag', label: 'Drag Only' },
  { id: 'click', label: 'Click Only' },
];

const ANIMATION_SPEEDS: Array<{ id: AnimationSpeedId; label: string }> = [
  { id: 'none', label: 'Instant' },
  { id: 'fast', label: 'Fast' },
  { id: 'normal', label: 'Normal' },
  { id: 'smooth', label: 'Smooth' },
];

export const SettingsWorkspace: React.FC<SettingsWorkspaceProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [previewKey, setPreviewKey] = useState(0);
  const [previewSq, setPreviewSq] = useState<[string, string]>(['e2', 'e4']);

  const triggerRipplePreview = () => {
    setPreviewSq((prev) => (prev[1] === 'e4' ? ['g1', 'f3'] : ['e2', 'e4']));
    setPreviewKey((k) => k + 1);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0A0B0E] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="border-b border-white/[0.08] pb-4">
          <h1 className="font-display text-xl font-semibold text-zinc-100">Settings</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Configure board appearance, premove rules, move input, sound volume, engine depth, and shortcuts.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left 2 Columns: Controls */}
          <div className="lg:col-span-2 space-y-5">
            {/* Board & Piece Appearance */}
            <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-4">
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Board &amp; Piece Appearance
              </h2>

              <div className="space-y-2">
                <div className="text-xs text-zinc-400">Board Theme</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {BOARD_THEMES.map((t) => {
                    const active = settings.boardTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSettings({ boardTheme: t.id })}
                        className={`flex items-center gap-2.5 rounded-md border p-2 text-left text-xs transition-colors ${
                          active
                            ? 'border-teal-400/50 bg-teal-500/12 text-zinc-100'
                            : 'border-white/[0.08] bg-[#0D0F14] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        <span className="grid h-6 w-6 shrink-0 grid-cols-2 overflow-hidden rounded-sm border border-white/15">
                          <span style={{ backgroundColor: t.light }} />
                          <span style={{ backgroundColor: t.dark }} />
                          <span style={{ backgroundColor: t.dark }} />
                          <span style={{ backgroundColor: t.light }} />
                        </span>
                        <span className="truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs text-zinc-400">Piece Theme</div>
                <div className="flex flex-wrap gap-2">
                  {PIECE_THEMES.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ pieceTheme: pt.id })}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        settings.pieceTheme === pt.id
                          ? 'border-teal-400/50 bg-teal-500/12 text-teal-200'
                          : 'border-white/[0.08] bg-[#0D0F14] text-zinc-300 hover:border-white/20'
                      }`}
                    >
                      {pt.name}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Gameplay, Premoves & Input */}
            <section className="rounded-md border border-white/[0.08] bg-[#111318] divide-y divide-white/[0.06]">
              <div className="flex items-center gap-2 px-4 py-3">
                <Sliders className="h-4 w-4 text-teal-400" />
                <h2 className="font-display text-sm font-semibold text-zinc-100">
                  Gameplay &amp; Move Controls
                </h2>
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Enable Premoves</div>
                  <div className="text-[11px] text-zinc-400">
                    Queue your next move during the opponent&apos;s turn in Play vs Stockfish and Online 1v1
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.premovesEnabled}
                  onChange={(e) => onUpdateSettings({ premovesEnabled: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Auto-Promote to Queen</div>
                  <div className="text-[11px] text-zinc-400">
                    Automatically promote pawns to a Queen without opening the piece picker
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoQueen}
                  onChange={(e) => onUpdateSettings({ autoQueen: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Confirm Before Resigning</div>
                  <div className="text-[11px] text-zinc-400">
                    Require a second click before resigning an active game
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.confirmResign}
                  onChange={(e) => onUpdateSettings({ confirmResign: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Move Input Mode</div>
                  <div className="text-[11px] text-zinc-400">Choose how pieces are moved on the board</div>
                </div>
                <div className="flex gap-1.5">
                  {INPUT_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateSettings({ moveInputMode: m.id })}
                      className={`rounded border px-2.5 py-1 text-xs ${
                        settings.moveInputMode === m.id
                          ? 'border-teal-400/50 bg-teal-500/15 text-zinc-100'
                          : 'border-white/10 bg-[#0D0F14] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Piece Animation Speed</div>
                  <div className="text-[11px] text-zinc-400">Slide duration when pieces move across squares</div>
                </div>
                <div className="flex gap-1.5">
                  {ANIMATION_SPEEDS.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => onUpdateSettings({ animationSpeed: sp.id })}
                      className={`rounded border px-2.5 py-1 text-xs ${
                        settings.animationSpeed === sp.id
                          ? 'border-teal-400/50 bg-teal-500/15 text-zinc-100'
                          : 'border-white/10 bg-[#0D0F14] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Water Ripple, Board Overlays & Audio */}
            <section className="rounded-md border border-white/[0.08] bg-[#111318] divide-y divide-white/[0.06]">
              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <Waves className="h-3.5 w-3.5 text-teal-400" />
                    <span>Water Ripple Move Animation</span>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Concentric 3-ring ripple expands when a piece lands
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.waterRippleEnabled}
                  onChange={(e) => onUpdateSettings({ waterRippleEnabled: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Ripple Accent Tone</div>
                  <div className="text-[11px] text-zinc-400">Color of expanding concentric rings</div>
                </div>
                <div className="flex gap-1.5">
                  {(['teal', 'amber', 'ice'] as RippleAccentId[]).map((acc) => (
                    <button
                      key={acc}
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ rippleAccent: acc });
                        triggerRipplePreview();
                      }}
                      className={`rounded border px-2.5 py-1 text-xs capitalize ${
                        settings.rippleAccent === acc
                          ? 'border-teal-400/50 bg-teal-500/15 text-zinc-100'
                          : 'border-white/10 bg-[#0D0F14] text-zinc-400'
                      }`}
                    >
                      {acc}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                      <Volume2 className="h-3.5 w-3.5 text-teal-400" />
                      <span>Board Sound Effects</span>
                    </div>
                    <div className="text-[11px] text-zinc-400">Audio cues for moves, captures, checks, and castles</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.soundEnabled}
                    onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
                    className="h-4 w-4 accent-teal-400"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-zinc-400 w-14">Volume</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={settings.soundVolume}
                    disabled={!settings.soundEnabled}
                    onChange={(e) => onUpdateSettings({ soundVolume: Number(e.target.value) })}
                    className="flex-1 accent-teal-400 disabled:opacity-40"
                  />
                  <span className="w-9 text-right font-mono text-xs text-zinc-300 tabular-nums">
                    {settings.soundVolume}%
                  </span>
                  <button
                    type="button"
                    disabled={!settings.soundEnabled || settings.soundVolume === 0}
                    onClick={() => playChessSound('move', true, settings.soundVolume)}
                    className="rounded border border-white/10 bg-[#0D0F14] px-2.5 py-1 text-[11px] text-zinc-200 hover:border-teal-400/40 disabled:opacity-40"
                  >
                    Test
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Show Legal Move Hints</div>
                  <div className="text-[11px] text-zinc-400">Display destination dots when a piece is selected</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showLegalMoves}
                  onChange={(e) => onUpdateSettings({ showLegalMoves: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Highlight Last Move</div>
                  <div className="text-[11px] text-zinc-400">Tint origin and destination squares of the previous move</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.highlightLastMove}
                  onChange={(e) => onUpdateSettings({ highlightLastMove: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Board Coordinates</div>
                  <div className="text-[11px] text-zinc-400">Display algebraic rank and file labels</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showCoordinates}
                  onChange={(e) => onUpdateSettings({ showCoordinates: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Evaluation Bar</div>
                  <div className="text-[11px] text-zinc-400">Show live Stockfish advantage bar beside board</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showEvalBar}
                  onChange={(e) => onUpdateSettings({ showEvalBar: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Move Classification Badges</div>
                  <div className="text-[11px] text-zinc-400">Display !!, !, ?!, ?, ?? badges on board and move list</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showClassificationBadges}
                  onChange={(e) => onUpdateSettings({ showClassificationBadges: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Default Game Review Depth</div>
                  <div className="text-[11px] text-zinc-400">Stockfish search depth per move during batch review</div>
                </div>
                <select
                  value={settings.reviewDepth}
                  onChange={(e) => onUpdateSettings({ reviewDepth: Number(e.target.value) })}
                  className="rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1 text-xs text-zinc-200"
                >
                  <option value={8}>8 ply (Fast)</option>
                  <option value={12}>12 ply (Balanced)</option>
                  <option value={15}>15 ply (Deep)</option>
                  <option value={18}>18 ply (Tournament)</option>
                </select>
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Chess Helper Coaching Level</div>
                  <div className="text-[11px] text-zinc-400">Adapts explanation depth and terminology</div>
                </div>
                <select
                  value={settings.aiSkillLevel}
                  onChange={(e) =>
                    onUpdateSettings({ aiSkillLevel: e.target.value as StudioSettings['aiSkillLevel'] })
                  }
                  className="rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1 text-xs text-zinc-200"
                >
                  <option value="Beginner (<1000)">Beginner (&lt;1000)</option>
                  <option value="Intermediate (1000-1600)">Intermediate (1000-1600)</option>
                  <option value="Advanced (1600-2100)">Advanced (1600-2100)</option>
                  <option value="Master (2100+)">Master (2100+)</option>
                </select>
              </div>
            </section>

            {/* Keyboard Shortcuts */}
            <section className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Keyboard className="h-4 w-4 text-teal-400" />
                  <h2 className="font-display text-sm font-semibold text-zinc-100">
                    Keyboard Shortcuts
                  </h2>
                </div>
                <input
                  type="checkbox"
                  checked={settings.keyboardShortcutsEnabled}
                  onChange={(e) => onUpdateSettings({ keyboardShortcutsEnabled: e.target.checked })}
                  className="h-4 w-4 accent-teal-400"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                {[
                  ['Left / Right Arrow', 'Previous / Next move'],
                  ['Home / End', 'Jump to start / end of line'],
                  ['F', 'Flip board orientation'],
                  ['Space', 'Start / Stop Stockfish engine'],
                  ['Escape', 'Cancel queued premove'],
                  ['Ctrl+Alt+T', 'Open new analysis tab'],
                ].map(([keys, desc]) => (
                  <div key={keys} className="flex items-center justify-between rounded bg-[#0D0F14] px-2.5 py-1.5">
                    <span className="text-zinc-400">{desc}</span>
                    <kbd className="font-mono text-[11px] text-zinc-200">{keys}</kbd>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Right Live Preview Board */}
          <div className="space-y-3">
            <div className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-semibold text-zinc-200">
                  Live Appearance Preview
                </span>
                <button
                  type="button"
                  onClick={triggerRipplePreview}
                  className="rounded border border-teal-400/30 bg-teal-500/15 px-2.5 py-1 text-[11px] font-medium text-teal-200 hover:bg-teal-500/25"
                >
                  Test Ripple
                </button>
              </div>
              <div className="mx-auto w-full max-w-[320px]">
                <ChessBoardStage
                  fen="r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"
                  orientation="white"
                  lastMove={previewSq}
                  boardTheme={settings.boardTheme}
                  pieceTheme={settings.pieceTheme}
                  waterRippleEnabled={settings.waterRippleEnabled}
                  rippleAccent={settings.rippleAccent}
                  showCoordinates={settings.showCoordinates}
                  animationSpeed={settings.animationSpeed}
                  showLegalMoves={settings.showLegalMoves}
                  highlightLastMove={settings.highlightLastMove}
                  interactive={false}
                  onMove={() => {}}
                  rippleTriggerKey={`preview_${previewKey}`}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

