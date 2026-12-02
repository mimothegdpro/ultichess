import React, { useEffect, useRef, useState } from 'react';
import { Database, Download, RotateCcw, Upload } from 'lucide-react';
import type { GameCollection, GameReviewReport, PuzzleItem, RepertoireLine, StoredGame } from '../../types/chess';
import { exportEntireDatabaseJson, importDatabaseJson } from '../../services/db';

interface DatabaseManagerWorkspaceProps {
  games: StoredGame[];
  collections: GameCollection[];
  repertoireLines: RepertoireLine[];
  customPuzzles: PuzzleItem[];
  reviews: GameReviewReport[];
  onRefreshAll: () => Promise<void>;
  onResetDatabase: () => Promise<void>;
}

export const DatabaseManagerWorkspace: React.FC<DatabaseManagerWorkspaceProps> = ({
  games,
  collections,
  repertoireLines,
  customPuzzles,
  reviews,
  onRefreshAll,
  onResetDatabase,
}) => {
  const [storageEstimate, setStorageEstimate] = useState<{ usageMb: string; quotaMb: string } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          const usageMb = ((est.usage || 0) / (1024 * 1024)).toFixed(2);
          const quotaMb = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
          setStorageEstimate({ usageMb, quotaMb });
        })
        .catch(() => {});
    }
  }, [games.length, reviews.length]);

  const handleExportJson = async () => {
    const json = await exportEntireDatabaseJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess_studio_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Full IndexedDB archive exported.');
  };

  const handleExportAllPgn = () => {
    const pgn = games.map((g) => g.pgn.trim()).join('\n\n');
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess_studio_all_games.pgn`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${games.length} games to PGN.`);
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      try {
        const res = await importDatabaseJson(reader.result);
        await onRefreshAll();
        setStatusMessage(
          `Restored ${res.gamesImported} games and ${res.linesImported} repertoire lines.`
        );
      } catch {
        setStatusMessage('Failed to parse database JSON archive.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0A0B0E] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="border-b border-white/[0.08] pb-4">
          <h1 className="font-display text-xl font-semibold text-zinc-100">Database Manager</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Manage local IndexedDB persistence, archive backups, and PGN database exports.
          </p>
        </div>

        {/* Store Counts */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { label: 'Stored Games', value: games.length },
            { label: 'Collections', value: collections.length },
            { label: 'Repertoire Lines', value: repertoireLines.length },
            { label: 'Game Reviews', value: reviews.length },
            { label: 'Custom Puzzles', value: customPuzzles.length },
            {
              label: 'Browser Quota Used',
              value: storageEstimate ? `${storageEstimate.usageMb} MB` : 'IndexedDB Active',
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-md border border-white/[0.08] bg-[#111318] p-3.5">
              <div className="text-[11px] text-zinc-400">{stat.label}</div>
              <div className="mt-1 font-mono text-lg font-bold text-zinc-100">{stat.value}</div>
            </div>
          ))}
        </div>

        {/* Import / Export Controls */}
        <div className="rounded-md border border-white/[0.08] bg-[#111318] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-teal-400" />
            <h2 className="font-display text-sm font-semibold text-zinc-100">
              Backup &amp; Portability
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="flex h-9 items-center gap-1.5 rounded-md bg-teal-500 px-3.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Database (.json)</span>
            </button>

            <input
              ref={importRef}
              type="file"
              accept=".json"
              onChange={handleImportJsonFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#171A23] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1E222D]"
            >
              <Upload className="h-3.5 w-3.5 text-teal-400" />
              <span>Import Database (.json)</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllPgn}
              disabled={games.length === 0}
              className="flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#171A23] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1E222D] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export All Games (.pgn)</span>
            </button>
          </div>

          {statusMessage && <p className="font-mono text-xs text-teal-300">{statusMessage}</p>}
        </div>

        {/* Reset Control */}
        <div className="rounded-md border border-red-400/20 bg-red-500/5 p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-zinc-100">Reset Local Database</div>
            <div className="text-[11px] text-zinc-400">
              Clears custom games, reviews, and repertoire lines and restores the starter master database.
            </div>
          </div>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex h-8 items-center gap-1.5 rounded border border-red-400/30 bg-red-500/15 px-3 text-xs font-medium text-red-300 hover:bg-red-500/25"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Database</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onResetDatabase();
                  setConfirmReset(false);
                  setStatusMessage('Database reset to starter state.');
                }}
                className="rounded bg-red-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-400"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-100"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
