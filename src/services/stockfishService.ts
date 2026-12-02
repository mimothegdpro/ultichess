import { Chess } from 'chess.js';
import type { EngineConfig, EngineLine } from '../types/chess';
import { isLegalFen, uciLineToSan } from '../utils/chessTree';
import { formatScoreText } from '../utils/moveClassifier';

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  id: 'stockfish-19-wasm',
  name: 'Stockfish 19 Lite WASM',
  hashMb: 32,
  multiPv: 3,
  depthLimit: 18,
  limitStrength: false,
  uciElo: 2000,
  skillLevel: 20,
  showBestMoveArrow: true,
  showThreatArrow: false,
  autoAnalyze: true,
};

export interface PlayMoveOptions {
  elo: number | 'max';
  timeMode: 'clock' | 'movetime' | 'depth' | 'unlimited';
  wtimeMs?: number;
  btimeMs?: number;
  wincMs?: number;
  bincMs?: number;
  moveTimeMs?: number;
  depth?: number;
  moveOverheadMs?: number;
  hashMb?: number;
}

export interface PlayMoveResult {
  bestMoveUci: string;
  lines: EngineLine[];
  depth: number;
  scoreCp: number | null;
  scoreMate: number | null;
  scoreText: string;
}

interface ParsedUciInfo {
  multipv: number;
  depth: number;
  seldepth: number;
  nodes: number;
  nps: number;
  scoreCp: number | null;
  scoreMate: number | null;
  pvUci: string[];
  bound?: 'upperbound' | 'lowerbound';
}

function parseUciInfoLine(line: string, turn: 'w' | 'b'): ParsedUciInfo | null {
  if (!line.startsWith('info ')) return null;
  if (!line.includes(' score ')) return null;
  const tokens = line.split(/\s+/);

  let depth = 0;
  let seldepth = 0;
  let multipv = 1;
  let nodes = 0;
  let nps = 0;
  let scoreCp: number | null = null;
  let scoreMate: number | null = null;
  let pvUci: string[] = [];
  let bound: 'upperbound' | 'lowerbound' | undefined;

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'depth' && tokens[i + 1]) {
      depth = Number(tokens[++i]) || 0;
    } else if (t === 'seldepth' && tokens[i + 1]) {
      seldepth = Number(tokens[++i]) || 0;
    } else if (t === 'multipv' && tokens[i + 1]) {
      multipv = Number(tokens[++i]) || 1;
    } else if (t === 'nodes' && tokens[i + 1]) {
      nodes = Number(tokens[++i]) || 0;
    } else if (t === 'nps' && tokens[i + 1]) {
      nps = Number(tokens[++i]) || 0;
    } else if (t === 'score') {
      const kind = tokens[++i];
      const rawVal = Number(tokens[++i]);
      // Stockfish reports from side-to-move's perspective -> convert to White perspective
      const sign = turn === 'w' ? 1 : -1;
      if (kind === 'cp' && !Number.isNaN(rawVal)) {
        scoreCp = rawVal * sign;
      } else if (kind === 'mate' && !Number.isNaN(rawVal)) {
        scoreMate = rawVal * sign;
      }
      if (tokens[i + 1] === 'upperbound' || tokens[i + 1] === 'lowerbound') {
        bound = tokens[++i] as 'upperbound' | 'lowerbound';
      }
    } else if (t === 'pv') {
      pvUci = tokens.slice(i + 1).filter(Boolean);
      break;
    }
  }

  if (depth === 0 || pvUci.length === 0) return null;
  return { multipv, depth, seldepth, nodes, nps, scoreCp, scoreMate, pvUci, bound };
}

