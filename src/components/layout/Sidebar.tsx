import React from 'react';
import {
  Home,
  Microscope,
  ClipboardCheck,
  Puzzle,
  GitBranch,
  Compass,
  Library,
  Search,
  MessageSquareCode,
  Cpu,
  Database,
  Settings,
  Swords,
  Crown,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Users,
} from 'lucide-react';
import type { WorkspaceSection } from '../../types/chess';
import { BrandKnightSvg } from '../board/ChessPieceSvg';

interface SidebarProps {
  activeSection: WorkspaceSection;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  onSelectSection: (section: WorkspaceSection) => void;
}

const NAV_ITEMS: Array<{
  id: WorkspaceSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'primary' | 'training' | 'data' | 'system';
}> = [
  { id: 'home', label: 'Home', icon: Home, group: 'primary' },
  { id: 'play', label: 'Play vs Stockfish', icon: Swords, group: 'primary' },
  { id: 'online', label: '1v1 Online', icon: Users, group: 'primary' },
  { id: 'analysis', label: 'Analysis', icon: Microscope, group: 'primary' },
  { id: 'review', label: 'Game Review', icon: ClipboardCheck, group: 'primary' },
  { id: 'puzzles', label: 'Puzzles', icon: Puzzle, group: 'training' },
  { id: 'endgames', label: 'Endgame & Vision Lab', icon: Crown, group: 'training' },
  { id: 'repertoire', label: 'Opening Repertoire', icon: GitBranch, group: 'training' },
  { id: 'explorer', label: 'Opening Explorer', icon: Compass, group: 'training' },
  { id: 'library', label: 'Game Library', icon: Library, group: 'data' },
  { id: 'search', label: 'Position Search', icon: Search, group: 'data' },
  { id: 'helper', label: 'Chess Helper', icon: MessageSquareCode, group: 'system' },
  { id: 'engines', label: 'Engine Manager', icon: Cpu, group: 'system' },
  { id: 'databases', label: 'Database Manager', icon: Database, group: 'system' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'system' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
  onSelectSection,
}) => {
  const renderNavContent = (isCompact: boolean, isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col bg-[#0E1015] select-none">
      {/* Brand Header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] px-3">
        {!isCompact && (
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 bg-[#161922] text-teal-400">
              <BrandKnightSvg className="h-4 w-4" />
            </div>
            <span className="font-display text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap truncate">
              Chess Studio
            </span>
          </div>
        )}
        {isMobileDrawer ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 ${
              isCompact ? 'mx-auto' : ''
            }`}
          >
            {isCompact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Navigation List */}
      <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5" aria-label="Primary workspaces">
        {NAV_ITEMS.map((item, idx) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          const prevGroup = idx > 0 ? NAV_ITEMS[idx - 1].group : item.group;
          const showDivider = idx > 0 && prevGroup !== item.group;

          return (
            <React.Fragment key={item.id}>
              {showDivider && <div className="my-2 h-px bg-white/[0.06]" />}
              <button
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  if (isMobileDrawer) onCloseMobile();
                }}
                title={isCompact ? item.label : undefined}
                className={`group flex w-full items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-l-2 border-teal-400 bg-white/[0.06] text-zinc-100 rounded-r-md'
                    : 'rounded-md text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive ? 'text-teal-400' : 'text-zinc-500 group-hover:text-zinc-300'
                  }`}
                />
                {!isCompact && <span className="truncate">{item.label}</span>}
              </button>
            </React.Fragment>
          );
        })}
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop / Tablet Persistent Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r border-white/[0.08] transition-[width] duration-200 ${
          collapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderNavContent(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] border-r border-white/10 shadow-2xl">
            {renderNavContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
