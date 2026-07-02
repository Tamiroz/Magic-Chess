// ====== CLIENT SETUP & SOCKET INITIALIZATION ======
const socket = io();

// UI Screen Elements
const lobbyScreen = document.getElementById('lobby-screen');
const waitingScreen = document.getElementById('waiting-screen');
const gameScreen = document.getElementById('game-screen');
const gameOverScreen = document.getElementById('game-over');
const overlayBanner = document.getElementById('overlay-banner');

// Input/Output UI Elements
const nicknameInput = document.getElementById('nickname');
const roomCodeInput = document.getElementById('room-code-input');
const displayRoomCode = document.getElementById('display-room-code');
const gameRoomId = document.getElementById('game-room-id');
const whitePlayerName = document.getElementById('white-player-name');
const blackPlayerName = document.getElementById('black-player-name');
const whitePlayerAvatar = document.getElementById('white-player-avatar');
const blackPlayerAvatar = document.getElementById('black-player-avatar');
const turnIndicator = document.getElementById('turn-indicator');
const logMessages = document.getElementById('log-messages');
const gameOverMsg = document.getElementById('game-over-msg');
const bannerTitle = document.getElementById('banner-title');
const bannerMsg = document.getElementById('banner-msg');

// Chat UI Elements
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const sendChatBtn = document.getElementById('send-chat-btn');

// Buttons
const createBtn = document.getElementById('create-btn');
const joinBtn = document.getElementById('join-btn');
const copyCodeBtn = document.getElementById('copy-code-btn');
const restartBtn = document.getElementById('restart-btn');
const lobbyReturnBtn = document.getElementById('lobby-return-btn');
const cancelWaitingBtn = document.getElementById('cancel-waiting-btn');

// Reconnect Modal Elements
const reconnectApprovalModal = document.getElementById('reconnect-approval-modal');
const reconnectRequestMsg = document.getElementById('reconnect-request-msg');
const approveReconnectBtn = document.getElementById('approve-reconnect-btn');
const denyReconnectBtn = document.getElementById('deny-reconnect-btn');

// Game State variables
let playerColor = null; // 'white' or 'black'
let myNickname = '';
let selectedAvatar = '🧙‍♂️';
let roomCode = '';
let opponentNickname = '';

const boardElement = document.getElementById('board');
let board = [], selected = null, legalMoves = [], lastMove = null, turn = 'white';
let capturedByWhite = []; // Black pieces captured by White
let capturedByBlack = []; // White pieces captured by Black
let activeEffects = { portal: null };
let pendingAnimations = [];

// ====== AVATAR SELECTION LOBBY LOGIC ======
const avatarOptions = document.querySelectorAll('.avatar-option');
avatarOptions.forEach(opt => {
  opt.addEventListener('click', () => {
    avatarOptions.forEach(el => el.classList.remove('active'));
    opt.classList.add('active');
    selectedAvatar = opt.dataset.avatar;
  });
});

const chaosLevelInput = document.getElementById('chaos-level');
const chaosValueDisplay = document.getElementById('chaos-value');
if(chaosLevelInput && chaosValueDisplay) {
  chaosLevelInput.addEventListener('input', (e) => {
    chaosValueDisplay.textContent = e.target.value;
  });
}

// ====== SCREEN NAVIGATION HELPER ======
function showScreen(screen) {
  lobbyScreen.classList.remove('active');
  waitingScreen.classList.remove('active');
  gameScreen.classList.add('hidden');

  if (screen === 'lobby') {
    lobbyScreen.classList.add('active');
  } else if (screen === 'waiting') {
    waitingScreen.classList.add('active');
  } else if (screen === 'game') {
    gameScreen.classList.remove('hidden');
  }
}

// ====== LOGGING SYSTEM ======
function addLog(message, type = 'system') {
  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  entry.textContent = message;
  logMessages.appendChild(entry);
  logMessages.scrollTop = logMessages.scrollHeight;
}

// ====== SOCKET EVENT LISTENERS ======

