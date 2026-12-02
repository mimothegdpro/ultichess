import React, { useState } from 'react';
import { Palette } from 'lucide-react';
import type { BoardThemeId, PieceThemeId, StudioSettings } from '../../types/chess';

export const STUDIO_BOARD_THEMES: Array<{ id: BoardThemeId; name: string; light: string; dark: string }> = [
  { id: 'slate', name: 'Slate', light: '#b6c0cc', dark: '#637385' },
  { id: 'tournament', name: 'Tournament', light: '#eeeed2', dark: '#769656' },
  { id: 'walnut', name: 'Walnut', light: '#e8d0b0', dark: '#a67853' },
  { id: 'emerald', name: 'Emerald', light: '#d7e2d9', dark: '#4b7462' },
  { id: 'rosewood', name: 'Rosewood', light: '#e6d2c0', dark: '#8b4c42' },
  { id: 'midnight', name: 'Midnight', light: '#899bb2', dark: '#334358' },
  { id: 'obsidian', name: 'Obsidian', light: '#525866', dark: '#282c35' },
];

export const STUDIO_PIECE_THEMES: Array<{ id: PieceThemeId; name: string }> = [
  { id: 'cburnett', name: 'Cburnett' },
  { id: 'ivory-onyx', name: 'Ivory & Onyx' },
  { id: 'studio-mono', name: 'Mono Slate' },
];

interface BoardThemeQuickButtonProps {
  settings: StudioSettings;
  onUpdateSettings: (updates: Partial<StudioSettings>) => void;
  compact?: boolean;
}

export const BoardThemeQuickButton: React.FC<BoardThemeQuickButtonProps> = ({
  settings,
  onUpdateSettings,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Board & piece themes"
        className={`flex items-center gap-1 rounded text-xs transition-colors whitespace-nowrap ${
          compact
            ? 'h-7 px-2 border border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
            : 'h-7 px-2 text-zinc-300 hover:bg-white/[0.06]'
        }`}
      >
        <Palette className="h-3.5 w-3.5 text-teal-400" />
        <span className="hidden sm:inline">Theme</span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-9 right-0 z-50 w-60 rounded-lg border border-white/15 bg-[#141720] p-3 shadow-2xl space-y-3">
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-zinc-300">Board Theme</div>
              <div className="grid grid-cols-2 gap-1.5">
                {STUDIO_BOARD_THEMES.map((t) => {
                  const active = settings.boardTheme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdateSettings({ boardTheme: t.id })}
                      className={`flex items-center gap-1.5 rounded border px-2 py-1 text-left text-[11px] transition-colors ${
                        active
                          ? 'border-teal-400/50 bg-teal-500/15 text-zinc-100'
                          : 'border-white/[0.08] bg-[#0D0F14] text-zinc-300 hover:border-white/20'
                      }`}
                    >
                      <span className="grid h-4 w-4 shrink-0 grid-cols-2 overflow-hidden rounded-[2px] border border-white/15">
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

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-zinc-300">Piece Style</div>
              <div className="grid grid-cols-3 gap-1">
                {STUDIO_PIECE_THEMES.map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ pieceTheme: pt.id })}
                    className={`rounded border px-1.5 py-1 text-[10px] font-medium transition-colors truncate ${
                      settings.pieceTheme === pt.id
                        ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
                        : 'border-white/[0.08] bg-[#0D0F14] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {pt.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