function pickSubOptimalMoveForLowElo(
  lines: EngineLine[],
  fallbackMove: string,
  elo: number,
  turn: 'w' | 'b'
): string {
  if (lines.length === 0) return fallbackMove;
  const top = lines[0];
  if (lines.length === 1) return top.pvUci[0] || fallbackMove;

  // Score from side-to-move's viewpoint (positive = good for mover)
  const sideEval = (line: EngineLine): number => {
    const sign = turn === 'w' ? 1 : -1;
    if (line.scoreMate !== null) {
      const m = line.scoreMate * sign;
      return m > 0 ? 10000 - m * 20 : -10000 - m * 20;
    }
    return (line.scoreCp ?? 0) * sign;
  };

  const bestScore = sideEval(top);
  // Below 1320, blend inaccuracy temperature smoothly (400 = very casual, 1300 = near-1320 club player)
  const clamped = Math.max(400, Math.min(1319, elo));
  const weakness = (1320 - clamped) / 920; // ~1.0 at 400 Elo, ~0.0 at 1320 Elo
  const blunderChance = 0.08 + weakness * 0.48;

  if (Math.random() > blunderChance) {
    return top.pvUci[0] || fallbackMove;
  }

  // Max acceptable cp drop scales smoothly with weakness so 400 plays human mistakes while 1100 stays solid
  const maxDrop = 140 + weakness * 480;
  const candidates = lines.filter((l) => {
    const drop = bestScore - sideEval(l);
    return l.pvUci[0] && drop <= maxDrop;
  });

  if (candidates.length <= 1) {
    return top.pvUci[0] || fallbackMove;
  }

  // Weight toward stronger candidates as Elo gets higher
  const idx = Math.min(
    candidates.length - 1,
    Math.floor(Math.pow(Math.random(), 1.6 - weakness * 0.9) * candidates.length)
  );
  return candidates[idx].pvUci[0] || fallbackMove;
}