socket.on('roomCreated', ({ code, role }) => {
  roomCode = code;
  playerColor = role;
  displayRoomCode.textContent = code;
  showScreen('waiting');
  addLog(`Portal ${code} opened. Waiting for opponent...`);
});

socket.on('roomJoined', ({ code, role, whiteName, whiteAvatar, blackName, blackAvatar, gameState }) => {
  roomCode = code;
  playerColor = role;
  gameRoomId.textContent = code;
  
  whitePlayerName.textContent = whiteName;
  whitePlayerAvatar.textContent = whiteAvatar;
  blackPlayerName.textContent = blackName || 'Waiting...';
  blackPlayerAvatar.textContent = blackAvatar || '🐈‍⬛';

  // Set internal state
  board = gameState.board;
  turn = gameState.turn;
  capturedByWhite = gameState.capturedByWhite;
  capturedByBlack = gameState.capturedByBlack;
  activeEffects = gameState.activeEffects;
  lastMove = gameState.lastMove;

  if (role === 'black') {
    opponentNickname = whiteName;
    addLog(`Joined portal ${code}. Duel commenced against ${opponentNickname}!`);
    showScreen('game');
  } else {
    addLog(`Opponent entered. Duel commenced against ${blackName}!`);
  }
});

socket.on('gameStart', ({ white, whiteAvatar, black, blackAvatar, board: initBoard, turn: initTurn }) => {
  whitePlayerName.textContent = white;
  whitePlayerAvatar.textContent = whiteAvatar;
  blackPlayerName.textContent = black;
  blackPlayerAvatar.textContent = blackAvatar;
  board = initBoard;
  turn = initTurn;
  gameRoomId.textContent = roomCode;

  if (playerColor === 'white') {
    opponentNickname = black;
  } else {
    opponentNickname = white;
  }

  showScreen('game');
  renderBoard();
  updateCapturedDisplays();
  addLog(`The magical battle has begun! ${white} (White) vs ${black} (Black)`, 'system');
});

socket.on('gameStateUpdate', ({ board: serverBoard, turn: serverTurn, capturedByWhite: serverCapWhite, capturedByBlack: serverCapBlack, activeEffects: serverEffects, lastMove: serverLastMove, magicEvent, effectExpireEvent, gameOverStatus, moveLog }) => {
  board = serverBoard;
  turn = serverTurn;
  capturedByWhite = serverCapWhite;
  capturedByBlack = serverCapBlack;
  activeEffects = serverEffects;
  lastMove = serverLastMove;

  // Add standard move to chronicle
  if (moveLog) {
    addLog(moveLog, 'move');
  }

  // Handle expiring effects notifications
  if (effectExpireEvent) {
    addLog(effectExpireEvent.message, 'danger');
    showNotification(effectExpireEvent.message, '#ff3b30');
  }

  // Trigger server-defined magic animations
  if (magicEvent) {
    handleMagicEvent(magicEvent);
  } else {
    renderBoard();
    updateCapturedDisplays();
    updateTurnIndicator();
  }

  // Handle Game Over
  if (gameOverStatus) {
    setTimeout(() => {
      gameOverMsg.textContent = gameOverStatus.message;
      gameOverScreen.classList.remove('hidden');
    }, 1200);
  }
});

// Chat message events
socket.on('chatMessage', ({ senderRole, senderName, senderAvatar, text }) => {
  const entry = document.createElement('div');
  const isMe = (senderRole === playerColor);
  
  entry.className = `chat-entry ${isMe ? 'me' : 'opponent'}`;
  entry.textContent = `${senderAvatar} ${senderName}: ${text}`;
  chatMessages.appendChild(entry);
  chatMessages.scrollTop = chatMessages.scrollHeight;
});

socket.on('opponentDisconnected', ({ role, name, code }) => {
  bannerTitle.textContent = 'Opponent Separated';
  const displayCode = code || roomCode || 'Unknown';
  bannerMsg.innerHTML = `<strong>Room Code: ${displayCode}</strong><br/>${name || 'Opponent'} disconnected. Waiting 90s to reconnect...`;
  overlayBanner.classList.remove('hidden');
  addLog(`⚠️ Connection unstable. ${name} disconnected!`, 'danger');
});

