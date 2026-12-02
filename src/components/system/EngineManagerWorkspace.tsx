import React, { useState } from 'react';
import { Cpu, Play, RotateCcw } from 'lucide-react';
import type { EngineConfig } from '../../types/chess';
import { analysisEngine, DEFAULT_ENGINE_CONFIG } from '../../services/stockfishService';
import { INITIAL_FEN } from '../../utils/chessTree';

interface EngineManagerWorkspaceProps {
  engineName: string;
  defaultConfig: EngineConfig;
  onSaveDefaultConfig: (config: EngineConfig) => Promise<void>;
}

export const EngineManagerWorkspace: React.FC<EngineManagerWorkspaceProps> = ({
  engineName,
  defaultConfig,
  onSaveDefaultConfig,
}) => {
  const [config, setConfig] = useState<EngineConfig>(defaultConfig);
  const [savedNotice, setSavedNotice] = useState(false);
  const [benchmarkResult, setBenchmarkResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const update = (updates: Partial<EngineConfig>) => {
    const next = { ...config, ...updates };
    setConfig(next);
    void onSaveDefaultConfig(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1200);
  };

  const runEngineSelfTest = async () => {
    setTesting(true);
    setBenchmarkResult(null);
    const t0 = performance.now();
    try {
      const lines = await analysisEngine.evaluateOnce(INITIAL_FEN, 12, 1);
      const elapsed = Math.round(performance.now() - t0);
      const top = lines[0];
      if (top) {
        setBenchmarkResult(
          `${analysisEngine.getEngineName()} verified in ${elapsed}ms · Depth ${top.depth} · Best ${top.pvSan[0] || top.pvUci[0]} (${top.scoreText}) · ${top.nps.toLocaleString()} nps`
        );
      } else {
        setBenchmarkResult('Engine responded but returned no principal variation.');
      }
    } catch (err: unknown) {
      setBenchmarkResult(err instanceof Error ? err.message : 'Engine self-test failed.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0A0B0E] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-zinc-100">Engine Manager</h1>
            <p className="mt-1 text-xs text-zinc-400">
              Configure Stockfish WebAssembly UCI options, Multi-PV behavior, and strength limits.
            </p>
          </div>
          {savedNotice && <span className="font-mono text-xs text-teal-300">Configuration saved</span>}
        </div>

        {/* Active Engine Card */}
        <div className="rounded-md border border-white/[0.08] bg-[#111318] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-teal-400/30 bg-teal-500/12 text-teal-300">
                <Cpu className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-zinc-100">{engineName}</div>
                <div className="truncate font-mono text-xs text-zinc-400">
                  Single-threaded WASM Web Worker · /stockfish/stockfish-19-lite-single.js
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={runEngineSelfTest}
              disabled={testing}
              className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#171A23] px-3 text-xs font-medium text-zinc-200 hover:bg-[#1E222D] disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 text-teal-400" />
              <span>{testing ? 'Benchmarking...' : 'Run Depth-12 Benchmark'}</span>
            </button>
          </div>

          {benchmarkResult && (
            <div className="rounded border border-teal-400/25 bg-teal-500/10 px-3 py-2 font-mono text-xs text-teal-200">
              {benchmarkResult}
            </div>
          )}
        </div>

        {/* UCI Parameters */}
        <div className="rounded-md border border-white/[0.08] bg-[#111318] divide-y divide-white/[0.06]">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-xs font-semibold text-zinc-100">Principal Variations (Multi-PV)</div>
              <div className="text-[11px] text-zinc-400">Number of top candidate lines computed simultaneously</div>
            </div>
            <select
              value={config.multiPv}
              onChange={(e) => update({ multiPv: Number(e.target.value) })}
              className="rounded border border-white/10 bg-[#0A0B0E] px-3 py-1.5 font-mono text-xs text-zinc-100"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-xs font-semibold text-zinc-100">Transposition Hash Table (MB)</div>
              <div className="text-[11px] text-zinc-400">Memory allocated to Stockfish position hash</div>
            </div>
            <select
              value={config.hashMb}
              onChange={(e) => update({ hashMb: Number(e.target.value) })}
              className="rounded border border-white/10 bg-[#0A0B0E] px-3 py-1.5 font-mono text-xs text-zinc-100"
            >
              {[16, 32, 64, 128].map((mb) => (
                <option key={mb} value={mb}>
                  {mb} MB
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-xs font-semibold text-zinc-100">Default Search Depth Limit</div>
              <div className="text-[11px] text-zinc-400">Stop automatically at depth, or run infinite analysis</div>
            </div>
            <select
              value={config.depthLimit}
              onChange={(e) => update({ depthLimit: Number(e.target.value) })}
              className="rounded border border-white/10 bg-[#0A0B0E] px-3 py-1.5 font-mono text-xs text-zinc-100"
            >
              {[12, 16, 18, 20, 24, 0].map((d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Infinite' : `Depth ${d}`}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-xs font-semibold text-zinc-100">Skill Level (0–20)</div>
              <div className="text-[11px] text-zinc-400">UCI Skill Level when evaluating or sparring</div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={20}
                value={config.skillLevel}
                onChange={(e) => update({ skillLevel: Number(e.target.value) })}
                className="accent-teal-400"
              />
              <span className="w-7 text-right font-mono text-xs text-zinc-200">{config.skillLevel}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-xs font-semibold text-zinc-100">UCI_LimitStrength &amp; Target Elo</div>
              <div className="text-[11px] text-zinc-400">Cap engine playing strength to a calibrated Elo</div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={config.limitStrength}
                onChange={(e) => update({ limitStrength: e.target.checked })}
                className="accent-teal-400"
              />
              <input
                type="number"
                min={1320}
                max={3190}
                step={50}
                disabled={!config.limitStrength}
                value={config.uciElo}
                onChange={(e) => update({ uciElo: Number(e.target.value) })}
                className="w-20 rounded border border-white/10 bg-[#0A0B0E] px-2 py-1 font-mono text-xs text-zinc-100 disabled:opacity-40"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-xs font-semibold text-zinc-100">Show Best Move Arrow</div>
              <div className="text-[11px] text-zinc-400">Overlay Stockfish top recommendation arrow on the board</div>
            </div>
            <input
              type="checkbox"
              checked={config.showBestMoveArrow}
              onChange={(e) => update({ showBestMoveArrow: e.target.checked })}
              className="accent-teal-400 h-4 w-4"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => update(DEFAULT_ENGINE_CONFIG)}
            className="flex h-8 items-center gap-1.5 rounded border border-white/10 bg-[#141720] px-3 text-xs text-zinc-300 hover:bg-[#1B1F2B]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Engine Defaults</span>
          </button>
        </div>
      </div>
    </div>
  );
};
