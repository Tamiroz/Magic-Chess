const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Serve static files from the public directory
app.use(express.static(path.join(__dirname, 'public')));

// In-memory store for game rooms
const rooms = {};

// Initial chess piece layout
const INITIAL_LAYOUT = [
  ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'],
  ['p', 'p', 'p', 'p', 'p', 'p', 'p', 'p'],
  ['', '', '', '', '', '', '', ''],
  ['', '', '', '', '', '', '', ''],
  ['', '', '', '', '', '', '', ''],
  ['', '', '', '', '', '', '', ''],
  ['P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'],
  ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R']
];

// Helper to generate piece object
function makePiece(ch) {
  if (!ch) return null;
  return {
    color: ch === ch.toUpperCase() ? 'white' : 'black',
    type: ch.toLowerCase(),
    hasMoved: false,
    frozen: 0,
    shielded: 0
  };
}

// Generate an initial board state
function createInitialBoard() {
  return INITIAL_LAYOUT.map(row => row.map(makePiece));
}

// Generate room code (4 characters)
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  } while (rooms[code]);
  return code;
}

// ====== AUTHORITATIVE CHESS ENGINE ======

const dirs = {
  p: [[1, 0]],
  n: [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
  k: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
};

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function getPseudoMoves(board, activeEffects, r, c) {
  const p = board[r][c];
  if (!p) return [];
  const dirsFor = {
    p: [],
    n: dirs.n,
    b: dirs.b,
    r: dirs.r,
    q: dirs.q,
    k: dirs.k
  };
  let moves = [];
  if (p.type === 'p') {
    const sign = p.color === 'white' ? -1 : 1;
    for (let dc of [-1, 1]) {
      const nr = r + sign, nc = c + dc;
      if (inBounds(nr, nc)) moves.push({ r: nr, c: nc });
    }
  } else {
    for (let [dr, dc] of dirsFor[p.type]) {
      const max = (p.type === 'n' || p.type === 'k') ? 1 : 8;
      for (let i = 1; i <= max; i++) {
        const nr = r + dr * i, nc = c + dc * i;
        if (!inBounds(nr, nc)) break;
        moves.push({ r: nr, c: nc });
        if (board[nr][nc]) break;
      }
    }
  }
  return moves;
}

function squareAttacked(board, activeEffects, r, c, color) {
  const enemy = color === 'white' ? 'black' : 'white';
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const p = board[i][j];
      if (p && p.color === enemy && p.type !== 'boulder') {
        let pMoves = getPseudoMoves(board, activeEffects, i, j);
        if (activeEffects && activeEffects.portal) {
          const { a, b } = activeEffects.portal;
          if (i === a.r && j === a.c) pMoves = pMoves.concat(getPseudoMoves(board, activeEffects, b.r, b.c));
          else if (i === b.r && j === b.c) pMoves = pMoves.concat(getPseudoMoves(board, activeEffects, a.r, a.c));
        }
        if (pMoves.some(m => m.r === r && m.c === c)) {
          return true;
        }
      }
    }
  }
  return false;
}

function squareAttackedSimple(board, r, c, color) {
  const enemy = color === 'white' ? 'black' : 'white';
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const p = board[i][j];
      if (p && p.color === enemy && p.type !== 'boulder') {
        let pMoves = getPseudoMoves(board, null, i, j);
        if (pMoves.some(m => m.r === r && m.c === c)) {
          return true;
        }
      }
    }
  }
  return false;
}

function isInCheck(board, activeEffects, color) {
  let kings = [];
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const p = board[i][j];
      if (p && p.type === 'k' && p.color === color) {
        kings.push({ r: i, c: j });
      }
    }
  }
  if (kings.length === 0) return false;
  return kings.some(k => squareAttacked(board, activeEffects, k.r, k.c, color));
}

function cloneBoard(board) {
  return board.map(row => row.map(p => p ? { ...p } : null));
}

function cloneEffects(activeEffects) {
  if (!activeEffects) return { portal: null };
  return {
    portal: activeEffects.portal ? {
      a: { ...activeEffects.portal.a },
      b: { ...activeEffects.portal.b },
      turnsLeft: activeEffects.portal.turnsLeft
    } : null
  };
}

function wouldBeInCheck(board, activeEffects, lastMove, r, c, move) {
  const boardCopy = cloneBoard(board);
  const effectsCopy = cloneEffects(activeEffects);
  const capWhiteCopy = [];
  const capBlackCopy = [];

  movePiece(boardCopy, effectsCopy, capWhiteCopy, capBlackCopy, { r, c }, move, true);

  const p = boardCopy[move.r][move.c];
  const inChk = p ? isInCheck(boardCopy, effectsCopy, p.color) : false;
  return inChk;
}

