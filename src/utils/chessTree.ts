import { Chess } from 'chess.js';
import type { MoveNode, MoveTree } from '../types/chess';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function isLegalFen(fen: string): { valid: boolean; reason?: string } {
  try {
    const chess = new Chess(fen);
    const board = chess.board();
    let whiteKings = 0;
    let blackKings = 0;
    for (const row of board) {
      for (const sq of row) {
        if (sq?.type === 'k') {
          if (sq.color === 'w') whiteKings += 1;
          else blackKings += 1;
        }
      }
    }
    if (whiteKings !== 1 || blackKings !== 1) {
      return { valid: false, reason: 'Position must contain exactly one White king and one Black king.' };
    }
    const parts = chess.fen().split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const flipped = new Chess(parts.join(' '));
    if (flipped.inCheck()) {
      return { valid: false, reason: 'Illegal position: the side not to move is already in check.' };
    }
    return { valid: true };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Invalid FEN string.' };
  }
}

let idCounter = 0;
export function generateNodeId(): string {
  idCounter += 1;
  return `n_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createTreeFromFen(fen: string = INITIAL_FEN, headers: Record<string, string> = {}): MoveTree {
  const chess = new Chess(fen);
  const normalizedFen = chess.fen();
  const rootId = 'root';
  const rootNode: MoveNode = {
    id: rootId,
    parentId: null,
    ply: 0,
    moveNumber: Number(normalizedFen.split(' ')[5]) || 1,
    color: chess.turn() === 'w' ? 'b' : 'w',
    san: '',
    uci: '',
    from: '',
    to: '',
    fen: normalizedFen,
    childrenIds: [],
  };

  const finalHeaders: Record<string, string> = {
    Event: 'Analysis Session',
    Site: 'Chess Studio',
    Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
    White: 'White',
    Black: 'Black',
    Result: '*',
    ...headers,
  };

  if (normalizedFen !== INITIAL_FEN) {
    finalHeaders.SetUp = '1';
    finalHeaders.FEN = normalizedFen;
  }

  return {
    rootId,
    nodes: { [rootId]: rootNode },
    headers: finalHeaders,
  };
}

export function addMoveToTree(
  tree: MoveTree,
  parentId: string,
  moveInput: { from: string; to: string; promotion?: string } | string
): { tree: MoveTree; node: MoveNode } | null {
  const parent = tree.nodes[parentId];
  if (!parent) return null;

  const chess = new Chess(parent.fen);
  let played;
  try {
    played = chess.move(moveInput);
  } catch {
    return null;
  }
  if (!played) return null;

  const uci = `${played.from}${played.to}${played.promotion ?? ''}`;

  // Check if this move already exists as a child of parent
  for (const childId of parent.childrenIds) {
    const existing = tree.nodes[childId];
    if (existing && existing.uci === uci) {
      return { tree, node: existing };
    }
  }

  const nextPly = parent.ply + 1;
  const fullMoveNum = Number(parent.fen.split(' ')[5]) || 1;

  const newNode: MoveNode = {
    id: generateNodeId(),
    parentId,
    ply: nextPly,
    moveNumber: fullMoveNum,
    color: played.color,
    san: played.san,
    uci,
    from: played.from,
    to: played.to,
    promotion: played.promotion,
    captured: played.captured,
    flags: played.flags,
    fen: chess.fen(),
    childrenIds: [],
  };

  const updatedParent: MoveNode = {
    ...parent,
    childrenIds: [...parent.childrenIds, newNode.id],
  };

  return {
    tree: {
      ...tree,
      nodes: {
        ...tree.nodes,
        [parentId]: updatedParent,
        [newNode.id]: newNode,
      },
    },
    node: newNode,
  };
}

export function getPathToNode(tree: MoveTree, nodeId: string): MoveNode[] {
  const path: MoveNode[] = [];
  let cursor: MoveNode | undefined = tree.nodes[nodeId];
  while (cursor) {
    path.unshift(cursor);
    cursor = cursor.parentId ? tree.nodes[cursor.parentId] : undefined;
  }
  return path;
}

export function getMainline(tree: MoveTree): MoveNode[] {
  const line: MoveNode[] = [];
  let cursor: MoveNode | undefined = tree.nodes[tree.rootId];
  while (cursor && cursor.childrenIds.length > 0) {
    const nextId: string = cursor.childrenIds[0];
    const nextNode: MoveNode | undefined = tree.nodes[nextId];
    if (!nextNode) break;
    line.push(nextNode);
    cursor = nextNode;
  }
  return line;
}

export function getEndOfMainlineFrom(tree: MoveTree, startNodeId: string): string {
  let cursorId = startNodeId;
  while (true) {
    const node = tree.nodes[cursorId];
    if (!node || node.childrenIds.length === 0) break;
    cursorId = node.childrenIds[0];
  }
  return cursorId;
}

export function promoteVariation(tree: MoveTree, nodeId: string): MoveTree {
  const node = tree.nodes[nodeId];
  if (!node || !node.parentId) return tree;
  const parent = tree.nodes[node.parentId];
  if (!parent) return tree;

  const idx = parent.childrenIds.indexOf(nodeId);
  if (idx <= 0) return tree;

  const newChildren = [nodeId, ...parent.childrenIds.filter((id) => id !== nodeId)];
  return {
    ...tree,
    nodes: {
      ...tree.nodes,
      [parent.id]: {
        ...parent,
        childrenIds: newChildren,
      },
    },
  };
}

export function deleteNodeBranch(tree: MoveTree, nodeId: string): { tree: MoveTree; nextNodeId: string } {
  if (nodeId === tree.rootId) {
    return { tree, nextNodeId: tree.rootId };
  }
  const target = tree.nodes[nodeId];
  if (!target || !target.parentId) return { tree, nextNodeId: tree.rootId };

  const toDelete = new Set<string>();
  const collect = (id: string) => {
    toDelete.add(id);
    const n = tree.nodes[id];
    if (n) {
      n.childrenIds.forEach(collect);
    }
  };
  collect(nodeId);

  const newNodes: Record<string, MoveNode> = {};
  for (const [id, n] of Object.entries(tree.nodes)) {
    if (!toDelete.has(id)) {
      newNodes[id] = n;
    }
  }

  const parent = newNodes[target.parentId];
  if (parent) {
    newNodes[parent.id] = {
      ...parent,
      childrenIds: parent.childrenIds.filter((id) => id !== nodeId),
    };
  }

  return {
    tree: {
      ...tree,
      nodes: newNodes,
    },
    nextNodeId: target.parentId,
  };
}

export function updateNodeAnnotation(
  tree: MoveTree,
  nodeId: string,
  updates: { comment?: string; nags?: number[] }
): MoveTree {
  const node = tree.nodes[nodeId];
  if (!node) return tree;
  return {
    ...tree,
    nodes: {
      ...tree.nodes,
      [nodeId]: {
        ...node,
        ...updates,
      },
    },
  };
}

export function nagToSymbol(nag: number): string {
  switch (nag) {
    case 1:
      return '!';
    case 2:
      return '?';
    case 3:
      return '!!';
    case 4:
      return '??';
    case 5:
      return '!?';
    case 6:
      return '?!';
    default:
      return '';
  }
}

export function symbolToNag(sym: string): number | null {
  switch (sym) {
    case '!':
      return 1;
    case '?':
      return 2;
    case '!!':
      return 3;
    case '??':
      return 4;
    case '!?':
      return 5;
    case '?!':
      return 6;
    default:
      return null;
  }
}

export function exportTreeToPgn(tree: MoveTree): string {
  const headerLines = Object.entries(tree.headers).map(([k, v]) => `[${k} "${v.replace(/"/g, '\\"')}"]`);

  const serializeLine = (parentId: string, forceMoveNumber: boolean): string => {
    const parent = tree.nodes[parentId];
    if (!parent || parent.childrenIds.length === 0) return '';

    const parts: string[] = [];
    const mainChild = tree.nodes[parent.childrenIds[0]];
    if (!mainChild) return '';

    const needNum = forceMoveNumber || mainChild.color === 'w';
    const prefix = mainChild.color === 'w' ? `${mainChild.moveNumber}. ` : needNum ? `${mainChild.moveNumber}... ` : '';

    let token = `${prefix}${mainChild.san}`;
    if (mainChild.nags && mainChild.nags.length > 0) {
      token += mainChild.nags.map((n) => ` $${n}`).join('');
    }
    if (mainChild.comment) {
      token += ` {${mainChild.comment.replace(/[{}]/g, '')}}`;
    }
    parts.push(token);

    // Side variations anchored at parent (alternatives to mainChild)
    const alts = parent.childrenIds.slice(1);
    for (const altId of alts) {
      const altNode = tree.nodes[altId];
      if (!altNode) continue;
      const altPrefix = altNode.color === 'w' ? `${altNode.moveNumber}. ` : `${altNode.moveNumber}... `;
      let altToken = `${altPrefix}${altNode.san}`;
      if (altNode.nags && altNode.nags.length > 0) {
        altToken += altNode.nags.map((n) => ` $${n}`).join('');
      }
      if (altNode.comment) {
        altToken += ` {${altNode.comment.replace(/[{}]/g, '')}}`;
      }
      const altRest = serializeLine(altId, false);
      parts.push(`(${altToken}${altRest ? ' ' + altRest : ''})`);
    }

    const rest = serializeLine(mainChild.id, alts.length > 0);
    if (rest) parts.push(rest);

    return parts.join(' ');
  };

  const root = tree.nodes[tree.rootId];
  const rootComment = root?.comment ? `{${root.comment.replace(/[{}]/g, '')}} ` : '';
  const body = `${rootComment}${serializeLine(tree.rootId, true)}`.trim();
  const result = tree.headers.Result || '*';
  return `${headerLines.join('\n')}\n\n${body ? `${body} ` : ''}${result}`;
}

