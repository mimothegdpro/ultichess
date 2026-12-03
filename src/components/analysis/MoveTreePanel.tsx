import React from 'react';
import { ArrowUpCircle, Trash2 } from 'lucide-react';
import type { MoveNode, MoveTree } from '../../types/chess';
import { nagToSymbol } from '../../utils/chessTree';
import { CLASSIFICATION_META } from '../../utils/moveClassifier';
import { ClassificationIcon } from '../board/ChessPieceSvg';

interface MoveTreePanelProps {
  tree: MoveTree;
  currentNodeId: string;
  showClassificationBadges: boolean;
  onSelectNode: (nodeId: string) => void;
  onPromoteVariation: (nodeId: string) => void;
  onDeleteBranch: (nodeId: string) => void;
  onUpdateAnnotation: (nodeId: string, updates: { comment?: string; nags?: number[] }) => void;
}

const NAG_OPTIONS: Array<{ nag: number; label: string; title: string }> = [
  { nag: 1, label: '!', title: 'Good move' },
  { nag: 3, label: '!!', title: 'Brilliant move' },
  { nag: 5, label: '!?', title: 'Interesting move' },
  { nag: 6, label: '?!', title: 'Dubious move' },
  { nag: 2, label: '?', title: 'Mistake' },
  { nag: 4, label: '??', title: 'Blunder' },
];

