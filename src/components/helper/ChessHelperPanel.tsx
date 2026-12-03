import React, { useEffect, useRef, useState } from 'react';
import { MessageSquareCode, Send, Trash2, X } from 'lucide-react';
import type { ChatMessage, EngineLine, StudioSettings, WorkspaceSection } from '../../types/chess';

interface ChessHelperPanelProps {
  variant: 'drawer' | 'workspace';
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  currentFen: string;
  activeSection: WorkspaceSection;
  engineLines: EngineLine[];
  settings: StudioSettings;
  onUpdateSkillLevel: (level: StudioSettings['aiSkillLevel']) => void;
  onSendMessage: (text: string) => void;
  onClearMessages: () => void;
  onCloseDrawer?: () => void;
}

const QUICK_PROMPTS = [
  'Explain the key ideas in this position.',
  'Why does Stockfish recommend its top line here?',
  'What tactical threats should both sides watch for?',
  'Suggest a focused training exercise based on this position.',
];

export const ChessHelperPanel: React.FC<ChessHelperPanelProps> = ({
  variant,
  messages,
  isLoading,
  error,
  currentFen,
  activeSection,
  engineLines,
  settings,
  onUpdateSkillLevel,
  onSendMessage,
  onClearMessages,
  onCloseDrawer,
}) => {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const topEval = engineLines[0];

  return (
    <div
      className={`flex flex-col bg-[#101218] ${
        variant === 'workspace'
          ? 'h-full w-full max-w-4xl mx-auto border-x border-white/[0.08]'
          : 'h-full w-full border-l border-white/[0.08]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquareCode className="h-4 w-4 text-teal-400" />
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-100">Chess Helper</h2>
            <p className="text-[11px] text-zinc-400">
              Position coach backed by live Stockfish evaluation
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearMessages}
              title="Clear conversation"
              className="rounded p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          {variant === 'drawer' && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              title="Close helper"
              className="rounded p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Ground-Truth Context Strip */}
      <div className="border-b border-white/[0.08] bg-[#0B0D11] px-4 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-zinc-400 capitalize">Workspace: {activeSection}</span>
          <select
            value={settings.aiSkillLevel}
            onChange={(e) => onUpdateSkillLevel(e.target.value as StudioSettings['aiSkillLevel'])}
            className="rounded border border-white/10 bg-[#151820] px-2 py-0.5 text-[11px] text-zinc-200"
          >
            <option value="Beginner (<1000)">Beginner (&lt;1000)</option>
            <option value="Intermediate (1000-1600)">Intermediate (1000-1600)</option>
            <option value="Advanced (1600-2100)">Advanced (1600-2100)</option>
            <option value="Master (2100+)">Master (2100+)</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-zinc-500">
          <span className="truncate">FEN: {currentFen}</span>
          <span className="shrink-0 text-teal-300">
            {topEval ? `SF ${topEval.scoreText} (d${topEval.depth})` : 'SF idle'}
          </span>
        </div>
      </div>

      {/* Chat Thread */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <p className="text-xs leading-relaxed text-zinc-400">
              Ask about the active position, brilliant sacrifices, blunders, opening plans, or puzzle hints. Every engine citation uses live Stockfish data from your board.
            </p>
            <div className="space-y-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => onSendMessage(qp)}
                  className="block w-full rounded-md border border-white/[0.08] bg-[#141720] px-3 py-2 text-left text-xs text-zinc-200 transition-colors hover:border-teal-400/35 hover:bg-[#191D28]"
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-md px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'ml-6 border border-teal-400/25 bg-teal-500/12 text-zinc-100'
                  : 'mr-2 border border-white/[0.08] bg-[#151821] text-zinc-200'
              }`}
            >
              {msg.text}
            </div>
          ))
        )}

        {isLoading && (
          <div className="mr-2 rounded-md border border-white/[0.08] bg-[#151821] px-3.5 py-2.5 text-xs text-zinc-400">
            Analyzing position and Stockfish lines...
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Input Composer */}
      <form onSubmit={handleSubmit} className="border-t border-white/[0.08] p-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about moves, plans, or tactics..."
            className="h-9 flex-1 rounded-md border border-white/10 bg-[#0A0B0E] px-3 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-teal-400/50"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Send question"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-teal-500 text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
