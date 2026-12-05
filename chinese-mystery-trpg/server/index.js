'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { RoomManager } = require('./room-manager');

const ROOT = path.resolve(__dirname, '..');
const CAMPAIGN_FILE = path.join(ROOT, 'data', 'campaigns', 'rainy-night-yizhuang.json');
const campaignData = JSON.parse(fs.readFileSync(CAMPAIGN_FILE, 'utf8'));
const roomManager = new RoomManager({ sceneIds: Object.keys(campaignData.scenes) });
const peers = new Map();
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp'
};

class WebSocketPeer {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.onMessage = null;
    this.onClose = null;
    socket.on('data', chunk => this.#consume(chunk));
    socket.on('close', () => this.#finish());
    socket.on('error', () => this.#finish());
  }

  send(data) {
    if (this.closed || this.socket.destroyed) return;
    const payload = Buffer.from(JSON.stringify(data));
    let header;
    if (payload.length < 126) {
      header = Buffer.from([0x81, payload.length]);
    } else if (payload.length <= 0xffff) {
      header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    const reasonBuffer = Buffer.from(String(reason).slice(0, 100));
    const payload = Buffer.alloc(2 + reasonBuffer.length);
    payload.writeUInt16BE(code, 0); reasonBuffer.copy(payload, 2);
    const frame = Buffer.concat([Buffer.from([0x88, payload.length]), payload]);
    try { this.socket.write(frame); } catch (_) { /* socket already closed */ }
    this.socket.end();
    this.#finish();
  }

  #consume(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if ((first & 0x70) !== 0 || (first & 0x80) === 0 || !masked) return this.close(1002, 'Invalid frame');
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2); offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const bigLength = this.buffer.readBigUInt64BE(2);
        if (bigLength > 65536n) return this.close(1009, 'Message too large');
        length = Number(bigLength); offset = 10;
      }
      if (length > 65536) return this.close(1009, 'Message too large');
      if (this.buffer.length < offset + 4 + length) return;
      const mask = this.buffer.subarray(offset, offset + 4); offset += 4;
      const payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      this.buffer = this.buffer.subarray(offset + length);
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      if (opcode === 0x8) { this.close(1000, ''); return; }
      if (opcode === 0x9) { this.#sendControl(0x0a, payload); continue; }
      if (opcode === 0x1) {
        try {
          const message = JSON.parse(payload.toString('utf8'));
          if (this.onMessage) this.onMessage(message);
        } catch (_) { this.send({ type: 'error', message: '訊息格式錯誤，請重新操作。' }); }
      } else if (opcode !== 0x0 && opcode !== 0x0a) {
        this.close(1003, 'Unsupported data'); return;
      }
    }
  }

  #sendControl(opcode, payload) {
    const header = Buffer.from([0x80 | opcode, payload.length]);
    this.socket.write(Buffer.concat([header, payload]));
  }

  #finish() {
    if (this.closed) return;
    this.closed = true;
    if (this.onClose) this.onClose();
  }
}

function sendTo(peerId, message) {
  const peer = peers.get(peerId);
  if (peer) peer.send(message);
}

function broadcast(roomCode, message) {
  const room = roomManager.getRoom(roomCode);
  if (!room) return;
  if (room.gm.connected && room.gm.peerId) sendTo(room.gm.peerId, message);
  room.players.forEach(player => { if (player.connected && player.peerId) sendTo(player.peerId, message); });
}

function broadcastState(roomCode, reason = 'updated') {
  const snapshot = roomManager.snapshot(roomCode);
  if (snapshot) broadcast(roomCode, { type: 'room:state', reason, room: snapshot });
}

function sendError(peer, message) {
  peer.send({ type: 'error', message: String(message || '操作失敗。') });
}