socket.on('opponentReconnected', ({ role, name }) => {
  overlayBanner.classList.add('hidden');
  addLog(`⚡ Connection restored. ${name} re-entered the portal!`, 'system');
});

socket.on('gameOverForfeit', ({ winner, message }) => {
  overlayBanner.classList.add('hidden');
  gameOverMsg.textContent = message;
  gameOverScreen.classList.remove('hidden');
  addLog(`🏆 Game Over: ${message}`, 'system');
});

socket.on('gameRestarted', ({ board: cleanBoard, turn: cleanTurn }) => {
  board = cleanBoard;
  turn = cleanTurn;
  capturedByWhite = [];
  capturedByBlack = [];
  activeEffects = { portal: null };
  lastMove = null;
  selected = null;
  legalMoves = [];
  gameOverScreen.classList.add('hidden');

  renderBoard();
  updateCapturedDisplays();
  updateTurnIndicator();
  addLog('Duel re-manifested! Play again.', 'system');
});

socket.on('errorMsg', (msg) => {
  alert(msg);
});

socket.on('reconnectRequest', ({ nickname, avatar }) => {
  reconnectRequestMsg.textContent = `${avatar} ${nickname} wants to rejoin the portal.`;
  reconnectApprovalModal.classList.remove('hidden');
});

socket.on('addLog', ({ message, type }) => {
  addLog(message, type);
});

if (approveReconnectBtn && denyReconnectBtn) {
  approveReconnectBtn.addEventListener('click', () => {
    reconnectApprovalModal.classList.add('hidden');
    socket.emit('approveReconnect', { code: roomCode });
  });

  denyReconnectBtn.addEventListener('click', () => {
    reconnectApprovalModal.classList.add('hidden');
    socket.emit('denyReconnect', { code: roomCode });
  });
}

// ====== BUTTON LISTENERS ======

createBtn.addEventListener('click', () => {
  const nickname = nicknameInput.value.trim();
  const chaosLevel = chaosLevelInput ? parseInt(chaosLevelInput.value, 10) : 25;
  if (!nickname) {
    alert('Please enter a Codex Name first!');
    return;
  }
  myNickname = nickname;
  socket.emit('createRoom', { nickname, avatar: selectedAvatar, chaosLevel });
});

joinBtn.addEventListener('click', () => {
  const nickname = nicknameInput.value.trim();
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!nickname) {
    alert('Please enter a Codex Name first!');
    return;
  }
  if (code.length !== 4) {
    alert('Please enter a valid 4-character Room Code!');
    return;
  }
  myNickname = nickname;
  socket.emit('joinRoom', { code, nickname, avatar: selectedAvatar });
});

copyCodeBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(roomCode).then(() => {
    alert('Portal code copied to spellbook!');
  });
});

restartBtn.addEventListener('click', () => {
  socket.emit('restartGame', { code: roomCode });
});

lobbyReturnBtn.addEventListener('click', () => {
  gameOverScreen.classList.add('hidden');
  showScreen('lobby');
  window.location.reload();
});

cancelWaitingBtn.addEventListener('click', () => {
  socket.disconnect();
  socket.connect();
  showScreen('lobby');
});

// Chat Row click/submit handlers
function sendChat() {
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit('sendChatMessage', { code: roomCode, message: text });
  chatInput.value = '';
}

sendChatBtn.addEventListener('click', sendChat);
chatInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    sendChat();
  }
});

// ====== MAGICAL EVENT TRIGGERING & ANIMATION ======