export class StockfishWorkerClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private engineName = 'Stockfish 19 WASM';
  private activeFen = '';
  private activeTurn: 'w' | 'b' = 'w';
  private lineMap = new Map<number, EngineLine>();
  private searchSerial = 0;
  private onUpdateCallback: ((lines: EngineLine[], bestMove?: string) => void) | null = null;
  private onBestMoveResolve: ((result: { lines: EngineLine[]; bestMove?: string }) => void) | null = null;
  private isSearching = false;
  private stopSent = false;
  private pendingStart: (() => void) | null = null;
  private lastConfigSignature = '';

  public async init(): Promise<string> {
    if (this.readyPromise) {
      await this.readyPromise;
      return this.engineName;
    }

    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
        this.worker = worker;

        let uciOk = false;
        const timeout = window.setTimeout(() => {
          if (!uciOk) {
            reject(new Error('Stockfish WASM initialization timed out.'));
          }
        }, 15000);

        worker.onmessage = (event: MessageEvent<string>) => {
          const msg = typeof event.data === 'string' ? event.data.trim() : '';
          if (!msg) return;

          if (msg.startsWith('id name ')) {
            this.engineName = msg.slice('id name '.length).trim();
          } else if (msg === 'uciok') {
            uciOk = true;
            window.clearTimeout(timeout);
            worker.postMessage('isready');
          } else if (msg === 'readyok') {
            resolve();
          } else if (msg.startsWith('info ')) {
            this.handleInfo(msg);
          } else if (msg.startsWith('bestmove ')) {
            this.handleBestMove(msg);
          }
        };

        worker.onerror = (err) => {
          window.clearTimeout(timeout);
          reject(new Error(err.message || 'Stockfish Web Worker error'));
        };

        worker.postMessage('uci');
      } catch (err) {
        reject(err);
      }
    });

    await this.readyPromise;
    return this.engineName;
  }

  public getEngineName(): string {
    return this.engineName;
  }

  private handleInfo(line: string): void {
    if (!this.activeFen) return;
    const parsed = parseUciInfoLine(line, this.activeTurn);
    if (!parsed) return;

    const existing = this.lineMap.get(parsed.multipv);
    if (parsed.bound && existing && existing.depth >= parsed.depth) {
      return;
    }

    const pvSan = uciLineToSan(this.activeFen, parsed.pvUci.slice(0, 12));
    const scoreText = formatScoreText(parsed.scoreCp, parsed.scoreMate);

    this.lineMap.set(parsed.multipv, {
      multipv: parsed.multipv,
      depth: parsed.depth,
      seldepth: parsed.seldepth,
      nodes: parsed.nodes,
      nps: parsed.nps,
      scoreCp: parsed.scoreCp,
      scoreMate: parsed.scoreMate,
      scoreText,
      pvUci: parsed.pvUci,
      pvSan,
    });

    const sorted = Array.from(this.lineMap.values()).sort((a, b) => a.multipv - b.multipv);
    if (this.onUpdateCallback) {
      this.onUpdateCallback(sorted);
    }
  }

  private handleBestMove(line: string): void {
    this.isSearching = false;
    this.stopSent = false;
    const parts = line.split(/\s+/);
    const bestMove = parts[1] && parts[1] !== '(none)' ? parts[1] : undefined;
    const sorted = Array.from(this.lineMap.values()).sort((a, b) => a.multipv - b.multipv);

    if (this.pendingStart) {
      const next = this.pendingStart;
      this.pendingStart = null;
      next();
      return;
    }

    if (this.onUpdateCallback) {
      this.onUpdateCallback(sorted, bestMove);
    }

    if (this.onBestMoveResolve) {
      const resolver = this.onBestMoveResolve;
      this.onBestMoveResolve = null;
      resolver({ lines: sorted, bestMove });
    }
  }

  private applyOptions(config: EngineConfig, moveOverheadMs = 10): void {
    if (!this.worker) return;
    const clampedOverhead = Math.max(0, Math.min(5000, moveOverheadMs));
    const sig = `${config.hashMb}|${config.multiPv}|${config.skillLevel}|${config.limitStrength}|${config.uciElo}|${clampedOverhead}`;
    if (sig === this.lastConfigSignature) return;
    this.lastConfigSignature = sig;

    this.worker.postMessage(`setoption name Hash value ${Math.max(8, Math.min(256, config.hashMb))}`);
    this.worker.postMessage(`setoption name MultiPV value ${Math.max(1, Math.min(5, config.multiPv))}`);
    this.worker.postMessage(`setoption name Move Overhead value ${clampedOverhead}`);
    this.worker.postMessage(`setoption name Skill Level value ${Math.max(0, Math.min(20, config.skillLevel))}`);
    this.worker.postMessage(`setoption name UCI_LimitStrength value ${config.limitStrength ? 'true' : 'false'}`);
    if (config.limitStrength) {
      this.worker.postMessage(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, config.uciElo))}`);
    }
  }

  private issueStopIfSearching(): void {
    if (this.worker && this.isSearching && !this.stopSent) {
      this.stopSent = true;
      this.worker.postMessage('stop');
    }
  }

  public async analyzePosition(
    fen: string,
    config: EngineConfig,
    onUpdate: (lines: EngineLine[], bestMove?: string) => void
  ): Promise<void> {
    await this.init();
    if (!this.worker) return;

    const leg = isLegalFen(fen);
    if (!leg.valid) {
      this.stop();
      onUpdate([]);
      return;
    }

    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      this.stop();
      if (chess.isCheckmate()) {
        const mateForWhite = chess.turn() === 'b' ? 1 : -1;
        onUpdate([
          {
            multipv: 1,
            depth: 0,
            seldepth: 0,
            nodes: 0,
            nps: 0,
            scoreCp: null,
            scoreMate: mateForWhite,
            scoreText: chess.turn() === 'b' ? '1-0' : '0-1',
            pvUci: [],
            pvSan: [],
          },
        ]);
      } else {
        onUpdate([
          {
            multipv: 1,
            depth: 0,
            seldepth: 0,
            nodes: 0,
            nps: 0,
            scoreCp: 0,
            scoreMate: null,
            scoreText: '0.0',
            pvUci: [],
            pvSan: [],
          },
        ]);
      }
      return;
    }

    const serial = ++this.searchSerial;

    const startSearch = () => {
      if (!this.worker || serial !== this.searchSerial) return;
      this.activeFen = fen;
      this.activeTurn = chess.turn();
      this.lineMap.clear();
      this.onUpdateCallback = onUpdate;
      this.onBestMoveResolve = null;
      this.applyOptions(config);
      this.isSearching = true;
      this.stopSent = false;
      this.worker.postMessage(`position fen ${fen}`);
      const depthCmd = config.depthLimit > 0 ? `go depth ${config.depthLimit}` : 'go infinite';
      this.worker.postMessage(depthCmd);
    };

    if (this.isSearching) {
      this.pendingStart = startSearch;
      this.issueStopIfSearching();
    } else {
      startSearch();
    }
  }

  public async evaluateOnce(fen: string, depth: number, multiPv: number = 2): Promise<EngineLine[]> {
    await this.init();
    if (!this.worker) return [];

    const leg = isLegalFen(fen);
    if (!leg.valid) return [];

    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      if (chess.isCheckmate()) {
        const winnerIsWhite = chess.turn() === 'b';
        return [
          {
            multipv: 1,
            depth: 0,
            seldepth: 0,
            nodes: 0,
            nps: 0,
            scoreCp: winnerIsWhite ? 10000 : -10000,
            scoreMate: winnerIsWhite ? 1 : -1,
            scoreText: winnerIsWhite ? '1-0' : '0-1',
            pvUci: [],
            pvSan: [],
          },
        ];
      }
      return [
        {
          multipv: 1,
          depth: 0,
          seldepth: 0,
          nodes: 0,
          nps: 0,
          scoreCp: 0,
          scoreMate: null,
          scoreText: '0.0',
          pvUci: [],
          pvSan: [],
        },
      ];
    }

    const serial = ++this.searchSerial;

    return new Promise<EngineLine[]>((resolve) => {
      const start = () => {
        const worker = this.worker;
        if (!worker || serial !== this.searchSerial) {
          resolve([]);
          return;
        }
        this.activeFen = fen;
        this.activeTurn = chess.turn();
        this.lineMap.clear();
        this.onUpdateCallback = null;
        this.onBestMoveResolve = ({ lines }) => resolve(lines);
        this.applyOptions({
          ...DEFAULT_ENGINE_CONFIG,
          multiPv,
          depthLimit: depth,
        });
        this.isSearching = true;
        this.stopSent = false;
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${depth}`);
      };

      if (this.isSearching) {
        this.pendingStart = start;
        this.issueStopIfSearching();
      } else {
        start();
      }
    });
  }

  public async getBestMoveForPlay(fen: string, options: PlayMoveOptions): Promise<PlayMoveResult | null> {
    await this.init();
    if (!this.worker) return null;

    const leg = isLegalFen(fen);
    if (!leg.valid) return null;

    const chess = new Chess(fen);
    if (chess.isGameOver()) return null;

    const isLowElo = options.elo !== 'max' && options.elo < 1320;
    const isLimitedUci = options.elo !== 'max' && options.elo >= 1320;
    const lowEloDepth =
      options.elo === 'max'
        ? 16
        : options.elo < 650
          ? 2
          : options.elo < 950
            ? 3
            : options.elo < 1180
              ? 4
              : 5;

    const lowSkill =
      options.elo === 'max'
        ? 20
        : options.elo < 600
          ? 0
          : options.elo < 850
            ? 1
            : options.elo < 1100
              ? 2
              : 4;

    const engineConfig: EngineConfig = {
      ...DEFAULT_ENGINE_CONFIG,
      hashMb: options.hashMb ?? 32,
      multiPv: isLowElo ? 4 : 1,
      depthLimit: options.depth ?? (isLowElo ? lowEloDepth : 16),
      limitStrength: isLimitedUci,
      uciElo: isLimitedUci && typeof options.elo === 'number' ? Math.max(1320, Math.min(3190, options.elo)) : 2000,
      skillLevel: isLowElo ? lowSkill : 20,
    };

    const serial = ++this.searchSerial;

    return new Promise<PlayMoveResult | null>((resolve) => {
      const start = () => {
        const worker = this.worker;
        if (!worker || serial !== this.searchSerial) {
          resolve(null);
          return;
        }
        this.activeFen = fen;
        this.activeTurn = chess.turn();
        this.lineMap.clear();
        this.onUpdateCallback = null;
        this.onBestMoveResolve = ({ lines, bestMove }) => {
          if (serial !== this.searchSerial) {
            resolve(null);
            return;
          }
          const legalFallback = chess.moves({ verbose: true })[0];
          const fallbackUci = legalFallback
            ? `${legalFallback.from}${legalFallback.to}${legalFallback.promotion ?? ''}`
            : '';
          const rawMove = bestMove || lines[0]?.pvUci[0] || fallbackUci;
          if (!rawMove) {
            resolve(null);
            return;
          }

          const chosenMove =
            isLowElo && typeof options.elo === 'number'
              ? pickSubOptimalMoveForLowElo(lines, rawMove, options.elo, chess.turn())
              : rawMove;

          const top = lines[0];
          resolve({
            bestMoveUci: chosenMove,
            lines,
            depth: top?.depth ?? 0,
            scoreCp: top?.scoreCp ?? null,
            scoreMate: top?.scoreMate ?? null,
            scoreText: top?.scoreText ?? '0.0',
          });
        };

        this.applyOptions(engineConfig, options.moveOverheadMs ?? 20);
        this.isSearching = true;
        this.stopSent = false;
        worker.postMessage(`position fen ${fen}`);

        // Low-Elo calibration needs a bounded shallow depth so it never out-calculates 30+ moves deep
        if (isLowElo) {
          const capDepth = options.depth ? Math.min(options.depth, lowEloDepth) : lowEloDepth;
          worker.postMessage(`go depth ${capDepth}`);
          return;
        }

        if (options.timeMode === 'depth') {
          worker.postMessage(`go depth ${Math.max(1, Math.min(24, options.depth ?? 14))}`);
        } else if (options.timeMode === 'movetime') {
          const mt = Math.max(100, Math.min(30000, options.moveTimeMs ?? 1200));
          worker.postMessage(`go movetime ${mt}`);
        } else if (options.timeMode === 'clock') {
          const wt = Math.max(100, Math.round(options.wtimeMs ?? 60000));
          const bt = Math.max(100, Math.round(options.btimeMs ?? 60000));
          const wi = Math.max(0, Math.round(options.wincMs ?? 0));
          const bi = Math.max(0, Math.round(options.bincMs ?? 0));
          worker.postMessage(`go wtime ${wt} btime ${bt} winc ${wi} binc ${bi}`);
        } else {
          // Unlimited / no clock: strong & responsive 1.4s or requested depth
          worker.postMessage(options.depth ? `go depth ${options.depth}` : 'go movetime 1400');
        }
      };

      if (this.isSearching) {
        this.pendingStart = start;
        this.issueStopIfSearching();
      } else {
        start();
      }
    });
  }

  public stop(): void {
    this.searchSerial++;
    this.pendingStart = null;
    this.onUpdateCallback = null;
    if (this.onBestMoveResolve) {
      const r = this.onBestMoveResolve;
      this.onBestMoveResolve = null;
      r({ lines: Array.from(this.lineMap.values()) });
    }
    this.issueStopIfSearching();
  }

  public destroy(): void {
    this.stop();
    if (this.worker) {
      this.worker.postMessage('quit');
      this.worker.terminate();
      this.worker = null;
    }
    this.readyPromise = null;
  }
}

export const analysisEngine = new StockfishWorkerClient();
export const reviewEngine = new StockfishWorkerClient();
export const playEngine = new StockfishWorkerClient();
export const threatEngine = new StockfishWorkerClient();

export async function evaluateThreatMove(fen: string): Promise<string | undefined> {
  try {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) return undefined;
    // Flip side to move and clear en-passant square to ask Stockfish what the opponent threatens right now
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const flippedFen = parts.join(' ');
    const leg = isLegalFen(flippedFen);
    if (!leg.valid) return undefined;
    const lines = await threatEngine.evaluateOnce(flippedFen, 8, 1);
    return lines[0]?.pvUci[0];
  } catch {
    return undefined;
  }
}
