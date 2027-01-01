/*
 * 連線。遊戲只在房主的瀏覽器裡運算，其他人送操作、收畫面。
 * 同一個房號同時走兩條路，加入的人哪條通就用哪條：
 *   1. 區網：本機伺服器（server/server.js）轉送
 *   2. 網路：PeerJS 的公用配對伺服器牽線，之後瀏覽器直接對連
 */
(function () {
  'use strict';
  const D = window.DATA, S = window.Sim, PREFIX = 'echo-pact-03-';
  const http = /^https?:$/.test(location.protocol);

  /* ---------- 畫面封包：一格約 1～6 KB ---------- */
  const Q = 8, OFF = 100; // 座標精度 1/8 像素，可用範圍 -100～8000
  class W { constructor(n) { this.b = new ArrayBuffer(n); this.v = new DataView(this.b); this.p = 0; } u8(x) { this.v.setUint8(this.p++, x < 0 ? 0 : x > 255 ? 255 : x); } u16(x) { this.v.setUint16(this.p, x & 65535); this.p += 2; } u32(x) { this.v.setUint32(this.p, x >>> 0); this.p += 4; } i16(x) { this.v.setInt16(this.p, x < -32768 ? -32768 : x > 32767 ? 32767 : x); this.p += 2; } pos(x) { x = Math.round((x + OFF) * Q); this.u16(x < 0 ? 0 : x > 65535 ? 65535 : x); } xy(o) { this.pos(o.x); this.pos(o.y); } ang(a) { a %= S.TAU; if (a < 0) a += S.TAU; this.u8((a / S.TAU) * 256 & 255); } fine(a) { this.i16((a % S.TAU) * 5000); } fr(x) { this.u8(Math.round(x * 255)); } }
  class Rd { constructor(b) { this.v = new DataView(b); this.p = 0; } u8() { return this.v.getUint8(this.p++); } u16() { const x = this.v.getUint16(this.p); this.p += 2; return x; } u32() { const x = this.v.getUint32(this.p); this.p += 4; return x; } i16() { const x = this.v.getInt16(this.p); this.p += 2; return x; } pos() { return this.u16() / Q - OFF; } ang() { return (this.u8() / 256) * S.TAU; } fine() { return this.i16() / 5000; } fr() { return this.u8() / 255; } }
  const TK = ['warp', 'circle', 'line', 'lane', 'name', 'whirl', 'fake', 'pierce', 'pool'];
  const JK = ['rush', 'cart', 'hunt', 'bet', 'tech', 'doc', 'snitch'];
  function jobOf(w) { const J = w.job; if (!J) return null; const left = (n) => Math.max(0, Math.ceil(n - J.t)); return { k: J.k, ok: !!J.ok, v: J.k === 'rush' ? left(D.JOB.rush * (w.contract === 'dense' ? 1.25 : 1)) : J.k === 'hunt' ? left(D.JOB.hunt) : J.k === 'cart' && w.cart ? Math.ceil((w.cart.hp / w.cart.max) * 100) : 0 }; } // 特殊房間的進度：v 是剩幾秒，或貨車剩幾成血
  function encode(w, seq, wall) {
    const o = new W(300 + w.players.length * 54 + w.foes.length * 18 + w.shots.length * 14 + w.bul.length * 8 + w.fields.length * 26 + w.tels.length * 18 + w.beams.length * 16 + w.turrets.length * 9 + w.links.length * 6 + w.waves.length * 20 + w.drops.length * 7 + w.pulls.length * 9 + w.haz.length * 11 + w.traps.length * 2 + 20);
    o.u32(seq); o.u32(wall || 0); o.u32(w.t * 1000); o.u8(w.hint); o.u8(w.room && w.room.waves ? w.room.wave | (w.room.waves.length << 4) : 0); o.u8(w.exitT < 0 ? 255 : w.exitT * 20); { const j = jobOf(w); o.u8(j ? 1 + JK.indexOf(j.k) + (j.ok ? 0 : 128) : 0); if (j) o.u8(Math.min(255, j.v)); const c = w.cart; o.u8(c ? 1 | (c.on ? 2 : 0) | (c.done ? 4 : 0) : 0); if (c) { o.xy(c); o.ang(c.a); } }
    o.u8(w.players.length); for (const p of w.players) { o.xy(p); o.i16(p.vx); o.i16(p.vy); o.ang(p.aim); o.u16(Math.ceil(p.hp)); o.u16(p.maxHp); o.fr(p.dist / 100); o.u8(p.st | (p.inv > 0 ? 4 : 0) | (p.sync > 0 ? 8 : 0) | (p.dashT > 0 ? 16 : 0) | (p.buff ? 32 : 0) | (p.own ? 64 : 0) | (p.drumT > 0 ? 128 : 0)); o.fr(p.ramp / 8); o.fr(p.hold); o.fr(p.bleed / 28); o.u8(p.ch | (p.iced > 0 ? 128 : 0)); o.fr(p.dcd / 1.5); o.u8(p.arm); o.u8(p.ult); o.u8(p.tp || 0); o.u16(p.ack || 0); o.u32(Math.round(p.s.dmg * 10)); o.u32(p.edge ? p.edge.m : 0); o.u8(p.edge ? p.edge.n | (Math.ceil(p.edge.t) << 4) : 0); o.u8(p.skills.length); for (const s of p.skills) o.fr(s.cd / s.max); }
    const F = w.foes.slice(0, 255); o.u8(F.length); for (const e of F) { o.u16(e.id); o.u8(e.ty | (e.v ? 128 : 0)); o.xy(e); o.ang(e.face); o.u16(e.hp > 0 ? Math.max(1, (e.hp / e.max) * 65535) : 0); o.u8((e.frz > 0 ? 1 : 0) | (e.burn > 4 ? 2 : 0) | (e.stun > 0 ? 4 : 0) | (e.flash > 0 ? 8 : 0) | (e.chill > 30 ? 16 : 0) | (e.rot > 5 ? 32 : 0) | (e.wet > 0 ? 64 : 0) | (e.fear > 0 ? 128 : 0)); o.u8((e.ward > 0 || e.cap > 0 ? 1 : 0) | (e.open ? 2 : 0) | (e.daze > 0 ? 4 : 0) | (e.haste > 0 ? 8 : 0) | (e.rage ? 16 : 0) | (Math.min(3, e.tag || 0) << 5) | (e.shell ? 128 : 0)); o.fr(S.clamp(e.w || 0, 0, 1)); o.fr((e.brk || 0) / 100); }
    o.u16(w.shots.length); for (const s of w.shots) { o.u16(s.id); o.u8(s.ki | (s.wild ? 16 : 0) | (s.fz ? 32 : 0) | (s.aw ? 64 : 0) | (s.fu ? 128 : 0)); o.xy(s); o.ang(s.a); o.u8((s.o < 0 ? 4 : s.o) | (Math.min(15, s.n) << 4)); o.u32(s.m); if (s.fz) o.fr(S.clamp(s.life / s.max, 0, 1)); }
    o.u16(w.bul.length); for (const b of w.bul) { o.u16(b.id); o.xy(b); o.u8(b.k); }
    o.u8(w.fields.length); for (const f of w.fields) { o.u16(f.id); o.u8(f.ki); o.u8(f.o | (f.fus ? 8 : 0) | (f.st << 4) | (f.hot > 0 ? 64 : 0) | (f.dome ? 128 : 0)); o.u32(f.m); o.xy(f); o.fine(f.a); o.u16(f.r); o.u8(f.hw); o.fr(f.t / f.T); if (f.fus) o.u8(f.fus); }
    const Z = w.tels.slice(0, 255); o.u8(Z.length); for (const t of Z) { o.u16(t.id); o.u8(TK.indexOf(t.k)); o.xy(t); o.fine(t.a); o.u16(t.l); o.u16(t.r); o.fr(t.t / t.dur); }
    o.u8(w.beams.length); for (const b of w.beams) { o.u16(b.id); o.xy(b); o.fine(b.a); o.u16(b.l); o.u8(b.r); o.u8(b.on ? 1 : 0); }
    o.u8(w.turrets.length); for (const u of w.turrets) { o.xy(u); o.ang(u.a); o.u8(u.own < 0 ? 255 : u.own); o.fr(u.t / 14); }
    o.u8(w.links.length); for (const l of w.links) { o.u16(l.id); o.u16(l.k === 2 ? (l.h ? l.h.id : l.q2) : l.e.id); o.u8(l.p | ((l.k || 0) << 3) | (l.h ? 32 : 0)); o.fr(l.t / l.T); }
    o.u8(w.waves.length); for (const v of w.waves) { o.u16(v.id); o.u8(v.fr | (v.v ? 2 : 0) | (v.d > 0 && !v.fr ? 4 : 0) | (v.w > 0 ? 8 : 0)); if (v.fr) { o.xy(v); o.fine(v.a); o.u16(v.hw); o.u16(v.d); o.u8(v.o); } else { o.pos(v.p); o.u8(v.g); o.pos(v.gaps[0]); o.pos(v.gaps[1]); } }
    const G = w.drops.slice(0, 255); o.u8(G.length); for (const d of G) { o.u16(d.id); o.xy(d); o.u8(d.k); }
    o.u8(w.pulls.length); for (const q of w.pulls) { o.u16(q.id); o.xy(q); o.u8(q.r); o.fr(q.t / q.T); }
    o.u8(w.haz.length); for (const h of w.haz) { o.u16(h.id); o.u8(D.HAZ.indexOf(h.k)); o.xy(h); o.u16(h.r); o.fr(h.t / h.T); }
    o.u8(w.traps.length); for (const u of w.traps) { o.u8(u.s); o.fr(u.q); }
    return o.b.slice(0, o.p);
  }
  function decode(buf) {
    const r = new Rd(buf), f = { seq: r.u32(), t: r.u32() / 1000, st: r.u32() / 1000, hint: r.u8() }, L = (n, g) => { const a = []; for (let i = 0; i < n; i++) a.push(g(i)); return a; }, xy = (o) => { o.x = r.pos(); o.y = r.pos(); return o; }; const wv = r.u8(), ex = r.u8(); f.wave = [wv & 15, wv >> 4]; f.exitT = ex === 255 ? -1 : ex / 20; { const j = r.u8(); f.job = j ? { k: JK[(j & 127) - 1], ok: j < 128, v: r.u8() } : null; const c = r.u8(); f.cart = c ? xy({ on: c & 2, done: c & 4 }) : null; if (c) f.cart.a = r.ang(); }
    f.players = L(r.u8(), (i) => { const p = xy({ idx: i, id: i }); p.vx = r.i16(); p.vy = r.i16(); p.aim = r.ang(); p.hp = r.u16(); p.maxHp = r.u16(); p.dist = r.fr() * 100; const b = r.u8(); p.st = b & 3; p.inv = b & 4 ? 1 : 0; p.sync = b & 8 ? 1 : 0; p.dashT = b & 16 ? 0.1 : 0; p.buff = b & 32; p.own = b & 64 ? 1 : 0; p.drumT = b & 128 ? 1 : 0; p.ramp = r.fr() * 8; p.hold = r.fr(); p.bleed = r.fr() * 28; p.ch = r.u8(); p.iced = p.ch & 128 ? 1 : 0; p.ch &= 127; p.dcd = r.fr() * 1.5; p.arm = r.u8(); p.ult = r.u8(); p.tp = r.u8(); p.ack = r.u16(); p.sd = r.u32() / 10; p.em = r.u32(); const en = r.u8(); p.en = en & 15; p.et = en >> 4; p.cds = L(r.u8(), () => r.fr()); return p; });
    f.foes = L(r.u8(), () => { const e = { id: r.u16() }, k = r.u8(); e.ty = k & 127; e.v = k & 128 ? 1 : 0; xy(e); e.face = r.ang(); e.hpr = r.u16() / 65535; const b = r.u8(), c = r.u8(); e.frz = b & 1; e.burn = b & 2 ? 9 : 0; e.stun = b & 4 ? 1 : 0; e.flash = b & 8 ? 1 : 0; e.chill = b & 16 ? 50 : 0; e.rot = b & 32 ? 9 : 0; e.wet = b & 64 ? 1 : 0; e.fear = b & 128 ? 1 : 0; e.ward = c & 1; e.open = c & 2 ? 1 : 0; e.daze = c & 4 ? 1 : 0; e.haste = c & 8 ? 1 : 0; e.rage = c & 16 ? 1 : 0; e.tag = (c >> 5) & 3; e.shell = c >> 7; e.w = r.fr(); e.brk = r.fr() * 100; e.k = D.FO[e.ty]; e.r = D.FOES[e.k].r; return e; });
    f.shots = L(r.u16(), () => { const s = { id: r.u16() }, k = r.u8(); s.ki = k & 15; s.wild = k & 16; s.fz = k & 32; s.aw = k & 64; s.fu = k & 128; xy(s); s.a = r.ang(); const b = r.u8(); s.o = (b & 7) === 4 ? -1 : b & 7; s.n = b >> 4; s.m = r.u32(); s.lf = s.fz ? r.fr() : 0; return s; });
    f.bul = L(r.u16(), () => { const b = xy({ id: r.u16() }); b.k = r.u8(); return b; });
    f.fields = L(r.u8(), () => { const o = { id: r.u16(), ki: r.u8() }, b = r.u8(); o.o = b & 7; o.fus = b & 8 ? 1 : 0; o.st = (b >> 4) & 3; o.hot = b & 64 ? 1 : 0; o.dome = b & 128 ? 1 : 0; o.m = r.u32(); xy(o); o.a = r.fine(); o.r = r.u16(); o.hw = r.u8(); o.tr = r.fr(); if (o.fus) o.fus = r.u8(); return o; });
    f.tels = L(r.u8(), () => { const t = { id: r.u16(), k: TK[r.u8()] }; xy(t); t.a = r.fine(); t.l = r.u16(); t.r = r.u16(); t.q = r.fr(); return t; });
    f.beams = L(r.u8(), () => { const b = xy({ id: r.u16() }); b.a = r.fine(); b.l = r.u16(); b.r = r.u8(); b.on = r.u8(); return b; });
    f.turrets = L(r.u8(), (i) => { const u = xy({ id: i }); u.a = r.ang(); const o = r.u8(); u.own = o === 255 ? -1 : o; u.q = r.fr(); return u; });
    f.links = L(r.u8(), () => { const l = { id: r.u16(), eid: r.u16() }, b = r.u8(); l.p = b & 7; l.k = (b >> 3) & 3; l.h = b >> 5; l.q = r.fr(); return l; });
    f.waves = L(r.u8(), () => { const v = { id: r.u16() }, b = r.u8(); v.fr = b & 1; if (v.fr) { xy(v); v.a = r.fine(); v.hw = r.u16(); v.d = r.u16(); v.o = r.u8(); } else { v.v = b & 2 ? 1 : 0; v.d = b & 4 ? 1 : -1; v.w = b & 8 ? 1 : 0; v.p = r.pos(); v.g = r.u8(); v.gaps = [r.pos(), r.pos()]; } return v; });
    f.drops = L(r.u8(), () => { const d = xy({ id: r.u16() }); d.k = r.u8(); return d; });
    f.pulls = L(r.u8(), () => { const q = xy({ id: r.u16() }); q.r = r.u8(); q.q = r.fr(); return q; });
    f.haz = L(r.u8(), () => { const h = { id: r.u16(), k: D.HAZ[r.u8()] }; xy(h); h.r = r.u16(); h.q = r.fr(); return h; });
    f.traps = L(r.u8(), () => ({ s: r.u8(), q: r.fr() }));
    return f;
  }

  /* ---------- 傳輸 ---------- */
  const code = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(5)); return [...r].map((x) => a[x % a.length]).join(''); };
  let relayOk = null;
  async function hasRelay() { if (!http) return false; if (relayOk === null) { try { const c = new AbortController(); setTimeout(() => c.abort(), 1500); const d = await (await fetch('api/health', { signal: c.signal })).json(); relayOk = d.game === 'echo-pact-3'; } catch { relayOk = false; } } return relayOk; }
  const wsUrl = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  function peerOpts() { return Object.assign({ debug: 0 }, window.PEER_OPTS || {}); }

  // 房主：把兩條路上的客人統一成 link = { send(obj), snap(buf), close() }
  class Host {
    constructor(on, cd) { this.on = on; this.links = new Map(); this.code = cd || code(); this.taken = false; /* 這個房號已經有人開著 */ this.ways = { lan: false, net: false }; this.closed = false; }
    async open() {
      const tasks = [];
      if (await hasRelay()) tasks.push(this.openRelay());
      tasks.push(this.openPeer()); await Promise.race([Promise.allSettled(tasks), new Promise((r) => setTimeout(r, 9000))]);
      return this.ways.lan || this.ways.net;
    }
    openRelay() {
      return new Promise((ok) => {
        const ws = new WebSocket(wsUrl()); ws.binaryType = 'arraybuffer'; this.ws = ws; const raw = (id, d) => { if (ws.readyState === 1) ws.send(d); };
        ws.onopen = () => ws.send(JSON.stringify({ host: this.code }));
        ws.onmessage = (e) => { // 文字：{from, m}；二進位只有房主→客人
          let m; try { m = JSON.parse(e.data); } catch { return; }
          if (m.ok) { this.ways.lan = true; ok(); this.on.ways && this.on.ways(); return; } if (m.err) { this.taken = true; ok(); return; }
          const id = 'L' + m.from; if (m.join) { const n = m.from; this.add(id, { send: (o) => raw(id, JSON.stringify({ to: n, m: o })), snap: (b) => { if (ws.bufferedAmount > 200000) return; const u = new Uint8Array(b.byteLength + 1); u[0] = n; u.set(new Uint8Array(b), 1); raw(id, u); }, close: () => raw(id, JSON.stringify({ kick: n })) }); } else if (m.left) this.drop(id); else if (m.m) this.on.msg(id, m.m);
        };
        ws.onclose = () => { this.ways.lan = false; for (const k of [...this.links.keys()]) if (k[0] === 'L') this.drop(k); ok(); }; ws.onerror = () => ok();
      });
    }
    openPeer() {
      return new Promise((ok) => {
        if (!window.Peer || !window.RTCPeerConnection) return ok();
        let p; try { p = new window.Peer(PREFIX + this.code, peerOpts()); } catch { return ok(); } this.peer = p;
        p.on('open', () => { this.ways.net = true; ok(); this.on.ways && this.on.ways(); });
        p.on('error', (e) => { if (e.type === 'unavailable-id' && !this.ways.net) this.taken = true; if (!this.ways.net) { console.info('網路配對：' + e.type); ok(); } });
        p.on('disconnected', () => { if (!this.closed && !p.destroyed) setTimeout(() => { try { p.reconnect(); } catch { /* 下次再試 */ } }, 2000); });
        p.on('connection', (c) => {
          const id = 'P' + c.peer; if (c.label === 'snap') { c.on('open', () => { const l = this.links.get(id); if (l) l.sc = c; else (this.wait = this.wait || {})[id] = c; }); c.on('data', (d) => { try { this.on.msg(id, JSON.parse(d)); } catch { /* 壞封包 */ } }); return; }
          c.on('open', () => { const l = { send: (o) => c.open && c.send(JSON.stringify(o)), snap: (b) => { const s = l.sc && l.sc.open ? l.sc : c, dc = s.dataChannel; if (s.open && (!dc || dc.bufferedAmount < 60000)) s.send(b); }, close: () => { c.close(); if (l.sc) l.sc.close(); } }; if (this.wait && this.wait[id]) l.sc = this.wait[id]; this.add(id, l); });
          c.on('data', (d) => { try { this.on.msg(id, JSON.parse(d)); } catch { /* 壞封包 */ } }); c.on('close', () => this.drop(id)); c.on('error', () => this.drop(id));
        });
      });
    }
    add(id, l) { this.links.set(id, l); this.on.join(id); }
    drop(id) { if (this.links.delete(id)) this.on.leave(id); }
    send(id, o) { const l = this.links.get(id); if (l) l.send(o); }
    all(o) { for (const l of this.links.values()) l.send(o); }
    snap(b) { for (const l of this.links.values()) l.snap(b); }
    kick(id) { const l = this.links.get(id); if (l) { l.send({ k: 'bye', why: '房主把你請出房間' }); setTimeout(() => l.close(), 200); this.drop(id); } }
    close() { this.closed = true; this.all({ k: 'bye', why: '房主離開了' }); setTimeout(() => { if (this.ws) this.ws.close(); if (this.peer) this.peer.destroy(); }, 250); }
  }
  class Client {
    constructor(on) { this.on = on; this.closed = false; }
    async join(cd) {
      cd = String(cd).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); this.code = cd;
      if (await hasRelay()) { if (await this.viaRelay(cd)) { this.way = 'lan'; return true; } }
      if (await this.viaPeer(cd)) { this.way = 'net'; return true; } return false;
    }
    viaRelay(cd) {
      return new Promise((ok) => {
        const ws = new WebSocket(wsUrl()); ws.binaryType = 'arraybuffer'; let done = false; const end = (v) => { if (!done) { done = true; ok(v); } };
        ws.onopen = () => ws.send(JSON.stringify({ join: cd }));
        ws.onmessage = (e) => { if (typeof e.data !== 'string') { this.on.snap(e.data); return; } let m; try { m = JSON.parse(e.data); } catch { return; } if (m.ok) { this.tx = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o)); this.fast = this.tx; this.bye = () => ws.close(); end(true); } else if (m.err) { end(false); ws.close(); } else this.on.msg(m); };
        ws.onclose = () => { end(false); if (this.tx && !this.closed) this.on.lost(); }; ws.onerror = () => end(false);
      });
    }
    viaPeer(cd) {
      return new Promise((ok) => {
        if (!window.Peer || !window.RTCPeerConnection) return ok(false);
        const p = new window.Peer(peerOpts()); let done = false; const end = (v) => { if (!done) { done = true; clearTimeout(tm); ok(v); if (!v) p.destroy(); } }, tm = setTimeout(() => end(false), 15000);
        p.on('error', (e) => { this.err = e.type; end(false); });
        p.on('open', () => {
          const c = p.connect(PREFIX + cd, { label: 'ctl', serialization: 'raw', reliable: true }), s = p.connect(PREFIX + cd, { label: 'snap', serialization: 'raw', reliable: false });
          const text = (d) => { if (typeof d === 'string') { try { this.on.msg(JSON.parse(d)); } catch { /* 壞封包 */ } } else if (d instanceof ArrayBuffer) this.on.snap(d); else if (d && d.buffer) this.on.snap(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)); else if (d instanceof Blob) d.arrayBuffer().then((b) => this.on.snap(b)); };
          c.on('data', text); s.on('data', text);
          c.on('open', () => { this.tx = (o) => c.open && c.send(JSON.stringify(o)); this.fast = (o) => (s.open ? s : c).send(JSON.stringify(o)); this.bye = () => { c.close(); p.destroy(); }; end(true); });
          c.on('close', () => { if (!this.closed) this.on.lost(); });
        });
      });
    }
    send(o) { if (this.tx) this.tx(o); }
    input(o) { if (this.fast) this.fast(o); }
    close() { this.closed = true; if (this.bye) this.bye(); }
  }
  window.Net = { Host, Client, jobOf, encode, decode, hasRelay, http };
})();