function handleMagicEvent(event) {
  addLog(`✨ Spell Cast: ${event.message}`, 'magic');
  showNotification(event.message, getEventColorHex(event.type));

  if (event.type === 'lightning') {
    pendingAnimations.push({ r: event.target.r, c: event.target.c, animClass: 'lightning' });
    renderBoard();
    setTimeout(() => {
      clearAnimations();
      renderBoard();
      updateCapturedDisplays();
      updateTurnIndicator();
    }, 600);
  } 
  else if (event.type === 'tornado') {
    pendingAnimations.push({ r: event.from.r, c: event.from.c, animClass: 'tornado-src' });
    pendingAnimations.push({ r: event.to.r, c: event.to.c, animClass: 'tornado-dest' });
    renderBoard();
    setTimeout(() => {
      clearAnimations();
      renderBoard();
      updateCapturedDisplays();
      updateTurnIndicator();
    }, 850);
  }
  else if (event.type === 'resurrection') {
    pendingAnimations.push({ r: event.target.r, c: event.target.c, animClass: 'resurrected' });
    renderBoard();
    setTimeout(() => {
      clearAnimations();
      renderBoard();
      updateCapturedDisplays();
      updateTurnIndicator();
    }, 1000);
  }
  else if (event.type === 'swap') {
    pendingAnimations.push({ r: event.w.r, c: event.w.c, animClass: 'swap-anim' });
    pendingAnimations.push({ r: event.b.r, c: event.b.c, animClass: 'swap-anim' });
    renderBoard();
    setTimeout(() => {
      clearAnimations();
      renderBoard();
      updateCapturedDisplays();
      updateTurnIndicator();
    }, 650);
  }
  else if (event.type === 'mindcontrol') {
    pendingAnimations.push({ r: event.target.r, c: event.target.c, animClass: 'mindcontrol-anim' });
    renderBoard();
    setTimeout(() => {
      clearAnimations();
      renderBoard();
      updateCapturedDisplays();
      updateTurnIndicator();
    }, 1050);
  }
  else if (event.type === 'timewarp') {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        pendingAnimations.push({ r, c, animClass: 'timewarp-anim' });
      }
    }
    renderBoard();
    setTimeout(() => {
      clearAnimations();
      renderBoard();
      updateCapturedDisplays();
      updateTurnIndicator();
    }, 600);
  }
  else {
    renderBoard();
    updateCapturedDisplays();
    updateTurnIndicator();
  }
}

function clearAnimations() {
  pendingAnimations = [];
}

function getEventColorHex(type) {
  switch (type) {
    case 'lightning': return '#ffff00';
    case 'freeze': return '#00ffff';
    case 'boulder': return '#a9a9a9';
    case 'portal': return '#8a2be2';
    case 'tornado': return '#ffffff';
    case 'resurrection': return '#00ff00';
    case 'shield': return '#ffd700';
    case 'swap': return '#ff8c00';
    case 'mindcontrol': return '#ff00ff';
    case 'timewarp': return '#00ffff';
    case 'fire': return '#ff4500';
    case 'fog': return '#708090';
    default: return '#ffffff';
  }
}

function showNotification(text, colorHex) {
  const notif = document.getElementById('effect-notification');
  notif.textContent = text;
  notif.style.textShadow = `0 0 10px ${colorHex}, 0 0 20px ${colorHex}`;
  notif.classList.remove('show-notification');
  void notif.offsetWidth;
  notif.classList.add('show-notification');
}

// ====== BOARD RENDERING & LOCAL INTERACTIONS ======