export const MoveTreePanel: React.FC<MoveTreePanelProps> = ({
  tree,
  currentNodeId,
  showClassificationBadges,
  onSelectNode,
  onPromoteVariation,
  onDeleteBranch,
  onUpdateAnnotation,
}) => {
  const currentNode = tree.nodes[currentNodeId];

  const renderVariation = (startParentId: string, depth: number): React.ReactNode => {
    const parent = tree.nodes[startParentId];
    if (!parent || parent.childrenIds.length === 0) return null;

    const nodesInLine: Array<{ node: MoveNode; siblingAlts: string[] }> = [];
    let cursorId: string | undefined = parent.childrenIds[0];
    let cursorParent = parent;

    while (cursorId) {
      const node: MoveNode | undefined = tree.nodes[cursorId];
      if (!node) break;
      const siblingAlts: string[] = cursorParent.childrenIds.slice(1);
      nodesInLine.push({ node, siblingAlts });
      cursorParent = node;
      cursorId = node.childrenIds[0];
    }

    return (
      <div className={depth > 0 ? 'my-1 ml-3 border-l border-white/10 pl-2 text-xs text-zinc-400' : 'text-[13px]'}>
        <div className="flex flex-wrap items-baseline gap-x-1 gap-y-1 leading-relaxed">
          {nodesInLine.map(({ node, siblingAlts }, idx) => {
            const isSelected = node.id === currentNodeId;
            const showNum = node.color === 'w' || idx === 0;
            const numLabel = node.color === 'w' ? `${node.moveNumber}.` : `${node.moveNumber}...`;
            const nagText = (node.nags || []).map(nagToSymbol).join('');
            const clsMeta =
              showClassificationBadges && node.classification && node.classification !== 'good' && node.classification !== 'book'
                ? CLASSIFICATION_META[node.classification]
                : null;

            return (
              <React.Fragment key={node.id}>
                <button
                  type="button"
                  onClick={() => onSelectNode(node.id)}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono transition-colors ${
                    isSelected
                      ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/40'
                      : 'text-zinc-200 hover:bg-white/[0.07]'
                  }`}
                >
                  {showNum && <span className="text-[11px] text-zinc-500">{numLabel}</span>}
                  <span>
                    {node.san}
                    {nagText}
                  </span>
                  {clsMeta && node.classification && (
                    <span
                      className="inline-flex items-center text-[10px] font-bold"
                      style={{ color: clsMeta.color }}
                      title={`${clsMeta.label}${node.classificationReason ? `: ${node.classificationReason}` : ''}`}
                    >
                      <ClassificationIcon classification={node.classification} iconClassName="h-2.5 w-2.5" />
                    </span>
                  )}
                </button>

                {node.comment && (
                  <span className="mx-1 font-sans text-xs italic text-zinc-400">
                    {node.comment}
                  </span>
                )}

                {siblingAlts.length > 0 && (
                  <div className="w-full">
                    {siblingAlts.map((altId) => {
                      const altStart = tree.nodes[altId];
                      if (!altStart) return null;
                      return (
                        <div key={altId} className="my-1 ml-3 border-l border-white/10 pl-2 text-xs text-zinc-400">
                          <div className="flex flex-wrap items-baseline gap-x-1 gap-y-1">
                            <span className="text-zinc-600">(</span>
                            <button
                              type="button"
                              onClick={() => onSelectNode(altStart.id)}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono transition-colors ${
                                altStart.id === currentNodeId
                                  ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/40'
                                  : 'text-zinc-300 hover:bg-white/[0.07]'
                              }`}
                            >
                              <span className="text-[11px] text-zinc-500">
                                {altStart.color === 'w' ? `${altStart.moveNumber}.` : `${altStart.moveNumber}...`}
                              </span>
                              <span>
                                {altStart.san}
                                {(altStart.nags || []).map(nagToSymbol).join('')}
                              </span>
                            </button>
                            {altStart.comment && (
                              <span className="font-sans text-xs italic text-zinc-400">{altStart.comment}</span>
                            )}
                            {renderVariation(altStart.id, depth + 1)}
                            <span className="text-zinc-600">)</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    );
  };

  const hasMoves = (tree.nodes[tree.rootId]?.childrenIds.length ?? 0) > 0;
  const canPromote =
    currentNode &&
    currentNode.parentId &&
    tree.nodes[currentNode.parentId] &&
    tree.nodes[currentNode.parentId].childrenIds.indexOf(currentNode.id) > 0;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-2">
        <span className="font-display text-xs font-semibold text-zinc-300">Moves &amp; Variations</span>
        {currentNode && currentNode.id !== tree.rootId && (
          <div className="flex items-center gap-1">
            {canPromote && (
              <button
                type="button"
                onClick={() => onPromoteVariation(currentNode.id)}
                title="Promote variation to mainline"
                className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-zinc-400 hover:bg-white/[0.06] hover:text-teal-300"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>Promote</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteBranch(currentNode.id)}
              title="Delete move and continuation"
              className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-zinc-400 hover:bg-red-500/10 hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {!hasMoves ? (
          <div className="py-6 text-center text-xs text-zinc-500">
            Play moves on the board or import a PGN to build your analysis tree.
          </div>
        ) : (
          renderVariation(tree.rootId, 0)
        )}
      </div>

      {/* Selected Move Annotation Bar */}
      {currentNode && currentNode.id !== tree.rootId && (
        <div className="border-t border-white/[0.07] bg-[#0F1117] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-zinc-400">
              Annotate {currentNode.moveNumber}
              {currentNode.color === 'w' ? '.' : '...'} {currentNode.san}
            </span>
            <div className="flex items-center gap-1">
              {NAG_OPTIONS.map((opt) => {
                const active = (currentNode.nags || []).includes(opt.nag);
                return (
                  <button
                    key={opt.nag}
                    type="button"
                    title={opt.title}
                    onClick={() => {
                      const prev = currentNode.nags || [];
                      const next = active ? prev.filter((n) => n !== opt.nag) : [opt.nag];
                      onUpdateAnnotation(currentNode.id, { nags: next });
                    }}
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/40'
                        : 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <input
            type="text"
            value={currentNode.comment || ''}
            onChange={(e) => onUpdateAnnotation(currentNode.id, { comment: e.target.value })}
            placeholder="Add move note or positional comment..."
            className="w-full rounded-md border border-white/[0.08] bg-[#14171F] px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-teal-400/50"
          />
        </div>
      )}
    </div>
  );
};
