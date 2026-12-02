import React, { useMemo, useRef, useState } from 'react';
import {
  ClipboardCheck,
  Download,
  FolderPlus,
  Library,
  Microscope,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { GameCollection, StoredGame } from '../../types/chess';
import { getMainline, importPgnToTree, splitMultiPgn } from '../../utils/chessTree';
import { identifyOpeningByMoves } from '../../data/openings';

interface GameLibraryWorkspaceProps {
  games: StoredGame[];
  collections: GameCollection[];
  onImportGames: (newGames: StoredGame[]) => Promise<void>;
  onDeleteGame: (id: string) => Promise<void>;
  onSaveCollection: (col: GameCollection) => Promise<void>;
  onDeleteCollection: (id: string) => Promise<void>;
  onOpenInAnalysis: (pgn: string, title: string) => void;
  onOpenInReview: (pgn: string) => void;
}

export const GameLibraryWorkspace: React.FC<GameLibraryWorkspaceProps> = ({
  games,
  collections,
  onImportGames,
  onDeleteGame,
  onSaveCollection,
  onDeleteCollection,
  onOpenInAnalysis,
  onOpenInReview,
}) => {
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pgnPaste, setPgnPaste] = useState('');
  const [targetCollectionId, setTargetCollectionId] = useState<string>(
    collections[1]?.id || collections[0]?.id || 'col_personal'
  );
  const [newColName, setNewColName] = useState('');
  const [showNewCol, setShowNewCol] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return games.filter((g) => {
      if (selectedCollectionId !== 'all' && g.collectionId !== selectedCollectionId) return false;
      if (resultFilter !== 'all' && g.result !== resultFilter) return false;
      if (dateFilter.trim() && !g.date.includes(dateFilter.trim())) return false;
      if (q) {
        const hay = `${g.white} ${g.black} ${g.opening} ${g.eco} ${g.event}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [games, selectedCollectionId, resultFilter, dateFilter, searchQuery]);

  const parseAndImportMultiPgn = async (rawText: string) => {
    const chunks = splitMultiPgn(rawText);
    const created: StoredGame[] = [];
    for (let i = 0; i < chunks.length; i++) {
      try {
        const parsed = importPgnToTree(chunks[i]);
        const mainline = getMainline(parsed.tree);
        if (mainline.length === 0) continue;
        const h = parsed.tree.headers;
        const op = identifyOpeningByMoves(mainline.map((m) => m.san));
        const res = (
          h.Result === '1-0' || h.Result === '0-1' || h.Result === '1/2-1/2' ? h.Result : '*'
        ) as StoredGame['result'];
        created.push({
          id: `game_${Date.now().toString(36)}_${i}`,
          white: h.White || 'White',
          black: h.Black || 'Black',
          whiteElo: h.WhiteElo ? Number(h.WhiteElo) : undefined,
          blackElo: h.BlackElo ? Number(h.BlackElo) : undefined,
          result: res,
          date: h.Date || new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
          event: h.Event || 'Imported Game',
          eco: h.ECO || op.eco,
          opening: h.Opening || op.name,
          pgn: chunks[i],
          collectionId: targetCollectionId,
          fens: parsed.fens,
          reviewed: false,
          createdAt: Date.now() + i,
        });
      } catch {
        // skip invalid chunk
      }
    }

    if (created.length === 0) {
      setImportStatus('No valid PGN games found in input.');
      return;
    }

    await onImportGames(created);
    setImportStatus(`Imported ${created.length} game${created.length > 1 ? 's' : ''}.`);
    setPgnPaste('');
    window.setTimeout(() => {
      setImportModalOpen(false);
      setImportStatus(null);
    }, 900);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void parseAndImportMultiPgn(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportFilteredPgn = () => {
    const content = filteredGames.map((g) => g.pgn.trim()).join('\n\n');
    const blob = new Blob([content], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess_studio_library_${filteredGames.length}_games.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateCollection = async () => {
    const name = newColName.trim();
    if (!name) return;
    const col: GameCollection = {
      id: `col_${Date.now().toString(36)}`,
      name,
      description: 'Custom game collection',
      createdAt: Date.now(),
    };
    await onSaveCollection(col);
    setSelectedCollectionId(col.id);
    setNewColName('');
    setShowNewCol(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Collections Sidebar */}
      <aside className="w-full lg:w-60 xl:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#0F1117] p-3 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="font-display text-xs font-semibold text-zinc-300">Collections</span>
          <button
            type="button"
            onClick={() => setShowNewCol((p) => !p)}
            title="Create collection"
            className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>

        {showNewCol && (
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleCreateCollection()}
              placeholder="Collection name"
              className="flex-1 min-w-0 rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 text-xs text-zinc-100 outline-none"
            />
            <button
              type="button"
              onClick={handleCreateCollection}
              className="rounded bg-teal-500 px-2.5 text-xs font-semibold text-[#0A0B0E]"
            >
              Add
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 lg:flex-col lg:space-y-1 lg:gap-0">
          <button
            type="button"
            onClick={() => setSelectedCollectionId('all')}
            className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 lg:py-2 lg:w-full text-xs font-medium transition-colors ${
              selectedCollectionId === 'all'
                ? 'bg-teal-500/15 text-teal-200'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            <span>All Games</span>
            <span className="font-mono text-[11px]">{games.length}</span>
          </button>

          {collections.map((col) => {
            const count = games.filter((g) => g.collectionId === col.id).length;
            const isBuiltIn = col.id === 'col_classics' || col.id === 'col_personal';
            return (
              <div
                key={col.id}
                onClick={() => setSelectedCollectionId(col.id)}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 lg:py-2 lg:w-full text-xs transition-colors ${
                  selectedCollectionId === col.id
                    ? 'bg-teal-500/15 text-teal-200'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                }`}
              >
                <span className="truncate">{col.name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono text-[11px]">{count}</span>
                  {!isBuiltIn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteCollection(col.id);
                        if (selectedCollectionId === col.id) setSelectedCollectionId('all');
                      }}
                      className="hidden text-zinc-500 hover:text-red-400 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Library Table */}
      <div className="flex flex-1 flex-col min-w-0 lg:min-h-0">
        {/* Filter & Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.08] bg-[#111318] px-3 py-3 sm:px-4">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search player, opening, ECO, event..."
                className="h-8 w-full rounded-md border border-white/10 bg-[#0A0B0E] pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-teal-400/50"
              />
            </div>

            <select
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value)}
              className="h-8 rounded-md border border-white/10 bg-[#0A0B0E] px-2.5 text-xs text-zinc-200"
            >
              <option value="all">All Results</option>
              <option value="1-0">1-0 (White won)</option>
              <option value="0-1">0-1 (Black won)</option>
              <option value="1/2-1/2">1/2-1/2 (Draw)</option>
            </select>

            <input
              type="text"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              placeholder="Year / Date"
              className="h-8 w-28 sm:w-36 rounded-md border border-white/10 bg-[#0A0B0E] px-2.5 font-mono text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-teal-400/50"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="flex h-8 items-center gap-1.5 rounded-md bg-teal-500 px-3 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import PGN</span>
            </button>
            <button
              type="button"
              disabled={filteredGames.length === 0}
              onClick={handleExportFilteredPgn}
              className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#171A23] px-3 text-xs font-medium text-zinc-200 hover:bg-[#1E222D] disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export PGN</span>
            </button>
          </div>
        </div>

        {/* Games List */}
        <div className="flex-1 lg:overflow-y-auto p-3 sm:p-4">
          {filteredGames.length === 0 ? (
            <div className="mx-auto max-w-md rounded-md border border-white/[0.07] bg-[#111318] p-8 text-center space-y-2">
              <Library className="mx-auto h-7 w-7 text-zinc-500" />
              <div className="font-display text-sm font-semibold text-zinc-200">
                No Matching Games
              </div>
              <p className="text-xs text-zinc-400">
                Import a PGN file or adjust your search filters to view games in this collection.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border border-white/[0.08] bg-[#111318]">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-white/[0.08] bg-[#0E1015] text-[11px] font-medium text-zinc-400">
                  <tr>
                    <th className="px-3 py-2.5">Players</th>
                    <th className="px-3 py-2.5">Opening</th>
                    <th className="px-3 py-2.5">Result</th>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Accuracy</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredGames.map((g) => (
                    <tr key={g.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-zinc-100">
                          {g.white} <span className="text-zinc-500">vs</span> {g.black}
                        </div>
                        <div className="text-[11px] text-zinc-500">{g.event}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-teal-300 mr-1.5">{g.eco}</span>
                        <span className="text-zinc-300">{g.opening}</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-zinc-200">{g.result}</td>
                      <td className="px-3 py-2.5 font-mono text-zinc-400">{g.date}</td>
                      <td className="px-3 py-2.5 font-mono text-zinc-300">
                        {g.reviewed && g.whiteAccuracy !== undefined
                          ? `${g.whiteAccuracy}% / ${g.blackAccuracy}%`
                          : 'Not reviewed'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenInAnalysis(g.pgn, `${g.white} vs ${g.black}`)}
                            className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 py-1 text-[11px] text-zinc-200 hover:border-teal-400/40"
                          >
                            <Microscope className="h-3 w-3 text-teal-400" />
                            <span>Analyze</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInReview(g.pgn)}
                            className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 py-1 text-[11px] text-zinc-200 hover:border-teal-400/40"
                          >
                            <ClipboardCheck className="h-3 w-3 text-teal-400" />
                            <span>Review</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteGame(g.id)}
                            title="Delete game"
                            className="rounded p-1 text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Import PGN Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-lg border border-white/15 bg-[#13161E] p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-zinc-100">
                Import PGN Games into Library
              </h3>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="text-xs text-zinc-400 hover:text-zinc-100"
              >
                Close
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <select
                value={targetCollectionId}
                onChange={(e) => setTargetCollectionId(e.target.value)}
                className="flex-1 rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1.5 text-xs text-zinc-200"
              >
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    Collection: {c.name}
                  </option>
                ))}
              </select>

              <input
                ref={fileInputRef}
                type="file"
                accept=".pgn,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-8 items-center gap-1.5 rounded border border-white/15 bg-[#191D28] px-3 text-xs font-medium text-zinc-100 hover:bg-[#232836]"
              >
                <Upload className="h-3.5 w-3.5 text-teal-400" />
                <span>Choose .pgn File</span>
              </button>
            </div>

            <textarea
              value={pgnPaste}
              onChange={(e) => setPgnPaste(e.target.value)}
              rows={8}
              placeholder="Or paste one or multiple PGN games here..."
              className="w-full rounded border border-white/10 bg-[#0A0B0E] p-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-teal-400/50"
            />

            {importStatus && <p className="text-xs text-teal-300">{importStatus}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void parseAndImportMultiPgn(pgnPaste)}
                className="rounded bg-teal-500 px-4 py-1.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
              >
                Import PGN Text
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