function renderBoard() {
  boardElement.innerHTML = '';
  const isBlack = (playerColor === 'black');

  for (let i = 0; i < 8; i++) {
    const r = isBlack ? (7 - i) : i;
    for (let j = 0; j < 8; j++) {
      const c = isBlack ? (7 - j) : j;

      const sq = document.createElement('div');
      sq.className = `square ${((r + c) % 2) ? 'dark' : 'light'}`;
      sq.dataset.r = r; 
      sq.dataset.c = c;
      sq.addEventListener('click', onSquareClick);

      let isFogged = false;

      if (activeEffects) {
        if (activeEffects.portal) {
          const { a, b } = activeEffects.portal;
          if ((r === a.r && c === a.c) || (r === b.r && c === b.c)) {
            sq.classList.add('portal');
          }
        }
        if (activeEffects.fire && activeEffects.fire.squares.some(s => s.r === r && s.c === c)) {
          sq.classList.add('fire-overlay');
        }
        if (activeEffects.fog && activeEffects.fog.squares.some(s => s.r === r && s.c === c)) {
          isFogged = true;
          sq.classList.add('fog-overlay');
        }
      }

      if (selected && selected.r === r && selected.c === c) {
        sq.classList.add('selected');
      }

      if (!isFogged && legalMoves.some(m => m.r === r && m.c === c)) {
        const dot = document.createElement('div');
        dot.className = 'dot';
        sq.appendChild(dot);
      }

      const p = board[r][c];
      if (p && !isFogged) {
        if (p.type === 'boulder') {
          const boulderEl = document.createElement('div');
          boulderEl.className = 'boulder-icon';
          boulderEl.textContent = '🪨';
          sq.appendChild(boulderEl);
        } else {
          const img = document.createElement('img');
          const prefix = p.color === 'white' ? 'w' : 'b';
          img.src = `images/${prefix}-${p.type}.svg`;
          img.alt = `${p.color} ${p.type}`;
          sq.appendChild(img);
        }
        if (p.frozen > 0) sq.classList.add('frozen');
        if (p.shielded > 0) sq.classList.add('shielded');
      }

      const anims = pendingAnimations.filter(a => a.r === r && a.c === c);
      for (const a of anims) {
        sq.classList.add(a.animClass);
      }

      boardElement.appendChild(sq);
    }
  }
}

function updateTurnIndicator() {
  turnIndicator.textContent = `${turn.toUpperCase()}'S TURN`;
  turnIndicator.className = `${turn}-turn`;
}

function updateCapturedDisplays() {
  const cb = document.getElementById('captured-black');
  const cw = document.getElementById('captured-white');
  cb.innerHTML = '';
  cw.innerHTML = '';

  capturedByBlack.forEach(p => {
    const img = document.createElement('img');
    img.src = `images/w-${p.type}.svg`;
    cb.appendChild(img);
  });

  capturedByWhite.forEach(p => {
    const img = document.createElement('img');
    img.src = `images/b-${p.type}.svg`;
    cw.appendChild(img);
  });
}

function onSquareClick(e) {
  const r = parseInt(e.currentTarget.dataset.r, 10);
  const c = parseInt(e.currentTarget.dataset.c, 10);
  const piece = board[r][c];

  if (turn !== playerColor) return;

  if (selected && selected.r === r && selected.c === c) {
    selected = null;
    legalMoves = [];
    renderBoard();
    return;
  }

  if (selected) {
    const move = legalMoves.find(m => m.r === r && m.c === c);
    if (move) {
      socket.emit('makeMove', { code: roomCode, from: selected, to: move });
      selected = null;
      legalMoves = [];
      renderBoard();
      return;
    } 
    
    if (piece && piece.color === playerColor && piece.frozen === 0) {
      selected = { r, c };
      calculateLocalLegalMoves(r, c);
      renderBoard();
      return;
    }

    selected = null;
    legalMoves = [];
    renderBoard();
  } else {
    if (piece && piece.color === playerColor && piece.frozen === 0) {
      selected = { r, c };
      calculateLocalLegalMoves(r, c);
      renderBoard();
    }
  }
}

// ====== CLIENT SIDE CHESS RULES (FOR DOT HIGHLIGHTS) ======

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

function calculateLocalLegalMoves(r, c) {
  const p = board[r][c];
  if (!p || p.frozen > 0) {
    legalMoves = [];
    return;
  }
  legalMoves = getLocalLegalMoves(r, c);
}

function getLocalLegalMovesCore(r, c) {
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
    if (p.type === 'k' && !p.hasMoved && !isLocalInCheck(p.color)) {
      if (canLocalCastle(r, c, 'king')) moves.push({ r, c: c + 2, castle: 'king' });
      if (canLocalCastle(r, c, 'queen')) moves.push({ r, c: c - 2, castle: 'queen' });
    }
  }
  return moves;
}

