import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flag,
  FlipVertical2,
  Globe,
  Handshake,
  Link2,
  Lock,
  LogOut,
  Maximize2,
  MessageSquare,
  Microscope,
  Minimize2,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Swords,
  Undo2,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type { MoveTree, StudioSettings } from '../../types/chess';
import { identifyOpeningByMoves } from '../../data/openings';
import { addMoveToTree, createTreeFromFen, exportTreeToPgn, INITIAL_FEN } from '../../utils/chessTree';
import { getMaterialSummary } from '../../utils/material';
import { playChessSound } from '../../utils/sound';
import { ChessBoardStage } from '../board/ChessBoardStage';
import { ChessPieceSvg } from '../board/ChessPieceSvg';
import { FittedBoardFrame } from '../board/FittedBoardFrame';
import { BoardThemeQuickButton } from '../board/BoardThemePopover';

interface Online1v1WorkspaceProps {
  settings: StudioSettings;
  initialRoomCode?: string | null;
  onConsumeInitialRoomCode?: () => void;
  onUpdateSettings: (updates: Partial<StudioSettings>) => void;
  onOpenInAnalysis: (pgn: string, title: string) => void;
  onOpenInReview: (pgn: string) => void;
  onSaveToLibrary: (tree: MoveTree) => Promise<void>;
}

type SeatColor = 'w' | 'b';

interface OnlineMoveRecord {
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  flags?: string;
  fen: string;
}

interface OnlineChatEntry {
  id: string;
  senderColor: SeatColor | 'system' | 'spectator';
  senderName: string;
  text: string;
  timestamp: number;
}

interface OnlineRoomSnapshot {
  code: string;
  isPublic?: boolean;
  variantLabel?: string;
  allowTakebacks?: boolean;
  startFen: string;
  fen: string;
  moves: OnlineMoveRecord[];
  status: 'waiting' | 'playing' | 'ended';
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  resultReason: string;
  timeControl: {
    mode: 'clock' | 'unlimited';
    baseMs: number;
    incMs: number;
  };
  whiteMs: number | null;
  blackMs: number | null;
  clockActive: boolean;
  serverNow: number;
  white: { name: string; joined: boolean; connected: boolean; score?: number };
  black: { name: string; joined: boolean; connected: boolean; score?: number };
  drawOfferBy: SeatColor | null;
  takebackOfferBy?: SeatColor | null;
  rematchVotes: { w: boolean; b: boolean };
  chat: OnlineChatEntry[];
  spectators: number;
}

interface LobbyRoomSummary {
  code: string;
  variantLabel: string;
  allowTakebacks: boolean;
  status: 'waiting' | 'playing' | 'ended';
  timeControl: {
    mode: 'clock' | 'unlimited';
    baseMs: number;
    incMs: number;
  };
  whiteName: string;
  blackName: string;
  whiteJoined: boolean;
  blackJoined: boolean;
  movesCount: number;
  spectators: number;
  createdAt: number;
}

interface LobbyFeedState {
  rooms: LobbyRoomSummary[];
  queueCounts: Record<string, number>;
  totalQueued: number;
  lobbyOnline: number;
}

interface StoredSession {
  code: string;
  playerToken: string;
  seat: SeatColor | 'spectator';
  playerName: string;
}

const SESSION_STORAGE_KEY = 'chess_studio_online_room_v1';

const ONLINE_TIME_CONTROLS = [
  { id: '1_0', label: '1+0 Bullet', short: '1+0', mode: 'clock' as const, baseMin: 1, incSec: 0 },
  { id: '3_0', label: '3+0 Blitz', short: '3+0', mode: 'clock' as const, baseMin: 3, incSec: 0 },
  { id: '3_2', label: '3+2 Blitz', short: '3+2', mode: 'clock' as const, baseMin: 3, incSec: 2 },
  { id: '5_0', label: '5+0 Blitz', short: '5+0', mode: 'clock' as const, baseMin: 5, incSec: 0 },
  { id: '10_0', label: '10+0 Rapid', short: '10+0', mode: 'clock' as const, baseMin: 10, incSec: 0 },
  { id: '15_10', label: '15+10 Rapid', short: '15+10', mode: 'clock' as const, baseMin: 15, incSec: 10 },
  { id: 'unlimited', label: 'Unlimited', short: 'Untimed', mode: 'unlimited' as const, baseMin: 10, incSec: 0 },
];

const VARIANT_PRESETS = [
  {
    id: 'standard',
    label: 'Standard Chess',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  },
  {
    id: 'kings_gambit',
    label: "King's Gambit (1.e4 e5 2.f4)",
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq - 0 2',
  },
  {
    id: 'italian',
    label: 'Italian Game (Giuoco Piano)',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
  },
  {
    id: 'najdorf',
    label: 'Sicilian Najdorf',
    fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6',
  },
  {
    id: 'queens_gambit',
    label: "Queen's Gambit (1.d4 d5 2.c4)",
    fen: 'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq - 0 2',
  },
  {
    id: 'knight_odds',
    label: 'Knight Odds (White -Nb1)',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 1',
  },
  {
    id: 'rook_odds',
    label: 'Rook Odds (White -Ra1)',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1',
  },
  {
    id: 'custom',
    label: 'Custom Starting FEN',
    fen: '',
  },
];

const QUICK_CHAT_PHRASES = ['Good luck!', 'Nice move', 'Well played', 'Thanks!', 'Rematch?'];

