import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api as ChessgroundApi } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import type {
  AnimationSpeedId,
  BoardThemeId,
  MoveClassification,
  MoveInputMode,
  PieceThemeId,
  RippleAccentId,
} from '../../types/chess';
import { getLegalDestsForFen } from '../../utils/chessTree';
import { CLASSIFICATION_META } from '../../utils/moveClassifier';
import { ChessPieceSvg, ClassificationIcon } from './ChessPieceSvg';

export interface RippleEventPayload {
  id: number;
  squares: string[];
  isCapture: boolean;
  isPromotion: boolean;
  isCastle: boolean;
}

interface ChessBoardStageProps {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: [string, string] | null;
  lastMoveMeta?: {
    isCapture?: boolean;
    isPromotion?: boolean;
    isCastle?: boolean;
    classification?: MoveClassification;
  };
  bestMoveUci?: string;
  threatMoveUci?: string;
  showBestMoveArrow?: boolean;
  showThreatArrow?: boolean;
  boardTheme: BoardThemeId;
  pieceTheme: PieceThemeId;
  waterRippleEnabled: boolean;
  rippleAccent: RippleAccentId;
  showCoordinates: boolean;
  showClassificationBadge?: boolean;
  interactive?: boolean;
  allowedTurnColor?: 'white' | 'black' | 'both';
  onMove: (move: { from: string; to: string; promotion?: string }) => void;
  rippleTriggerKey?: string | number;
  blindfoldMode?: boolean;
  sizePx?: number;
  premovesEnabled?: boolean;
  allowPremove?: boolean;
  autoQueen?: boolean;
  animationSpeed?: AnimationSpeedId;
  moveInputMode?: MoveInputMode;
  showLegalMoves?: boolean;
  highlightLastMove?: boolean;
  premoveResetKey?: string | number;
  onPremoveChange?: (premove: [string, string] | null) => void;
}

function getAnimationConfig(speed: AnimationSpeedId): { enabled: boolean; duration: number } {
  switch (speed) {
    case 'none':
      return { enabled: false, duration: 0 };
    case 'fast':
      return { enabled: true, duration: 90 };
    case 'smooth':
      return { enabled: true, duration: 280 };
    case 'normal':
    default:
      return { enabled: true, duration: 180 };
  }
}

function squareToPercentCenter(square: string, orientation: 'white' | 'black'): { leftPct: number; topPct: number } | null {
  if (!square || square.length < 2) return null;
  const fileIdx = 'abcdefgh'.indexOf(square[0]);
  const rankIdx = '12345678'.indexOf(square[1]);
  if (fileIdx === -1 || rankIdx === -1) return null;

  const col = orientation === 'white' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'white' ? 7 - rankIdx : rankIdx;

  return {
    leftPct: (col + 0.5) * 12.5,
    topPct: (row + 0.5) * 12.5,
  };
}

function getRippleColors(accent: RippleAccentId, isPromotion: boolean): { border: string; bloom: string } {
  if (isPromotion) {
    return {
      border: 'rgba(251, 191, 36, 0.85)',
      bloom: 'rgba(251, 191, 36, 0.25)',
    };
  }
  if (accent === 'amber') {
    return {
      border: 'rgba(245, 158, 11, 0.8)',
      bloom: 'rgba(245, 158, 11, 0.22)',
    };
  }
  if (accent === 'ice') {
    return {
      border: 'rgba(147, 197, 253, 0.82)',
      bloom: 'rgba(147, 197, 253, 0.22)',
    };
  }
  return {
    border: 'rgba(45, 212, 191, 0.82)',
    bloom: 'rgba(45, 212, 191, 0.22)',
  };
}