function canCastle(board, activeEffects, r, c, side) {
  const p = board[r][c];
  const rookC = side === 'king' ? 7 : 0;
  const rook = board[r][rookC];
  if (!rook || rook.type !== 'r' || rook.color !== p.color || rook.hasMoved || rook.frozen > 0) return false;
  const dir = side === 'king' ? 1 : -1;
  for (let i = 1; i < (side === 'king' ? 3 : 4); i++) {
    const nc = c + dir * i;
    if (board[r][nc] || (i <= 2 && squareAttackedSimple(board, r, nc, p.color))) return false;
  }
  return true;
}

function getLegalMovesCore(board, lastMove, activeEffects, r, c) {
  const p = board[r][c];
  if (!p) return [];
  let moves = [];
  const sign = p.color === 'white' ? -1 : 1;

  if (p.type === 'p') {
    const nr = r + sign;
    if (inBounds(nr, c) && !board[nr][c]) moves.push({ r: nr, c });
    if (!p.hasMoved) {
      const nr2 = r + 2 * sign;
      if (inBounds(nr2, c) && !board[nr2][c] && !board[nr][c]) {
        moves.push({ r: nr2, c });
      }
    }
    for (let dc of [-1, 1]) {
      const nc = c + dc;
      if (inBounds(nr, nc)) {
        const target = board[nr][nc];
        if (target && target.color !== p.color && target.type !== 'boulder' && target.shielded === 0) {
          moves.push({ r: nr, c: nc });
        }
        if (!target && lastMove && lastMove.piece && lastMove.piece.type === 'p') {
          const lm = lastMove;
          if (lm.from.r === r + 2 * sign && lm.to.r === r && lm.to.c === nc) {
            const epVictim = board[r][nc];
            if (epVictim && epVictim.shielded === 0) {
              moves.push({ r: nr, c: nc, enPassant: true });
            }
          }
        }
      }
    }
  } else if (p.type === 'r' || p.type === 'b' || p.type === 'q') {
    // Sliding pieces move through portals seamlessly
    for (let [dr, dc] of dirs[p.type]) {
      let currR = r;
      let currC = c;
      let hasTeleported = false;

      for (let i = 1; i <= 8; i++) {
        currR += dr;
        currC += dc;

        if (!inBounds(currR, currC)) break;

        // Check portal encounter
        if (activeEffects && activeEffects.portal && !hasTeleported) {
          const { a, b } = activeEffects.portal;
          if (currR === a.r && currC === a.c) {
            const target = board[b.r][b.c];
            if (!target) {
              moves.push({ r: b.r, c: b.c });
              currR = b.r;
              currC = b.c;
              hasTeleported = true;
              continue;
            } else {
              if (target.color !== p.color && target.type !== 'boulder' && target.shielded === 0) {
                moves.push({ r: b.r, c: b.c });
              }
              break;
            }
          } else if (currR === b.r && currC === b.c) {
            const target = board[a.r][a.c];
            if (!target) {
              moves.push({ r: a.r, c: a.c });
              currR = a.r;
              currC = a.c;
              hasTeleported = true;
              continue;
            } else {
              if (target.color !== p.color && target.type !== 'boulder' && target.shielded === 0) {
                moves.push({ r: a.r, c: a.c });
              }
              break;
            }
          }
        }

        const target = board[currR][currC];
        if (!target) {
          moves.push({ r: currR, c: currC });
        } else {
          if (target.color !== p.color && target.type !== 'boulder' && target.shielded === 0) {
            moves.push({ r: currR, c: currC });
          }
          break;
        }
      }
    }
  } else {
    // Knight and King
    for (let [dr, dc] of dirs[p.type]) {
      const nr = r + dr, nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target) {
        moves.push({ r: nr, c: nc });
      } else {
        if (target.color !== p.color && target.type !== 'boulder' && target.shielded === 0) {
          moves.push({ r: nr, c: nc });
        }
      }
    }
    if (p.type === 'k' && !p.hasMoved && !isInCheck(board, activeEffects, p.color)) {
      if (canCastle(board, activeEffects, r, c, 'king')) moves.push({ r, c: c + 2, castle: 'king' });
      if (canCastle(board, activeEffects, r, c, 'queen')) moves.push({ r, c: c - 2, castle: 'queen' });
    }
  }
  return moves;
}

