import React from 'react';
import { cpToWhiteWinPercent, formatScoreText } from '../../utils/moveClassifier';

interface EvalBarProps {
  scoreCp: number | null;
  scoreMate: number | null;
  orientation: 'white' | 'black';
  hasEvaluation: boolean;
}

export const EvalBar: React.FC<EvalBarProps> = ({
  scoreCp,
  scoreMate,
  orientation,
  hasEvaluation,
}) => {
  const whitePct = hasEvaluation ? cpToWhiteWinPercent(scoreCp, scoreMate) : 50;
  const clampedPct = Math.max(4, Math.min(96, whitePct));
  const label = hasEvaluation ? formatScoreText(scoreCp, scoreMate) : '—';
  const whiteAdvantage = (scoreMate !== null && scoreMate > 0) || (scoreMate === null && (scoreCp ?? 0) >= 0);

  return (
    <div
      className="relative flex flex-col w-7 shrink-0 rounded-md overflow-hidden border border-white/10 bg-[#181B22] select-none"
      title={hasEvaluation ? `Engine Evaluation: ${label}` : 'Engine evaluation idle'}
      aria-label={`Evaluation bar ${label}`}
    >
      {orientation === 'white' ? (
        <>
          <div
            className="w-full bg-[#1C2029] transition-[height] duration-300 ease-out"
            style={{ height: `${100 - clampedPct}%` }}
          />
          <div
            className="w-full bg-[#EAECEF] transition-[height] duration-300 ease-out"
            style={{ height: `${clampedPct}%` }}
          />
        </>
      ) : (
        <>
          <div
            className="w-full bg-[#EAECEF] transition-[height] duration-300 ease-out"
            style={{ height: `${clampedPct}%` }}
          />
          <div
            className="w-full bg-[#1C2029] transition-[height] duration-300 ease-out"
            style={{ height: `${100 - clampedPct}%` }}
          />
        </>
      )}

      {/* Center equality tick */}
      <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-teal-400/30" />

      {/* Score label */}
      <span
        className={`pointer-events-none absolute left-0 right-0 text-center font-mono text-[10px] font-bold tracking-tight tabular-nums ${
          orientation === 'white'
            ? whiteAdvantage
              ? 'bottom-1.5 text-[#111318]'
              : 'top-1.5 text-[#EAECEF]'
            : whiteAdvantage
              ? 'top-1.5 text-[#111318]'
              : 'bottom-1.5 text-[#EAECEF]'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