export const ChessBoardStage: React.FC<ChessBoardStageProps> = ({
  fen,
  orientation,
  lastMove,
  lastMoveMeta,
  bestMoveUci,
  threatMoveUci,
  showBestMoveArrow = true,
  showThreatArrow = false,
  boardTheme,
  pieceTheme,
  waterRippleEnabled,
  rippleAccent,
  showCoordinates,
  showClassificationBadge = true,
  interactive = true,
  allowedTurnColor = 'both',
  onMove,
  rippleTriggerKey,
  blindfoldMode = false,
  premovesEnabled = false,
  allowPremove = false,
  autoQueen = false,
  animationSpeed = 'normal',
  moveInputMode = 'both',
  showLegalMoves = true,
  highlightLastMove = true,
  premoveResetKey,
  onPremoveChange,
}) => {
  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const cgApiRef = useRef<ChessgroundApi | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onPremoveChangeRef = useRef(onPremoveChange);
  onPremoveChangeRef.current = onPremoveChange;
  const autoQueenRef = useRef(autoQueen);
  autoQueenRef.current = autoQueen;

  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);
  const [ripples, setRipples] = useState<RippleEventPayload[]>([]);
  const lastRippleSignatureRef = useRef<string>('');
  const rippleCounterRef = useRef(0);

  const chessState = useMemo(() => {
    try {
      const c = new Chess(fen);
      return {
        valid: true,
        turn: c.turn() === 'w' ? ('white' as const) : ('black' as const),
        inCheck: c.inCheck(),
        dests: getLegalDestsForFen(fen),
      };
    } catch {
      return {
        valid: false,
        turn: 'white' as const,
        inCheck: false,
        dests: new Map<string, string[]>(),
      };
    }
  }, [fen]);

  const syncBoardRef = useRef<() => void>(() => {});
  const latestFenRef = useRef(fen);
  latestFenRef.current = fen;

  const canPremoveNow = Boolean(
    premovesEnabled &&
      allowPremove &&
      (allowedTurnColor === 'white' || allowedTurnColor === 'black') &&
      chessState.turn !== allowedTurnColor
  );

  syncBoardRef.current = () => {
    const api = cgApiRef.current;
    if (!api) return;
    if (boardContainerRef.current) {
      boardContainerRef.current.dataset.fen = fen;
    }

    const shapes: DrawShape[] = [];
    if (showBestMoveArrow && bestMoveUci && bestMoveUci.length >= 4) {
      shapes.push({
        orig: bestMoveUci.slice(0, 2) as Key,
        dest: bestMoveUci.slice(2, 4) as Key,
        brush: 'green',
      });
    }
    if (showThreatArrow && threatMoveUci && threatMoveUci.length >= 4) {
      shapes.push({
        orig: threatMoveUci.slice(0, 2) as Key,
        dest: threatMoveUci.slice(2, 4) as Key,
        brush: 'red',
      });
    }

    const isPlayersTurn =
      interactive && (allowedTurnColor === 'both' || allowedTurnColor === chessState.turn);
    const movableColor = isPlayersTurn
      ? chessState.turn
      : canPremoveNow
        ? allowedTurnColor
        : undefined;
    const canInteractAny = Boolean(isPlayersTurn || canPremoveNow);
    const animCfg = getAnimationConfig(animationSpeed);

    api.set({
      fen,
      orientation,
      coordinates: showCoordinates,
      turnColor: chessState.turn,
      check: chessState.inCheck,
      lastMove: lastMove ? ([lastMove[0] as Key, lastMove[1] as Key] as [Key, Key]) : undefined,
      highlight: {
        lastMove: highlightLastMove,
        check: true,
      },
      animation: animCfg,
      movable: {
        free: false,
        color: movableColor,
        dests: isPlayersTurn ? (chessState.dests as Map<Key, Key[]>) : new Map(),
        showDests: showLegalMoves,
      },
      premovable: {
        enabled: canPremoveNow,
        showDests: showLegalMoves,
        castle: true,
        events: {
          set: (orig, dest) => {
            onPremoveChangeRef.current?.([orig, dest]);
          },
          unset: () => {
            onPremoveChangeRef.current?.(null);
          },
        },
      },
      draggable: {
        enabled: canInteractAny && moveInputMode !== 'click',
        showGhost: true,
      },
      selectable: {
        enabled: canInteractAny && moveInputMode !== 'drag',
      },
      drawable: {
        autoShapes: shapes,
      },
    });

    if (!premovesEnabled || (!canPremoveNow && !isPlayersTurn)) {
      if (api.state.premovable.current) {
        api.cancelPremove();
      }
    }
  };

  // Initialize Chessground once
  useEffect(() => {
    const el = boardContainerRef.current;
    if (!el) return;

    const isPlayersTurnInit =
      interactive && (allowedTurnColor === 'both' || allowedTurnColor === chessState.turn);
    const movableColorInit = isPlayersTurnInit
      ? chessState.turn
      : canPremoveNow
        ? allowedTurnColor
        : undefined;
    const canInteractInit = Boolean(isPlayersTurnInit || canPremoveNow);

    const api = Chessground(el, {
      fen,
      orientation,
      coordinates: showCoordinates,
      highlight: {
        lastMove: highlightLastMove,
        check: true,
      },
      animation: getAnimationConfig(animationSpeed),
      movable: {
        free: false,
        color: movableColorInit,
        dests: isPlayersTurnInit ? (chessState.dests as Map<Key, Key[]>) : new Map(),
        showDests: showLegalMoves,
        events: {
          after: (orig: Key, dest: Key) => {
            const fenBeforeMove = el.dataset.fen || latestFenRef.current;
            try {
              const currentChess = new Chess(fenBeforeMove);
              const piece = currentChess.get(orig as Parameters<Chess['get']>[0]);
              const isPawn = piece?.type === 'p';
              const targetRank = dest[1];
              if (
                isPawn &&
                ((piece.color === 'w' && targetRank === '8') ||
                  (piece.color === 'b' && targetRank === '1'))
              ) {
                if (autoQueenRef.current) {
                  onMoveRef.current({ from: orig, to: dest, promotion: 'q' });
                  window.requestAnimationFrame(() => {
                    if (latestFenRef.current === fenBeforeMove) {
                      syncBoardRef.current();
                    }
                  });
                  return;
                }
                setPendingPromotion({ from: orig, to: dest, color: piece.color });
                return;
              }
            } catch {
              // ignore
            }
            onMoveRef.current({ from: orig, to: dest });
            window.requestAnimationFrame(() => {
              if (latestFenRef.current === fenBeforeMove) {
                syncBoardRef.current();
              }
            });
          },
        },
      },
      premovable: {
        enabled: canPremoveNow,
        showDests: showLegalMoves,
        castle: true,
        events: {
          set: (orig, dest) => {
            onPremoveChangeRef.current?.([orig, dest]);
          },
          unset: () => {
            onPremoveChangeRef.current?.(null);
          },
        },
      },
      draggable: {
        enabled: canInteractInit && moveInputMode !== 'click',
        showGhost: true,
      },
      selectable: {
        enabled: canInteractInit && moveInputMode !== 'drag',
      },
      drawable: {
        enabled: true,
        visible: true,
      },
    });

    cgApiRef.current = api;

    let redrawRaf: number | null = null;
    const resizeObserver = new ResizeObserver(() => {
      if (redrawRaf !== null) {
        window.cancelAnimationFrame(redrawRaf);
      }
      redrawRaf = window.requestAnimationFrame(() => {
        redrawRaf = null;
        api.redrawAll();
      });
    });
    resizeObserver.observe(el);

    return () => {
      if (redrawRaf !== null) {
        window.cancelAnimationFrame(redrawRaf);
      }
      resizeObserver.disconnect();
      api.destroy();
      cgApiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync Chessground state whenever FEN, orientation, theme, settings, or arrows change
  useEffect(() => {
    syncBoardRef.current();
  }, [
    fen,
    orientation,
    lastMove,
    bestMoveUci,
    threatMoveUci,
    showBestMoveArrow,
    showThreatArrow,
    showCoordinates,
    interactive,
    allowedTurnColor,
    chessState,
    premovesEnabled,
    allowPremove,
    animationSpeed,
    moveInputMode,
    showLegalMoves,
    highlightLastMove,
  ]);

  // Execute queued premove when turn switches back to the player
  useEffect(() => {
    const api = cgApiRef.current;
    if (!api) return;
    if (!premovesEnabled || !interactive) return;
    const isPlayersTurn =
      allowedTurnColor === 'both' || allowedTurnColor === chessState.turn;
    if (!isPlayersTurn) return;
    if (!api.state.premovable.current) return;

    const scheduledFen = fen;
    const timer = window.setTimeout(() => {
      if (latestFenRef.current !== scheduledFen) return;
      const currentApi = cgApiRef.current;
      if (!currentApi || !currentApi.state.premovable.current) return;
      currentApi.playPremove();
    }, 45);

    return () => window.clearTimeout(timer);
  }, [fen, interactive, allowedTurnColor, chessState.turn, premovesEnabled]);

  // Clear queued premove when reset key changes (new game, resign, manual cancel)
  useEffect(() => {
    if (premoveResetKey === undefined) return;
    const api = cgApiRef.current;
    if (!api) return;
    if (api.state.premovable.current) {
      api.cancelPremove();
    }
  }, [premoveResetKey]);

  // Allow Escape key to cancel a queued premove
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const api = cgApiRef.current;
      if (api?.state.premovable.current) {
        api.cancelPremove();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Trigger signature Water Ripple Animation when a piece lands on a destination square
  useEffect(() => {
    if (!waterRippleEnabled || !lastMove) return;
    const [fromSq, toSq] = lastMove;
    const sig = `${rippleTriggerKey ?? ''}|${fen}|${fromSq}|${toSq}`;
    if (sig === lastRippleSignatureRef.current) return;
    lastRippleSignatureRef.current = sig;

    const squares = [toSq];
    if (lastMoveMeta?.isCastle) {
      const rookMap: Record<string, string> = {
        g1: 'f1',
        c1: 'd1',
        g8: 'f8',
        c8: 'd8',
      };
      if (rookMap[toSq]) squares.push(rookMap[toSq]);
    }

    const id = ++rippleCounterRef.current;
    const payload: RippleEventPayload = {
      id,
      squares,
      isCapture: Boolean(lastMoveMeta?.isCapture),
      isPromotion: Boolean(lastMoveMeta?.isPromotion),
      isCastle: Boolean(lastMoveMeta?.isCastle),
    };

    setRipples((prev) => [...prev.slice(-3), payload]);

    const timer = window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 640);

    return () => window.clearTimeout(timer);
  }, [fen, lastMove, lastMoveMeta, waterRippleEnabled, rippleTriggerKey]);

  const badgePos = useMemo(() => {
    if (!showClassificationBadge || !lastMove || !lastMoveMeta?.classification) return null;
    const center = squareToPercentCenter(lastMove[1], orientation);
    if (!center) return null;
    return {
      ...center,
      meta: CLASSIFICATION_META[lastMoveMeta.classification],
      classification: lastMoveMeta.classification,
    };
  }, [showClassificationBadge, lastMove, lastMoveMeta, orientation]);

  const handleSelectPromotion = (piece: 'q' | 'r' | 'b' | 'n') => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    const fenBeforeMove = latestFenRef.current;
    setPendingPromotion(null);
    onMoveRef.current({ from, to, promotion: piece });
    window.requestAnimationFrame(() => {
      if (latestFenRef.current === fenBeforeMove) {
        syncBoardRef.current();
      }
    });
  };

  return (
    <div
      className={`relative aspect-square w-full overflow-hidden rounded-md border border-white/10 shadow-2xl board-theme-${boardTheme} piece-theme-${pieceTheme} ${blindfoldMode ? 'blindfold-board' : ''}`}
    >
      <div ref={boardContainerRef} className="h-full w-full" />

      {/* Signature Water Ripple Overlay Layer */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-20">
        {ripples.map((rip) => {
          const colors = getRippleColors(rippleAccent, rip.isPromotion);
          return rip.squares.map((sq, sqIdx) => {
            const center = squareToPercentCenter(sq, orientation);
            if (!center) return null;
            return (
              <React.Fragment key={`${rip.id}_${sq}_${sqIdx}`}>
                <div
                  className="cs-ripple-square-bloom"
                  style={{
                    left: `${center.leftPct - 6.25}%`,
                    top: `${center.topPct - 6.25}%`,
                    width: '12.5%',
                    height: '12.5%',
                    backgroundColor: colors.bloom,
                  }}
                />
                {[0, 95, 190].map((delayMs, ringIdx) => (
                  <span
                    key={ringIdx}
                    className={`cs-ripple-ring ${rip.isCapture ? 'cs-ripple-ring-capture' : ''}`}
                    style={{
                      left: `${center.leftPct}%`,
                      top: `${center.topPct}%`,
                      width: '12.5%',
                      height: '12.5%',
                      borderColor: colors.border,
                      animationDelay: `${delayMs + sqIdx * 55}ms`,
                    }}
                  />
                ))}
              </React.Fragment>
            );
          });
        })}
      </div>

      {/* Move Classification Badge Overlay on destination square */}
      {badgePos && (
        <div
          className="pointer-events-none absolute z-30 flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold shadow-md transition-transform duration-200"
          style={{
            left: `calc(${badgePos.leftPct}% + 2.8%)`,
            top: `calc(${badgePos.topPct}% - 5.4%)`,
            transform: 'translate(-50%, -50%)',
            backgroundColor: '#111318',
            color: badgePos.meta.color,
            border: `1.5px solid ${badgePos.meta.color}`,
            boxShadow:
              badgePos.classification === 'brilliant'
                ? '0 0 12px rgba(45, 212, 191, 0.55)'
                : '0 2px 6px rgba(0, 0, 0, 0.5)',
          }}
        >
          <ClassificationIcon classification={badgePos.classification} iconClassName="h-2.5 w-2.5" />
        </div>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
          <div className="rounded-lg border border-white/15 bg-[#151820] p-4 shadow-2xl">
            <div className="mb-3 text-center font-display text-xs font-semibold text-zinc-200">
              Choose Promotion Piece
            </div>
            <div className="flex items-center gap-2">
              {(
                [
                  { code: 'q', label: 'Queen' },
                  { code: 'r', label: 'Rook' },
                  { code: 'b', label: 'Bishop' },
                  { code: 'n', label: 'Knight' },
                ] as const
              ).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => handleSelectPromotion(item.code)}
                  className="flex h-16 w-14 flex-col items-center justify-center gap-1 rounded-md border border-white/10 bg-[#1C2029] text-zinc-100 transition-colors hover:border-teal-400/50 hover:bg-teal-500/15"
                >
                  <ChessPieceSvg color={pendingPromotion.color} type={item.code} className="h-7 w-7" />
                  <span className="text-[10px] font-medium text-zinc-400">{item.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingPromotion(null);
                syncBoardRef.current();
              }}
              className="mt-3 w-full rounded py-1 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