function formatClockDisplay(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--';
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (clamped < 20_000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatTimeControlLabel(tc: { mode: 'clock' | 'unlimited'; baseMs: number; incMs: number }): string {
  if (tc.mode === 'unlimited') return 'Untimed';
  const mins = Math.round((tc.baseMs / 60_000) * 10) / 10;
  const inc = Math.round(tc.incMs / 1000);
  return `${mins}+${inc}`;
}

function formatSeriesScore(score: number | undefined): string {
  const n = score ?? 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function loadStoredSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.code === 'string' && typeof parsed.playerToken === 'string') {
      return {
        code: parsed.code,
        playerToken: parsed.playerToken,
        seat: parsed.seat === 'w' || parsed.seat === 'b' ? parsed.seat : 'spectator',
        playerName: typeof parsed.playerName === 'string' ? parsed.playerName : 'Player',
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export const Online1v1Workspace: React.FC<Online1v1WorkspaceProps> = ({
  settings,
  initialRoomCode,
  onConsumeInitialRoomCode,
  onUpdateSettings,
  onOpenInAnalysis,
  onOpenInReview,
  onSaveToLibrary,
}) => {
  const [arenaMode, setArenaMode] = useState<'online' | 'local'>('online');
  const [lobbyTab, setLobbyTab] = useState<'quick' | 'browse' | 'custom'>('quick');
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [blindfoldMode, setBlindfoldMode] = useState(false);

  // Lobby form state
  const [playerName, setPlayerName] = useState<string>('Player 1');
  const [colorChoice, setColorChoice] = useState<'white' | 'random' | 'black'>('random');
  const [selectedTcId, setSelectedTcId] = useState<string>('5_0');
  const [quickTcId, setQuickTcId] = useState<string>('5_0');
  const [isPublicRoom, setIsPublicRoom] = useState<boolean>(true);
  const [allowTakebacks, setAllowTakebacks] = useState<boolean>(true);
  const [variantId, setVariantId] = useState<string>('standard');
  const [customStartFen, setCustomStartFen] = useState<string>(INITIAL_FEN);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [lobbyBusy, setLobbyBusy] = useState<boolean>(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);

  // Live lobby feed & quick-match queue state
  const [lobbyFeed, setLobbyFeed] = useState<LobbyFeedState>({
    rooms: [],
    queueCounts: {},
    totalQueued: 0,
    lobbyOnline: 0,
  });
  const [lobbyWsConnected, setLobbyWsConnected] = useState<boolean>(false);
  const [inQueueTc, setInQueueTc] = useState<string | null>(null);
  const [queueWaitSec, setQueueWaitSec] = useState<number>(0);
  const lobbyWsRef = useRef<WebSocket | null>(null);
  const playerNameRef = useRef<string>(playerName);
  useEffect(() => {
    playerNameRef.current = playerName;
  }, [playerName]);

  // Active online session state
  const [session, setSession] = useState<StoredSession | null>(() => loadStoredSession());
  const [room, setRoom] = useState<OnlineRoomSnapshot | null>(null);
  const [wsState, setWsState] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle');
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [onlineOrientation, setOnlineOrientation] = useState<'white' | 'black'>('white');
  const [onlineRightTab, setOnlineRightTab] = useState<'moves' | 'chat'>('moves');
  const [onlinePreviewIdx, setOnlinePreviewIdx] = useState<number | null>(null);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState<string>('');
  const [confirmingResign, setConfirmingResign] = useState<boolean>(false);
  const [queuedPremove, setQueuedPremove] = useState<[string, string] | null>(null);
  const [premoveResetKey, setPremoveResetKey] = useState<number>(0);

  // Smooth client clock display synced to server snapshot
  const [displayWhiteMs, setDisplayWhiteMs] = useState<number | null>(null);
  const [displayBlackMs, setDisplayBlackMs] = useState<number | null>(null);
  const snapshotAnchorRef = useRef<{ receivedAt: number; whiteMs: number | null; blackMs: number | null }>({
    receivedAt: Date.now(),
    whiteMs: null,
    blackMs: null,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const prevMovesCountRef = useRef<number>(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Local Pass & Play state
  const [localFen, setLocalFen] = useState<string>(INITIAL_FEN);
  const [localMoves, setLocalMoves] = useState<OnlineMoveRecord[]>([]);
  const [localOrientation, setLocalOrientation] = useState<'white' | 'black'>('white');
  const [localAutoFlip, setLocalAutoFlip] = useState<boolean>(true);
  const [localStatus, setLocalStatus] = useState<'playing' | 'ended'>('playing');
  const [localResult, setLocalResult] = useState<'1-0' | '0-1' | '1/2-1/2' | '*'>('*');
  const [localReason, setLocalReason] = useState<string>('');
  const [localPreviewIdx, setLocalPreviewIdx] = useState<number | null>(null);

  // Persist online session across accidental refreshes
  useEffect(() => {
    try {
      if (session) {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, [session]);

  // Handle incoming ?room=CODE invite URL
  useEffect(() => {
    if (!initialRoomCode) return;
    const clean = initialRoomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (clean) {
      setArenaMode('online');
      setLobbyTab('custom');
      setJoinCodeInput(clean);
      if (session && session.code !== clean) {
        setSession(null);
        setRoom(null);
      }
    }
    onConsumeInitialRoomCode?.();
  }, [initialRoomCode, onConsumeInitialRoomCode, session]);

  const applyIncomingRoomSnapshot = useCallback(
    (nextRoom: OnlineRoomSnapshot, knownSeat?: SeatColor | 'spectator') => {
      const prevCount = prevMovesCountRef.current;
      if (nextRoom.moves.length > prevCount && prevCount >= 0) {
        const latest = nextRoom.moves[nextRoom.moves.length - 1];
        if (latest) {
          const c = new Chess(latest.fen);
          const isCastle = Boolean(latest.flags?.includes('k') || latest.flags?.includes('q'));
          playChessSound(
            c.inCheck()
              ? 'check'
              : isCastle
                ? 'castle'
                : latest.promotion
                  ? 'promote'
                  : latest.captured
                    ? 'capture'
                    : 'move',
            settings.soundEnabled,
            settings.soundVolume
          );
        }
      }
      if (nextRoom.status === 'ended' || nextRoom.moves.length === 0) {
        setQueuedPremove(null);
        setPremoveResetKey((k) => k + 1);
      }
      prevMovesCountRef.current = nextRoom.moves.length;

      snapshotAnchorRef.current = {
        receivedAt: performance.now(),
        whiteMs: nextRoom.whiteMs,
        blackMs: nextRoom.blackMs,
      };
      setDisplayWhiteMs(nextRoom.whiteMs);
      setDisplayBlackMs(nextRoom.blackMs);
      setRoom(nextRoom);

      // Update seat if server reports a seat change (e.g., fair rematch color swap)
      setSession((prev) => {
        if (!prev) return prev;
        if (knownSeat && knownSeat !== prev.seat) {
          return { ...prev, seat: knownSeat };
        }
        return prev;
      });
    },
    [settings.soundEnabled, settings.soundVolume]
  );

  useEffect(() => {
    if (session?.seat === 'w') setOnlineOrientation('white');
    else if (session?.seat === 'b') setOnlineOrientation('black');
  }, [session?.seat, session?.code]);

  useEffect(() => {
    if (!confirmingResign) return;
    const t = window.setTimeout(() => setConfirmingResign(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmingResign]);

  // Queue wait elapsed timer
  useEffect(() => {
    if (!inQueueTc) {
      setQueueWaitSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setQueueWaitSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [inQueueTc]);

  const isInActiveRoom = Boolean(session && room);

  // Connect live Lobby & Quick-Match WebSocket while in Online Lobby
  useEffect(() => {
    if (arenaMode !== 'online' || isInActiveRoom) {
      if (lobbyWsRef.current) {
        lobbyWsRef.current.close();
        lobbyWsRef.current = null;
      }
      setLobbyWsConnected(false);
      setInQueueTc(null);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connectLobby = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/lobby`);
      lobbyWsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        setLobbyWsConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as {
            type?: string;
            rooms?: LobbyRoomSummary[];
            queueCounts?: Record<string, number>;
            totalQueued?: number;
            lobbyOnline?: number;
            code?: string;
            seat?: SeatColor;
            playerToken?: string;
            playerName?: string;
            room?: OnlineRoomSnapshot;
          };
          if (payload.type === 'lobby:state') {
            setLobbyFeed({
              rooms: payload.rooms || [],
              queueCounts: payload.queueCounts || {},
              totalQueued: payload.totalQueued || 0,
              lobbyOnline: payload.lobbyOnline || 0,
            });
          } else if (payload.type === 'queue:matched' && payload.code && payload.playerToken && payload.seat && payload.room) {
            setInQueueTc(null);
            setLobbyError(null);
            prevMovesCountRef.current = payload.room.moves.length;
            setOnlineOrientation(payload.seat === 'b' ? 'black' : 'white');
            setOnlinePreviewIdx(null);
            setQueuedPremove(null);
            setPremoveResetKey((k) => k + 1);
            setSession({
              code: payload.code,
              playerToken: payload.playerToken,
              seat: payload.seat,
              playerName: payload.playerName || playerNameRef.current.trim() || 'Challenger',
            });
            applyIncomingRoomSnapshot(payload.room, payload.seat);
          }
        } catch {
          // ignore malformed lobby frame
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        lobbyWsRef.current = null;
        setLobbyWsConnected(false);
        setInQueueTc(null);
        reconnectTimer = window.setTimeout(connectLobby, 2000);
      };
    };

    connectLobby();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (lobbyWsRef.current) {
        lobbyWsRef.current.close();
        lobbyWsRef.current = null;
      }
    };
  }, [arenaMode, isInActiveRoom, applyIncomingRoomSnapshot]);

  // Connect Match WebSocket whenever session is active
  useEffect(() => {
    if (!session) {
      setWsState('idle');
      setPingMs(null);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let rttTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      setWsState(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/match?code=${encodeURIComponent(session.code)}&token=${encodeURIComponent(session.playerToken)}&name=${encodeURIComponent(session.playerName)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        attempt = 0;
        setWsState('connected');
        setLobbyError(null);
        ws.send(JSON.stringify({ type: 'ping', clientTs: performance.now() }));
        rttTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', clientTs: performance.now() }));
          }
        }, 10_000);
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as {
            type?: string;
            room?: OnlineRoomSnapshot;
            yourSeat?: SeatColor | 'spectator';
            error?: string;
            clientTs?: number | null;
          };
          if (payload.type === 'pong' && typeof payload.clientTs === 'number') {
            setPingMs(Math.max(1, Math.round(performance.now() - payload.clientTs)));
          } else if (payload.type === 'room:error' && payload.error) {
            setLobbyError(payload.error);
            if (payload.error.toLowerCase().includes('not found')) {
              setSession(null);
              setRoom(null);
            }
          } else if (payload.type === 'room:state' && payload.room) {
            applyIncomingRoomSnapshot(payload.room, payload.yourSeat);
          }
        } catch {
          // ignore malformed payload
        }
      };

      ws.onclose = () => {
        if (rttTimer !== null) {
          window.clearInterval(rttTimer);
          rttTimer = null;
        }
        if (cancelled) return;
        wsRef.current = null;
        attempt += 1;
        setWsState('reconnecting');
        const delay = Math.min(5000, 900 * Math.pow(1.5, Math.min(attempt, 4)));
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    void fetch(`/api/online/rooms/${encodeURIComponent(session.code)}`)
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 404 && !cancelled) {
            setSession(null);
            setRoom(null);
            setLobbyError('Previous room expired. Create or join a new room.');
          }
          return;
        }
        const data = (await res.json()) as { room?: OnlineRoomSnapshot };
        if (data.room && !cancelled) {
          applyIncomingRoomSnapshot(data.room, session.seat);
        }
      })
      .catch(() => {});

    connect();

    return () => {
      cancelled = true;
      if (rttTimer !== null) window.clearInterval(rttTimer);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [session?.code, session?.playerToken, session?.playerName, session?.seat, applyIncomingRoomSnapshot]);

  // Smooth local clock ticking while server clock is active
  useEffect(() => {
    if (!room || room.timeControl.mode !== 'clock' || !room.clockActive || room.status !== 'playing') {
      return;
    }
    const turn = new Chess(room.fen).turn();
    const id = window.setInterval(() => {
      const elapsed = Math.max(0, performance.now() - snapshotAnchorRef.current.receivedAt);
      if (turn === 'w' && snapshotAnchorRef.current.whiteMs !== null) {
        setDisplayWhiteMs(Math.max(0, snapshotAnchorRef.current.whiteMs - elapsed));
      } else if (turn === 'b' && snapshotAnchorRef.current.blackMs !== null) {
        setDisplayBlackMs(Math.max(0, snapshotAnchorRef.current.blackMs - elapsed));
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [room]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [room?.chat?.length]);

  const sendWsMessage = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const handleToggleQuickQueue = (tcIdOverride?: string) => {
    const targetTc = tcIdOverride || quickTcId;
    const ws = lobbyWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setLobbyError('Connecting to matchmaking server...');
      return;
    }
    setLobbyError(null);
    if (inQueueTc) {
      ws.send(JSON.stringify({ type: 'queue:leave' }));
      setInQueueTc(null);
    } else {
      setQuickTcId(targetTc);
      ws.send(
        JSON.stringify({
          type: 'queue:join',
          tcId: targetTc,
          playerName: playerName.trim() || 'Challenger',
        })
      );
      setInQueueTc(targetTc);
    }
  };

  const handleCreateRoom = async () => {
    setLobbyBusy(true);
    setLobbyError(null);
    try {
      const tc = ONLINE_TIME_CONTROLS.find((t) => t.id === selectedTcId) || ONLINE_TIME_CONTROLS[3];
      const preset = VARIANT_PRESETS.find((v) => v.id === variantId) || VARIANT_PRESETS[0];
      const startFen = variantId === 'custom' ? customStartFen.trim() : preset.fen;
      if (variantId === 'custom') {
        try {
          new Chess(startFen);
        } catch {
          throw new Error('Custom starting FEN is invalid.');
        }
      }

      const res = await fetch('/api/online/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: playerName.trim() || 'Player 1',
          colorChoice,
          mode: tc.mode,
          baseMinutes: tc.baseMin,
          incrementSec: tc.incSec,
          isPublic: isPublicRoom,
          allowTakebacks,
          startFen,
          variantLabel: preset.label,
        }),
      });
      const data = (await res.json()) as {
        code?: string;
        seat?: SeatColor;
        playerToken?: string;
        room?: OnlineRoomSnapshot;
        error?: string;
      };
      if (!res.ok || !data.code || !data.playerToken || !data.seat || !data.room) {
        throw new Error(data.error || 'Could not create room.');
      }
      prevMovesCountRef.current = data.room.moves.length;
      setOnlineOrientation(data.seat === 'w' ? 'white' : 'black');
      setOnlinePreviewIdx(null);
      setSession({
        code: data.code,
        playerToken: data.playerToken,
        seat: data.seat,
        playerName: playerName.trim() || 'Player 1',
      });
      applyIncomingRoomSnapshot(data.room, data.seat);
    } catch (err: unknown) {
      setLobbyError(err instanceof Error ? err.message : 'Unable to create online room.');
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    const cleanCode = (codeOverride ?? joinCodeInput).toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (!cleanCode) {
      setLobbyError('Enter a room code to join.');
      return;
    }
    setLobbyBusy(true);
    setLobbyError(null);
    try {
      const res = await fetch(`/api/online/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: playerName.trim() || 'Challenger',
          existingToken: session?.code === cleanCode ? session.playerToken : undefined,
        }),
      });
      const data = (await res.json()) as {
        code?: string;
        seat?: SeatColor | 'spectator';
        playerToken?: string | null;
        room?: OnlineRoomSnapshot;
        error?: string;
      };
      if (!res.ok || !data.code || !data.room || !data.seat) {
        throw new Error(data.error || 'Unable to join room.');
      }
      prevMovesCountRef.current = data.room.moves.length;
      setOnlineOrientation(data.seat === 'b' ? 'black' : 'white');
      setOnlinePreviewIdx(null);
      setSession({
        code: data.code,
        playerToken: data.playerToken || '',
        seat: data.seat,
        playerName: playerName.trim() || 'Challenger',
      });
      applyIncomingRoomSnapshot(data.room, data.seat);
    } catch (err: unknown) {
      setLobbyError(err instanceof Error ? err.message : 'Unable to join online room.');
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleLeaveRoom = () => {
    if (
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN &&
      room?.status === 'waiting' &&
      session?.seat !== 'spectator'
    ) {
      wsRef.current.send(JSON.stringify({ type: 'room:cancel' }));
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setPremoveResetKey((k) => k + 1);
    setQueuedPremove(null);
    setConfirmingResign(false);
    setSession(null);
    setRoom(null);
    setOnlinePreviewIdx(null);
    prevMovesCountRef.current = 0;
  };

  const handleOnlineMove = (move: { from: string; to: string; promotion?: string }) => {
    if (!room || !session || session.seat === 'spectator') return;
    if (room.status !== 'playing' || !room.white.joined || !room.black.joined) return;
    const c = new Chess(room.fen);
    if (c.turn() !== session.seat) return;
    try {
      const test = c.move(move);
      if (!test) return;
    } catch {
      return;
    }
    sendWsMessage({ type: 'move', from: move.from, to: move.to, promotion: move.promotion });
  };

  const handleCopyInvite = async (kind: 'code' | 'link') => {
    if (!room) return;
    const value = kind === 'code' ? room.code : `${window.location.origin}/?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const buildPgnFromMoves = useCallback(
    (
      list: OnlineMoveRecord[],
      whiteLabel: string,
      blackLabel: string,
      result: '1-0' | '0-1' | '1/2-1/2' | '*',
      eventName: string,
      startFen: string = INITIAL_FEN
    ) => {
      const op = identifyOpeningByMoves(list.map((m) => m.san));
      let tree = createTreeFromFen(startFen || INITIAL_FEN, {
        Event: eventName,
        Site: 'Chess Studio',
        White: whiteLabel,
        Black: blackLabel,
        Result: result,
        ECO: op.eco,
        Opening: op.name,
      });
      let cursor = tree.rootId;
      for (const m of list) {
        const added = addMoveToTree(tree, cursor, m.san);
        if (!added) break;
        tree = added.tree;
        cursor = added.node.id;
      }
      return { tree, pgn: exportTreeToPgn(tree), opening: op };
    },
    []
  );

  // Local Pass & Play handlers
  const handleLocalMove = (move: { from: string; to: string; promotion?: string }) => {
    if (localStatus !== 'playing' || localPreviewIdx !== null) return;
    const c = new Chess(localFen);
    let played;
    try {
      played = c.move(move);
    } catch {
      return;
    }
    if (!played) return;
    const isCastle = Boolean(played.flags?.includes('k') || played.flags?.includes('q'));
    playChessSound(
      c.inCheck()
        ? 'check'
        : isCastle
          ? 'castle'
          : played.promotion
            ? 'promote'
            : played.captured
              ? 'capture'
              : 'move',
      settings.soundEnabled,
      settings.soundVolume
    );

    const rec: OnlineMoveRecord = {
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion ?? ''}`,
      from: played.from,
      to: played.to,
      promotion: played.promotion,
      captured: played.captured,
      flags: played.flags,
      fen: c.fen(),
    };
    setLocalMoves((prev) => [...prev, rec]);
    setLocalFen(c.fen());
    if (localAutoFlip && !c.isGameOver()) {
      setLocalOrientation(c.turn() === 'w' ? 'white' : 'black');
    }
    if (c.isGameOver()) {
      setLocalStatus('ended');
      if (c.isCheckmate()) {
        setLocalResult(c.turn() === 'b' ? '1-0' : '0-1');
        setLocalReason(c.turn() === 'b' ? 'White wins by checkmate' : 'Black wins by checkmate');
        playChessSound('success', settings.soundEnabled, settings.soundVolume);
      } else {
        setLocalResult('1/2-1/2');
        setLocalReason(
          c.isStalemate()
            ? 'Draw by stalemate'
            : c.isThreefoldRepetition()
              ? 'Draw by threefold repetition'
              : c.isInsufficientMaterial()
                ? 'Draw by insufficient material'
                : 'Draw by 50-move rule'
        );
      }
    }
  };

  const handleLocalUndo = () => {
    if (localMoves.length === 0) return;
    const next = localMoves.slice(0, -1);
    const last = next[next.length - 1];
    const nextFen = last ? last.fen : INITIAL_FEN;
    setLocalMoves(next);
    setLocalFen(nextFen);
    setLocalStatus('playing');
    setLocalResult('*');
    setLocalReason('');
    setLocalPreviewIdx(null);
    if (localAutoFlip) {
      setLocalOrientation(new Chess(nextFen).turn() === 'w' ? 'white' : 'black');
    }
  };

  const handleLocalReset = () => {
    setLocalMoves([]);
    setLocalFen(INITIAL_FEN);
    setLocalStatus('playing');
    setLocalResult('*');
    setLocalReason('');
    setLocalPreviewIdx(null);
    setLocalOrientation('white');
  };

  // Determine active board view based on arenaMode
  const activeMoves = arenaMode === 'online' ? room?.moves ?? [] : localMoves;
  const activeStartFen = arenaMode === 'online' ? room?.startFen ?? INITIAL_FEN : INITIAL_FEN;
  const activeFen = arenaMode === 'online' ? room?.fen ?? INITIAL_FEN : localFen;
  const activePreviewIdx = arenaMode === 'online' ? onlinePreviewIdx : localPreviewIdx;
  const activeOrientation = arenaMode === 'online' ? onlineOrientation : localOrientation;

  const previewRecord =
    activePreviewIdx !== null && activePreviewIdx >= 0 && activePreviewIdx < activeMoves.length
      ? activeMoves[activePreviewIdx]
      : null;

  const displayedFen =
    activePreviewIdx === -1 ? activeStartFen : previewRecord ? previewRecord.fen : activeFen;

  const latestMove = activeMoves[activeMoves.length - 1];
  const displayedLastMove: [string, string] | null =
    activePreviewIdx === -1
      ? null
      : previewRecord
        ? [previewRecord.from, previewRecord.to]
        : latestMove
          ? [latestMove.from, latestMove.to]
          : null;

  const activeTurn = useMemo<'w' | 'b'>(() => {
    try {
      return new Chess(activeFen).turn();
    } catch {
      return 'w';
    }
  }, [activeFen]);

  const material = useMemo(() => getMaterialSummary(displayedFen), [displayedFen]);
  const openingInfo = useMemo(
    () => identifyOpeningByMoves(activeMoves.map((m) => m.san)),
    [activeMoves]
  );

  const moveRows = useMemo(() => {
    const rows: Array<{
      moveNumber: number;
      white?: string;
      black?: string;
      whiteIdx?: number;
      blackIdx?: number;
    }> = [];
    if (activeMoves.length === 0) return rows;
    const fenParts = activeStartFen.split(' ');
    let startTurn: 'w' | 'b' = fenParts[1] === 'b' ? 'b' : 'w';
    let moveNum = Math.max(1, parseInt(fenParts[5] || '1', 10) || 1);
    let i = 0;
    if (startTurn === 'b') {
      rows.push({
        moveNumber: moveNum,
        white: '...',
        black: activeMoves[0]?.san,
        blackIdx: 0,
      });
      moveNum += 1;
      i = 1;
    }
    for (; i < activeMoves.length; i += 2) {
      rows.push({
        moveNumber: moveNum,
        white: activeMoves[i]?.san,
        whiteIdx: i,
        black: activeMoves[i + 1]?.san,
        blackIdx: activeMoves[i + 1] ? i + 1 : undefined,
      });
      moveNum += 1;
    }
    return rows;
  }, [activeMoves, activeStartFen]);

  const canMoveOnline = Boolean(
    room &&
      session &&
      (session.seat === 'w' || session.seat === 'b') &&
      room.status === 'playing' &&
      room.white.joined &&
      room.black.joined &&
      activeTurn === session.seat &&
      onlinePreviewIdx === null
  );

  const exportBundle = useMemo(() => {
    if (arenaMode === 'online' && room) {
      return buildPgnFromMoves(
        room.moves,
        room.white.name,
        room.black.name,
        room.result,
        `1v1 Online Room ${room.code}`,
        room.startFen
      );
    }
    return buildPgnFromMoves(localMoves, 'White (Local)', 'Black (Local)', localResult, 'Over-the-Board 1v1');
  }, [arenaMode, room, localMoves, localResult, buildPgnFromMoves]);

  const handleSaveGame = async () => {
    await onSaveToLibrary(exportBundle.tree);
    setSaveNotice('Saved to Game Library');
    window.setTimeout(() => setSaveNotice(null), 2000);
  };

  const handleDownloadPgn = () => {
    const blob = new Blob([exportBundle.pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-1v1-${room?.code || 'local'}-${Date.now()}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderSeatBar = (seatColor: SeatColor) => {
    const isOnline = arenaMode === 'online' && room;
    const seatName = isOnline
      ? seatColor === 'w'
        ? room.white.name
        : room.black.name
      : seatColor === 'w'
        ? 'White (Player 1)'
        : 'Black (Player 2)';
    const isYou = isOnline && session?.seat === seatColor;
    const isConnected = isOnline ? (seatColor === 'w' ? room.white.connected : room.black.connected) : true;
    const isJoined = isOnline ? (seatColor === 'w' ? room.white.joined : room.black.joined) : true;
    const seriesScore = isOnline ? (seatColor === 'w' ? room.white.score : room.black.score) : undefined;
    const hasSeries = isOnline && ((room.white.score ?? 0) > 0 || (room.black.score ?? 0) > 0);
    const clockMs = isOnline ? (seatColor === 'w' ? displayWhiteMs : displayBlackMs) : null;
    const isTurn =
      (isOnline ? room.status === 'playing' && room.white.joined && room.black.joined : localStatus === 'playing') &&
      activeTurn === seatColor &&
      activePreviewIdx === null;
    const isLowTime = clockMs !== null && clockMs < 20_000;

    const capturedList = seatColor === 'w' ? material.capturedByWhite : material.capturedByBlack;
    const advantage =
      seatColor === 'w'
        ? material.whiteAdvantage > 0
          ? material.whiteAdvantage
          : 0
        : material.whiteAdvantage < 0
          ? Math.abs(material.whiteAdvantage)
          : 0;

    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#111319] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-sm border ${
              seatColor === 'w' ? 'border-white/35 bg-zinc-100' : 'border-white/20 bg-zinc-800'
            }`}
          />
          <span className="truncate font-display text-xs font-semibold text-zinc-100">
            {seatName}
            {isYou ? ' (You)' : ''}
          </span>
          {hasSeries && (
            <span className="shrink-0 font-mono text-[11px] font-semibold text-zinc-300 tabular-nums">
              [{formatSeriesScore(seriesScore)}]
            </span>
          )}
          {isOnline && (
            <span className="shrink-0 text-[11px] text-zinc-400">
              {!isJoined ? '· Waiting' : isConnected ? '· Online' : '· Reconnecting'}
            </span>
          )}
          {capturedList.length > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              <span className="inline-flex items-center -space-x-1">
                {capturedList.map((p, i) => (
                  <ChessPieceSvg
                    key={`${p.type}_${i}`}
                    color={seatColor === 'w' ? 'b' : 'w'}
                    type={p.type}
                    className="h-3.5 w-3.5"
                  />
                ))}
              </span>
              {advantage > 0 && <span className="text-teal-300 font-semibold">+{advantage}</span>}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isTurn && <span className="font-mono text-[11px] text-teal-300">Turn</span>}
          {isOnline && room.timeControl.mode === 'clock' && (
            <div
              className={`rounded px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                isTurn
                  ? isLowTime
                    ? 'bg-red-500/20 text-red-300 ring-1 ring-red-400/40'
                    : 'bg-teal-500/15 text-teal-200 ring-1 ring-teal-400/35'
                  : 'bg-[#0B0D11] text-zinc-400'
              }`}
            >
              {formatClockDisplay(clockMs)}
            </div>
          )}
        </div>
      </div>
    );
  };

  const topColor: SeatColor = activeOrientation === 'white' ? 'b' : 'w';
  const bottomColor: SeatColor = activeOrientation === 'white' ? 'w' : 'b';

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden bg-[#0A0B0E]">
      {/* Left Board Arena */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center lg:min-h-0 lg:overflow-hidden">
        <FittedBoardFrame
          showEvalBar={false}
          maxSizePx={960}
          expanded={focusExpanded}
          topSlot={renderSeatBar(topColor)}
          boardSlot={
            <ChessBoardStage
              fen={displayedFen}
              orientation={activeOrientation}
              lastMove={displayedLastMove}
              lastMoveMeta={
                activePreviewIdx === null && latestMove
                  ? {
                      isCapture: Boolean(latestMove.captured),
                      isPromotion: Boolean(latestMove.promotion),
                      isCastle: Boolean(latestMove.flags?.includes('k') || latestMove.flags?.includes('q')),
                    }
                  : {}
              }
              boardTheme={settings.boardTheme}
              pieceTheme={settings.pieceTheme}
              waterRippleEnabled={settings.waterRippleEnabled}
              rippleAccent={settings.rippleAccent}
              showCoordinates={settings.showCoordinates}
              premovesEnabled={arenaMode === 'online' && settings.premovesEnabled}
              allowPremove={Boolean(
                arenaMode === 'online' &&
                  room &&
                  session &&
                  (session.seat === 'w' || session.seat === 'b') &&
                  room.status === 'playing' &&
                  room.white.joined &&
                  room.black.joined &&
                  onlinePreviewIdx === null &&
                  activeTurn !== session.seat
              )}
              autoQueen={settings.autoQueen}
              animationSpeed={settings.animationSpeed}
              moveInputMode={settings.moveInputMode}
              showLegalMoves={settings.showLegalMoves}
              highlightLastMove={settings.highlightLastMove}
              premoveResetKey={premoveResetKey}
              onPremoveChange={setQueuedPremove}
              blindfoldMode={blindfoldMode}
              interactive={arenaMode === 'online' ? canMoveOnline : localStatus === 'playing' && localPreviewIdx === null}
              allowedTurnColor={
                arenaMode === 'online'
                  ? session?.seat === 'w'
                    ? 'white'
                    : session?.seat === 'b'
                      ? 'black'
                      : undefined
                  : 'both'
              }
              onMove={(move) => {
                if (arenaMode === 'online') {
                  handleOnlineMove(move);
                } else {
                  handleLocalMove(move);
                }
              }}
              rippleTriggerKey={`1v1_${arenaMode}_${room?.code || 'local'}_${activeMoves.length}`}
            />
          }
          bottomSlot={
            <div className="space-y-1">
              {renderSeatBar(bottomColor)}
              <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-white/[0.08] bg-[#111319] px-2 py-1">
                <div className="flex flex-wrap items-center gap-1">
                  {arenaMode === 'online' ? (
                    <>
                      {room && room.status === 'playing' && session && session.seat !== 'spectator' && (
                        <>
                          {/* Draw controls */}
                          {room.drawOfferBy && room.drawOfferBy !== session.seat ? (
                            <>
                              <button
                                type="button"
                                onClick={() => sendWsMessage({ type: 'draw:accept' })}
                                className="flex h-7 items-center gap-1 rounded bg-emerald-500 px-2.5 text-xs font-semibold text-[#0A0B0E] hover:bg-emerald-400 whitespace-nowrap"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Accept Draw</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => sendWsMessage({ type: 'draw:decline' })}
                                className="flex h-7 items-center gap-1 rounded border border-white/15 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                              >
                                Decline
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => sendWsMessage({ type: 'draw:offer' })}
                              disabled={room.drawOfferBy === session.seat}
                              className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] disabled:opacity-45 whitespace-nowrap"
                            >
                              <Handshake className="h-3.5 w-3.5" />
                              <span>{room.drawOfferBy === session.seat ? 'Draw Sent' : 'Draw'}</span>
                            </button>
                          )}

                          {/* Takeback controls */}
                          {room.allowTakebacks && room.moves.length > 0 && (
                            room.takebackOfferBy && room.takebackOfferBy !== session.seat ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => sendWsMessage({ type: 'takeback:accept' })}
                                  className="flex h-7 items-center gap-1 rounded bg-sky-500 px-2 text-xs font-semibold text-[#0A0B0E] hover:bg-sky-400 whitespace-nowrap"
                                >
                                  <Undo2 className="h-3.5 w-3.5" />
                                  <span>Accept Takeback</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => sendWsMessage({ type: 'takeback:decline' })}
                                  className="flex h-7 items-center gap-1 rounded border border-white/15 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                                >
                                  No
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => sendWsMessage({ type: 'takeback:offer' })}
                                disabled={room.takebackOfferBy === session.seat}
                                title="Request takeback"
                                className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] disabled:opacity-45 whitespace-nowrap"
                              >
                                <Undo2 className="h-3.5 w-3.5" />
                                <span>{room.takebackOfferBy === session.seat ? 'Takeback Sent' : 'Takeback'}</span>
                              </button>
                            )
                          )}

                          {/* Give +15s opponent clock */}
                          {room.timeControl.mode === 'clock' && (
                            <button
                              type="button"
                              onClick={() => sendWsMessage({ type: 'clock:giveTime', seconds: 15 })}
                              title="Give +15 seconds to opponent"
                              className="flex h-7 items-center gap-0.5 rounded border border-white/10 bg-[#171A23] px-2 font-mono text-[11px] text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                            >
                              <Plus className="h-3 w-3 text-teal-400" />
                              <span>15s</span>
                            </button>
                          )}

                          {/* Queued premove badge */}
                          {queuedPremove && (
                            <button
                              type="button"
                              onClick={() => setPremoveResetKey((k) => k + 1)}
                              title="Cancel queued premove (Esc)"
                              className="flex h-7 items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 text-xs text-amber-200 hover:bg-amber-500/25 whitespace-nowrap"
                            >
                              <X className="h-3 w-3" />
                              <span>Premove {queuedPremove[0]}-{queuedPremove[1]}</span>
                            </button>
                          )}

                          {/* Abort (< 2 plies) or Resign */}
                          {room.moves.length < 2 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setPremoveResetKey((k) => k + 1);
                                setQueuedPremove(null);
                                sendWsMessage({ type: 'abort' });
                              }}
                              className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-300 hover:bg-[#1E222E] whitespace-nowrap"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Abort</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (settings.confirmResign && !confirmingResign) {
                                  setConfirmingResign(true);
                                  return;
                                }
                                setConfirmingResign(false);
                                setPremoveResetKey((k) => k + 1);
                                setQueuedPremove(null);
                                sendWsMessage({ type: 'resign' });
                              }}
                              className={`flex h-7 items-center gap-1 rounded border px-2 text-xs whitespace-nowrap transition-colors ${
                                confirmingResign
                                  ? 'border-red-400 bg-red-500/30 font-semibold text-red-100'
                                  : 'border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                              }`}
                            >
                              <Flag className="h-3.5 w-3.5" />
                              <span>{confirmingResign ? 'Confirm?' : 'Resign'}</span>
                            </button>
                          )}
                        </>
                      )}
                      {room && (
                        <button
                          type="button"
                          onClick={() => void handleCopyInvite('link')}
                          className="flex h-7 items-center gap-1 rounded border border-teal-400/30 bg-teal-500/10 px-2 text-xs text-teal-200 hover:bg-teal-500/20 whitespace-nowrap"
                        >
                          {copiedType === 'link' ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                          <span>{copiedType === 'link' ? 'Link Copied' : 'Copy Invite'}</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleLocalReset}
                        className="flex h-7 items-center gap-1 rounded bg-teal-500 px-2.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>New Game</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleLocalUndo}
                        disabled={localMoves.length === 0}
                        className="flex h-7 items-center gap-1 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] disabled:opacity-40 whitespace-nowrap"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        <span>Undo</span>
                      </button>
                    </>
                  )}

                  {activePreviewIdx !== null && (
                    <button
                      type="button"
                      onClick={() =>
                        arenaMode === 'online' ? setOnlinePreviewIdx(null) : setLocalPreviewIdx(null)
                      }
                      className="flex h-7 items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 text-xs font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap"
                    >
                      Live Board
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <BoardThemeQuickButton
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    compact
                  />
                  <button
                    type="button"
                    onClick={() => setBlindfoldMode((b) => !b)}
                    title="Toggle blindfold mode"
                    className={`flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                      blindfoldMode
                        ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                        : 'border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
                    }`}
                  >
                    {blindfoldMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      arenaMode === 'online'
                        ? setOnlineOrientation((o) => (o === 'white' ? 'black' : 'white'))
                        : setLocalOrientation((o) => (o === 'white' ? 'black' : 'white'))
                    }
                    title="Flip board"
                    className="flex h-7 w-7 items-center justify-center rounded border border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]"
                  >
                    <FlipVertical2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusExpanded((f) => !f)}
                    title={focusExpanded ? 'Show side panel' : 'Expand board'}
                    className={`hidden lg:flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                      focusExpanded
                        ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                        : 'border-white/10 bg-[#171A23] text-zinc-300 hover:bg-[#1E222E]'
                    }`}
                  >
                    {focusExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          }
          footerSlot={
            arenaMode === 'online' && room?.status === 'ended' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-medium text-teal-100">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-300" />
                  <span>
                    {room.result} · {room.resultReason}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {session && session.seat !== 'spectator' && (
                    <button
                      type="button"
                      onClick={() => sendWsMessage({ type: 'rematch:request' })}
                      disabled={room.rematchVotes[session.seat]}
                      className="rounded bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-60 whitespace-nowrap"
                    >
                      {room.rematchVotes[session.seat]
                        ? 'Rematch Requested...'
                        : room.rematchVotes[session.seat === 'w' ? 'b' : 'w']
                          ? 'Accept Rematch'
                          : 'Rematch (Swap Colors)'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenInReview(exportBundle.pgn)}
                    className="rounded border border-white/15 bg-[#141720] px-2 py-1 text-[11px] text-zinc-100 hover:bg-[#1D212D] whitespace-nowrap"
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenInAnalysis(exportBundle.pgn, `Online 1v1 (${room.code})`)}
                    className="rounded border border-white/15 bg-[#141720] px-2 py-1 text-[11px] text-zinc-100 hover:bg-[#1D212D] whitespace-nowrap"
                  >
                    Analyze
                  </button>
                </div>
              </div>
            ) : arenaMode === 'local' && localStatus === 'ended' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-medium text-teal-100">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-300" />
                  <span>
                    {localResult} · {localReason}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleLocalReset}
                    className="rounded bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-[#0A0B0E] hover:bg-teal-400 whitespace-nowrap"
                  >
                    Play Again
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenInReview(exportBundle.pgn)}
                    className="rounded border border-white/15 bg-[#141720] px-2 py-1 text-[11px] text-zinc-100 hover:bg-[#1D212D] whitespace-nowrap"
                  >
                    Review
                  </button>
                </div>
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Right Control Panel */}
      {!focusExpanded && (
        <aside className="flex w-full lg:w-[340px] xl:w-[390px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111318] lg:min-h-0">
          {/* Top Mode Switcher: Online Arena vs Local Pass & Play */}
          <div className="grid grid-cols-2 gap-1 border-b border-white/[0.08] bg-[#0D0F14] p-2">
            <button
              type="button"
              onClick={() => setArenaMode('online')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                arenaMode === 'online'
                  ? 'bg-teal-500/15 text-teal-200 border border-teal-400/30'
                  : 'text-zinc-400 hover:bg-white/[0.04]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Online 1v1</span>
            </button>
            <button
              type="button"
              onClick={() => setArenaMode('local')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                arenaMode === 'local'
                  ? 'bg-teal-500/15 text-teal-200 border border-teal-400/30'
                  : 'text-zinc-400 hover:bg-white/[0.04]'
              }`}
            >
              <Swords className="h-3.5 w-3.5" />
              <span>Pass &amp; Play</span>
            </button>
          </div>

          {arenaMode === 'online' ? (
            !session || !room ? (
              /* MULTIPLAYER HUB: Quick Match / Open Lobby / Create & Join */
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Player Name + Live Lobby Presence */}
                <div className="border-b border-white/[0.08] bg-[#0F1117] p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <Radio className={`h-3 w-3 ${lobbyWsConnected ? 'text-emerald-400' : 'text-zinc-500'}`} />
                      <span className="tabular-nums">
                        {lobbyFeed.lobbyOnline} in lobby · {lobbyFeed.rooms.length} open tables · {lobbyFeed.totalQueued} searching
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="text-[11px] font-medium text-zinc-400 shrink-0">Name</label>
                    <input
                      type="text"
                      maxLength={24}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Player 1"
                      className="flex-1 rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                    />
                  </div>

                  {/* 3 Multiplayer Lobby Tabs */}
                  <div className="grid grid-cols-3 gap-1 rounded bg-[#0A0B0E] p-1">
                    <button
                      type="button"
                      onClick={() => setLobbyTab('quick')}
                      className={`flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        lobbyTab === 'quick'
                          ? 'bg-[#1B202C] text-teal-200'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Zap className="h-3 w-3" />
                      <span>Quick Match</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLobbyTab('browse')}
                      className={`flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        lobbyTab === 'browse'
                          ? 'bg-[#1B202C] text-teal-200'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Globe className="h-3 w-3" />
                      <span>Open Lobby ({lobbyFeed.rooms.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLobbyTab('custom')}
                      className={`flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        lobbyTab === 'custom'
                          ? 'bg-[#1B202C] text-teal-200'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Swords className="h-3 w-3" />
                      <span>Create / Code</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
                  {lobbyTab === 'quick' && (
                    <div className="space-y-4">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-zinc-100">
                          Quick Match Pairing
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                          Pick a time control to pair immediately with the next queued opponent.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {ONLINE_TIME_CONTROLS.filter((t) => t.mode === 'clock').map((tc) => {
                          const queued = lobbyFeed.queueCounts[tc.id] || 0;
                          const isSelected = quickTcId === tc.id;
                          const isSearchingThis = inQueueTc === tc.id;
                          return (
                            <button
                              key={tc.id}
                              type="button"
                              disabled={Boolean(inQueueTc) && !isSearchingThis}
                              onClick={() => setQuickTcId(tc.id)}
                              className={`flex flex-col items-start rounded-md border p-2.5 text-left transition-colors disabled:opacity-45 ${
                                isSearchingThis
                                  ? 'border-amber-400/50 bg-amber-500/15'
                                  : isSelected
                                    ? 'border-teal-400/50 bg-teal-500/15'
                                    : 'border-white/[0.08] bg-[#0D0F14] hover:border-white/20'
                              }`}
                            >
                              <div className="flex w-full items-center justify-between">
                                <span className="font-mono text-sm font-bold text-zinc-100">{tc.short}</span>
                                <span className="text-[10px] text-zinc-400 tabular-nums">
                                  {queued > 0 ? `${queued} waiting` : 'Open'}
                                </span>
                              </div>
                              <span className="mt-0.5 text-[11px] text-zinc-400">
                                {tc.label.replace(`${tc.short} `, '')}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {inQueueTc ? (
                        <div className="rounded-md border border-amber-400/35 bg-amber-500/10 p-3 space-y-2.5">
                          <div className="flex items-center justify-between text-xs text-amber-100">
                            <span className="flex items-center gap-2 font-medium">
                              <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-300" />
                              Searching {ONLINE_TIME_CONTROLS.find((t) => t.id === inQueueTc)?.label}...
                            </span>
                            <span className="font-mono tabular-nums text-amber-200">{queueWaitSec}s</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleQuickQueue()}
                            className="flex h-8 w-full items-center justify-center rounded border border-white/15 bg-[#171A23] text-xs font-medium text-zinc-200 hover:bg-[#1E222E]"
                          >
                            Cancel Search
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!lobbyWsConnected}
                          onClick={() => handleToggleQuickQueue(quickTcId)}
                          className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-teal-500 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-45"
                        >
                          <Search className="h-4 w-4" />
                          <span>
                            Find {ONLINE_TIME_CONTROLS.find((t) => t.id === quickTcId)?.label} Opponent
                          </span>
                        </button>
                      )}

                      <div className="border-t border-white/[0.07] pt-3 space-y-2">
                        <div className="font-display text-xs font-semibold text-zinc-300">
                          Or Join by Room Code
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={10}
                            value={joinCodeInput}
                            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                            placeholder="Room Code (e.g. K7M4P2)"
                            className="flex-1 rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-2 font-mono text-xs uppercase tracking-wider text-zinc-100 outline-none focus:border-teal-400/50"
                          />
                          <button
                            type="button"
                            disabled={lobbyBusy}
                            onClick={() => void handleJoinRoom()}
                            className="rounded bg-[#1A202C] border border-white/15 px-3.5 text-xs font-semibold text-zinc-100 hover:bg-[#222938] disabled:opacity-45 whitespace-nowrap"
                          >
                            Join
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {lobbyTab === 'browse' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold text-zinc-100">
                          Public Challenges &amp; Live Games
                        </h2>
                        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                          {lobbyFeed.rooms.length} active
                        </span>
                      </div>

                      {lobbyFeed.rooms.length === 0 ? (
                        <div className="rounded-md border border-white/[0.07] bg-[#0D0F14] p-5 text-center space-y-2.5">
                          <Globe className="mx-auto h-6 w-6 text-zinc-500" />
                          <div className="text-xs font-medium text-zinc-300">No public tables open right now</div>
                          <p className="text-[11px] text-zinc-500">
                            Create a public room or hop into Quick Match to start a live game.
                          </p>
                          <button
                            type="button"
                            onClick={() => setLobbyTab('custom')}
                            className="inline-flex h-8 items-center gap-1.5 rounded bg-teal-500 px-3 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Create Public Table</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {lobbyFeed.rooms.map((r) => {
                            const isWaiting = r.status === 'waiting';
                            const openColor = !r.whiteJoined ? 'White' : 'Black';
                            const hostLabel = r.whiteJoined ? r.whiteName : r.blackName;
                            return (
                              <div
                                key={r.code}
                                className="flex items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#0D0F14] p-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-100 truncate">
                                    {isWaiting ? (
                                      <span className="truncate">
                                        {hostLabel} · Open {openColor} seat
                                      </span>
                                    ) : (
                                      <span className="truncate">
                                        {r.whiteName} vs {r.blackName}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-zinc-400 truncate tabular-nums">
                                    {formatTimeControlLabel(r.timeControl)} · {r.variantLabel} ·{' '}
                                    {isWaiting
                                      ? r.allowTakebacks
                                        ? 'Takebacks on'
                                        : 'No takebacks'
                                      : `${Math.ceil(r.movesCount / 2)} moves${r.spectators > 0 ? ` · ${r.spectators} watching` : ''}`}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={lobbyBusy}
                                  onClick={() => void handleJoinRoom(r.code)}
                                  className={`shrink-0 rounded px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                                    isWaiting
                                      ? 'bg-teal-500 text-[#0A0B0E] hover:bg-teal-400'
                                      : 'border border-white/15 bg-[#171A23] text-zinc-200 hover:bg-[#1E222E]'
                                  }`}
                                >
                                  {isWaiting ? 'Join' : 'Watch'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {lobbyTab === 'custom' && (
                    <div className="space-y-4">
                      {/* Join Existing Room */}
                      <section className="space-y-2 rounded-md border border-white/[0.08] bg-[#0D0F14] p-3">
                        <div className="font-display text-xs font-semibold text-zinc-100">
                          Join Friend&apos;s Room
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={10}
                            value={joinCodeInput}
                            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                            placeholder="Enter Code (e.g. K7M4P2)"
                            className="flex-1 rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-2 font-mono text-xs uppercase tracking-wider text-zinc-100 outline-none focus:border-teal-400/50"
                          />
                          <button
                            type="button"
                            disabled={lobbyBusy}
                            onClick={() => void handleJoinRoom()}
                            className="rounded bg-teal-500 px-3.5 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-45 whitespace-nowrap"
                          >
                            Join
                          </button>
                        </div>
                      </section>

                      {/* Create Custom Room */}
                      <section className="space-y-3 rounded-md border border-white/[0.08] bg-[#0D0F14] p-3">
                        <div className="font-display text-xs font-semibold text-zinc-100">
                          Create Custom Match Room
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-[11px] text-zinc-400">Your Side</span>
                          <div className="grid grid-cols-3 gap-1 rounded bg-[#0A0B0E] p-1">
                            {(['white', 'random', 'black'] as const).map((side) => (
                              <button
                                key={side}
                                type="button"
                                onClick={() => setColorChoice(side)}
                                className={`rounded py-1.5 text-xs capitalize transition-colors ${
                                  colorChoice === side
                                    ? 'bg-[#1D2230] font-semibold text-zinc-100'
                                    : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                {side}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                            <Clock className="h-3 w-3 text-teal-400" />
                            <span>Time Control</span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {ONLINE_TIME_CONTROLS.map((tc) => (
                              <button
                                key={tc.id}
                                type="button"
                                onClick={() => setSelectedTcId(tc.id)}
                                className={`rounded border px-2 py-1.5 text-[11px] truncate transition-colors ${
                                  selectedTcId === tc.id
                                    ? 'border-teal-400/50 bg-teal-500/15 font-medium text-teal-200'
                                    : 'border-white/10 bg-[#0A0B0E] text-zinc-300 hover:border-white/20'
                                }`}
                              >
                                {tc.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Starting Position / Odds */}
                        <div className="space-y-1.5">
                          <label className="block text-[11px] text-zinc-400">
                            Starting Setup / Odds
                          </label>
                          <select
                            value={variantId}
                            onChange={(e) => setVariantId(e.target.value)}
                            className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                          >
                            {VARIANT_PRESETS.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                          {variantId === 'custom' && (
                            <input
                              type="text"
                              value={customStartFen}
                              onChange={(e) => setCustomStartFen(e.target.value)}
                              placeholder="Paste starting FEN..."
                              className="w-full rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-teal-400/50"
                            />
                          )}
                        </div>

                        {/* Visibility & Rules */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setIsPublicRoom((v) => !v)}
                            className={`flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                              isPublicRoom
                                ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                                : 'border-white/10 bg-[#0A0B0E] text-zinc-300'
                            }`}
                          >
                            {isPublicRoom ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                            <span>{isPublicRoom ? 'Public Lobby' : 'Private Invite'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllowTakebacks((v) => !v)}
                            className={`flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                              allowTakebacks
                                ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                                : 'border-white/10 bg-[#0A0B0E] text-zinc-300'
                            }`}
                          >
                            <Undo2 className="h-3 w-3" />
                            <span>Takebacks: {allowTakebacks ? 'On' : 'Off'}</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={lobbyBusy}
                          onClick={() => void handleCreateRoom()}
                          className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-teal-500 text-xs font-semibold text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-45"
                        >
                          <Users className="h-4 w-4" />
                          <span>{lobbyBusy ? 'Creating Room...' : 'Create Online Room'}</span>
                        </button>
                      </section>
                    </div>
                  )}

                  {lobbyError && (
                    <div className="flex items-start gap-2 rounded border border-red-400/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                      <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{lobbyError}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* ACTIVE ONLINE ROOM SIDEBAR */
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Room Status & Invite Header */}
                <div className="border-b border-white/[0.08] bg-[#0F1117] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-sm font-bold tracking-wider text-teal-300">
                        {room.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyInvite('code')}
                        title="Copy room code"
                        className="rounded border border-white/10 bg-[#171A23] p-1 text-zinc-300 hover:text-white"
                      >
                        {copiedType === 'code' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      </button>
                      <span className="text-[11px] text-zinc-400 truncate">
                        · {session.seat === 'w' ? 'White' : session.seat === 'b' ? 'Black' : 'Spectating'}
                        {room.variantLabel && room.variantLabel !== 'Standard' && room.variantLabel !== 'Standard Chess'
                          ? ` · ${room.variantLabel}`
                          : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleLeaveRoom}
                      title="Leave room"
                      className="flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-100 whitespace-nowrap"
                    >
                      <LogOut className="h-3 w-3" />
                      <span>Leave</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-zinc-400 shrink-0">
                      {wsState === 'connected' ? (
                        <>
                          <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                          <span>
                            Connected{pingMs !== null ? ` · ${pingMs}ms` : ''}
                            {room.spectators > 0 ? ` · ${room.spectators} watching` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                          <span>{wsState === 'reconnecting' ? 'Reconnecting...' : 'Connecting...'}</span>
                        </>
                      )}
                    </span>
                    <span className="truncate font-mono text-zinc-500">
                      {openingInfo.eco} · {openingInfo.name}
                    </span>
                  </div>

                  {room.status === 'waiting' && (
                    <div className="rounded border border-amber-400/25 bg-amber-500/10 p-2.5 space-y-2 text-xs text-amber-100">
                      <div className="flex items-center justify-between gap-2">
                        <span>Waiting for opponent to join room {room.code}...</span>
                        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-300" />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyInvite('link')}
                        className="flex h-7 w-full items-center justify-center gap-1.5 rounded bg-amber-400/20 border border-amber-400/35 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/30"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>{copiedType === 'link' ? 'Invite Link Copied!' : 'Copy Shareable Invite Link'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Sub-tabs: Moves vs Live Chat */}
                <div className="grid grid-cols-2 gap-1 border-b border-white/[0.08] bg-[#0D0F14] p-1.5">
                  <button
                    type="button"
                    onClick={() => setOnlineRightTab('moves')}
                    className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium ${
                      onlineRightTab === 'moves'
                        ? 'bg-[#1B1F2A] text-teal-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Swords className="h-3.5 w-3.5" />
                    <span>Moves ({room.moves.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlineRightTab('chat')}
                    className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium ${
                      onlineRightTab === 'chat'
                        ? 'bg-[#1B1F2A] text-teal-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Room Chat ({room.chat.length})</span>
                  </button>
                </div>

                {onlineRightTab === 'moves' ? (
                  <>
                    <div className="flex-1 overflow-y-auto p-3">
                      {saveNotice && (
                        <div className="mb-2 text-[11px] text-emerald-400">{saveNotice}</div>
                      )}
                      {moveRows.length === 0 ? (
                        <div className="rounded-md border border-white/[0.06] bg-[#0D0F14] p-4 text-center text-xs text-zinc-500">
                          {room.status === 'waiting'
                            ? 'Send the invite link or room code above to your opponent.'
                            : 'Game ready — waiting for opening move.'}
                        </div>
                      ) : (
                        <div className="space-y-0.5 font-mono text-xs">
                          {moveRows.map((row) => (
                            <div
                              key={row.moveNumber}
                              className="grid grid-cols-[34px_1fr_1fr] items-center rounded px-1 py-0.5 hover:bg-white/[0.02]"
                            >
                              <span className="text-zinc-500 tabular-nums">{row.moveNumber}.</span>
                              {row.white ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOnlinePreviewIdx(
                                      row.whiteIdx === room.moves.length - 1 ? null : (row.whiteIdx ?? null)
                                    )
                                  }
                                  className={`rounded px-1.5 py-0.5 text-left ${
                                    onlinePreviewIdx === row.whiteIdx
                                      ? 'bg-teal-500/20 text-teal-200'
                                      : 'text-zinc-100 hover:bg-white/[0.06]'
                                  }`}
                                >
                                  {row.white}
                                </button>
                              ) : (
                                <span />
                              )}
                              {row.black ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOnlinePreviewIdx(
                                      row.blackIdx === room.moves.length - 1 ? null : (row.blackIdx ?? null)
                                    )
                                  }
                                  className={`rounded px-1.5 py-0.5 text-left ${
                                    onlinePreviewIdx === row.blackIdx
                                      ? 'bg-teal-500/20 text-teal-200'
                                      : 'text-zinc-300 hover:bg-white/[0.06]'
                                  }`}
                                >
                                  {row.black}
                                </button>
                              ) : (
                                <span />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] bg-[#0D0F14] p-3">
                      <button
                        type="button"
                        onClick={() => void handleSaveGame()}
                        className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                      >
                        <Save className="h-3.5 w-3.5 text-teal-400" />
                        <span>Save Game</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadPgn}
                        className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Export PGN</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInAnalysis(exportBundle.pgn, `Online 1v1 (${room.code})`)}
                        className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                      >
                        <Microscope className="h-3.5 w-3.5 text-teal-400" />
                        <span>Analyze</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInReview(exportBundle.pgn)}
                        className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5 text-amber-300" />
                        <span>Review</span>
                      </button>
                    </div>
                  </>
                ) : (
                  /* LIVE ROOM CHAT (with Quick Phrases & Spectator Support) */
                  <div className="flex min-h-0 flex-1 flex-col">
                    <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-2">
                      {room.chat.map((entry) => (
                        <div
                          key={entry.id}
                          className={`rounded border p-2 text-xs leading-relaxed ${
                            entry.senderColor === 'system'
                              ? 'border-white/[0.06] bg-[#0C0E13] text-zinc-400 italic'
                              : entry.senderColor === session.seat
                                ? 'ml-5 border-teal-400/25 bg-teal-500/10 text-zinc-100'
                                : 'mr-5 border-white/[0.08] bg-[#0D0F14] text-zinc-200'
                          }`}
                        >
                          {entry.senderColor !== 'system' && (
                            <div className="mb-0.5 font-mono text-[10px] text-zinc-500">
                              {entry.senderName} (
                              {entry.senderColor === 'w'
                                ? 'White'
                                : entry.senderColor === 'b'
                                  ? 'Black'
                                  : 'Spectator'}
                              )
                            </div>
                          )}
                          <div>{entry.text}</div>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-white/[0.08] bg-[#0D0F14] p-2.5 space-y-2">
                      <div className="flex flex-wrap gap-1">
                        {QUICK_CHAT_PHRASES.map((phrase) => (
                          <button
                            key={phrase}
                            type="button"
                            onClick={() => sendWsMessage({ type: 'chat:send', text: phrase })}
                            className="rounded border border-white/10 bg-[#151821] px-2 py-1 text-[10px] text-zinc-300 hover:border-teal-400/35 hover:text-teal-200 whitespace-nowrap"
                          >
                            {phrase}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = chatInput.trim();
                          if (!trimmed) return;
                          sendWsMessage({ type: 'chat:send', text: trimmed });
                          setChatInput('');
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          maxLength={300}
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          placeholder={session.seat === 'spectator' ? 'Chat as spectator...' : 'Message opponent...'}
                          className="flex-1 rounded border border-white/10 bg-[#0A0B0E] px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-teal-400/50"
                        />
                        <button
                          type="submit"
                          disabled={!chatInput.trim()}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-teal-500 text-[#0A0B0E] hover:bg-teal-400 disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )
          ) : (
            /* LOCAL PASS & PLAY SIDEBAR */
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="border-b border-white/[0.08] bg-[#0F1117] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-display font-semibold text-zinc-100">
                    Over-the-Board 1v1
                  </span>
                  <span className="font-mono text-zinc-400">
                    {openingInfo.eco} · {openingInfo.name}
                  </span>
                </div>
                <label className="flex cursor-pointer items-center justify-between text-xs text-zinc-300">
                  <span>Auto-flip board after each move</span>
                  <input
                    type="checkbox"
                    checked={localAutoFlip}
                    onChange={(e) => setLocalAutoFlip(e.target.checked)}
                    className="accent-teal-400"
                  />
                </label>
                {saveNotice && <div className="text-[11px] text-emerald-400">{saveNotice}</div>}
              </div>

              <div className="flex-1 overflow-y-auto p-3">
                {moveRows.length === 0 ? (
                  <div className="rounded-md border border-white/[0.06] bg-[#0D0F14] p-4 text-center text-xs text-zinc-500">
                    Play both sides on the same screen. Ideal for local 1v1 matches.
                  </div>
                ) : (
                  <div className="space-y-0.5 font-mono text-xs">
                    {moveRows.map((row) => (
                      <div
                        key={row.moveNumber}
                        className="grid grid-cols-[34px_1fr_1fr] items-center rounded px-1 py-0.5 hover:bg-white/[0.02]"
                      >
                        <span className="text-zinc-500 tabular-nums">{row.moveNumber}.</span>
                        {row.white ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLocalPreviewIdx(
                                row.whiteIdx === localMoves.length - 1 ? null : (row.whiteIdx ?? null)
                              )
                            }
                            className={`rounded px-1.5 py-0.5 text-left ${
                              localPreviewIdx === row.whiteIdx
                                ? 'bg-teal-500/20 text-teal-200'
                                : 'text-zinc-100 hover:bg-white/[0.06]'
                            }`}
                          >
                            {row.white}
                          </button>
                        ) : (
                          <span />
                        )}
                        {row.black ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLocalPreviewIdx(
                                row.blackIdx === localMoves.length - 1 ? null : (row.blackIdx ?? null)
                              )
                            }
                            className={`rounded px-1.5 py-0.5 text-left ${
                              localPreviewIdx === row.blackIdx
                                ? 'bg-teal-500/20 text-teal-200'
                                : 'text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            {row.black}
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] bg-[#0D0F14] p-3">
                <button
                  type="button"
                  onClick={() => void handleSaveGame()}
                  className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5 text-teal-400" />
                  <span>Save Game</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPgn}
                  className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Export PGN</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInAnalysis(exportBundle.pgn, 'Local 1v1 Match')}
                  className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                >
                  <Microscope className="h-3.5 w-3.5 text-teal-400" />
                  <span>Analyze</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInReview(exportBundle.pgn)}
                  className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-[#171A23] px-2 text-xs text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
                >
                  <ClipboardCheck className="h-3.5 w-3.5 text-amber-300" />
                  <span>Review</span>
                </button>
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  );
};