function getLegalMoves(board, lastMove, activeEffects, r, c) {
  const p = board[r][c];
  if (!p || p.frozen > 0) return [];

  let moves = getLegalMovesCore(board, lastMove, activeEffects, r, c);

  if (activeEffects && activeEffects.portal) {
    const { a, b } = activeEffects.portal;
    if (r === a.r && c === a.c) {
      moves = moves.concat(getLegalMovesCore(board, lastMove, activeEffects, b.r, b.c));
    } else if (r === b.r && c === b.c) {
      moves = moves.concat(getLegalMovesCore(board, lastMove, activeEffects, a.r, a.c));
    }
  }

  return moves.filter(m => !wouldBeInCheck(board, activeEffects, lastMove, r, c, m));
}

function movePiece(board, activeEffects, capturedByWhite, capturedByBlack, from, to, isSimulating = false) {
  const p = board[from.r][from.c];
  if (!p) return;

  const target = board[to.r][to.c];
  if (!isSimulating && target) {
    if (target.type !== 'boulder') {
      if (target.color === 'white') capturedByBlack.push(target);
      else capturedByWhite.push(target);
    }
  }

  if (to.enPassant) {
    const sign = p.color === 'white' ? 1 : -1;
    const epVictim = board[to.r + sign][to.c];
    board[to.r + sign][to.c] = null;
    if (!isSimulating && epVictim && epVictim.type !== 'boulder') {
      if (epVictim.color === 'white') capturedByBlack.push(epVictim);
      else capturedByWhite.push(epVictim);
    }

    if (activeEffects && activeEffects.portal) {
      const { a, b } = activeEffects.portal;
      if (to.r + sign === a.r && to.c === a.c) board[b.r][b.c] = null;
      if (to.r + sign === b.r && to.c === b.c) board[a.r][a.c] = null;
    }
  }

  if (to.castle) {
    const rookC = to.castle === 'king' ? 7 : 0;
    const newRookC = to.castle === 'king' ? to.c - 1 : to.c + 1;
    const rook = board[from.r][rookC];
    if (rook) {
      board[from.r][rookC] = null;
      board[from.r][newRookC] = rook;
      rook.hasMoved = true;

      if (activeEffects && activeEffects.portal) {
        const { a, b } = activeEffects.portal;
        if (from.r === a.r && rookC === a.c) board[b.r][b.c] = null;
        if (from.r === b.r && rookC === b.c) board[a.r][a.c] = null;

        if (from.r === a.r && newRookC === a.c) board[b.r][b.c] = rook;
        if (from.r === b.r && newRookC === b.c) board[a.r][a.c] = rook;
      }
    }
  }

  board[to.r][to.c] = p;
  board[from.r][from.c] = null;

  if (activeEffects && activeEffects.portal) {
    const { a, b } = activeEffects.portal;
    if (from.r === a.r && from.c === a.c) board[b.r][b.c] = null;
    if (from.r === b.r && from.c === b.c) board[a.r][a.c] = null;

    if (to.r === a.r && to.c === a.c) board[b.r][b.c] = p;
    if (to.r === b.r && to.c === b.c) board[a.r][a.c] = p;
  }

  p.hasMoved = true;

  if (p.type === 'p' && (to.r === 0 || to.r === 7)) p.type = 'q';
}

// ====== TURN EFFECTS AND MAGIC SYSTEM ======

function advanceTurnEffects(board, activeEffects, capturedByWhite, capturedByBlack) {
  const processed = new Set();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && !processed.has(p)) {
        processed.add(p);
        if (p.frozen > 0) p.frozen--;
        if (p.shielded > 0) p.shielded--;
      }
    }
  }

  let expireEvent = null;

  if (activeEffects && activeEffects.fog) {
    activeEffects.fog.turnsLeft--;
    if (activeEffects.fog.turnsLeft <= 0) {
      activeEffects.fog = null;
      if (!expireEvent) expireEvent = { type: 'fog_expire', message: '🌫️ The fog has lifted!' };
    }
  }

  if (activeEffects && activeEffects.fire) {
    activeEffects.fire.turnsLeft--;
    if (activeEffects.fire.turnsLeft <= 0) {
      activeEffects.fire.squares.forEach(sq => {
        const p = board[sq.r][sq.c];
        if (p && p.type !== 'boulder') {
          if (p.color === 'white') capturedByBlack.push(p);
          else capturedByWhite.push(p);
          board[sq.r][sq.c] = null;
        }
      });
      activeEffects.fire = null;
      if (!expireEvent) expireEvent = { type: 'fire_expire', message: '🔥 The fire has burned out (and consumed any remaining pieces)!' };
    }
  }

  if (activeEffects && activeEffects.portal) {
    activeEffects.portal.turnsLeft--;
    if (activeEffects.portal.turnsLeft <= 0) {
      const { a, b } = activeEffects.portal;
      const p = board[a.r][a.c];
      if (p && p.type !== 'boulder') {
        if (p.color === 'white') capturedByBlack.push(p);
        else capturedByWhite.push(p);
      }
      if (board[a.r][a.c]) board[a.r][a.c] = null;
      if (board[b.r][b.c]) board[b.r][b.c] = null;
      activeEffects.portal = null;
      if (!expireEvent) expireEvent = { type: 'portal_expire', message: '🌀 Portals collapsed!' };
    }
  }

  return expireEvent;
}

