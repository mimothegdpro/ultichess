import React, { useState } from 'react';
import { Plus, X, RotateCcw, Edit2, Check, MessageSquare, Menu, Volume2, VolumeX } from 'lucide-react';
import type { ClosedTabEntry, WorkspaceTab } from '../../types/chess';

interface WorkspaceTabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  closedTabs: ClosedTabEntry[];
  helperOpen: boolean;
  soundEnabled: boolean;
  onOpenMobileNav: () => void;
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onCloseTab: (tabId: string) => void;
  onRenameTab: (tabId: string, title: string) => void;
  onReopenClosedTab: (index: number) => void;
  onToggleHelper: () => void;
  onToggleSound: () => void;
}

export const WorkspaceTabBar: React.FC<WorkspaceTabBarProps> = ({
  tabs,
  activeTabId,
  closedTabs,
  helperOpen,
  soundEnabled,
  onOpenMobileNav,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onRenameTab,
  onReopenClosedTab,
  onToggleHelper,
  onToggleSound,
}) => {
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [showReopenMenu, setShowReopenMenu] = useState(false);

  const beginRename = (tab: WorkspaceTab) => {
    setEditingTabId(tab.id);
    setDraftTitle(tab.title);
  };

  const commitRename = () => {
    if (editingTabId && draftTitle.trim()) {
      onRenameTab(editingTabId, draftTitle.trim());
    }
    setEditingTabId(null);
  };

  return (
    <header className="flex h-10 sm:h-11 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-white/[0.08] bg-[#101218] px-2 sm:px-3 select-none">
      {/* Mobile Sidebar Drawer Button */}
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation menu"
        className="flex md:hidden h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-300 hover:bg-white/[0.06]"
      >
        <Menu className="h-4 w-4" />
      </button>

      {/* Scrollable Tabs Strip */}
      <div className="flex h-full min-w-0 flex-1 items-end gap-0.5 overflow-x-auto pt-1">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isEditing = editingTabId === tab.id;

          return (
            <div
              key={tab.id}
              onClick={() => !isEditing && onSelectTab(tab.id)}
              onDoubleClick={() => beginRename(tab)}
              className={`group relative flex h-8 sm:h-9 max-w-[165px] sm:max-w-[205px] min-w-[92px] sm:min-w-[120px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t border-x border-t px-2.5 text-xs transition-colors ${
                isActive
                  ? 'border-white/[0.1] bg-[#0A0B0E] text-zinc-100'
                  : 'border-transparent bg-transparent text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-0 right-0 h-[2px] rounded-t bg-teal-400" />
              )}

              {isEditing ? (
                <div className="flex flex-1 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setEditingTabId(null);
                    }}
                    onBlur={commitRename}
                    autoFocus
                    className="w-full rounded bg-[#0A0B0E] px-1.5 py-0.5 text-xs text-zinc-100 outline-none ring-1 ring-teal-400/50"
                  />
                  <button
                    type="button"
                    onClick={commitRename}
                    className="text-teal-400 hover:text-teal-300"
                    title="Save name"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="flex-1 truncate font-medium whitespace-nowrap">{tab.title}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      beginRename(tab);
                    }}
                    title="Rename tab"
                    className="hidden rounded p-0.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200 group-hover:inline-flex"
                  >
                    <Edit2 className="h-3 w-3" />
                  </button>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      title="Close tab (Ctrl+W)"
                      aria-label={`Close ${tab.title}`}
                      className="rounded p-0.5 text-zinc-500 opacity-70 hover:bg-white/10 hover:text-zinc-100 group-hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}

        {/* New Tab */}
        <button
          type="button"
          onClick={onNewTab}
          title="New analysis tab (Ctrl+Alt+T)"
          aria-label="New analysis tab"
          className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          <Plus className="h-4 w-4" />
        </button>

        {/* Reopen Closed Tab */}
        {closedTabs.length > 0 && (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowReopenMenu((prev) => !prev)}
              title="Reopen recently closed tab (Ctrl+Shift+T)"
              className="flex h-7 sm:h-8 items-center gap-1 rounded-md px-2 text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reopen</span>
            </button>
            {showReopenMenu && (
              <div className="absolute left-0 top-9 z-50 w-56 rounded-lg border border-white/10 bg-[#151820] p-1 shadow-2xl">
                <div className="px-2 py-1 text-[11px] font-medium text-zinc-500">
                  Recently Closed Tabs
                </div>
                {closedTabs.map((entry, idx) => (
                  <button
                    key={`${entry.tab.id}_${entry.closedAt}`}
                    type="button"
                    onClick={() => {
                      onReopenClosedTab(idx);
                      setShowReopenMenu(false);
                    }}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/[0.06]"
                  >
                    <span className="truncate">{entry.tab.title}</span>
                    <span className="ml-2 font-mono text-[10px] text-zinc-500">Restore</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Persistent Right Actions: Sound Mute + Chess Helper Drawer */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleSound}
          title={soundEnabled ? 'Mute board sounds' : 'Enable board sounds'}
          aria-label={soundEnabled ? 'Mute board sounds' : 'Enable board sounds'}
          className={`flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-md border transition-colors ${
            soundEnabled
              ? 'border-white/10 bg-[#161922] text-zinc-300 hover:border-white/20 hover:text-zinc-100'
              : 'border-white/5 bg-[#111319] text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onToggleHelper}
          title="Toggle Chess Helper"
          className={`flex h-7 sm:h-8 items-center gap-1.5 rounded-md border px-2.5 sm:px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            helperOpen
              ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
              : 'border-white/10 bg-[#161922] text-zinc-200 hover:border-white/20 hover:bg-[#1C202B]'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5 text-teal-400" />
          <span className="hidden sm:inline">Chess Helper</span>
        </button>
      </div>
    </header>
  );
};