type PgnToken =
  | { type: 'comment'; value: string }
  | { type: 'nag'; value: number }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'move'; value: string }
  | { type: 'result'; value: string };

function tokenizePgnBody(body: string): PgnToken[] {
  const tokens: PgnToken[] = [];
  let i = 0;
  const len = body.length;

  while (i < len) {
    const ch = body[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '{') {
      const end = body.indexOf('}', i + 1);
      if (end === -1) {
        tokens.push({ type: 'comment', value: body.slice(i + 1).trim() });
        break;
      }
      tokens.push({ type: 'comment', value: body.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === ';') {
      const nl = body.indexOf('\n', i + 1);
      const end = nl === -1 ? len : nl;
      tokens.push({ type: 'comment', value: body.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '$') {
      let j = i + 1;
      while (j < len && /\d/.test(body[j])) j++;
      const num = Number(body.slice(i + 1, j));
      if (!Number.isNaN(num) && num > 0) {
        tokens.push({ type: 'nag', value: num });
      }
      i = j;
      continue;
    }

    // Read word token
    let j = i;
    while (j < len && !/[\s(){};]/.test(body[j])) j++;
    const raw = body.slice(i, j);
    i = j;

    if (raw === '1-0' || raw === '0-1' || raw === '1/2-1/2' || raw === '*') {
      tokens.push({ type: 'result', value: raw });
      continue;
    }

    // Strip leading move numbers like "1.", "12...", "1.e4"
    let cleaned = raw.replace(/^\d+\.+/, '');
    if (!cleaned) continue;

    // Extract inline annotation suffixes like e4! or Qxf7#!!
    let trailingNag: number | null = null;
    const suffixMatch = cleaned.match(/(\!\!|\?\?|\!\?|\?\!|\!|\?)$/);
    if (suffixMatch) {
      trailingNag = symbolToNag(suffixMatch[1]);
      cleaned = cleaned.slice(0, cleaned.length - suffixMatch[1].length);
    }

    if (cleaned) {
      tokens.push({ type: 'move', value: cleaned });
    }
    if (trailingNag) {
      tokens.push({ type: 'nag', value: trailingNag });
    }
  }

  return tokens;
}

export function importPgnToTree(pgnText: string): { tree: MoveTree; lastNodeId: string; fens: string[] } {
  const headers: Record<string, string> = {};
  const lines = pgnText.replace(/\r\n/g, '\n').split('\n');
  const bodyLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const headerMatch = trimmed.match(/^\[([A-Za-z0-9_]+)\s+"(.*)"\]$/);
    if (headerMatch && bodyLines.length === 0) {
      headers[headerMatch[1]] = headerMatch[2].replace(/\\"/g, '"');
    } else {
      bodyLines.push(line);
    }
  }

  const startFen = headers.FEN ? headers.FEN : INITIAL_FEN;
  let tree = createTreeFromFen(startFen, headers);

  const tokens = tokenizePgnBody(bodyLines.join(' '));
  const fens: string[] = [tree.nodes[tree.rootId].fen];

  interface StackFrame {
    parentBeforeLastMoveId: string;
    currentNodeId: string;
  }

  const stack: StackFrame[] = [];
  let currentNodeId = tree.rootId;
  let parentBeforeLastMoveId = tree.rootId;
  let lastMainlineId = tree.rootId;

  for (const tok of tokens) {
    if (tok.type === 'lparen') {
      stack.push({ parentBeforeLastMoveId, currentNodeId });
      currentNodeId = parentBeforeLastMoveId;
    } else if (tok.type === 'rparen') {
      const frame = stack.pop();
      if (frame) {
        parentBeforeLastMoveId = frame.parentBeforeLastMoveId;
        currentNodeId = frame.currentNodeId;
      }
    } else if (tok.type === 'comment') {
      const cur = tree.nodes[currentNodeId];
      if (cur) {
        const merged = cur.comment ? `${cur.comment}\n${tok.value}` : tok.value;
        tree = updateNodeAnnotation(tree, currentNodeId, { comment: merged });
      }
    } else if (tok.type === 'nag') {
      const cur = tree.nodes[currentNodeId];
      if (cur && currentNodeId !== tree.rootId) {
        const existingNags = cur.nags ?? [];
        if (!existingNags.includes(tok.value)) {
          tree = updateNodeAnnotation(tree, currentNodeId, { nags: [...existingNags, tok.value] });
        }
      }
    } else if (tok.type === 'result') {
      tree = {
        ...tree,
        headers: {
          ...tree.headers,
          Result: tok.value,
        },
      };
    } else if (tok.type === 'move') {
      const res = addMoveToTree(tree, currentNodeId, tok.value);
      if (res) {
        tree = res.tree;
        parentBeforeLastMoveId = currentNodeId;
        currentNodeId = res.node.id;
        fens.push(res.node.fen);
        if (stack.length === 0) {
          lastMainlineId = res.node.id;
        }
      }
    }
  }

  return { tree, lastNodeId: lastMainlineId, fens };
}

export function splitMultiPgn(multiPgnText: string): string[] {
  const normalized = multiPgnText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split games when a new [Event "..."] header starts after moves or blank lines
  const lines = normalized.split('\n');
  const games: string[] = [];
  let current: string[] = [];
  let seenMoves = false;

  for (const line of lines) {
    const isEventTag = /^\[Event\s+"/.test(line.trim());
    if (isEventTag && seenMoves && current.length > 0) {
      games.push(current.join('\n').trim());
      current = [];
      seenMoves = false;
    }
    if (line.trim() && !line.trim().startsWith('[')) {
      seenMoves = true;
    }
    current.push(line);
  }
  if (current.length > 0) {
    games.push(current.join('\n').trim());
  }
  return games.filter(Boolean);
}

export function uciLineToSan(fen: string, uciMoves: string[]): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of uciMoves) {
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const res = chess.move({ from, to, promotion });
      if (!res) break;
      sans.push(res.san);
    } catch {
      break;
    }
  }
  return sans;
}

export function uciToSanSingle(fen: string, uci?: string): string | undefined {
  if (!uci || uci.length < 4) return undefined;
  return uciLineToSan(fen, [uci])[0];
}

export function getLegalDestsForFen(fen: string): Map<string, string[]> {
  const chess = new Chess(fen);
  const dests = new Map<string, string[]>();
  const moves = chess.moves({ verbose: true });
  for (const m of moves) {
    const list = dests.get(m.from) ?? [];
    if (!list.includes(m.to)) {
      list.push(m.to);
    }
    dests.set(m.from, list);
  }
  return dests;
}