function applyRandomEffect(board, activeEffects, capturedByWhite, capturedByBlack, currentTurn, stateHistory, chaosLevel = 25) {
  // Use chaos level for probability
  if (Math.random() > chaosLevel / 100) return null;

  // More frequent light magic weights
  const effects = [
    { name: 'boulder', weight: 30 },
    { name: 'freeze', weight: 25 },
    { name: 'shield', weight: 25 },
    { name: 'portal', weight: 8 },
    { name: 'fog', weight: 15 },
    { name: 'fire', weight: 15 },
    { name: 'tornado', weight: 6 },
    { name: 'lightning', weight: 5 },
    { name: 'swap', weight: 3 },
    { name: 'resurrection', weight: 3 },
    { name: 'mindcontrol', weight: 1 },
    { name: 'timewarp', weight: 1 }
  ];

  const totalWeight = effects.reduce((sum, e) => sum + e.weight, 0);
  let randomVal = Math.random() * totalWeight;
  let effect = null;
  for (const e of effects) {
    if (randomVal < e.weight) {
      effect = e.name;
      break;
    }
    randomVal -= e.weight;
  }

  let emptySquares = [];
  let validPieces = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) emptySquares.push({ r, c });
      else if (p.type !== 'k' && p.type !== 'boulder') validPieces.push({ r, c, p });
    }
  }

  if (effect === 'lightning') {
    const sq = { r: Math.floor(Math.random() * 8), c: Math.floor(Math.random() * 8) };
    const p = board[sq.r][sq.c];
    let shieldedBroken = false;
    let hitPieceInfo = null;

    if (p && p.type !== 'k' && p.type !== 'boulder') {
      hitPieceInfo = { type: p.type, color: p.color };
      if (p.shielded > 0) {
        p.shielded = 0;
        shieldedBroken = true;
      } else {
        if (p.color === 'white') capturedByBlack.push(p);
        else capturedByWhite.push(p);
        board[sq.r][sq.c] = null;
        if (activeEffects && activeEffects.portal) {
          const { a, b } = activeEffects.portal;
          if (sq.r === a.r && sq.c === a.c) board[b.r][b.c] = null;
          if (sq.r === b.r && sq.c === b.c) board[a.r][a.c] = null;
        }
      }
    }
    return {
      type: 'lightning',
      target: sq,
      hitPiece: hitPieceInfo,
      shieldedBroken,
      message: hitPieceInfo 
        ? `⚡ Lightning Strike on ${hitPieceInfo.color} ${hitPieceInfo.type}!${shieldedBroken ? ' (Shield Blocked)' : ''}`
        : '⚡ Lightning struck an empty square!'
    };
  }

  if (effect === 'freeze') {
    if (validPieces.length > 0) {
      const target = validPieces[Math.floor(Math.random() * validPieces.length)];
      target.p.frozen = 2;
      return {
        type: 'freeze',
        target: { r: target.r, c: target.c },
        piece: { type: target.p.type, color: target.p.color },
        message: `❄️ ${target.p.color} ${target.p.type} frozen!`
      };
    }
  }

  if (effect === 'boulder') {
    if (emptySquares.length > 0) {
      const target = emptySquares[Math.floor(Math.random() * emptySquares.length)];
      const bPiece = { type: 'boulder', color: 'neutral', hasMoved: true, frozen: 0, shielded: 0 };
      board[target.r][target.c] = bPiece;
      if (activeEffects && activeEffects.portal) {
        const { a, b } = activeEffects.portal;
        if (target.r === a.r && target.c === a.c) board[b.r][b.c] = bPiece;
        if (target.r === b.r && target.c === b.c) board[a.r][a.c] = bPiece;
      }
      return {
        type: 'boulder',
        target,
        message: '🪨 A boulder fell from the sky!'
      };
    }
  }

  if (effect === 'portal') {
    if ((!activeEffects || !activeEffects.portal) && emptySquares.length >= 2) {
      emptySquares.sort(() => Math.random() - 0.5);
      const portalA = emptySquares[0];
      const portalB = emptySquares[1];
      activeEffects.portal = {
        a: portalA,
        b: portalB,
        turnsLeft: 4
      };
      return {
        type: 'portal',
        a: portalA,
        b: portalB,
        message: '🌀 Magical portals have opened!'
      };
    }
  }

  if (effect === 'tornado') {
    if (validPieces.length > 0 && emptySquares.length > 0) {
      const target = validPieces[Math.floor(Math.random() * validPieces.length)];
      const dest = emptySquares[Math.floor(Math.random() * emptySquares.length)];

      board[dest.r][dest.c] = target.p;
      board[target.r][target.c] = null;

      if (activeEffects && activeEffects.portal) {
        const { a, b } = activeEffects.portal;
        if (target.r === a.r && target.c === a.c) board[b.r][b.c] = null;
        if (target.r === b.r && target.c === b.c) board[a.r][a.c] = null;

        if (dest.r === a.r && dest.c === a.c) board[b.r][b.c] = target.p;
        if (dest.r === b.r && dest.c === b.c) board[a.r][a.c] = target.p;
      }

      return {
        type: 'tornado',
        from: { r: target.r, c: target.c },
        to: dest,
        piece: { type: target.p.type, color: target.p.color },
        message: `🌪️ Tornado swept a ${target.p.color} ${target.p.type} to a new spot!`
      };
    }
  }

  if (effect === 'resurrection') {
    const bothCaptured = capturedByWhite.concat(capturedByBlack);
    if (bothCaptured.length > 0 && emptySquares.length > 0) {
      const isWhiteList = capturedByBlack.length === 0 ? true :
        (capturedByWhite.length === 0 ? false :
          Math.random() < (capturedByWhite.length / bothCaptured.length));

      const targetList = isWhiteList ? capturedByWhite : capturedByBlack;
      if (targetList.length > 0) {
        const pIdx = Math.floor(Math.random() * targetList.length);
        const p = targetList.splice(pIdx, 1)[0];
        const dest = emptySquares[Math.floor(Math.random() * emptySquares.length)];

        p.hasMoved = true;
        p.frozen = 0;
        p.shielded = 0;
        board[dest.r][dest.c] = p;

        if (activeEffects && activeEffects.portal) {
          const { a, b } = activeEffects.portal;
          if (dest.r === a.r && dest.c === a.c) board[b.r][b.c] = p;
          if (dest.r === b.r && dest.c === b.c) board[a.r][a.c] = p;
        }

        return {
          type: 'resurrection',
          target: dest,
          piece: { type: p.type, color: p.color },
          message: `✨ Resurrection! A captured ${p.color} ${p.type} returned!`
        };
      }
    }
  }

  if (effect === 'shield') {
    if (validPieces.length > 0) {
      const target = validPieces[Math.floor(Math.random() * validPieces.length)];
      target.p.shielded = 3;
      return {
        type: 'shield',
        target: { r: target.r, c: target.c },
        piece: { type: target.p.type, color: target.p.color },
        message: `🛡️ Shield applied to ${target.p.color} ${target.p.type}!`
      };
    }
  }

  if (effect === 'swap') {
    const whitePieces = validPieces.filter(vp => vp.p.color === 'white');
    const blackPieces = validPieces.filter(vp => vp.p.color === 'black');
    if (whitePieces.length > 0 && blackPieces.length > 0) {
      const w = whitePieces[Math.floor(Math.random() * whitePieces.length)];
      const b = blackPieces[Math.floor(Math.random() * blackPieces.length)];

      board[w.r][w.c] = b.p;
      board[b.r][b.c] = w.p;

      if (activeEffects && activeEffects.portal) {
        const { a, b: pb } = activeEffects.portal;
        if (w.r === a.r && w.c === a.c) board[pb.r][pb.c] = b.p;
        if (w.r === pb.r && w.c === pb.c) board[a.r][a.c] = b.p;
        if (b.r === a.r && b.c === a.c) board[pb.r][pb.c] = w.p;
        if (b.r === pb.r && b.c === pb.c) board[a.r][a.c] = w.p;
      }

      return {
        type: 'swap',
        w: { r: w.r, c: w.c },
        b: { r: b.r, c: b.c },
        message: '🔄 Pieces swapped spots!'
      };
    }
  }

  if (effect === 'mindcontrol') {
    const enemyPieces = validPieces.filter(vp => vp.p.color === currentTurn && vp.p.type !== 'k');
    if (enemyPieces.length > 0) {
      const target = enemyPieces[Math.floor(Math.random() * enemyPieces.length)];
      const playerThatJustMoved = currentTurn === 'white' ? 'black' : 'white';
      target.p.color = playerThatJustMoved;

      return {
        type: 'mindcontrol',
        target: { r: target.r, c: target.c },
        piece: { type: target.p.type, originalColor: currentTurn, newColor: playerThatJustMoved },
        message: `👁️ Mind Control! A ${currentTurn} ${target.p.type} joined ${playerThatJustMoved}!`
      };
    }
  }

  if (effect === 'timewarp' && stateHistory && stateHistory.length > 0) {
    const turnsToRewind = Math.min(stateHistory.length, Math.floor(Math.random() * 2) + 2);
    let finalState = null;
    for (let i = 0; i < turnsToRewind; i++) {
      finalState = stateHistory.pop();
    }
    if (finalState) {
      return {
        type: 'timewarp',
        turns: turnsToRewind,
        revertedState: finalState,
        message: `⏳ Time Warp! Rewound ${turnsToRewind} turns!`
      };
    }
  }

  if (effect === 'fog') {
    if ((!activeEffects || !activeEffects.fog) && emptySquares.length > 0) {
      const center = { r: Math.floor(Math.random() * 7), c: Math.floor(Math.random() * 7) };
      const size = Math.random() < 0.5 ? 2 : 3;
      const fogSquares = [];
      for(let dr = 0; dr < size; dr++) {
        for(let dc = 0; dc < size; dc++) {
          if (inBounds(center.r + dr, center.c + dc)) {
            fogSquares.push({ r: center.r + dr, c: center.c + dc });
          }
        }
      }
      if (fogSquares.length > 0) {
        if (!activeEffects) activeEffects = {};
        activeEffects.fog = { squares: fogSquares, turnsLeft: 4 };
        return {
          type: 'fog',
          message: '🌫️ A thick magical fog rolled in!'
        };
      }
    }
  }

  if (effect === 'fire') {
    if ((!activeEffects || !activeEffects.fire) && emptySquares.length > 0) {
      const numSquares = Math.floor(Math.random() * 4) + 1;
      const fireSquares = [];
      for(let i=0; i<numSquares; i++) {
        fireSquares.push({ r: Math.floor(Math.random() * 8), c: Math.floor(Math.random() * 8) });
      }
      if (!activeEffects) activeEffects = {};
      activeEffects.fire = { squares: fireSquares, turnsLeft: 4 };
      return {
        type: 'fire',
        message: '🔥 Hellfire spawned! Vacate the burning squares!'
      };
    }
  }

  return null;
}

