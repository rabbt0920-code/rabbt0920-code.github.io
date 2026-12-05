'use strict';

const crypto = require('node:crypto');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;

function cleanName(value, fallback) {
  const name = String(value || '').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 20);
  return name || fallback;
}

class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.sceneIds = new Set(options.sceneIds || ['gate']);
    this.now = options.now || (() => Date.now());
    this.makeCode = options.makeCode || (() => {
      let code = '';
      for (let i = 0; i < 5; i += 1) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      return code;
    });
  }

  createRoom({ name, capacity, peerId }) {
    const limit = Number(capacity);
    if (!Number.isInteger(limit) || limit < MIN_PLAYERS || limit > MAX_PLAYERS) {
      throw new Error('房間玩家上限必須介於 2 至 6 人。');
    }
    let code;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      code = this.makeCode();
      if (!this.rooms.has(code)) break;
      code = null;
    }
    if (!code) throw new Error('暫時無法產生房間代碼，請再試一次。');

    const token = crypto.randomBytes(24).toString('base64url');
    const gm = {
      id: crypto.randomUUID(), token,
      name: cleanName(name, '主持人'),
      peerId, connected: true,
      joinedAt: this.now()
    };
    const room = {
      code, capacity: limit, gm, players: [],
      status: 'lobby',
      campaign: { campaignId: 'rainy-night-yizhuang', sceneId: 'gate', clues: [], flags: {}, visited: ['gate'], actedChoices: [], updatedAt: new Date(this.now()).toISOString() },
      chat: [], createdAt: this.now(), updatedAt: this.now()
    };
    this.rooms.set(code, room);
    return { token, snapshot: this.snapshot(room) };
  }

  joinRoom({ code, name, peerId, token }) {
    const normalizedCode = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);
    if (!room) throw new Error('找不到這個房間，請確認代碼是否正確。');

    if (token && room.gm.token === token) {
      room.gm.peerId = peerId;
      room.gm.connected = true;
      room.updatedAt = this.now();
      return { token, role: 'gm', snapshot: this.snapshot(room), resumed: true };
    }
    if (token) {
      const existing = room.players.find(player => player.token === token);
      if (existing) {
        existing.peerId = peerId;
        existing.connected = true;
        room.updatedAt = this.now();
        return { token, role: 'player', memberId: existing.id, snapshot: this.snapshot(room), resumed: true };
      }
    }

    if (room.status === 'closed') throw new Error('這個房間已經關閉。');
    if (room.players.length >= room.capacity) throw new Error('房間玩家席位已滿。');

    const memberToken = crypto.randomBytes(24).toString('base64url');
    const player = {
      id: crypto.randomUUID(), token: memberToken,
      name: cleanName(name, '玩家'), character: null,
      peerId, connected: true, ready: false,
      joinedAt: this.now()
    };
    room.players.push(player);
    room.updatedAt = this.now();
    return { token: memberToken, role: 'player', memberId: player.id, snapshot: this.snapshot(room), resumed: false };
  }

  setReady({ code, peerId, ready }) {
    const room = this.#requireRoom(code);
    const player = room.players.find(member => member.peerId === peerId && member.connected);
    if (!player) throw new Error('只有已加入房間的玩家可以設定準備狀態。');
    player.ready = Boolean(ready);
    room.updatedAt = this.now();
    return this.snapshot(room);
  }

  setCharacter({ code, peerId, character }) {
    const room = this.#requireRoom(code);
    const player = room.players.find(member => member.peerId === peerId && member.connected);
    if (!player) throw new Error('找不到目前玩家席位。');
    const safeCharacter = {
      name: cleanName(character && character.name, player.name),
      role: cleanName(character && character.role, '調查者')
    };
    player.character = safeCharacter;
    room.updatedAt = this.now();
    return this.snapshot(room);
  }

  startRoom({ code, peerId }) {
    const room = this.#requireGM(code, peerId);
    const connectedPlayers = room.players.filter(player => player.connected).length;
    if (connectedPlayers < MIN_PLAYERS) throw new Error('至少需要 2 位玩家連線後才能開始劇本。');
    room.status = 'active';
    room.campaign.sceneId = 'gate';
    room.campaign.updatedAt = new Date(this.now()).toISOString();
    room.updatedAt = this.now();
    return this.snapshot(room);
  }

  setScene({ code, peerId, sceneId, clues, flags, visited, actedChoices }) {
    const room = this.#requireGM(code, peerId);
    const nextScene = String(sceneId || '');
    if (!this.sceneIds.has(nextScene)) throw new Error('指定的劇情場景不存在。');
    room.campaign.sceneId = nextScene;
    if (Array.isArray(clues)) {
      room.campaign.clues = clues.slice(0, 100).map(clue => ({
        id: String(clue.id || '').slice(0, 80),
        text: String(clue.text || '').replace(/[\u0000-\u001f]/g, '').slice(0, 500)
      })).filter(clue => clue.id && clue.text);
    }
    if (flags && typeof flags === 'object' && !Array.isArray(flags)) {
      room.campaign.flags = Object.fromEntries(Object.entries(flags).slice(0, 100).map(([key, value]) => [String(key).slice(0, 80), typeof value === 'string' ? value.slice(0, 200) : Boolean(value)]));
    }
    if (Array.isArray(visited)) room.campaign.visited = visited.filter(id => this.sceneIds.has(id)).slice(-200);
    if (Array.isArray(actedChoices)) room.campaign.actedChoices = actedChoices.map(value => String(value).slice(0, 160)).slice(-500);
    room.campaign.updatedAt = new Date(this.now()).toISOString();
    room.updatedAt = this.now();
    return this.snapshot(room);
  }

  addChat({ code, peerId, text }) {
    const room = this.#requireRoom(code);
    const member = this.#findMember(room, peerId);
    if (!member) throw new Error('尚未加入這個房間。');
    const message = String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500);
    if (!message) throw new Error('訊息不能是空白。');
    const entry = {
      id: crypto.randomUUID(),
      sender: member.name,
      role: member.role,
      text: message,
      createdAt: new Date(this.now()).toISOString()
    };
    room.chat.push(entry);
    if (room.chat.length > 100) room.chat.shift();
    room.updatedAt = this.now();
    return entry;
  }

  proposeChoice({ code, peerId, choiceId, label }) {
    const room = this.#requireRoom(code);
    const member = this.#findMember(room, peerId);
    if (!member || member.role !== 'player') throw new Error('只有玩家可以提出行動建議。');
    return {
      type: 'room:proposal',
      from: member.name,
      choiceId: String(choiceId || '').slice(0, 80),
      label: String(label || '').slice(0, 160),
      createdAt: new Date(this.now()).toISOString()
    };
  }

  closeRoom({ code, peerId }) {
    const room = this.#requireGM(code, peerId);
    room.status = 'closed';
    const peerIds = [room.gm.peerId, ...room.players.map(player => player.peerId)].filter(Boolean);
    this.rooms.delete(room.code);
    return { code: room.code, closed: true, peerIds };
  }

  disconnect(peerId) {
    for (const room of this.rooms.values()) {
      let changed = false;
      if (room.gm.peerId === peerId && room.gm.connected) {
        room.gm.connected = false;
        room.gm.peerId = null;
        changed = true;
      }
      for (const player of room.players) {
        if (player.peerId === peerId && player.connected) {
          player.connected = false;
          player.peerId = null;
          changed = true;
        }
      }
      if (changed) room.updatedAt = this.now();
    }
  }

  findMemberByPeer(peerId) {
    for (const room of this.rooms.values()) {
      const member = this.#findMember(room, peerId);
      if (member) return { code: room.code, member };
    }
    return null;
  }

  getRoom(code) { return this.rooms.get(String(code || '').toUpperCase()) || null; }

  snapshot(roomOrCode) {
    const room = typeof roomOrCode === 'string' ? this.getRoom(roomOrCode) : roomOrCode;
    if (!room) return null;
    return {
      code: room.code,
      capacity: room.capacity,
      status: room.status,
      gm: { name: room.gm.name, connected: room.gm.connected },
      players: room.players.map(player => ({
        id: player.id, name: player.name, character: player.character,
        connected: player.connected, ready: player.ready
      })),
      campaign: {
        campaignId: room.campaign.campaignId,
        sceneId: room.campaign.sceneId,
        clues: room.campaign.clues,
        flags: room.campaign.flags,
        visited: room.campaign.visited,
        actedChoices: room.campaign.actedChoices,
        updatedAt: room.campaign.updatedAt
      },
      chat: room.chat.slice(-30),
      createdAt: new Date(room.createdAt).toISOString()
    };
  }

  cleanup() {
    const cutoff = this.now() - ROOM_TTL_MS;
    for (const [code, room] of this.rooms) {
      if (room.updatedAt < cutoff) this.rooms.delete(code);
    }
  }

  #requireRoom(code) {
    const room = this.getRoom(code);
    if (!room) throw new Error('房間不存在或已關閉。');
    return room;
  }

  #requireGM(code, peerId) {
    const room = this.#requireRoom(code);
    if (!room.gm.connected || room.gm.peerId !== peerId) throw new Error('只有目前房間主持人可以執行此操作。');
    return room;
  }

  #findMember(room, peerId) {
    if (room.gm.connected && room.gm.peerId === peerId) return { ...room.gm, role: 'gm' };
    const player = room.players.find(member => member.connected && member.peerId === peerId);
    return player ? { ...player, role: 'player' } : null;
  }
}

module.exports = { RoomManager, MIN_PLAYERS, MAX_PLAYERS };
