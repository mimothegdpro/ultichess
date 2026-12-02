import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface FittedBoardFrameProps {
  showEvalBar?: boolean;
  maxSizePx?: number;
  expanded?: boolean;
  topSlot?: React.ReactNode;
  evalBarSlot?: React.ReactNode;
  boardSlot: React.ReactNode;
  bottomSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
}

export const FittedBoardFrame: React.FC<FittedBoardFrameProps> = ({
  showEvalBar = false,
  maxSizePx = 960,
  expanded = false,
  topSlot,
  evalBarSlot,
  boardSlot,
  bottomSlot,
  footerSlot,
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [boardSize, setBoardSize] = useState<number>(560);
  const [isDesktopSplit, setIsDesktopSplit] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const evalReserved = showEvalBar ? 36 : 0;
  const effectiveMax = expanded ? Math.max(maxSizePx, 1080) : maxSizePx;

  const rafIdRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const computeSize = () => {
      const desktop = window.innerWidth >= 1024;
      setIsDesktopSplit((prev) => (prev === desktop ? prev : desktop));

      const stageEl = stageRef.current;
      const outerEl = outerRef.current;
      if (!stageEl || !outerEl) return;

      const stageRect = stageEl.getBoundingClientRect();
      const availW = Math.max(220, stageRect.width - evalReserved);

      let next: number;
      if (desktop) {
        const availH = Math.max(220, stageRect.height);
        next = Math.max(220, Math.floor(Math.min(availW, availH, effectiveMax)));
      } else {
        // On stacked mobile/tablet viewports, let board span up to ~74% viewport height or full width
        const capH = Math.max(240, Math.floor(window.innerHeight * 0.74));
        next = Math.max(220, Math.floor(Math.min(availW, capH, effectiveMax)));
      }

      setBoardSize((prev) => (Math.abs(prev - next) <= 1 ? prev : next));
    };

    const scheduleCompute = () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = window.requestAnimationFrame(() => {
        rafIdRef.current = null;
        computeSize();
      });
    };

    computeSize();

    const observer = new ResizeObserver(() => {
      scheduleCompute();
    });

    if (outerRef.current) observer.observe(outerRef.current);
    if (stageRef.current) observer.observe(stageRef.current);
    window.addEventListener('resize', scheduleCompute);

    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      observer.disconnect();
      window.removeEventListener('resize', scheduleCompute);
    };
  }, [evalReserved, effectiveMax]);

  const hasTop = Boolean(topSlot);
  const hasBottom = Boolean(bottomSlot);
  const hasFooter = Boolean(footerSlot);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const stageEl = stageRef.current;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const availW = Math.max(220, rect.width - evalReserved);
      let next: number;
      if (window.innerWidth >= 1024) {
        const availH = Math.max(220, rect.height);
        next = Math.max(220, Math.floor(Math.min(availW, availH, effectiveMax)));
      } else {
        const capH = Math.max(240, Math.floor(window.innerHeight * 0.74));
        next = Math.max(220, Math.floor(Math.min(availW, capH, effectiveMax)));
      }
      setBoardSize((prev) => (Math.abs(prev - next) <= 1 ? prev : next));
    });
    return () => window.cancelAnimationFrame(id);
  }, [evalReserved, effectiveMax, expanded, hasTop, hasBottom, hasFooter]);

  const totalWidth = boardSize + evalReserved;

  return (
    <div
      ref={outerRef}
      className="flex w-full min-w-0 flex-col items-center justify-center p-1 sm:p-1.5 lg:h-full lg:min-h-0 lg:p-2 overflow-hidden"
    >
      {topSlot && (
        <div className="mb-1 w-full shrink-0" style={{ maxWidth: totalWidth }}>
          {topSlot}
        </div>
      )}

      <div
        ref={stageRef}
        className={`flex w-full min-w-0 items-center justify-center ${
          isDesktopSplit ? 'flex-1 min-h-0' : 'shrink-0'
        }`}
      >
        <div
          className="flex items-stretch gap-2 shrink-0"
          style={{ width: totalWidth, height: boardSize }}
        >
          {showEvalBar && evalBarSlot}
          <div className="shrink-0" style={{ width: boardSize, height: boardSize }}>
            {boardSlot}
          </div>
        </div>
      </div>

      {bottomSlot && (
        <div className="mt-1.5 w-full shrink-0" style={{ maxWidth: totalWidth }}>
          {bottomSlot}
        </div>
      )}

      {footerSlot && (
        <div className="mt-1 w-full shrink-0" style={{ maxWidth: totalWidth }}>
          {footerSlot}
        </div>
      )}
    </div>
  );
};