// ====== SOCKET CONNECTION HANDLER ======

io.on('connection', (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  // Create game room
  socket.on('createRoom', ({ nickname, avatar, chaosLevel }) => {
    const code = generateRoomCode();
    rooms[code] = {
      code,
      chaosLevel: typeof chaosLevel === 'number' ? chaosLevel : 25,
      players: {
        white: { id: socket.id, name: nickname || 'Player A', avatar: avatar || '🧙‍♂️' },
        black: null
      },
      board: createInitialBoard(),
      turn: 'white',
      capturedByWhite: [],
      capturedByBlack: [],
      activeEffects: { portal: null },
      stateHistory: [],
      lastMove: null,
      status: 'waiting',
      reconnectTimeout: null
    };

    socket.join(code);
    socket.emit('roomCreated', { code, role: 'white' });
    console.log(`Room ${code} created by ${nickname || 'Player A'} (${avatar || '🧙‍♂️'})`);
  });

  // Join game room
  socket.on('joinRoom', ({ code, nickname, avatar }) => {
    const room = rooms[code];
    if (!room) {
      socket.emit('errorMsg', 'Room not found.');
      return;
    }

    if (room.status === 'playing') {
      if (room.disconnectedRole) {
        room.pendingReconnect = { socketId: socket.id, nickname, avatar, roleToReplace: room.disconnectedRole };
        const connectedRole = room.disconnectedRole === 'white' ? 'black' : 'white';
        const connectedPlayerId = room.players[connectedRole].id;
        
        io.to(connectedPlayerId).emit('reconnectRequest', { nickname, avatar });
        // Optionally send a message back so the client knows it's pending
        socket.emit('addLog', { message: 'Reconnect request sent to opponent. Waiting for approval...', type: 'system' });
        return;
      }

      socket.emit('errorMsg', 'This room is full.');
      return;
    }

    if (room.players.white && room.players.black) {
      socket.emit('errorMsg', 'Room is full.');
      return;
    }

    // Assign black
    room.players.black = { id: socket.id, name: nickname || 'Player B', avatar: avatar || '🐈‍⬛' };
    room.status = 'playing';
    socket.join(code);

    socket.emit('roomJoined', {
      code,
      role: 'black',
      whiteName: room.players.white.name,
      whiteAvatar: room.players.white.avatar,
      blackName: room.players.black.name,
      blackAvatar: room.players.black.avatar,
      gameState: {
        board: room.board,
        turn: room.turn,
        capturedByWhite: room.capturedByWhite,
        capturedByBlack: room.capturedByBlack,
        activeEffects: room.activeEffects,
        lastMove: room.lastMove
      }
    });

    // Start game
    io.to(code).emit('gameStart', {
      white: room.players.white.name,
      whiteAvatar: room.players.white.avatar,
      black: room.players.black.name,
      blackAvatar: room.players.black.avatar,
      board: room.board,
      turn: room.turn
    });
    console.log(`Room ${code} filled: ${room.players.white.name} vs ${room.players.black.name}`);
  });

  // Client requests legal moves list
  socket.on('requestLegalMoves', ({ code, r, c }) => {
    const room = rooms[code];
    if (!room || room.status !== 'playing') return;

    const currentRole = room.turn;
    const playerSocketId = room.players[currentRole] ? room.players[currentRole].id : null;
    if (playerSocketId !== socket.id) return;

    const legal = getLegalMoves(room.board, room.lastMove, room.activeEffects, r, c);
    socket.emit('legalMovesResponse', { r, c, moves: legal });
  });

  // Player makes a move
  socket.on('makeMove', ({ code, from, to }) => {
    const room = rooms[code];
    if (!room || room.status !== 'playing') return;

    const turnRole = room.turn;
    const playerSocketId = room.players[turnRole] ? room.players[turnRole].id : null;
    if (playerSocketId !== socket.id) {
      socket.emit('errorMsg', "It's not your turn!");
      return;
    }

    const piece = room.board[from.r][from.c];
    if (!piece || piece.color !== turnRole || piece.frozen > 0) {
      socket.emit('errorMsg', "Invalid piece selection.");
      return;
    }

    const legalMoves = getLegalMoves(room.board, room.lastMove, room.activeEffects, from.r, from.c);
    const isValid = legalMoves.some(m => m.r === to.r && m.c === to.c);

    if (!isValid) {
      socket.emit('errorMsg', "Illegal move attempted.");
      return;
    }

    const exactMove = legalMoves.find(m => m.r === to.r && m.c === to.c);

    // Save state history before executing (for timewarp)
    room.stateHistory.push({
      board: JSON.stringify(room.board),
      turn: room.turn,
      capturedByWhite: [...room.capturedByWhite],
      capturedByBlack: [...room.capturedByBlack],
      activeEffects: JSON.stringify(room.activeEffects)
    });

    // Execute Move
    movePiece(room.board, room.activeEffects, room.capturedByWhite, room.capturedByBlack, from, exactMove);
    
    room.lastMove = { from, to: exactMove, piece: { ...room.board[exactMove.r][exactMove.c] } };

    const playerWhoJustMoved = room.turn;
    room.turn = (room.turn === 'white') ? 'black' : 'white';

    const effectExpireEvent = advanceTurnEffects(room.board, room.activeEffects, room.capturedByWhite, room.capturedByBlack);

    const magicEvent = applyRandomEffect(
      room.board,
      room.activeEffects,
      room.capturedByWhite,
      room.capturedByBlack,
      room.turn,
      room.stateHistory,
      room.chaosLevel
    );

    if (magicEvent && magicEvent.type === 'timewarp') {
      const ts = magicEvent.revertedState;
      room.board = JSON.parse(ts.board);
      room.turn = ts.turn;
      room.capturedByWhite = ts.capturedByWhite;
      room.capturedByBlack = ts.capturedByBlack;
      room.activeEffects = JSON.parse(ts.activeEffects);

      if (room.activeEffects && room.activeEffects.portal) {
        const { a, b } = room.activeEffects.portal;
        if (room.board[a.r][a.c] && room.board[b.r][b.c]) {
          room.board[b.r][b.c] = room.board[a.r][a.c];
        }
      }
    }

    const sideToMove = room.turn;
    const hasAnyMove = room.board.flatMap((row, r) =>
      row.flatMap((p, c) =>
        (p && p.color === sideToMove) ? getLegalMoves(room.board, room.lastMove, room.activeEffects, r, c) : []
      )
    ).length > 0;

    let gameOverStatus = null;
    if (!hasAnyMove) {
      room.status = 'ended';
      if (isInCheck(room.board, room.activeEffects, sideToMove)) {
        const winner = sideToMove === 'white' ? 'black' : 'white';
        gameOverStatus = {
          winner,
          type: 'checkmate',
          message: `${winner.charAt(0).toUpperCase() + winner.slice(1)} wins by checkmate!`
        };
      } else {
        gameOverStatus = {
          winner: null,
          type: 'stalemate',
          message: 'Stalemate! The game is a draw.'
        };
      }
    }

    // Broadcast updated state
    io.to(code).emit('gameStateUpdate', {
      board: room.board,
      turn: room.turn,
      capturedByWhite: room.capturedByWhite,
      capturedByBlack: room.capturedByBlack,
      activeEffects: room.activeEffects,
      lastMove: room.lastMove,
      magicEvent,
      effectExpireEvent,
      gameOverStatus,
      moveLog: `${playerWhoJustMoved.toUpperCase()} moved to [${exactMove.r}, ${exactMove.c}]`
    });
  });

  // Chat message broadcasting
  socket.on('sendChatMessage', ({ code, message }) => {
    const room = rooms[code];
    if (!room) return;

    let role = null;
    if (room.players.white && room.players.white.id === socket.id) role = 'white';
    else if (room.players.black && room.players.black.id === socket.id) role = 'black';

    if (role) {
      const player = room.players[role];
      io.to(code).emit('chatMessage', {
        senderRole: role,
        senderName: player.name,
        senderAvatar: player.avatar,
        text: message
      });
    }
  });

  // Restart requested
  socket.on('restartGame', ({ code }) => {
    const room = rooms[code];
    if (!room) return;

    room.board = createInitialBoard();
    room.turn = 'white';
    room.capturedByWhite = [];
    room.capturedByBlack = [];
    room.activeEffects = { portal: null };
    room.stateHistory = [];
    room.lastMove = null;
    room.status = 'playing';

    io.to(code).emit('gameRestarted', {
      board: room.board,
      turn: room.turn
    });
  });

  // Reconnect Approval Handlers
  socket.on('approveReconnect', ({ code }) => {
    const room = rooms[code];
    if (!room || !room.pendingReconnect) return;
    
    const { socketId, nickname, avatar, roleToReplace } = room.pendingReconnect;
    
    room.players[roleToReplace] = { id: socketId, name: nickname, avatar };
    room.disconnectedRole = null;
    room.pendingReconnect = null;
    
    if (room.reconnectTimeout) {
      clearTimeout(room.reconnectTimeout);
      room.reconnectTimeout = null;
    }
    
    const newSocket = io.sockets.sockets.get(socketId);
    if (newSocket) {
      newSocket.join(code);
      newSocket.emit('roomJoined', {
        code,
        role: roleToReplace,
        whiteName: room.players.white.name,
        whiteAvatar: room.players.white.avatar,
        blackName: room.players.black.name,
        blackAvatar: room.players.black.avatar,
        gameState: {
          board: room.board,
          turn: room.turn,
          capturedByWhite: room.capturedByWhite,
          capturedByBlack: room.capturedByBlack,
          activeEffects: room.activeEffects,
          lastMove: room.lastMove
        }
      });
    }
    
    io.to(code).emit('opponentReconnected', { role: roleToReplace, name: nickname });
    console.log(`Player ${nickname} approved and reconnected as ${roleToReplace}`);
  });

  socket.on('denyReconnect', ({ code }) => {
    const room = rooms[code];
    if (!room || !room.pendingReconnect) return;
    
    const { socketId } = room.pendingReconnect;
    const newSocket = io.sockets.sockets.get(socketId);
    if (newSocket) {
      newSocket.emit('errorMsg', 'Your reconnect request was denied by the opponent.');
    }
    room.pendingReconnect = null;
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    for (const code in rooms) {
      const room = rooms[code];
      let disconnectedRole = null;

      if (room.players.white && room.players.white.id === socket.id) {
        disconnectedRole = 'white';
      } else if (room.players.black && room.players.black.id === socket.id) {
        disconnectedRole = 'black';
      }

      if (disconnectedRole) {
        console.log(`Player ${disconnectedRole} disconnected from Room ${code}`);
        if (room.status === 'waiting') {
          delete rooms[code];
        } else if (room.status === 'playing') {
          room.disconnectedRole = disconnectedRole;
          io.to(code).emit('opponentDisconnected', { role: disconnectedRole, name: room.players[disconnectedRole].name, code: code });
          
          room.reconnectTimeout = setTimeout(() => {
            const otherRole = disconnectedRole === 'white' ? 'black' : 'white';
            const otherPlayer = room.players[otherRole];
            
            if (otherPlayer) {
              io.to(code).emit('gameOverForfeit', {
                winner: otherRole,
                message: `${room.players[disconnectedRole].name} left. ${otherPlayer.name} wins by forfeit!`
              });
            }
            delete rooms[code];
          }, 90000);
        } else if (room.status === 'ended') {
          setTimeout(() => {
            delete rooms[code];
          }, 60000);
        }
        break;
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