function handleMessage(peerId, peer, message) {
  if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
    sendError(peer, '無效的訊息格式。'); return;
  }
  try {
    switch (message.type) {
      case 'room:create': {
        const result = roomManager.createRoom({ name: message.name, capacity: message.capacity, peerId });
        peer.session = { code: result.snapshot.code, role: 'gm', token: result.token };
        peer.send({ type: 'room:created', token: result.token, room: result.snapshot });
        broadcastState(result.snapshot.code, 'created');
        return;
      }
      case 'room:join': {
        const result = roomManager.joinRoom({ code: message.code, name: message.name, peerId, token: message.token });
        peer.session = { code: result.snapshot.code, role: result.role, token: result.token };
        peer.send({ type: 'room:joined', token: result.token, role: result.role, memberId: result.memberId || null, memberName: result.role === 'gm' ? result.snapshot.gm.name : (result.snapshot.players.find(player => player.id === result.memberId)?.name || '玩家'), resumed: result.resumed, room: result.snapshot });
        broadcastState(result.snapshot.code, 'member-joined');
        return;
      }
      case 'room:resume': {
        const result = roomManager.joinRoom({ code: message.code, name: message.name, peerId, token: message.token });
        peer.session = { code: result.snapshot.code, role: result.role, token: result.token };
        peer.send({ type: 'room:resumed', token: result.token, role: result.role, memberId: result.memberId || null, memberName: result.role === 'gm' ? result.snapshot.gm.name : (result.snapshot.players.find(player => player.id === result.memberId)?.name || '玩家'), room: result.snapshot });
        broadcastState(result.snapshot.code, 'member-reconnected');
        return;
      }
      case 'room:ready': {
        const session = peer.session;
        if (!session) throw new Error('請先加入房間。');
        const snapshot = roomManager.setReady({ code: session.code, peerId, ready: message.ready });
        broadcastState(session.code, 'ready-changed');
        return;
      }
      case 'room:character': {
        const session = peer.session;
        if (!session || session.role !== 'player') throw new Error('只有玩家可以更新角色資料。');
        roomManager.setCharacter({ code: session.code, peerId, character: message.character || {} });
        broadcastState(session.code, 'character-updated');
        return;
      }
      case 'room:start': {
        const session = peer.session;
        if (!session) throw new Error('請先建立房間。');
        roomManager.startRoom({ code: session.code, peerId });
        broadcastState(session.code, 'started');
        return;
      }
      case 'room:scene': {
        const session = peer.session;
        if (!session) throw new Error('請先加入房間。');
        roomManager.setScene({ code: session.code, peerId, sceneId: message.sceneId, clues: message.clues, flags: message.flags, visited: message.visited, actedChoices: message.actedChoices });
        broadcastState(session.code, 'scene-changed');
        return;
      }
      case 'room:chat': {
        const session = peer.session;
        if (!session) throw new Error('請先加入房間。');
        const entry = roomManager.addChat({ code: session.code, peerId, text: message.text });
        broadcast(session.code, { type: 'room:chat', entry });
        return;
      }
      case 'room:proposal': {
        const session = peer.session;
        if (!session) throw new Error('請先加入房間。');
        const proposal = roomManager.proposeChoice({ code: session.code, peerId, choiceId: message.choiceId, label: message.label });
        const room = roomManager.getRoom(session.code);
        if (room && room.gm.connected && room.gm.peerId) sendTo(room.gm.peerId, proposal);
        peer.send({ type: 'room:proposal-sent' });
        return;
      }
      case 'room:close': {
        const session = peer.session;
        if (!session) throw new Error('請先建立房間。');
        const result = roomManager.closeRoom({ code: session.code, peerId });
        result.peerIds.forEach(id => sendTo(id, { type: 'room:closed', reason: '主持人已關閉房間。' }));
        peer.session = null;
        return;
      }
      case 'room:leave': {
        const session = peer.session;
        if (!session) return;
        if (session.role === 'gm') {
          const result = roomManager.closeRoom({ code: session.code, peerId });
          result.peerIds.forEach(id => sendTo(id, { type: 'room:closed', reason: '主持人已離開房間。' }));
        } else {
          roomManager.disconnect(peerId);
          broadcastState(session.code, 'member-left');
        }
        peer.session = null;
        return;
      }
      default:
        sendError(peer, '不支援的房間操作。');
    }
  } catch (error) {
    sendError(peer, error.message);
  }
}

function serveStatic(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.resolve(ROOT, `.${requested}`);
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, 'index.html')) {
    response.writeHead(403); response.end('Forbidden'); return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) { response.writeHead(error.code === 'ENOENT' ? 404 : 500); response.end('Not found'); return; }
    response.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache'
    });
    response.end(data);
  });
}

const server = http.createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ ok: true, service: 'yiwenlu-room-server', version: '0.5.0' }));
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405); response.end('Method Not Allowed'); return;
  }
  serveStatic(request, response);
});

server.on('upgrade', (request, socket) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const key = request.headers['sec-websocket-key'];
  const origin = request.headers.origin;
  const originAllowed = !origin || (() => { try { return new URL(origin).host === request.headers.host; } catch (_) { return false; } })();
  if (pathname !== '/ws' || !key || request.headers.upgrade?.toLowerCase() !== 'websocket' || !originAllowed) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'); socket.destroy(); return;
  }
  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const peerId = crypto.randomUUID();
  const peer = new WebSocketPeer(socket);
  peers.set(peerId, peer);
  peer.messageTimes = [];
  peer.onMessage = message => {
    const now = Date.now();
    peer.messageTimes = peer.messageTimes.filter(time => now - time < 5000);
    if (peer.messageTimes.length >= 40) { sendError(peer, '操作太頻繁，請稍後再試。'); return; }
    peer.messageTimes.push(now);
    handleMessage(peerId, peer, message);
  };
  peer.onClose = () => {
    peers.delete(peerId);
    const prior = roomManager.findMemberByPeer(peerId);
    roomManager.disconnect(peerId);
    if (prior) broadcastState(prior.code, 'member-disconnected');
  };
});

const cleanupTimer = setInterval(() => roomManager.cleanup(), 15 * 60 * 1000);
cleanupTimer.unref();

const port = Number(process.env.PORT || 8000);
const host = process.env.HOST || '0.0.0.0';
if (require.main === module) {
  server.listen(port, host, () => {
    console.log(`異聞錄房間伺服器已啟動：http://localhost:${port}`);
    console.log(`WebSocket：ws://localhost:${port}/ws`);
  });
}

module.exports = { server, roomManager };