function getLocalLegalMoves(r, c) {
  const p = board[r][c];
  if (!p || p.frozen > 0) return [];

  let moves = getLocalLegalMovesCore(r, c);

  if (activeEffects && activeEffects.portal) {
    const { a, b } = activeEffects.portal;
    if (r === a.r && c === a.c) {
      moves = moves.concat(getLocalLegalMovesCore(b.r, b.c));
    } else if (r === b.r && c === b.c) {
      moves = moves.concat(getLocalLegalMovesCore(a.r, a.c));
    }
  }

  return moves.filter(m => !wouldLocalBeInCheck(r, c, m));
}

function canLocalCastle(r, c, side) {
  const p = board[r][c];
  const rookC = side === 'king' ? 7 : 0;
  const rook = board[r][rookC];
  if (!rook || rook.type !== 'r' || rook.color !== p.color || rook.hasMoved || rook.frozen > 0) return false;
  const dir = side === 'king' ? 1 : -1;
  for (let i = 1; i < (side === 'king' ? 3 : 4); i++) {
    const nc = c + dir * i;
    if (board[r][nc] || (i <= 2 && squareLocalAttackedSimple(r, nc, p.color))) return false;
  }
  return true;
}

function squareLocalAttackedSimple(r, c, color) {
  const enemy = color === 'white' ? 'black' : 'white';
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const p = board[i][j];
      if (p && p.color === enemy && p.type !== 'boulder') {
        let pMoves = getLocalPseudoMoves(i, j);
        if (pMoves.some(m => m.r === r && m.c === c)) {
          return true;
        }
      }
    }
  }
  return false;
}

function getLocalPseudoMoves(r, c) {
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

function squareLocalAttacked(r, c, color) {
  const enemy = color === 'white' ? 'black' : 'white';
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const p = board[i][j];
      if (p && p.color === enemy && p.type !== 'boulder') {
        let pMoves = getLocalPseudoMoves(i, j);
        if (activeEffects && activeEffects.portal) {
          const { a, b } = activeEffects.portal;
          if (i === a.r && j === a.c) pMoves = pMoves.concat(getLocalPseudoMoves(b.r, b.c));
          else if (i === b.r && j === b.c) pMoves = pMoves.concat(getLocalPseudoMoves(a.r, a.c));
        }
        if (pMoves.some(m => m.r === r && m.c === c)) {
          return true;
        }
      }
    }
  }
  return false;
}

function isLocalInCheck(color) {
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
  return kings.some(k => squareLocalAttacked(k.r, k.c, color));
}

function cloneBoard(b) {
  return b.map(row => row.map(p => p ? { ...p } : null));
}

function localMovePiece(tempBoard, from, to) {
  const p = tempBoard[from.r][from.c];
  if (!p) return;

  if (to.enPassant) {
    const sign = p.color === 'white' ? 1 : -1;
    tempBoard[to.r + sign][to.c] = null;
  }

  if (to.castle) {
    const rookC = to.castle === 'king' ? 7 : 0;
    const newRookC = to.castle === 'king' ? to.c - 1 : to.c + 1;
    const rook = tempBoard[from.r][rookC];
    if (rook) {
      tempBoard[from.r][rookC] = null;
      tempBoard[from.r][newRookC] = rook;
    }
  }

  tempBoard[to.r][to.c] = p;
  tempBoard[from.r][from.c] = null;

  if (activeEffects && activeEffects.portal) {
    const { a, b } = activeEffects.portal;
    if (from.r === a.r && from.c === a.c) tempBoard[b.r][b.c] = null;
    if (from.r === b.r && from.c === b.c) tempBoard[a.r][a.c] = null;

    if (to.r === a.r && to.c === a.c) tempBoard[b.r][b.c] = p;
    if (to.r === b.r && to.c === b.c) tempBoard[a.r][a.c] = p;
  }
}

function wouldLocalBeInCheck(r, c, move) {
  const origBoard = board;
  const temp = cloneBoard(board);
  localMovePiece(temp, { r, c }, move);

  board = temp;
  const p = board[move.r][move.c];
  const inChk = p ? isLocalInCheck(p.color) : false;
  board = origBoard;

  return inChk;
}

// Initial view rendering on load
showScreen('lobby');
addLog('Connected to game citadel. Ready to open portals.', 'system');
