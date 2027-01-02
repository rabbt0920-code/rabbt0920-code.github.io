/*
 * 戰鬥核心 第 2 版（只在房主的電腦上跑）。不碰畫面、聲音、網路，所以能在 Node 裡用機器人測平衡。
 * 最重要的規則沒變：子彈穿過力場，就蓋上那座力場的晶片（imprint）。穿過隊友的力場更強。
 */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(require('./data.js'), require('./map.js')); else root.Sim = f(root.DATA, root.Terrain); })(typeof self !== 'undefined' ? self : this, function (D, T) {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), hyp = Math.hypot, CELL = T.C;
  const KINDS = ['gun', 'rail', 'swarm', 'blade', 'burst', 'turret', 'disc', 'arc', 'mini', 'saw', 'cres', 'hook'];
  const PSPD = 290, DASH_T = 0.17, DASH_V = 1050, MATE = 1.25;
  const adiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function crossWall(px, py, qx, qy, f, pad) {
    const nx = Math.cos(f.a), ny = Math.sin(f.a), d0 = (px - f.x) * nx + (py - f.y) * ny, d1 = (qx - f.x) * nx + (qy - f.y) * ny; if (d0 * d1 > 0) return false;
    const k = d0 === d1 ? 0 : d0 / (d0 - d1), ix = px + (qx - px) * k, iy = py + (qy - py) * k; return Math.abs(-(ix - f.x) * ny + (iy - f.y) * nx) <= f.r + (pad || 0);
  }
  function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, k = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return hyp(px - ax - dx * k, py - ay - dy * k); }
  const inLane = (f, x, y, pad) => { const dx = x - f.x, dy = y - f.y, c = Math.cos(f.a), s = Math.sin(f.a); return Math.abs(dx * c + dy * s) < f.r + (pad || 0) && Math.abs(-dx * s + dy * c) < f.hw + (pad || 0); };

  // 玩家移動：房主和用戶端預測共用同一份。衝刺能跨水，落在水裡會被沖回岸上。
  function stepMove(p, mx, my, dash, dt, env) {
    if (p.dcd > 0) { p.dcd = Math.max(0, p.dcd - dt); if (p.dcd === 0 && p.ch < p.chMax) { p.ch++; if (p.ch < p.chMax) p.dcd = p.dcdMax || 1.5; } }
    let out = 0; const l = hyp(mx, my);
    if (dash && p.dashT <= 0 && p.ch > 0) { const a = l > 0.1 ? Math.atan2(my, mx) : p.aim; p.dvx = Math.cos(a) * DASH_V; p.dvy = Math.sin(a) * DASH_V; p.dashT = DASH_T; p.ch--; if (p.dcd <= 0) p.dcd = p.dcdMax || 1.5; out |= 1; }
    const fly = p.dashT > 0;
    if (fly) { p.dashT -= dt; p.vx = p.dvx; p.vy = p.dvy; } else { const s = PSPD * (p.spd || 1) * (p.slow || 1), k = 1 - Math.exp(-16 * dt), q = l > 1 ? l : 1; p.vx += ((mx / q) * s - p.vx) * k; p.vy += ((my / q) * s - p.vy) * k; }
    T.move(env, p, p.vx * dt, p.vy * dt, 15, fly); const b = !fly && T.belt(env, p.x, p.y); if (b) T.move(env, p, b[0] * T.BELT_V * dt, b[1] * T.BELT_V * dt, 15, false);
    if (fly && p.dashT <= 0) { p.vx *= 0.3; p.vy *= 0.3; if (T.tileAt(env, p.x, p.y) === T.WATER || !T.walkAt(env, p.x, p.y)) { p.x = p.lx; p.y = p.ly; p.vx = p.vy = 0; out |= 2; } }
    if (p.dashT <= 0 && T.walkAt(env, p.x, p.y)) { p.lx = p.x; p.ly = p.y; }
    return out;
  }
  const DAMK = ['valve', 'valveOn', 'valveOk', 'pool', 'dry', 'fill', 'rod', 'rodOn', 'rodOk', 'zap', 'zapOn', 'lure', 'glass', 'glassOn', 'glassOk', 'dark', 'belt', 'beltOn', 'meet', 'meetOk', 'sight', 'sightOk', 'pan', 'panLo', 'panHi', 'panOk', 'weight', 'weightOk']; // 蓄洪池的東西，時間由 damTick 管
  const inPool = (x, y) => { const c = Math.floor(x / CELL), r = Math.floor(y / CELL); return c > 10 && c < 21 && r > 6 && r < 12; };
  const boss = (k) => D.FOES[k].elite === 2, big = (k) => D.FOES[k].elite || D.FOES[k].fix;

  // 續玩檔可能被改過，也可能是別人的房間傳來的：只收認得的代號和合理的數字，湊不出一份完整的就整份不要
  function cleanRun(o) {
    if (!o || typeof o !== 'object' || o.f !== 1) return null;
    const has = (t, k) => typeof k === 'string' && Object.hasOwn(t, k), num = (v, a, b) => (Number.isFinite(v) ? clamp(v, a, b) : a), int = (v, a, b) => Math.floor(num(v, a, b)), list = (v, t) => (Array.isArray(v) ? [...new Set(v.slice(0, 60).filter((k) => has(t, k)))] : []), txt = (v) => [...String(typeof v === 'string' ? v : '').replace(/[\p{C}<>&"'`\\]/gu, '')].slice(0, 8).join('');
    const fuse = (k) => { const q = typeof k === 'string' ? k.split('+') : []; return q.length === 2 && q[0] !== q[1] && has(D.FUSE.f, q[0]) && has(D.FUSE.s, q[1]) ? k : null; }, open = (k) => has(D.SKILLS, k) && !D.SKILLS[k].hidden;
    const stage = int(o.stage, 0, D.ROUTE.length - 1), phase = ['fight', 'reward', 'shop', 'contract', 'door', 'fate'].includes(o.phase) ? o.phase : null, gods = o.gods, deep = stage >= D.LEN; if ((phase === 'door' && stage !== D.LEN - 1) || (phase === 'fate' && stage !== D.LEN + 1) || (deep && !['fight', 'fate'].includes(phase))) return null;
    if (!phase || !has(D.DIFF, o.diff) || typeof o.rid !== 'string' || !/^[a-z0-9]{8,20}$/.test(o.rid) || !['solo', 'ai', 'co'].includes(o.kind) || !Array.isArray(gods) || gods.length !== 3 || !gods.every((k, i) => has(D.BOSSES, k) && D.BOSSES[k].tier === i + 1) || !Array.isArray(o.players) || !o.players.length || o.players.length > 4 || (o.kind === 'solo' && o.players.length > 1)) return null;
    const offers = list(o.offers, D.CONTRACTS); if (phase === 'contract' && (offers.length !== 3 || !offers.includes('clean'))) return null; const players = [];
    for (const q of o.players) {
      if (!q || typeof q !== 'object' || !has(D.ROLES, q.role) || !Array.isArray(q.skills) || q.skills.length < 2 || q.skills.length > 3) return null; const used = new Set(), up = {}, s = {}, OV = q.over || {}; for (const k in D.ALTAR) up[k] = int((q.up || {})[k], 0, D.ALTAR[k].max); const mine = (t, k) => !t[k].own || t[k].own === q.role;
      const skills = q.skills.map((x) => (x && open(x.id) && mine(D.SKILLS, x.id) && !used.has(x.id) && used.add(x.id) ? { id: x.id, chips: [0, 1].map((j) => { const c = Array.isArray(x.chips) ? x.chips[j] : null; if (!Array.isArray(c) || !has(D.CHIPS, c[0]) || !mine(D.CHIPS, c[0]) || used.has('c:' + c[0])) return null; used.add('c:' + c[0]); return [c[0], int(c[1], 1, D.MAXLV)]; }) } : null)); if (skills.includes(null)) return null;
      for (const k of ['dmg', 'printed', 'pass', 'mate', 'given', 'ramp', 'save', 'revive', 'down', 'kill', 'react', 'maxPass', 'maxCred', 'hack', 'lv5', 'ults', 'fus', 'drown']) s[k] = num((q.s || {})[k], 0, 1e7);
      const T0 = { skill: D.SKILLS, relic: D.RELICS, refine: D.CHIPS }, of = q.offer, ids = of && Array.isArray(of.ids) ? (of.kind === 'fuse' ? of.ids.slice(0, 6).filter(fuse) : T0[of.kind] ? list(of.ids, T0[of.kind]).filter((k) => of.kind !== 'skill' || (open(k) && mine(D.SKILLS, k))) : []) : [];
      players.push({ name: txt(q.name) || '拆線人', role: q.role, bot: !!q.bot, up, skills, imps: list(q.imps, D.IMPLANTS), rel: list(q.rel, D.RELICS), over: { hp: int(OV.hp, 0, D.OVER.max), spd: int(OV.spd, 0, D.OVER.max) }, hp: num(q.hp, 1, 1e4), arm: num(q.arm, 0, 1e3), cred: int(q.cred, 0, 1e5), organ: int(q.organ, 0, 3), organHp: int(q.organHp, 0, 200), ult: num(q.ult, 0, 200), fuse: fuse(q.fuse), pend: int(q.pend, 0, 9), roll: int(q.roll, 0, 9), life: int(q.life, 0, 9), forge: int(q.forge, 0, 50),
        poolS: list(q.poolS, D.SKILLS).filter((k) => open(k) && mine(D.SKILLS, k)), poolC: list(q.poolC, D.CHIPS).filter((k) => mine(D.CHIPS, k)), poolT: list(q.poolT, D.RELICS), poolI: list(q.poolI, D.IMPLANTS), s, offer: ids.length ? { kind: of.kind, ids } : null, done: !!q.done, shop: phase === 'shop' ? list(q.shop, D.IMPLANTS) : null, learn: phase === 'shop' && open(q.learn) && mine(D.SKILLS, q.learn) ? q.learn : null });
    }
    const road = (q, st) => { const ok = q && typeof q === 'object' && has(D.LAND, q.m), f = ok && Array.isArray(q.f) && q.f.length === 2 && q.f.every((k) => has(D.FORKS, k)) && q.f[0] !== q.f[1] ? q.f.slice() : ['elite', 'spring']; return { m: ok ? q.m : D.ROUTE[st].map || 'alley', ev: ok && has(D.EVENT, q.ev) ? q.ev : null, f }; }; // 舊版的續玩檔沒有路線，照原本的地圖走
    const path = road(o.path, stage), paths = {}, next = Math.min(stage + 1, D.ROUTE.length - 1); if (phase === 'contract') for (const k of offers) paths[k] = road(o.paths && typeof o.paths === 'object' && Object.hasOwn(o.paths, k) ? o.paths[k] : null, next);
    const trail = Array.from({ length: stage + 1 }, (_, i) => (Array.isArray(o.trail) && has(D.LAND, o.trail[i]) ? o.trail[i] : D.ROUTE[i].map || null)), allies = list(o.allies, D.FORKS).filter((k) => D.FORKS[k].who).slice(0, 3);
    return { path, paths: phase === 'contract' ? paths : null, trail, allies, f: 1, v: typeof o.v === 'string' ? o.v.replace(/[^\d.]/g, '').slice(0, 12) : '', rid: o.rid, kind: o.kind, diff: o.diff, stage, phase, contract: has(D.CONTRACTS, o.contract) ? o.contract : null, offers: phase === 'contract' ? offers : VOTE[phase] || null, deep: deep ? 1 : 0, wonAt: deep || phase === 'door' ? num(o.wonAt, 1, 86400) : 0, have: list(o.have, D.BOSSES), gods: gods.slice(), secs: num(o.secs, 0, 86400), beaten: (Array.isArray(o.beaten) ? o.beaten : []).slice(0, 4).filter((k) => gods.includes(k) || k === 'zero'), maps: int(o.maps, 0, D.ROUTE.length), players };
  }

  const VOTE = { door: ['home', 'down'], fate: ['cut', 'keep'] }; // 隱藏關的兩次投票
  const HURTS = { bullet: 1, grid: 1, wave: 1, bolt: 1, beam: 1, touch: 1, blast: 1, line: 1, melee: 1 }; // 吃崩潰倍率的主機招式；按血量比例扣的（滅燈、超載）不算
  class World {
    constructor(o) {
      this.rnd = rng(o.seed == null ? Math.random() * 2 ** 32 : o.seed); this.diff = Object.hasOwn(D.DIFF, o.diff || '') ? o.diff : 'normal';
      this.nid = 1; this.t = 0; this.events = []; this.metaRev = 0; this.envRev = 0; this.stage = o.stage || 0; this.contract = null; this.over = null; this.secs = 0; this.beaten = []; this.maps = 0; this.kind = o.kind || 'ai'; this.trail = []; this.allies = []; this.have = o.have || []; this.deep = 0; this.wonAt = 0; this.fate = null; this.path = this.firstPath(); this.rid = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 6)).join('');
      if (o.run) { this.restore(o.run); return; } if (this.kind === 'lab') { this.startLab(o); return; } if (this.kind === 'pro') { this.startPro(o); return; }
      const pool = (t) => Object.keys(D.BOSSES).filter((k) => D.BOSSES[k].tier === t && (!D.BOSSES[k].lock || (o.bosses || []).includes(k))); this.gods = (o.gods || [1, 2, 3].map((t) => this.pick(pool(t)))).slice(0, 3).concat('zero');
      this.players = o.players.map((q, i) => this.makePlayer(q, i)); this.startStage();
    }
    /* ---------- 每過一站存一份，續玩時照樣擺回去 ---------- */
    save() {
      const chip = (c) => (c ? [c.id, c.lv] : null), fight = this.phase === 'fight';
      return { f: 1, v: D.VERSION, rid: this.rid, kind: this.kind, diff: this.diff, stage: this.stage, phase: this.phase, contract: this.contract, offers: this.phase === 'contract' ? this.offers : null, deep: this.deep, wonAt: this.wonAt, have: this.have, path: this.path, paths: this.phase === 'contract' ? this.paths : null, trail: this.trail, allies: this.allies, gods: this.gods.slice(0, 3), secs: Math.round(this.secs * 10) / 10, beaten: this.beaten, maps: this.maps,
        players: this.players.map((p) => ({ name: p.name, role: p.role, bot: p.bot, up: p.up, skills: p.skills.map((s) => ({ id: s.id, chips: s.chips.map(chip) })), imps: Object.keys(p.imps), rel: Object.keys(p.rel), over: p.over, hp: Math.ceil(p.hp), arm: Math.round(p.arm), cred: Math.floor(p.cred), organ: p.organ, organHp: p.organHp, ult: Math.round(p.ult), fuse: p.fuse, pend: p.pend, roll: p.roll, life: p.life, poolS: p.poolS, poolC: p.poolC, poolT: p.poolT, poolI: p.poolI, s: p.s, offer: fight ? null : p.offer, done: !fight && !!p.done, shop: this.phase === 'shop' ? p.shop : null, learn: this.phase === 'shop' ? p.learn : null, forge: p.forge | 0 })) };
    }
    restore(r) { // r 一定要先過 cleanRun
      this.path = r.path; this.trail = r.trail.slice(); this.allies = r.allies.slice(); this.paths = r.paths;
      for (const k of ['rid', 'kind', 'diff', 'stage', 'contract', 'gods', 'secs', 'maps']) this[k] = r[k]; this.gods = r.gods.concat('zero'); this.deep = r.deep; this.wonAt = r.wonAt; this.have = r.have; this.beaten = r.beaten.slice(); this.t = r.secs;
      this.players = r.players.map((q, i) => {
        const p = this.makePlayer({ name: q.name, role: q.role, bot: q.bot, up: q.up }, i); p.skills = q.skills.map((s) => ({ id: s.id, chips: s.chips.map((c) => (c ? { id: c[0], lv: c[1] } : null)), cd: 0, max: 1 })); p.imps = {}; for (const k of q.imps) p.imps[k] = 1; for (const k of q.rel) p.rel[k] = 1;
        Object.assign(p, { over: q.over, organ: q.organ, organHp: q.organHp, cred: q.cred, ult: q.ult, fuse: q.fuse, pend: q.pend, roll: q.roll, life: q.life, poolS: q.poolS, poolC: q.poolC, poolT: q.poolT, poolI: q.poolI, forge: q.forge }); Object.assign(p.s, q.s); this.refresh(p); p.hp = clamp(q.hp, 1, p.maxHp); p.arm = q.arm; return p;
      });
      this.startStage(); if (r.phase === 'fight') return;
      this.wipe(); this.events = []; this.phase = r.phase; this.offers = r.offers; this.players.forEach((p, i) => { const q = r.players[i]; p.hp = clamp(q.hp, 1, p.maxHp); p.voted = null; p.offer = q.offer; p.done = r.phase === 'contract' || VOTE[r.phase] ? false : q.done || (r.phase === 'reward' && !q.offer); p.shop = q.shop; p.learn = q.learn; p.quick = null; });
      this.dirty(); this.autoBots(); if (this.phase !== 'fight') this.checkDone();
    }
    emit(k, d) { this.events.push(Object.assign({ k }, d)); }
    dirty() { this.metaRev++; }
    pick(a) { return a[(this.rnd() * a.length) | 0]; }
    sample(a, n) { a = a.slice(); const o = []; while (o.length < n && a.length) o.push(a.splice((this.rnd() * a.length) | 0, 1)[0]); return o; }

    /* ---------- 玩家資料 ---------- */
    makePlayer(q, i) {
      const R = D.ROLES[q.role], up = {}; for (const k in D.ALTAR) up[k] = clamp(((q.up || {})[k] | 0), 0, D.ALTAR[k].max);
      const un = new Set((q.un || []).filter((k) => D.LOCKED.has(k))), ok = (k) => !D.LOCKED.has(k) || un.has(k);
      const p = {
        idx: i, name: q.name, role: q.role, bot: !!q.bot, up, x: 0, y: 0, lx: 0, ly: 0, vx: 0, vy: 0, aim: 0, st: 0, dist: 0, floor: 0, ramp: 0, own: 0, sync: 0, inv: 0, hold: 0, holdOn: null, arm: 0,
        skills: R.skills.map((id) => ({ id, chips: [null, null], cd: 0, max: 1 })), gunCd: 0, gunN: 0, dashT: 0, dvx: 0, dvy: 0, dcd: 0, ch: 1, chMax: 1, dcdMax: 1.5, spd: 1, slow: 1, imps: {}, over: { hp: 0, spd: 0 }, rel: {}, cred: 0, organ: 0, bleed: 0, buff: null, buffT: 0, drumT: 0, ult: 25, ultQ: 0, fuse: null, fuseLab: null,
        inp: { mx: 0, my: 0, ax: 0, ay: 0, fire: 0, cast: 0, dash: 0, act: 0 }, buf: [0, 0, 0], ultBuf: 0, dashBuf: 0, leechCap: 0, offer: null, voted: null, done: false, brain: { t: 0 }, pend: up.head, quick: null, roll: up.roll, life: up.life, page: 0, organHp: 0,
        edge: null, huntE: -1, huntN: 0, combo: 0, comboT: 0, poolS: D.SK.filter((k) => !D.SKILLS[k].hidden && (!D.SKILLS[k].own || D.SKILLS[k].own === q.role) && (ok('s:' + k) || R.skills.includes(k))), poolC: D.CH.filter((k) => (!D.CHIPS[k].own || D.CHIPS[k].own === q.role) && (ok('c:' + k))), poolT: Object.keys(D.RELICS).filter((k) => ok('t:' + k)), poolI: Object.keys(D.IMPLANTS).filter((k) => ok('i:' + k)),
        s: { dmg: 0, printed: 0, pass: 0, mate: 0, given: 0, ramp: 0, save: 0, revive: 0, down: 0, kill: 0, react: 0, maxPass: 0, maxCred: 0, hack: 0, lv5: 0, ults: 0, fus: 0, drown: 0 },
      };
      p.hp = p.maxHp = 1; if (up.aimer) p.imps.aimer = 1; p.skills[R.chip[0]].chips[0] = { id: R.chip[1], lv: 1 }; this.refresh(p); p.hp = p.maxHp; return p;
    }
    refresh(p) {
      let f = 0; p.skills.forEach((s, i) => { if (i > 1) f += D.LOAD.skill; for (const c of s.chips) if (c) f += D.LOAD.chip; }); for (const k in p.imps) f += D.IMPLANTS[k].load; if (p.imps.calm) f -= 12; f -= p.up.calm * 4;
      p.floor = clamp(f, 0, 85); p.dist = Math.max(p.dist, p.floor); p.chMax = p.imps.legs ? 2 : 1; p.ch = Math.min(p.ch, p.chMax); p.dcdMax = p.rel.scale ? 0.98 : 1.5;
      const hp = Math.round((D.ROLES[p.role].hp * (1 + 0.06 * p.up.hp) * (p.imps.heart ? 1.25 : 1) * (1 + D.OVER.hp.per * p.over.hp)) - p.organHp); if (hp > p.maxHp) p.hp += hp - p.maxHp; p.maxHp = hp; p.hp = Math.min(p.hp, hp);
      p.s.lv5 = p.skills.reduce((a, s) => a + s.chips.filter((c) => c && c.lv >= D.MAXLV).length, 0);
    }
    owned(p) { const o = Object.create(null); p.skills.forEach((s, i) => s.chips.forEach((c, j) => { if (c) o[c.id] = { s: i, c: j, lv: c.lv, ref: c }; })); return o; }
    get n() { return this.players.length; }
    get hell() { return !!this.god && this.diff === 'abyss'; }
    get lite() { return this.hell ? null : D.GLIDE[this.diff]; } // 普通、過載的移動招：放慢，沒有無敵，護盾擋得住
    get alive() { return this.players.filter((p) => p.st === 0); }
    soft() { const C = D.SCALE, h = this.players.filter((p) => !p.bot).length; return C.dmg[this.n - 1] * (C.early[this.stage] || 1) * (1 - C.man * Math.max(0, h - 1)); }
    hasHuman() { return this.players.some((p) => !p.bot); }
    ramped(k) { const v = D.DIFF[this.diff][k]; return v > 1 ? 1 + (v - 1) * (0.5 + this.stage * 0.15) : v; } // 高難度：前面緩、後面硬
    earn(p, v) { p.cred += v * (1 + 0.12 * p.up.cred); p.s.maxCred = Math.max(p.s.maxCred, p.cred); }

    /* ---------- 關卡 ---------- */
    /* ---------- 練習場：打不死的靶機，算每秒傷害 ---------- */
    startLab(o) { // o.lab：{skills, fuse, imps, rel, stage, tg 靶子, ult 大招常滿, calm 不累積失真}
      const c = o.lab; this.lab = Object.assign({ now: 0, avg: 0, sum: 0, top: 0, t0: -1, t1: 0, base: 0, b: [], bt: 0 }, { c }); this.gods = [1, 2, 3].map((t) => Object.keys(D.BOSSES).find((k) => D.BOSSES[k].tier === t)); this.stage = c.stage; this.contract = 'clean';
      this.players = [this.makePlayer(Object.assign({}, o.players[0], { up: {} }), 0)]; const p = this.players[0]; p.skills = c.skills.map((s) => ({ id: s.id, chips: s.chips.map((q) => (q ? { id: q[0], lv: q[1] } : null)), cd: 0, max: 1 })); p.imps = {}; for (const k of c.imps) p.imps[k] = 1; for (const k of c.rel) p.rel[k] = 1; p.fuse = c.fuse; this.refresh(p); p.hp = p.maxHp; this.startStage(); if (c.at && T.walkAt(this.env, c.at[0], c.at[1])) { p.x = p.lx = c.at[0]; p.y = p.ly = c.at[1]; }
      const W = this.env.w / 2, H = this.env.h * 0.4, add = (k, x, y) => { const e = this.addFoe(k, x, y), st = this.stage; e.max = k === 'dummyb' ? 9000 * D.SCALE.boss[0] * (1 + st * 0.2) : 60 * D.SCALE.stage[st]; e.hp = 1e9; e.hx = x; e.hy = y; e.face = Math.PI / 2; };
      if (c.tg === 'many') for (let i = 0; i < 7; i++) add('dummy', W + (i ? Math.cos(i * 1.047) * 95 : 0), H + (i ? Math.sin(i * 1.047) * 95 : 0)); else add(c.tg === 'boss' ? 'dummyb' : 'dummy', W, H);
    }
    /* ---------- 序章：阿零帶著練一次。一步一個目標，不會死、不計碎片 ---------- */
    startPro(o) {
      this.gods = D.SIX.slice(0, 3).concat('zero'); this.contract = 'clean'; this.pro = { i: 0, t: 0, d: 0 }; this.players = o.players.map((q, i) => this.makePlayer(Object.assign({}, q, { up: {}, un: [] }), i));
      for (const p of this.players) p.skills[p.skills.findIndex((s) => D.SKILLS[s.id].type === 'field')].chips[0] = { id: 'split', lv: 2 }; this.startStage(); for (const p of this.players) { p.pend = 0; p.quick = null; p.offer = null; } this.players[0].y = this.players[0].ly = this.env.h * 0.72; this.emit('pro', { i: 0 });
    }
    proTick(dt) {
      const P = this.pro, p = this.players[0], b = this.players[1], n = P.i; P.t += dt; for (const q of this.players) { if (q.st) this.raise(q, 1); q.hp = Math.max(q.hp, q.maxHp * 0.4); q.bleed = 0; if (q !== b || n !== 7) { q.dist = Math.min(q.dist, 60); q.ramp = 0; } if (q === b) { q.pend = 0; q.quick = null; } } if (n !== 5) { p.pend = 0; p.quick = null; } if (n < 8) p.ult = 0; if (n < 9 && b) b.ult = 0;
      const mv = hyp(p.x - (P.x == null ? p.x : P.x), p.y - (P.y == null ? p.y : P.y)); P.x = p.x; P.y = p.y; if (P.t < 1.2) return; const W = this.env.w, H = this.env.h, mine = this.fields.some((f) => f.o === 0 && !f.st), clear = !this.foes.length && !this.tels.some((t) => t.k === 'warp') && !this.later.length;
      let ok = 0; if (n === 0) { P.d += mv; ok = P.d > 320; } if (n === 1 || n === 6) ok = clear; if (n === 2) { if (p.dashT > 0 && !P.on) P.d++; P.on = p.dashT > 0; ok = P.d >= 2; } if (n === 3) ok = mine; if (n === 4) ok = p.s.pass - P.d >= 10; if (n === 5) ok = !p.quick; if (n === 7) { if (b.ramp > 0) b.ramp = 6; ok = b.ramp <= 0; } if (n === 8) { if (p.s.ults <= P.d && p.ult < 100) p.ult = 100; ok = p.s.ults > P.d && clear; } if (n === 9 && P.t > 5) { this.finish('pro'); return; }
      if (n === 4 && !this.foes.length) for (const x of [0.42, 0.58]) this.addFoe('dummy', W * x, H * 0.22); if (!ok || n === 9) return;
      const k = ++P.i; P.t = 0; P.d = k === 4 ? p.s.pass : k === 8 ? p.s.ults : 0; P.on = 0; const drop = (L) => L.forEach((q, i) => this.later.push({ t: 0.8 + i * 0.25, f: () => this.warp(q) })), still = (l) => { for (const x of l) { const e = this.addFoe('dummy', W * x, H * 0.24); e.hp = e.max = 34; } };
      if (k === 1) still([0.4, 0.5, 0.6]); if (k === 5) { this.foes = []; p.pend = 1; this.makeQuick(p); } if (k === 6) drop(['crawler', 'crawler', 'gunner', 'crawler', 'gunner']); if (k === 7) { b.dist = 100; b.ramp = 6; b.own = 0; this.emit('ramp', { p: 1, x: b.x, y: b.y }); } if (k === 8) { p.ult = 100; drop(['crawler', 'gunner', 'crawler', 'shield', 'crawler', 'gunner', 'crawler', 'drone']); } this.emit('pro', { i: k }); this.dirty();
    }
    labTick(dt) {
      const L = this.lab, p = this.players[0], c = L.c; p.hp = p.maxHp; if (p.st) { p.st = 0; p.bleed = 0; } if (c.calm) { p.dist = p.floor; p.ramp = 0; p.own = 0; } if (c.ult && p.ultQ <= 0) p.ult = p.fuse ? 200 : 100; p.quick = null; p.pend = 0;
      for (const e of this.foes) { if (e.hx == null) continue; e.hp = 1e9; const x = e.hx + (c.tg === 'walk' ? Math.sin(this.t * 0.9) * 330 : 0), y = e.hy + (c.tg === 'walk' ? Math.sin(this.t * 1.7) * 70 : 0), d = hyp(x - e.x, y - e.y); if (e.frz > 0 || e.daze > 0 || d < 2) continue; const v = Math.min(d, (c.tg === 'walk' ? 420 : 260) * dt * (1 - Math.min(0.5, e.chill / 200))); e.x += ((x - e.x) / d) * v; e.y += ((y - e.y) / d) * v; }
      let hit = 0; for (const e of this.events) if (e.k === 'hit' && e.o === 0) { hit = 1; L.top = Math.max(L.top, e.d); } const now = p.s.dmg; if (hit) { if (L.t0 < 0 || this.t - L.t1 > 4) { Object.assign(L, { t0: this.t, base: L.last || 0, top: 0, b: [] }); for (const e of this.events) if (e.k === 'hit' && e.o === 0) L.top = Math.max(L.top, e.d); } L.t1 = this.t; }
      L.last = now; if (L.t0 < 0) return; L.b.push([this.t, now - L.base]); while (L.b.length > 1 && this.t - L.b[0][0] > 5) L.b.shift(); L.sum = now - L.base; L.avg = L.sum / Math.max(1, L.t1 - L.t0); L.now = (now - L.base - L.b[0][1]) / Math.max(1, Math.min(5, this.t - L.t0));
    }
    labZero() { const L = this.lab; Object.assign(L, { t0: -1, now: 0, avg: 0, sum: 0, top: 0, b: [] }); }
    /* ---------- 路線：每站之後三選一，每張牌是一張地圖加一件委託 ---------- */
    get ev() { return this.kind === 'lab' || this.kind === 'pro' || this.god ? null : this.path.ev; }
    firstPath() { return { m: 'alley', ev: null, f: this.sample(D.PAIR.base, 2) }; }
    makePaths() { // 三張不同的地圖，沒走過的優先；一定有一張沒有突發狀況
      const st = this.stage + 1, cur = this.trail.filter(Boolean).pop(), l = Object.keys(D.LAND).filter((k) => D.LAND[k].min <= st && k !== cur), L = this.sample(l, l.length).sort((a, b) => this.trail.includes(a) - this.trail.includes(b)).slice(0, 3), E = this.sample(Object.keys(D.EVENT), 2), W = D.PAIR.who.filter((k) => !this.allies.includes(k)), sp = this.sample(D.PAIR.sp, 3), who = (this.rnd() * 3) | 0; this.paths = {};
      this.offers.forEach((id, i) => { const a = i === who && W.length ? this.pick(W) : sp[i]; this.paths[id] = { m: L[i % L.length], ev: i ? E[i - 1] : null, f: this.sample([a, this.pick(D.PAIR.base)], 2) }; }); // 乾淨的委託那張路線平靜，但沒有額外報酬
    }
    startStage() {
      const S = this.kind === 'lab' || this.kind === 'pro' ? { lab: 1 } : D.ROUTE[this.stage]; this.foes = []; this.shots = []; this.bul = []; this.fields = []; this.tels = []; this.beams = []; this.links = []; this.waves = []; this.drops = []; this.later = []; this.pulls = []; this.haz = []; this.hint = 0; this.dam = null; this.rod = null; this.glass = null; this.safe = null; this.duel = null; this.law = null;
      if (S.lab) { this.env = T.arena(30, 18); this.env.rooms[0].st = 2; this.god = null; } else if (S.boss) { this.env = T.arena(30, 21); this.env.god = this.god = this.gods[S.boss - 1]; if (this.god === 'tideb') { this.env = T.pool(this.env, true); this.dam = { st: 0, t: D.DAM.wait[0], v: null, p: 0 }; } if (this.god === 'thunder') this.rod = { st: 0, t: D.ROD.wait[0], v: [], z: [], m: [], live: [], got: [], need: 1 }; if (this.god === 'yama') this.law = { st: 0, t: D.LAW.wait[0], v: [] }; if (this.god === 'gate') this.duel = { st: 0, t: D.DUEL.wait[0], v: [] }; if (this.god === 'debt') this.safe = { st: 0, t: D.SAFE.wait[0], v: [], b: [], n: 0, ok: 0 }; if (this.god === 'mirror') this.glass = { st: 0, t: D.GLASS.wait[0], v: [], lit: [], s: [], need: 1 }; } else {
        const e = this.env = T.make(this.path.m, this.rnd); this.god = null; const [a, b] = this.path.f; let first = true; for (const r of e.rooms) { r.st = 0; if (r.k === 'fork') { r.rw = first ? a : b; first = false; } }
        for (const d of e.drops) this.drops.push({ id: this.nid++, x: d.x, y: d.y, k: 0 });
      }
      this.turrets = this.env.turrets.map((u) => ({ id: this.nid++, x: u.x, y: u.y, room: u.room, a: 0, own: -1, t: 0, cd: 0 })); if (S.boss) for (const x of [0.12, 0.88]) this.turrets.push({ id: this.nid++, x: this.env.w * x, y: this.env.h * 0.62, room: 0, a: -1.57, own: -1, t: 0, cd: 0 });
      this.traps = this.env.traps.map((u) => ({ x: u.x, y: u.y, k: u.k, ph: u.ph, room: u.room, s: 0, q: 0, tk: 0, mute: 0 }));
      this.envRev++; this.boss = null; this.bossL = []; this.phase = 'fight'; this.room = null; this.exitT = -1; this.flows = this.players.map(() => null); this.flowT = 0; this.obj = null; this.objKey = ''; this.job = null; this.cart = null; this.evT = 5; this.trail[this.stage] = S.lab || S.boss ? null : this.path.m;
      this.players.forEach((p, i) => { const q = this.spotNear(this.env.start.x, this.env.start.y, i); p.x = p.lx = q.x; p.y = p.ly = q.y; p.vx = p.vy = 0; p.dashT = 0; p.ch = p.chMax; p.dcd = 0; p.inv = 1.5; p.buf = [0, 0, 0]; p.ultBuf = 0; p.dashBuf = 0; p.page = p.rel.page ? 1 : 0; p.solo = this.n === 1 ? 1 : 0; for (const s of p.skills) s.cd = 0; if (p.st) { p.st = 0; p.hp = Math.max(p.hp, p.maxHp * 0.4); } p.ramp = 0; p.own = 0; p.dist = p.floor; p.holdOn = null; p.brain = { t: 0 }; });
      this.cut = null; if (S.boss) { this.later.push({ t: 0.3, f: () => this.spawnBoss() }); this.showCut(1); }
      this.emit('stage', { i: this.stage }); for (const p of this.players) if (p.pend && !p.quick) this.makeQuick(p); this.dirty(); this.autoBots();
    }
    spotNear(x, y, i) { const O = [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60], [60, 60], [-60, -60]]; for (let k = 0; k < O.length; k++) { const q = O[(i + k) % O.length], a = x + q[0], b = y + q[1]; if (T.walkAt(this.env, a, b)) return { x: a, y: b }; } return { x, y }; }
    inRoom(r, o, m) { m = m || 0; return o.x > r.c * CELL + m && o.y > r.r * CELL + m && o.x < (r.c + r.w) * CELL - m && o.y < (r.r + r.h) * CELL - m; }
    updateRooms(dt) {
      const e = this.env; if (this.room) {
        const r = this.room; if (r.grace > 0) { r.grace -= dt; if (r.grace <= 0) this.lockRoom(r); return; }
        const h0 = r.hot || 0; r.hot = h0 + dt; if (h0 < D.SCALE.heatR[0] && r.hot >= D.SCALE.heatR[0]) this.emit('heat', { r: 1 }); const pend = this.later.length || this.tels.some((t) => t.k === 'warp'); if (pend) return; if (r.wave < r.waves.length) { if (this.foes.length <= 1 + this.n) { this.nextWave(r); r.idle = 0; } } else if (this.foes.length || this.jobBusy) { r.idle = (r.idle || 0) + dt; const f0 = this.flows.find((q, i) => q && !this.players[i].st); for (const e of this.foes) { const c = f0 ? f0[Math.floor(e.y / CELL) * this.env.cols + Math.floor(e.x / CELL)] : 0; if (c === undefined || c < 0 || (r.idle > 45 && this.foes.length <= 4)) { e.lost = (e.lost || 0) + dt; if (e.lost > 2) { e.lost = 0; const q = this.spot(230); this.emit('blink', { x: q.x, y: q.y }); e.x = q.x; e.y = q.y; e.kx = e.ky = 0; e.act = ''; e.at = 1; r.idle = 30; } } else e.lost = 0; } } else { r.end = (r.end || 0) + dt; if (r.end > 0.5) this.clearRoom(r); } return;
      }
      for (const r of e.rooms) if (r.st === 0) for (const p of this.alive) if (this.inRoom(r, p, 70)) { r.st = 1; r.grace = this.n > 1 ? 1.1 : 0.35; r.by = p; this.room = r; if (r.pair != null) { const q = e.rooms[r.pair]; if (q.st === 0) { q.st = 3; for (const d of e.doors) if (d.room === q.id) T.shutDoor(e, d, 1); this.emit('fork', { rw: r.rw, x: p.x, y: p.y }); } } this.dirty(); return; }
      if (e.rooms.every((r) => r.st >= 2)) { // 出口
        const near = this.alive.filter((p) => hyp(p.x - e.exit.x, p.y - e.exit.y) < 120), hum = this.alive.filter((p) => !p.bot); if (!near.length) { this.exitT = -1; return; }
        if (this.exitT < 0) this.exitT = 8; this.exitT -= dt; const need = hum.length ? hum : this.alive; if (this.exitT <= 0 || need.every((p) => near.includes(p))) this.endStage();
      }
    }
    lockRoom(r) {
      const e = this.env, by = r.by.st ? this.alive[0] || r.by : r.by; for (const p of this.players) if (p.st < 2 && !this.inRoom(r, p, 20)) { const q = this.spotNear(by.x, by.y, p.idx + 1); this.emit('pull', { p: p.idx, x: q.x, y: q.y }); p.x = p.lx = q.x; p.y = p.ly = q.y; p.vx = p.vy = 0; p.dashT = 0; p.tp = (p.tp || 0) + 1; }
      for (const d of e.doors) if (d.room === r.id) T.shutDoor(e, d, 1); this.flowT = 0;
      const S = D.ROUTE[this.stage], c = this.contract, last = e.rooms.filter((q) => q.st < 2).length <= 1, mul = D.SCALE.n[this.n - 1] * (c === 'dense' ? 1.4 : 1) * (this.ev === 'riot' ? 1.2 : 1), W = 3; r.waves = []; r.wave = 0; const mix = Object.assign({}, S.foes), LF = D.LAND[this.path.m]; for (const k of LF.foe) mix[k] = (mix[k] || 0) + 2; const names = Object.keys(mix), tot = names.reduce((a, k) => a + mix[k], 0);
      for (let w = 0; w < W; w++) { let b = S.budget * mul * (0.8 + 0.2 * w) / W * 1.6; const l = []; while (b > 0.6) { let q = this.rnd() * tot, k = names[0]; for (const m of names) if ((q -= mix[m]) <= 0) { k = m; break; } l.push(k); b -= D.FOES[k].cost; } r.waves.push(l); }
      const EL = () => (this.stage > 2 && this.rnd() < 0.5 ? 'cannon' : 'warden'); if (r.rw === 'elite') r.waves[1].push(EL()); if (last && (this.stage > 2 || c === 'elite')) r.waves[2].push(EL()); if (last && this.stage > 2 && c === 'elite') r.waves[1].push(EL());
      if (this.deep) this.emit('deep', { i: 1 + Math.min(2, e.rooms.filter((q) => q.st === 2).length) }); this.startJob(r, by); this.emit('lock', { x: by.x, y: by.y }); this.dirty(); this.nextWave(r);
    }
    nextWave(r) { const l = r.waves[r.wave++]; this.emit('wave', { i: r.wave, n: r.waves.length }); l.forEach((k, i) => this.later.push({ t: 0.1 + i * 0.08 + ((i / 10) | 0) * 1, f: () => this.warp(k) })); }
    /* ---------- 特殊房間 ---------- */
    startJob(r, by) {
      const k = r.rw; this.job = null; this.cart = null; if (!k || !D.FORKS[k].sp) return; this.job = { k, t: 0, ok: 1, down: this.players.reduce((a, p) => a + p.s.down, 0) };
      if (k === 'bet') for (const p of this.players) { p.pot = Math.min(D.JOB.bet[0], Math.floor(p.cred)); p.cred -= p.pot; }
      if (k === 'hunt') { r.waves[0].splice(0, 2); this.later.push({ t: 0.4, f: () => this.warp('warden', null, null, (e) => { e.hp = e.max = e.max * 0.85; e.mark = 1; }) }); }
      if (k === 'cart') { // 從進來的門開到另一扇門
        const e = this.env, C = (d) => ({ x: clamp((d.c + d.w / 2) * CELL, (r.c + 1.5) * CELL, (r.c + r.w - 1.5) * CELL), y: clamp((d.r + d.h / 2) * CELL, (r.r + 1.5) * CELL, (r.r + r.h - 1.5) * CELL) }), G = e.doors.filter((d) => d.room === r.id).map(C).sort((a, b) => hyp(a.x - by.x, a.y - by.y) - hyp(b.x - by.x, b.y - by.y)), fl = T.flow(e, G[1].x, G[1].y), hp = D.JOB.cart.hp[0] + D.JOB.cart.hp[1] * this.n * D.DIFF[this.diff].dmg;
        if (G.length < 2 || !T.walkAt(e, G[1].x, G[1].y) || fl[Math.floor(G[0].y / CELL) * e.cols + Math.floor(G[0].x / CELL)] < 0) { this.job = null; return; } this.cart = { x: G[0].x, y: G[0].y, gx: G[1].x, gy: G[1].y, hp, max: hp, fl, a: 0, on: 0, done: 0 };
      }
    }
    jobTick(dt) { // 只在房間鎖著的時候跑
      const J = this.job, c = this.cart; if (!J) return; J.t += dt; const lim = J.k === 'rush' ? D.JOB.rush * (this.contract === 'dense' ? 1.25 : 1) : D.JOB.hunt;
      if (J.k === 'bet' && J.ok && this.players.reduce((a, p) => a + p.s.down, 0) > J.down) { J.ok = 0; this.emit('job', { ok: 0, w: J.k }); }
      if (J.k === 'rush' && J.ok && J.t > lim) { J.ok = 0; this.emit('job', { ok: 0, w: J.k }); }
      if (J.k === 'hunt' && J.ok && J.t > 2) { const e = this.foes.find((f) => f.mark); if (!e && !this.tels.some((t) => t.k === 'warp') && !J.won) J.won = 1; else if (e && J.t > lim) { J.ok = 0; e.hp = 0; this.foes = this.foes.filter((f) => f !== e); this.emit('blink', { x: e.x, y: e.y }); this.emit('job', { ok: 0, w: J.k }); } }
      if (!c || c.done || c.hp <= 0) return; if (J.t > 100) { c.done = 1; return; } /* 保險：萬一貨車卡住，不讓全隊困在房裡 */ c.on = this.alive.some((p) => hyp(p.x - c.x, p.y - c.y) < D.JOB.cart.near) ? 1 : 0; for (const e of this.foes) if (e.hp > 0 && D.FOES[e.k].spd > 0 && hyp(e.x - c.x, e.y - c.y) < 42 + e.r) c.hp -= 5 * dt * D.DIFF[this.diff].dmg;
      if (c.on) { const v = D.JOB.cart.spd * dt, d = hyp(c.gx - c.x, c.gy - c.y), q = d < 60 ? { x: (c.gx - c.x) / (d || 1), y: (c.gy - c.y) / (d || 1) } : T.dir(this.env, c.fl, c.x, c.y); if (q) { c.x += q.x * v; c.y += q.y * v; c.a = Math.atan2(q.y, q.x); } if (d < 12) { c.done = 1; this.emit('job', { ok: 1, w: 'cart', half: 1 }); } }
      if (c.hp <= 0) { c.hp = 0; J.ok = 0; this.emit('boom', { x: c.x, y: c.y, r: 90 }); this.emit('job', { ok: 0, w: 'cart' }); }
    }
    get jobBusy() { return !!(this.cart && !this.cart.done && this.cart.hp > 0); }
    endJob() { // 清完房間：目標有達成就給
      const J = this.job; if (!J) return 0; this.job = null; this.cart = null; const k = J.k, F = D.FORKS[k];
      if (F.who) { if (!this.allies.includes(k)) this.allies.push(k); if (k === 'snitch') for (const p of this.players) this.earn(p, D.JOB.snitch); this.emit('ally', { w: k, s: 'save' }); return 0; }
      if (!J.ok) return 0; if (k === 'bet') { for (const p of this.players) p.cred += (p.pot / D.JOB.bet[0]) * D.JOB.bet[1]; this.emit('job', { ok: 1, w: k }); return 0; } this.emit('job', { ok: 1, w: k }); return 1;
    }
    /* ---------- 突發狀況 ---------- */
    get flooded() { const V = D.EVENT.tide; return this.ev === 'tide' && this.t % V.P > V.P - V.on; }
    eventTick(dt) {
      const k = this.ev; if (!k) return; if (k === 'tide') { if (this.flooded) { for (const p of this.alive) p.iced = Math.max(p.iced || 0, 0.12); for (const e of this.foes) if (!D.FOES[e.k].fly) e.slowT = Math.max(e.slowT || 0, 0.12); } return; }
      this.evT -= dt; if (this.evT > 0 || !this.room || this.room.grace > 0) return;
      if (k === 'riot') { this.evT = 0.7; const L = this.foes.filter((e) => e.hp > 0 && !D.FOES[e.k].elite && !D.FOES[e.k].fix); for (const a of this.sample(L, 3)) { const b = L.find((q) => q.hp > 0 && (q.id + a.id) % 2 && hyp(q.x - a.x, q.y - a.y) < 260); if (b && a.hp > 0) { this.emit('arc', { x: a.x, y: a.y, x2: b.x, y2: b.y }); this.hurt(b, b.max * 0.09, { kind: 'env' }); if (this.phase !== 'fight') return; } } }
      if (k === 'raid') { this.evT = 4.2; for (const p of this.sample(this.alive, 1 + (this.n > 2))) { const x = p.x + (this.rnd() - 0.5) * 160, y = p.y + (this.rnd() - 0.5) * 160; this.tel({ k: 'circle', x, y, r: 105, dur: 1.25, f: () => { this.emit('bolt', { x, y, r: 105 }); for (const q of this.players) if (!q.st && hyp(q.x - x, q.y - y) < 113) this.harm(q, 15, 'bolt'); if (this.phase !== 'fight') return; for (const e of this.foes.slice()) if (e.hp > 0 && hyp(e.x - x, e.y - y) < 105 + e.r) this.hurt(e, 60 * D.SCALE.hp[this.n - 1] * D.SCALE.stage[this.stage], { kind: 'env' }); } }); } }
    }
    /* 救過的人在主機戰出現。老周：開場先接上斷線；小滿：第一次有人快倒下時全隊補血；阿標：用無線電回報他查到的事，不影響戰鬥 */
    allyBoss() { for (const k of this.allies) { if (k === 'doc') { this.docOn = 1; continue; } if (k === 'tech') this.later.push({ t: 6, f: () => { for (const b of this.bossL) if (b.hp > 0 && !b.stun) b.brk = Math.max(b.brk, 60); this.emit('ally', { w: k, s: 'use' }); } }); if (k === 'snitch') this.later.push({ t: 5, f: () => this.emit('ally', { w: k, s: 'use' }) }); } this.allies = []; }
    allyDoc() { if (!this.docOn || !(this.alive.some((p) => p.hp < p.maxHp * 0.4) || (this.boss && this.boss.hp > 0 && this.boss.hp < this.boss.max * 0.35))) return; this.docOn = 0; for (const p of this.players) { if (p.st) this.raise(p, 0.5); else this.heal(p, p.maxHp * 0.5); } this.emit('ally', { w: 'doc', s: 'use' }); }
    clearRoom(r) {
      if (this.deep && this.env.rooms.filter((q) => q.st < 2).length <= 1) this.later.push({ t: 1.5, f: () => this.emit('deep', { i: 4 }) });
      const more = this.endJob();
      r.st = 2; this.room = null; for (const d of this.env.doors) if (d.room === r.id) T.shutDoor(this.env, d, 0); this.bul = []; this.flowT = 0; const c = D.CONTRACTS[this.contract]; this.emit('clear', {});
      for (const p of this.players) {
        if (p.st) { p.st = 0; p.hp = p.maxHp * 0.4; p.inv = 1; } this.heal(p, p.maxHp * 0.12); this.earn(p, 14); p.pend += 1 + ((c && c.extra) || 0) + (r.rw === 'elite' ? 1 : 0) + more;
        if (r.rw === 'spring') { this.heal(p, p.maxHp * 0.45); p.dist = p.floor; } if (r.rw === 'vault') this.earn(p, 60);
        if (r.rw === 'forge') { const o = Object.values(this.owned(p)).filter((q) => q.lv < D.MAXLV); if (o.length) { const q = this.pick(o); q.ref.lv++; this.refresh(p); this.emit('lvup', { p: p.idx, id: q.ref.id, lv: q.ref.lv }); } }
        if (!p.quick) this.makeQuick(p);
      }
      this.dirty(); this.autoBots();
    }

    /* ---------- 即時選晶片：清完房間跳出來，按 1、2、3 ---------- */
    freeSlot(p, id) { const ty = []; p.skills.forEach((s, i) => s.chips.forEach((c, j) => { if (!c) ty.push([D.SKILLS[s.id].type === 'field' ? 0 : 1, i, j]); })); if (!ty.length) return null; const shotFirst = ['pierce', 'seek', 'exec'].includes(id); ty.sort((a, b) => (shotFirst ? b[0] - a[0] : a[0] - b[0])); return ty[0]; }
    makeQuick(p) {
      const own = this.owned(p), L = []; for (const id in own) if (own[id].lv < D.MAXLV) L.push([{ t: 'up', id, lv: own[id].lv + 1, s: own[id].s, c: own[id].c }, 3.2]);
      if (this.freeSlot(p)) for (const id of p.poolC) if (!own[id]) { const q = this.freeSlot(p, id); L.push([{ t: 'new', id, lv: 1, s: q[1], c: q[2] }, D.CHIPS[id].own ? 3 : 1.5]); }
      const o = []; while (o.length < 3 && L.length) { let r = this.rnd() * L.reduce((a, q) => a + q[1], 0), i = 0; for (; i < L.length - 1; i++) if ((r -= L[i][1]) <= 0) break; o.push(L.splice(i, 1)[0][0]); }
      if (o.length < 3) o.push({ t: 'heal' }); if (o.length < 3) o.push({ t: 'cred' }); p.quick = o;
    }
    takeQuick(p, i) {
      const q = p.quick && p.quick[i]; if (!q) return false; if (q.t === 'heal') this.heal(p, p.maxHp * 0.4); else if (q.t === 'cred') this.earn(p, 45); else if (q.t === 'up') { const o = this.owned(p)[q.id]; if (o) { o.ref.lv = Math.min(D.MAXLV, o.ref.lv + 1); this.emit('lvup', { p: p.idx, id: q.id, lv: o.ref.lv }); } } else { const f = this.freeSlot(p, q.id); if (!f) return false; p.skills[f[1]].chips[f[2]] = { id: q.id, lv: 1 }; this.emit('lvup', { p: p.idx, id: q.id, lv: 1 }); }
      p.pend--; p.quick = null; if (p.pend > 0) this.makeQuick(p); this.refresh(p); this.dirty(); return true;
    }

    /* ---------- 一區結束：獎勵、診所、委託 ---------- */
    wipe() { this.haz = []; this.shots = []; this.bul = []; this.tels = []; this.beams = []; this.fields = []; this.links = []; this.waves = []; this.pulls = []; this.later = []; for (const p of this.players) { if (p.st) { p.st = 0; p.hp = p.maxHp * 0.4; } p.ramp = 0; p.own = 0; p.dist = p.floor; p.hold = 0; p.holdOn = null; } }
    endStage() {
      const S = D.ROUTE[this.stage]; this.wipe(); if (S.boss) { this.beaten.push(this.god); for (const p of this.players) { this.earn(p, 50); this.heal(p, p.maxHp * 0.3); } } else this.maps++;
      for (const p of this.players) { let g = 40; while (p.pend > 0 && g--) { if (!p.quick) this.makeQuick(p); this.takeQuick(p, 0); } p.quick = null; } // 沒選的自動拿第一張
      if (S.end === 'win') { this.wonAt = this.secs; if (this.canDeep) { this.ballot('door'); return; } this.finish('win'); return; } // 到這裡就算通關，時間也停在這裡
      if (S.end === 'deep') { this.contract = 'clean'; this.goNext(); return; } if (S.end === 'zero') { this.ballot('fate'); return; }
      if (S.end === 'shop') this.toShop(); else { this.phase = 'reward'; for (const p of this.players) { p.done = false; this.makeOffer(p, S.end); } } this.emit('done', {}); this.dirty(); this.autoBots();
    }
    makeOffer(p, kind) {
      p.offer = null; if (kind === 'fuse') p.offer = { kind, ids: this.fuseOffer(p) }; else if (kind === 'relic') { const l = p.poolT.filter((k) => !p.rel[k]); p.offer = { kind, ids: this.sample(l, 3) }; } else if (kind === 'skill') p.offer = { kind, ids: this.sample(p.poolS.filter((s) => !p.skills.some((q) => q.id === s)), 3) };
      else { const o = this.owned(p), l = Object.keys(o).filter((k) => o[k].lv < D.MAXLV); p.offer = l.length ? { kind: 'refine', ids: this.sample(l, 3) } : { kind: 'relic', ids: this.sample(p.poolT.filter((k) => !p.rel[k]), 3) }; }
      if (!p.offer.ids.length) this.nextOffer(p, kind);
    }
    nextOffer(p, kind) { // 關掉主機後：先拿零件，再選融合
      p.offer = null; if (D.ROUTE[this.stage].boss && kind !== 'fuse') this.makeOffer(p, 'fuse'); else p.done = true;
    }
    toShop() { this.phase = 'shop'; for (const p of this.players) { p.done = false; p.offer = null; p.shop = this.sample(p.poolI.filter((k) => !p.imps[k]), 3); p.learn = this.sample(p.poolS.filter((s) => !p.skills.some((q) => q.id === s)), 1)[0] || null; p.forge = 0; } }
    /* ---------- 隱藏關：六台主機都關過（含這一輪），打完第 8 站投票要不要往下走；打倒零號再投票選結局 ---------- */
    get canDeep() { return this.kind !== 'lab' && D.SIX.every((k) => this.have.includes(k) || this.beaten.includes(k)); }
    ballot(k) { this.phase = k; this.offers = VOTE[k]; for (const p of this.players) { p.voted = null; p.done = false; p.quick = null; } this.emit('done', {}); this.dirty(); this.autoBots(); }
    tally() { // 票多的成立，平手聽房主的
      const hum = this.players.filter((p) => !p.bot), L = hum.length ? hum : this.players; if (!L.every((p) => p.voted)) return; const [a, b] = this.offers, n = (k) => L.filter((p) => p.voted === k).length, r = n(a) === n(b) ? L[0].voted : n(a) > n(b) ? a : b;
      if (this.phase === 'fate') { this.fate = r; this.finish('win'); return; } if (r === 'home') { this.finish('win'); return; }
      this.deep = 1; for (const p of this.players) { if (p.st) this.raise(p, 1); p.hp = p.maxHp; p.dist = p.floor; } this.path = { m: 'deep', ev: null, f: ['spring', 'forge'] }; this.paths = null; this.contract = 'clean'; this.phase = 'shop'; this.goNext(); this.later.push({ t: 2, f: () => this.emit('deep', { i: 0 }) });
    }
    advance() {
      const S = D.ROUTE[this.stage], N = D.ROUTE[this.stage + 1]; if (N.boss) { this.contract = 'clean'; this.goNext(); return; }
      this.phase = 'contract'; const [a, b] = this.sample(Object.keys(D.CONTRACTS).filter((k) => k !== 'clean'), 2); this.offers = ['clean', a, b]; this.makePaths(); for (const p of this.players) { p.voted = null; p.done = false; } void S; this.dirty(); this.autoBots(); if (!this.hasHuman()) { for (const p of this.players) p.voted = 'clean'; this.checkDone(); }
    }
    goNext() { this.stage++; if (this.phase === 'contract' && this.paths) this.path = this.paths[this.contract]; this.paths = null; for (const p of this.players) { if (this.contract === 'clean') this.heal(p, p.maxHp * 0.25); const c = D.CONTRACTS[this.contract]; if (c && c.cred) this.earn(p, c.cred); } this.startStage(); }
    finish(w) { if (this.deep && w === 'lose') { w = 'win'; this.fate = 'fell'; } /* 在隱藏關倒下，這一輪還是通關 */ this.over = w; this.phase = 'over'; this.emit('over', { w }); this.dirty(); }
    checkDone() {
      if (VOTE[this.phase]) { this.tally(); return; } const hum = this.players.filter((p) => !p.bot); if (this.phase === 'reward' || this.phase === 'shop') { if (this.players.every((p) => p.done)) this.advance(); } else if (this.phase === 'contract' && (hum.length ? hum : this.players).every((p) => p.voted)) { const v = {}; (hum.length ? hum : this.players).forEach((p) => { v[p.voted] = (v[p.voted] || 0) + 1; }); const m = Math.max(...Object.values(v)); this.contract = this.pick(Object.keys(v).filter((k) => v[k] === m)); this.emit('signed', { c: this.contract }); this.goNext(); }
    }
    full(p) { const o = Object.values(this.owned(p)); return o.length > 0 && o.every((c) => c.lv >= D.MAXLV); } // 身上的晶片全部滿級
    forgeCost(p) { return 45 + p.forge * 25; }
    command(i, m0) { // 客人送來的東西一律不信：插槽只收 0～2、欄位只收 0 或 1、名稱只收文字，其他當作沒填
      const p = this.players[i]; if (!p || !m0 || typeof m0 !== 'object') return false; const N = (v, a) => (Number.isInteger(v) && v >= 0 && v <= a ? v : -1), m = { cmd: m0.cmd, id: typeof m0.id === 'string' ? m0.id : '', i: N(m0.i, 9), s: N(m0.s, 2), s2: N(m0.s2, 2), c: N(m0.c, 1), c2: N(m0.c2, 1) };
      const sk = p.skills[m.s], ok = () => { this.refresh(p); this.dirty(); this.checkDone(); return true; };
      switch (m.cmd) {
        case 'seen': if (!this.cut || m.i !== this.cut.n) return false; p.seen = 1; return true;
        case 'quick': return this.phase === 'fight' && m.i >= 0 && this.takeQuick(p, m.i);
        case 'roll': if (p.roll <= 0) return false; if (this.phase === 'fight' && p.quick) this.makeQuick(p); else if (this.phase === 'reward' && p.offer && !p.done) this.makeOffer(p, p.offer.kind); else return false; p.roll--; this.dirty(); return true;
        case 'take': {
          if (this.phase !== 'reward' || !p.offer || p.done || !p.offer.ids.includes(m.id)) return false; const k = p.offer.kind;
          if (k === 'skill') { if (p.skills.length < 3) p.skills.push({ id: m.id, chips: [null, null], cd: 0, max: 1 }); else { if (!sk) return false; sk.id = m.id; } } else if (k === 'fuse') p.fuse = m.id; else if (k === 'relic') p.rel[m.id] = 1; else { const o = this.owned(p)[m.id]; if (!o) return false; o.ref.lv = Math.min(D.MAXLV, o.ref.lv + 2); }
          this.nextOffer(p, k); return ok();
        }
        case 'skip': if (this.phase !== 'reward' || p.done) return false; { const k = p.offer && p.offer.kind; if (k !== 'fuse') this.earn(p, 35); this.nextOffer(p, k); } return ok();
        case 'swap': { if (this.phase === 'fight') return false; const b = p.skills[m.s2]; if (!sk || !b || m.c < 0 || m.c2 < 0) return false; const t = sk.chips[m.c]; sk.chips[m.c] = b.chips[m.c2]; b.chips[m.c2] = t; return ok(); }
        case 'vote': if ((this.phase !== 'contract' && !VOTE[this.phase]) || !this.offers.includes(m.id)) return false; p.voted = m.id; return ok();
        case 'imp': { const I = Object.hasOwn(D.IMPLANTS, m.id) && D.IMPLANTS[m.id]; if (this.phase !== 'shop' || !I || !p.shop.includes(m.id) || p.cred < I.cost) return false; p.cred -= I.cost; p.imps[m.id] = 1; p.shop = p.shop.filter((k) => k !== m.id); return ok(); }
        case 'learn': { if (this.phase !== 'shop' || !p.learn || m.id !== p.learn || p.cred < D.LEARN) return false; if (p.skills.length < 3) p.skills.push({ id: m.id, chips: [null, null], cd: 0, max: 1 }); else { if (!sk) return false; sk.id = m.id; sk.cd = 0; } p.cred -= D.LEARN; p.learn = null; return ok(); }
        case 'heal': if (this.phase !== 'shop' || p.cred < 30 || p.hp >= p.maxHp) return false; p.cred -= 30; p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.45); return ok();
        case 'organ': if (this.phase !== 'shop' || p.organ >= 3) return false; p.organ++; p.organHp += Math.round(D.ROLES[p.role].hp * 0.15); p.cred += 60; return ok();
        case 'forge': { const o = this.owned(p)[m.id], c = this.forgeCost(p); if (this.phase !== 'shop' || !o || o.lv >= D.MAXLV || p.cred < c) return false; p.cred -= c; p.forge++; o.ref.lv++; return ok(); }
        case 'over': { const k = m.id === 'hp' || m.id === 'spd' ? m.id : ''; if (this.phase !== 'shop' || !k || !this.full(p) || p.over[k] >= D.OVER.max || p.cred < D.OVER.cost) return false; p.cred -= D.OVER.cost; p.over[k]++; return ok(); }
        case 'melt': { if (this.phase !== 'shop' || !sk || m.c < 0 || !sk.chips[m.c]) return false; p.cred += 15 * sk.chips[m.c].lv; sk.chips[m.c] = null; return ok(); }
        case 'done': if (this.phase !== 'shop') return false; p.done = !p.done; return ok();
      }
      return false;
    }
    autoBots() {
      if (VOTE[this.phase]) { for (const p of this.players) if (p.bot) p.voted = this.offers[this.phase === 'door' ? (this.godown ? 1 : 0) : p.idx % 2]; if (!this.hasHuman()) this.tally(); return; }
      for (const p of this.players) if (p.bot) {
        const i = p.idx; if (this.phase === 'fight') { let g = 12; while (p.quick && g--) this.takeQuick(p, this.botPick(p)); } else if (this.phase === 'reward') { for (let g = 3; g-- && this.phase === 'reward' && !p.done && p.offer;) { const f = p.offer.kind === 'fuse' ? this.pick(p.offer.ids) : p.offer.kind === 'skill' && p.offer.ids.find((k) => D.SKILLS[k].type === 'field'); if (p.offer.kind === 'skill' && p.skills.length >= 3) this.command(i, { cmd: 'skip' }); else this.command(i, { cmd: 'take', id: f || p.offer.ids[0] }); } } else if (this.phase === 'shop' && !p.done) { if (p.skills.length < 3 && p.learn) this.command(i, { cmd: 'learn', id: p.learn }); if (p.hp < p.maxHp * 0.55) this.command(i, { cmd: 'heal' }); for (const k of p.shop.slice()) if (p.floor < 42) this.command(i, { cmd: 'imp', id: k }); let g = 6; while (g--) { const o = Object.keys(this.owned(p)).filter((k) => this.owned(p)[k].lv < D.MAXLV); if (!o.length || !this.command(i, { cmd: 'forge', id: this.pick(o) })) break; } if (this.phase === 'shop' && !p.done) { for (const k of ['hp', 'spd', 'hp', 'spd', 'hp', 'spd']) if (this.full(p) && p.cred >= D.OVER.cost) this.command(i, { cmd: 'over', id: k }); this.command(i, { cmd: 'done' }); } }
      }
    }
    botPick(p) { const q = p.quick; let b = 0, v = -1; q.forEach((o, i) => { const s = o.t === 'new' ? 2.2 : o.t === 'up' ? 1.6 + o.lv * 0.25 : p.hp < p.maxHp * 0.4 && o.t === 'heal' ? 3 : 0.5; const r = s + this.rnd(); if (r > v) { v = r; b = i; } }); return b; }
    toBot(i, bot) { const p = this.players[i]; p.bot = bot; this.dirty(); if (bot) { this.autoBots(); this.checkDone(); } }

    /* ---------- 生成敵人 ---------- */
    spot(far) { const r = this.room || this.env.rooms[0]; let x = 0, y = 0; for (let i = 0; i < 40; i++) { x = (r.c + 0.6 + this.rnd() * (r.w - 1.2)) * CELL; y = (r.r + 0.6 + this.rnd() * (r.h - 1.2)) * CELL; if (T.walkAt(this.env, x, y) && this.players.every((p) => p.st === 2 || hyp(p.x - x, p.y - y) > (far || 260) - i * 3) && T.walkAt(this.env, x + 18, y + 18) && T.walkAt(this.env, x - 18, y - 18)) { const f = this.flows.find(Boolean); if (!f || f[Math.floor(y / CELL) * this.env.cols + Math.floor(x / CELL)] >= 0) return { x, y }; } } const p = this.alive[0] || this.players[0]; return { x: p.x, y: p.y }; }
    warp(k, x, y, f) { if (x == null) ({ x, y } = this.spot()); const F = D.FOES[k]; this.tel({ k: 'warp', x, y, r: F.r * 1.7, dur: 0.75, f: () => { const e = this.addFoe(k, x, y); if (f) f(e); } }); }
    addFoe(k, x, y) {
      const F = D.FOES[k], i = this.n - 1, g = this.ramped('hp'); let hp = F.hp * g; if (boss(k)) hp *= D.SCALE.boss[i]; else if (F.fix) hp *= D.SCALE.boss[i] * 0.8 * (D.ROUTE[this.stage].boss || 1); else hp *= D.SCALE.hp[i] * D.SCALE.stage[this.stage] * (F.elite === 1 ? 0.7 + 0.2 * this.n : 1);
      const e = { id: this.nid++, ty: D.FO.indexOf(k), k, x, y, vx: 0, vy: 0, kx: 0, ky: 0, face: Math.PI / 2, r: F.r, hp, max: hp, chill: 0, frz: 0, burn: 0, rot: 0, wet: 0, tag: 0, fear: 0, stun: 0, act: '', at: 0.5 + this.rnd(), w: 0, flash: 0, seed: this.rnd(), tgt: null, brk: 0, lt: this.rnd() * 0.2, see: false, v: 0 }; this.foes.push(e); return e;
    }
    tel(o) { const t = Object.assign({ id: this.nid++, t: 0, x: 0, y: 0, a: 0, l: 0, r: 0 }, o); this.tels.push(t); return t; }

    /* ---------- 玩家：受傷、失控、救援 ---------- */
    mult(p) {
      let m = (p.bot && this.hasHuman() ? D.AI_DMG : 1) * (1 + 0.04 * p.up.dmg); if (p.dist >= 50) m *= p.role === 'mask' ? 1.6 : 1.3; if (p.ramp > 0) m *= p.own ? 2 : 1.8; if (p.sync > 0) m *= 1.3; if (p.rel.fuse && p.dist >= 70) m *= 1.35; if (p.rel.ledger) m *= 1 + Math.min(0.4, (p.cred / 20) * 0.015); return m;
    }
    addDist(p, v) { if (p.ramp > 0 || p.st) return; p.dist = Math.min(100, p.dist + v); if (p.dist >= 100) { p.ramp = 6; p.own = 0; p.s.ramp++; p.hold = 0; this.emit('ramp', { p: p.idx, x: p.x, y: p.y }); } }
    endRamp(p, by) {
      const own = p.own; p.ramp = 0; p.own = 0; p.dist = Math.min(80, Math.max(p.floor, 25)); p.inv = 1; if (own) { this.emit('rampEnd', { p: p.idx, x: p.x, y: p.y }); return; }
      if (by) { by.s.save++; this.addDist(by, 14); p.sync = by.sync = 6; by.inv = Math.max(by.inv, 0.6); for (const e of this.foes) { const d = hyp(e.x - p.x, e.y - p.y); if (d < 230) { this.hurt(e, 45 * D.SCALE.stage[this.stage], { o: by, kind: 'pulse' }); this.push(e, p.x, p.y, 620); } } this.bul = this.bul.filter((b) => hyp(b.x - p.x, b.y - p.y) > 260); this.emit('save', { p: p.idx, by: by.idx, x: p.x, y: p.y }); } else { this.harm(p, p.maxHp * 0.2, 'backlash'); this.emit('rampEnd', { p: p.idx, x: p.x, y: p.y }); }
    }
    harm(p, dmg, why, src) {
      if (p.st || this.phase !== 'fight' || (p.inv > 0 && why !== 'backlash') || (why === 'touch' && p.role === 'claw')) return false;
      if (why !== 'friend' && why !== 'backlash') { dmg *= this.soft() * (this.contract === 'thin' ? 1.3 : 1) * this.ramped('dmg') * (1 + this.stage * 0.035) * (src && src.rotT > 0 ? (src.rotA ? 1 - 0.035 * src.rotL : 1 - 0.02 * src.rotL) : 1); if (this.players.some((q) => q.role === 'guard' && !q.st && q !== p && hyp(q.x - p.x, q.y - p.y) < 280) || p.role === 'guard') dmg *= 0.82; if (this.fields.some((f) => f.dome && !f.st && hyp(f.x - p.x, f.y - p.y) < f.r)) dmg *= 0.5; if (this.hell && !src && HURTS[why]) dmg *= this.n > 1 ? D.HELL.team : D.HELL.solo; }
      if (p.ramp > 0) dmg *= 0.5; const a = Math.min(p.arm, dmg); p.arm -= a; p.hp -= dmg - a; if (why === 'friend') p.hp = Math.max(1, p.hp); else { p.inv = 0.45; if (!p.own) this.addDist(p, (dmg - a) * 0.2); }
      this.emit('hurt', { p: p.idx, d: Math.round(dmg), x: p.x, y: p.y, w: why === 'friend' || why === 'gas' || why === 'fire' || why === 'ice' || why === 'court' ? 1 : 0, a: a > 0 ? 1 : 0 });
      if (p.hp <= 0) { if (p.solo || p.page || p.life) { if (p.solo) p.solo = 0; else if (p.page) p.page = 0; else p.life = 0; p.hp = p.maxHp * 0.45; p.inv = 2; this.bul = this.bul.filter((b) => hyp(b.x - p.x, b.y - p.y) > 300); this.emit('revive', { p: p.idx, x: p.x, y: p.y }); return true; } p.hp = 0; p.st = 1; p.bleed = 28; p.ramp = 0; p.own = 0; p.s.down++; p.hold = 0; this.emit('down', { p: p.idx, x: p.x, y: p.y }); if (!this.alive.length) this.finish('lose'); }
      return true;
    }
    sting(p, d, why) { const v = p.inv; if (this.harm(p, d, why)) p.inv = v; } // 持續傷害：不會順便給無敵時間
    heal(p, v) { if (p.st || v <= 0) return; p.hp = Math.min(p.maxHp, p.hp + v); }
    armK(p) { return D.ARMOR.base + D.ARMOR.per * p.up.arm; } // 護甲上限打幾折
    armor(p, v, cap) { cap *= this.armK(p); if (!p.st && p.arm < cap) p.arm = Math.min(cap, p.arm + v); }

    /* ---------- 射擊與蓋章 ---------- */
    fireShot(p, o, ang, chips) {
      const wob = p && p.dist >= 50 && !p.own ? (this.rnd() - 0.5) * 0.14 : 0;
      const s = { id: this.nid++, ki: KINDS.indexOf(o.k), k: o.k, x: o.x, y: o.y, a: ang + wob, spd: o.spd, r: o.r, dmg: o.dmg * (p ? this.mult(p) : 1), life: o.life, max: o.life, pierce: o.pierce || 0, turn: o.turn || 0, o: p ? p.idx : -1, n: 0, mt: 0, chips: {}, aw: 0, m: 0, spl: 0, hit: new Set(), seen: new Set(), wild: p && p.ramp > 0 && !p.own, push: o.push || 0, ret: false, bn: o.bn || 0, fz: o.fz || 0, back: 0 };
      this.shots.push(s); if (chips) for (const c of chips) if (c) this.stamp(s, c.id, c.lv, c.lv >= D.MAXLV); return s;
    }
    stamp(s, c, e, aw) {
      const i = D.CH.indexOf(c), old = s.chips[c] || 0, v = Math.min(8, Math.max(old, e) + 0.3 * Math.min(old, e)); s.m |= 1 << i; if (aw) s.aw |= 1 << i; s.chips[c] = v;
      if (c === 'split') { if (s.spl >= 2 || this.shots.length > 380 || s.k === 'mini') return; s.spl++; const five = aw && s.spl === 1; s.dmg *= D.split(e) * (five ? D.TUNE.five : 1); for (const q of five ? [-2, -1, 1, 2] : [-1, 1]) { const t = Object.assign({}, s, { id: this.nid++, a: s.a + q * (s.k === 'blade' ? 0.32 : five ? 0.12 : 0.17), chips: Object.assign({}, s.chips), hit: new Set(s.hit), seen: new Set(s.seen) }); this.shots.push(t); } } else if (old) { if (c === 'amp') s.dmg *= 1.08; } else if (c === 'amp') { s.dmg *= 1.18 + 0.08 * e; s.r *= aw ? 1.6 : 1.22; } else if (c === 'seek') { s.turn = Math.max(s.turn, 2.2 + 0.7 * e); s.dmg *= 1 + 0.05 * e; if (aw) s.pierce += 2; } else if (c === 'pierce') s.pierce += 1 + Math.floor(e / 2); else if (c === 'ebb') s.back = aw ? 2 : 1;
    }
    // 力場被借用會退冷卻。以前沒有上限，力場越多退越快，最後疊出幾十座。現在每座最多退 2 秒，每個技能每次施放最多退掉三成半
    refund(f, p, v, key) {
      const R = f.rf || (f.rf = {}); v = Math.min(v, D.STACK.back - (R[key] || 0)); if (v <= 0) return; R[key] = (R[key] || 0) + v;
      for (const q of p.skills) { const k = Math.min(v, q.cd, q.max * D.STACK.part - (q.rf || 0)); if (k > 0) { q.cd -= k; q.rf = (q.rf || 0) + k; } }
    }
    regen(f) { let v = this.players[f.o].role === 'tide' ? 0.7 : 0; for (const c of f.chips) if (c && (c.id === 'leech' || c.id === 'mend')) v += 0.7 + 0.45 * c.lv; return v; }
    covers(f, q) { return f.k === 'wall' ? hyp(q.x - f.x, q.y - f.y) < f.r : f.hw ? inLane(f, q.x, q.y, 14) : hyp(q.x - f.x, q.y - f.y) < f.r + 12; }
    imprint(s, f) {
      s.seen.add(f.id); if (s.n >= 10) return; const own = this.players[f.o], mate = f.o !== s.o || this.n === 1; s.n++; if (mate) s.mt++; const p = this.players[s.o];
      s.dmg *= s.n > 6 ? 1.02 : mate ? 1.12 : 1.05; if (mate && own.role === 'ferry') s.dmg *= 1.12; if (f.k === 'lane' || f.k === 'ferryman') { s.spd *= 1.18; s.life += 0.25; } if (s.aw & (1 << D.CH.indexOf('guide'))) s.spd *= 1.08;
      this.emit('pass', { x: s.x, y: s.y, n: s.n, mt: mate ? 1 : 0, o: s.o, m: f.m }); f.hot = 0.12;
      if (p) { p.s.pass++; p.s.maxPass = Math.max(p.s.maxPass, s.n); if (mate) p.s.mate++; if (s.k !== 'turret' && s.k !== 'mini') this.charge(p, mate ? 0.17 : 0.07); }
      if (own && mate) { own.s.given++; this.charge(own, 0.06); this.refund(f, own, 0.025, 'r'); if (p && p.rel.bell) this.refund(f, p, 0.02, 'b' + p.idx); }
      for (const c of f.chips) if (c) this.stamp(s, c.id, c.lv * (mate ? MATE : 1), c.lv >= D.MAXLV);
    }
    charge(p, v) { if (p.ultQ > 0) return; p.ult = Math.min(p.fuse ? 200 : 100, p.ult + v * (1 + 0.1 * p.up.ult) * (p.imps.coil ? 1.4 : 1)); }
    reach(p, L) { const dx = Math.cos(p.aim), dy = Math.sin(p.aim); let l = clamp(hyp(p.inp.ax - p.x, p.inp.ay - p.y), 40, L); while (l > 40 && T.solidAt(this.env, p.x + dx * l, p.y + dy * l)) l -= 18; return l; }
    addField(p, id, o) { const f = Object.assign({ id: this.nid++, k: id, ki: D.SK.indexOf(id), o: p.idx, a: p.aim, r: 100, hw: 0, m: 0, st: 0, tick: 0, hot: 0, hp: 0, cd: 0 }, o); f.T = f.t; for (const c of f.chips) if (c) f.m |= 1 << D.CH.indexOf(c.id); this.fields.push(f); if (p.rel.drum) p.drumT = 3; return f; }
    cast(p, i, free) {
      const s = p.skills[i], K = D.SKILLS[s.id], dx = Math.cos(p.aim), dy = Math.sin(p.aim), ch = s.chips; let x = p.x + dx * 24, y = p.y + dy * 24; if (T.solidAt(this.env, x, y)) { x = p.x; y = p.y; }
      if (!free) { s.rf = 0; s.cd = s.max = K.cd * (1 - 0.03 * p.up.cd) * (p.ramp > 0 ? (p.own ? 0.22 : 0.35) : 1) * (K.type === 'field' && p.rel.bolt ? 0.75 : 1); if (!p.own) this.addDist(p, K.type === 'shot' ? 8 : 6); } this.emit('cast', { p: p.idx, s: s.id, x, y, a: p.aim }); const lv = 1 + this.stage * 0.03;
      if (K.type === 'shot') {
        const go = () => {
          if (s.id === 'leap') { this.leap(p, s, (46 + this.stage * 6) * lv); return; } if (s.id === 'hook') { this.hook(p, s, 44 * lv); return; } if (s.id === 'rail') this.fireShot(p, { k: 'rail', x, y, spd: 2300, r: 11, dmg: 62 * lv, life: 0.62, pierce: 99 }, p.aim, ch); else if (s.id === 'swarm') for (let j = 0; j < 6; j++) this.fireShot(p, { k: 'swarm', x, y, spd: 520, r: 7, dmg: 17 * lv, life: 1.7, turn: 4.2 }, p.aim + (j - 2.5) * 0.24, ch); else if (s.id === 'blade') this.fireShot(p, { k: 'blade', x, y, spd: 760, r: 24, dmg: 38 * lv, life: 1.5, pierce: 99 }, p.aim, ch);
          else if (s.id === 'burst') { for (let j = 0; j < 9; j++) this.fireShot(p, { k: 'burst', x, y, spd: 900 + this.rnd() * 160, r: 6, dmg: 12 * lv, life: 0.34, push: 280 }, p.aim + (j - 4) * 0.085, ch); p.vx -= dx * 260; p.vy -= dy * 260; } else if (s.id === 'disc') for (let j = 0; j < 3; j++) this.fireShot(p, { k: 'disc', x, y, spd: 640, r: 12, dmg: 21 * lv, life: 2.6, pierce: 3, bn: 6 }, p.aim + (j - 1) * 0.28, ch); else if (s.id === 'arc') { const L = clamp(hyp(p.inp.ax - p.x, p.inp.ay - p.y), 60, 640); this.fireShot(p, { k: 'arc', x, y, spd: 620, r: 10, dmg: 58 * lv, life: L / 620, fz: 1 }, p.aim, ch); }
        }; go(); if (p.rel.shard && this.rnd() < 0.3) this.later.push({ t: 0.14, f: () => { if (!p.st) { const a = p.aim; go(); p.aim = a; } } }); return;
      }
      const amp = ch.find((c) => c && c.id === 'amp'), sp = ch.find((c) => c && c.id === 'split'), bigr = (amp ? 1.12 + 0.05 * amp.lv : 1) * (p.imps.spine ? 1.12 : 1), t = K.dur * (sp ? 1.1 + 0.06 * sp.lv : 1) * (p.imps.spine ? 1.5 : 1) * (1 + 0.07 * p.up.field), L = this.reach(p, 520), at = { x: p.x + dx * L, y: p.y + dy * L }, c = ch.slice();
      const mineF = this.fields.filter((f) => f.cs && !f.st && f.o === p.idx && f.k === s.id && f.t > 0.05); for (const f of mineF.slice(0, Math.max(0, mineF.length - D.STACK.max + 1))) f.t = 0.05; // 同一個技能最多同時三座，再放就收掉最舊的
      const nf = this.nid;
      if (s.id === 'zone') this.addField(p, 'zone', { ...at, r: 125 * bigr, t, chips: c }); else if (s.id === 'hole') this.addField(p, 'hole', { ...at, r: 95 * bigr, t, chips: c }); else if (s.id === 'wall') this.addField(p, 'wall', { x: p.x + dx * 95, y: p.y + dy * 95, r: 130 * bigr, t, chips: c }); else if (s.id === 'ward') this.addField(p, 'ward', { x: p.x, y: p.y, r: 92 * bigr, t, chips: c }); else if (s.id === 'lane') this.addField(p, 'lane', { x: p.x + dx * 260, y: p.y + dy * 260, r: 230 * bigr, hw: 58 * bigr, t, chips: c }); else if (s.id === 'totem') { const q = this.reach(p, 260); this.addField(p, 'totem', { x: p.x + dx * q, y: p.y + dy * q, r: 78 * bigr, t, chips: c }); }
      for (const f of this.fields) if (f.id >= nf && f.o === p.idx) f.cs = 1;
    }
    /* ---------- 破拆手：人就是子彈 ---------- */
    edgePass(p, px, py) { // 自己穿過力場，刀就帶上它的晶片
      for (const f of this.fields) {
        if (f.st || !f.chips.some(Boolean) || !this.inField(px, py, p.x, p.y, f, 12)) continue; const E = p.edge || (p.edge = { chips: {}, aw: 0, m: 0, n: 0, mt: 0, ids: [], L: [] }), old = E.L.find((l) => l.id === f.id); if (old) { old.t = 5; continue; }
        const own = this.players[f.o], mate = f.o !== p.idx || this.n === 1; E.L.push({ id: f.id, chips: f.chips.filter(Boolean), mt: mate ? 1 : 0, t: 5 }); if (E.L.length > 3) E.L.shift(); this.edgeSum(p);
        f.hot = 0.12; p.s.pass++; p.s.maxPass = Math.max(p.s.maxPass, E.n); this.charge(p, mate ? 1.2 : 0.5); if (own && mate) { p.s.mate++; own.s.given++; this.charge(own, 0.5); this.refund(f, own, 0.2, 'r'); } this.emit('edge', { p: p.idx, x: p.x, y: p.y, n: E.n, m: f.m });
      }
    }
    edgeSum(p) { // 每座力場各自計時，掉了就重算刀上的晶片
      const E = p.edge; if (!E.L.length) { p.edge = null; return; } Object.assign(E, { chips: {}, aw: 0, m: 0, n: E.L.length, mt: 0, ids: E.L.map((l) => l.id) });
      for (const l of E.L) { E.mt += l.mt; for (const c of l.chips) { const i = 1 << D.CH.indexOf(c.id), e = c.lv * (l.mt ? MATE : 1), o = E.chips[c.id] || 0; E.m |= i; if (c.lv >= D.MAXLV) E.aw |= i; E.chips[c.id] = Math.min(8, Math.max(o, e) + 0.15 * Math.min(o, e)); } }
    }
    slash(p, x, y, o, chips) { // o: R 半徑、h 半角（3.2＝整圈）、dmg、cut 斬子彈、solo 只打最近的一個。回傳擊殺數
      if (p.st || this.phase !== 'fight') return 0; const E = p.edge, c = E ? Object.assign({}, E.chips) : {}; let aw = E ? E.aw : 0; for (const h of (chips || []).concat(p.buff || [])) if (h) { c[h.id] = Math.min(8, Math.max(c[h.id] || 0, h.lv)); if (h.lv >= D.MAXLV) aw |= 1 << D.CH.indexOf(h.id); }
      const A = (k) => aw & (1 << D.CH.indexOf(k)), n = E ? E.n : 0; let m = 0; for (const k in c) m |= 1 << D.CH.indexOf(k); const R = o.R * (c.amp ? (A('amp') ? 1.35 : 1.15) : 1), a = p.aim, whole = o.h > 3;
      let dmg = o.dmg * this.mult(p) * (p.rel.rope ? 1.35 : 1) * ([0.45, 0.75, 1, 1.24][Math.min(3, n)] + 0.05 * (E ? E.mt : 0)) /* 空刀很弱，帶越多力場越痛 */ * (c.amp ? 1.18 + 0.08 * c.amp : 1) * (c.seek ? 1 + 0.05 * c.seek : 1);
      const L = this.foes.filter((e) => { if (e.hp <= 0) return false; const d = hyp(e.x - x, e.y - y); return d < R + e.r && (whole || d < e.r + 34 || Math.abs(adiff(Math.atan2(e.y - y, e.x - x), a)) < o.h + Math.min(0.5, e.r / d)) && (big(e.k) || T.los(this.env, x, y, e.x, e.y)); }).sort((q, w) => hyp(q.x - x, q.y - y) - q.r - hyp(w.x - x, w.y - y) + w.r); if (o.solo) L.length = Math.min(1, L.length);
      const go = (k, sp, seen) => { let kill = 0; const s = { k: 'slash', x, y, a, r: 20, dmg: dmg * k, o: p.idx, n, mt: E ? E.mt : 0, chips: c, aw, m, spl: sp, hit: new Set(), seen: new Set(E ? E.ids : []), hitN: 0, push: whole ? 0 : 60, prime: L.length ? L[0].id : -1 };
        let nth = 0; for (const e of L) { if (e.hp <= 0) continue; s.dmg = dmg * k * [1, 0.8, 0.6][Math.min(2, nth++)]; if ((e.k === 'shield' || (e.k === 'gate' && !e.open)) && !n && !c.pierce && e.frz <= 0 && e.stun <= 0 && Math.abs(adiff(Math.atan2(y - e.y, x - e.x), e.face)) < 1.15) { if (!seen) this.emit('block', { x: e.x + (x - e.x) * 0.4, y: e.y + (y - e.y) * 0.4 }); continue; } s.x = e.x - Math.cos(a) * e.r * 0.5; s.y = e.y - Math.sin(a) * e.r * 0.5; this.shotHit(s, e); if (e.hp <= 0) kill++; if (this.phase !== 'fight') return kill; } return kill; };
      let kills = go(1, 0); if (this.phase !== 'fight') return kills; if (c.split) { const five = A('split') ? 4 : 2, k = D.split(c.split) * (A('split') ? D.TUNE.five * 0.75 : 0.9); for (let i = 0; i < five; i++) this.later.push({ t: 0.07 + i * 0.05, f: () => { if (!p.st) go(k, 1, 1); } }); }
      if (L.length) { this.armor(p, 0.9 * Math.min(3, L.length), 25); if (!o.free) this.charge(p, 0.25); } for (const u of this.traps) if (u.k === 'bomb' && u.s === 0 && hyp(u.x - x, u.y - y) < R) this.keg(u);
      for (const f of this.fields) if (f.st && hyp(f.x - x, f.y - y) < R + 40) { f.hp -= dmg; f.hot = 0.1; if (f.st === 1 && f.hp <= 0) { f.st = 0; f.t = f.T; this.emit('reclaim', { x: f.x, y: f.y }); } }
      const max = (o.cut || 0) + (c.rip ? Math.round((1 + c.rip) * (A('rip') ? 2 : 1)) : 0); if (max) { let q = 0; for (const b of this.bul) { if (b.dead || q >= max) continue; const d = hyp(b.x - x, b.y - y); if (d > R + 12 || (!whole && d > 40 && Math.abs(adiff(Math.atan2(b.y - y, b.x - x), a)) > o.h + 0.2)) continue; b.dead = 1; q++; if (c.rip && this.shots.length < 340) { const t = this.fireShot(null, { k: 'mini', x: b.x, y: b.y, spd: 820, r: 9, dmg: dmg * 0.4, life: 0.8, turn: 5 }, Math.atan2(-b.vy, -b.vx)); t.o = p.idx; t.n = Math.max(1, n); t.chips = Object.assign({}, c); delete t.chips.rip; delete t.chips.split; t.m = m; t.aw = aw; } } if (q) { this.bul = this.bul.filter((b) => !b.dead); this.armor(p, 0.5 * q, 30); this.charge(p, 0.12 * q); this.emit('cut', { x, y, n: q, p: p.idx }); } }
      if (c.pierce && !whole && !o.solo) { const t = this.fireShot(null, { k: 'cres', x: x + Math.cos(a) * 40, y: y + Math.sin(a) * 40, spd: 900, r: 26, dmg: dmg * (0.25 + 0.03 * c.pierce), life: 0.3 + 0.02 * c.pierce, pierce: 99 }, a); t.o = p.idx; t.n = n; t.chips = Object.assign({}, c); delete t.chips.split; t.m = m; t.aw = aw; for (const e of L) t.hit.add(e.id); }
      this.emit('slash', { p: p.idx, x, y, a, R, h: o.h, c: o.c || 0, m, n, l: L.length }); return kills;
    }
    swing(p) { // 三連斬：第三刀最大，會斬子彈
      const g = D.ROLES.claw.gun; if (p.comboT <= 0) p.combo = 0; const i = p.combo, sp = (p.imps.hand ? 1.35 : 1) * (p.ramp > 0 ? 1.7 : 1) * (p.drumT > 0 ? 1.25 : 1); p.combo = (i + 1) % 3; p.gunCd = (i === 2 ? g.gap * 1.5 : g.gap) / sp; p.comboT = 0.9; p.gunN++;
      const sk = p.edge && p.edge.chips.seek, reach = sk ? 330 : 215; let b = null, bd = reach; for (const e of this.foes) if (e.hp > 0) { const d = hyp(e.x - p.x, e.y - p.y) - e.r; if (d < bd && Math.abs(adiff(Math.atan2(e.y - p.y, e.x - p.x), p.aim)) < (sk ? 1 : 0.6) && T.los(this.env, p.x, p.y, e.x, e.y)) { bd = d; b = e; } }
      if (p.dashT <= 0) { if (b && bd > 40) { const q = Math.atan2(b.y - p.y, b.x - p.x), v = Math.min(sk ? 900 : 620, bd * 9); p.vx += Math.cos(q) * v; p.vy += Math.sin(q) * v; } else if (!b) { p.vx += Math.cos(p.aim) * 90; p.vy += Math.sin(p.aim) * 90; } }
      const dmg = g.dmg * (p.weak || 1) * (1 + this.stage * 0.42); this.slash(p, p.x, p.y, i === 2 ? { R: 158, h: 1.75, dmg: dmg * 1.7, cut: 6, c: 2 } : { R: 125, h: 1.1, dmg, c: i });
    }
    blink(p, x, y) { // 瞬移：沿路的力場都算穿過
      const n = 8, x0 = p.x, y0 = p.y; let ok = T.walkAt(this.env, x, y); for (let i = 0; !ok && i < 9; i++) { x += (x0 - x) * 0.14; y += (y0 - y) * 0.14; ok = T.walkAt(this.env, x, y); } if (!ok) { x = x0; y = y0; }
      for (let i = 1; i <= n; i++) { const qx = x0 + ((x - x0) * (i - 1)) / n, qy = y0 + ((y - y0) * (i - 1)) / n; p.x = x0 + ((x - x0) * i) / n; p.y = y0 + ((y - y0) * i) / n; this.edgePass(p, qx, qy); } p.lx = p.x; p.ly = p.y; p.vx = p.vy = 0; p.dashT = 0; p.tp = ((p.tp || 0) + 1) & 255; this.emit('blink', { p: p.idx, x: x0, y: y0, x2: p.x, y2: p.y });
    }
    leap(p, s, dmg) {
      const L = this.reach(p, 330), x0 = p.x, y0 = p.y, ch = s.chips.slice(); if (ch.some(Boolean)) this.addField(p, 'zone', { x: x0, y: y0, r: 88, t: 3.5, chips: ch }); this.blink(p, p.x + Math.cos(p.aim) * L, p.y + Math.sin(p.aim) * L); p.inv = Math.max(p.inv, 0.35);
      const k = this.slash(p, p.x, p.y, { R: 150, h: 3.2, dmg, cut: 10, c: 3 }, ch); if (k) s.cd *= 0.5;
    }
    hook(p, s, dmg) {
      let b = null, bs = 1e9; for (const e of this.foes) if (e.hp > 0) { const d = hyp(e.x - p.x, e.y - p.y), da = Math.abs(adiff(Math.atan2(e.y - p.y, e.x - p.x), p.aim)); if (d - e.r > 520 || da > 0.3 + e.r / d || !T.los(this.env, p.x, p.y, e.x, e.y)) continue; const v = da * 500 + d * 0.5; if (v < bs) { bs = v; b = e; } }
      if (!b) { const L = this.reach(p, 260); this.blink(p, p.x + Math.cos(p.aim) * L, p.y + Math.sin(p.aim) * L); p.inv = Math.max(p.inv, 0.2); return; }
      const a = Math.atan2(b.y - p.y, b.x - p.x); p.aim = a; this.emit('hook', { p: p.idx, x: p.x, y: p.y, x2: b.x, y2: b.y });
      if (big(b.k) || D.FOES[b.k].fix) { const d = hyp(b.x - p.x, b.y - p.y) - b.r - 48; if (d > 0) this.blink(p, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d); p.inv = Math.max(p.inv, 0.3); } else { b.x = p.x + Math.cos(a) * (b.r + 46); b.y = p.y + Math.sin(a) * (b.r + 46); b.kx = b.ky = 0; b.daze = Math.max(b.daze || 0, 0.9); }
      p.aim = a; this.slash(p, p.x, p.y, { R: 130, h: 1.2, dmg, c: 1 }, s.chips); p.gunCd = Math.min(p.gunCd, 0.08);
    }
    execute(p, dmg) { // 斷線處刑
      const n = 7 + 2 * Math.min(5, this.fields.filter((f) => !f.st).length), seen = {}; p.cutT = this.t + n * 0.12 + 0.1; p.ultQ = 3; p.inv = Math.max(p.inv, n * 0.12 + 0.4);
      for (let i = 0; i < n; i++) this.later.push({ t: 0.12 * i, f: () => { if (p.st || this.phase !== 'fight') return; const l = this.foes.filter((e) => e.hp > 0 && hyp(e.x - p.x, e.y - p.y) < 720 && (!this.room || this.inRoom(this.room, e))).sort((q, w) => (seen[q.id] || 0) * 400 + hyp(q.x - p.x, q.y - p.y) - (seen[w.id] || 0) * 400 - hyp(w.x - p.x, w.y - p.y)), e = l[0]; if (!e) return; seen[e.id] = (seen[e.id] || 0) + 1;
        const a = this.rnd() * TAU, d = e.r + 44; for (let j = 0; j < 8; j++) { const q = a + j * 0.785, x = e.x + Math.cos(q) * d, y = e.y + Math.sin(q) * d; if (T.walkAt(this.env, x, y)) { this.blink(p, x, y); break; } } p.aim = Math.atan2(e.y - p.y, e.x - p.x); this.slash(p, p.x, p.y, { R: 135, h: 3.2, dmg, cut: 8, c: 4, free: 1 }); } });
    }
    /* ---------- 融合大招 ---------- */
    fuseChips(p, id) { // 兩招身上的晶片合在一起，重複的留等級高的
      const [a, b] = id.split('+'), c = {}; for (const s of p.skills) if (s.id === a || s.id === b) for (const h of s.chips) if (h && (!c[h.id] || c[h.id].lv < h.lv)) c[h.id] = h; return Object.values(c);
    }
    castFuse(p) {
      const id = p.fuse, [a, b] = id.split('+'), dx = Math.cos(p.aim), dy = Math.sin(p.aim), ch = this.fuseChips(p, id), t = 5.5, put = (k, o) => this.addField(p, k, Object.assign({ t, chips: ch.slice(), fus: 1 }, o)); p.ult = 0; p.ultQ = 6; p.s.ults++; p.s.fus++;
      this.emit('fuse', { p: p.idx, id, x: p.x, y: p.y, a: p.aim }); let L; const at = (n) => { const l = this.reach(p, n); return { x: p.x + dx * l, y: p.y + dy * l }; };
      if (a === 'zone') L = [put('zone', { ...at(520), r: 205 })]; else if (a === 'hole') L = [put('hole', { ...at(520), r: 140, t: 5 })];
      else if (a === 'ward') { L = [put('ward', { x: p.x, y: p.y, r: 165 })]; this.bul = this.bul.filter((q) => hyp(q.x - p.x, q.y - p.y) > 220); this.armor(p, 25, 60); }
      else if (a === 'wall') L = [0, -1, 1].map((i) => put('wall', { x: p.x + dx * (120 - Math.abs(i) * 45) - dy * i * 205, y: p.y + dy * (120 - Math.abs(i) * 45) + dx * i * 205, r: 105, a: p.aim + i * 0.5 }));
      else if (a === 'leap') { const l = this.reach(p, 420); this.blink(p, p.x + dx * l, p.y + dy * l); p.inv = Math.max(p.inv, 0.6); L = [put('zone', { x: p.x, y: p.y, r: 185, saw: 0 })]; this.bul = this.bul.filter((q) => hyp(q.x - p.x, q.y - p.y) > 260); }
      else if (a === 'lane') L = [put('lane', { x: p.x + dx * 430, y: p.y + dy * 430, r: 430, hw: 82 })];
      else { const o = at(300); L = [0, 1, 2].map((i) => { const q = p.aim + (i * TAU) / 3; let x = o.x + Math.cos(q) * 95, y = o.y + Math.sin(q) * 95; if (T.solidAt(this.env, x, y)) { x = o.x; y = o.y; } return put('totem', { x, y, r: 88 }); }); }
      const si = Object.keys(D.FUSE.s).indexOf(b); for (const f of L) f.fus = 1 + si + (a === 'leap' ? 16 : 0); // 16：刀陣，畫法不同
      L[0].fu = { s: b, si, cd: 0.25, n: 0, L, k: D.FUSE.f[a].k * (D.FUSE.k[id] || 1), ch: (p.skills.find((s) => s.id === b) || { chips: [] }).chips };
    }
    fuseTick(f, p, dt) { // 每隔一段時間從力場射出一輪
      const u = f.fu, K = D.FUSE.s[u.s], edge = f.saw != null; if (edge && (f.saw -= dt) <= 0) { f.saw = 1; this.slash(p, f.x, f.y, { R: 235, h: 3.2, dmg: 62 * u.k * (1 + this.stage * 0.3), cut: 12, c: 4, free: 1 }, u.ch); if (this.phase !== 'fight') return; } u.cd -= dt; if (u.cd > 0 || f.t < 0.2) return; u.cd = K.gap; const i0 = u.n++, near = (x, y, m) => { let b = null, bd = m; for (const e of this.foes) if (e.hp > 0) { const d = hyp(e.x - x, e.y - y); if (d < bd) { bd = d; b = e; } } return b; };
      const dmg = K.o.dmg * u.k * (1 + this.stage * 0.05), burst = u.s === 'burst', src = Math.min(K.c, burst ? 2 : K.c), per = burst ? 5 : 1;
      for (let j = 0; j < src; j++) {
        let x = f.x, y = f.y, a = f.a; const q = i0 * 0.73 + (j * TAU) / src;
        if (edge) { const e = j === 0 && near(f.x, f.y, 560); a = e ? Math.atan2(e.y - f.y, e.x - f.x) : q; x += Math.cos(a) * 60; y += Math.sin(a) * 60; }
        else if (f.k === 'zone' || f.k === 'hole') { const r = f.r * (f.k === 'zone' ? 0.95 : 1.55); x += Math.cos(q) * r; y += Math.sin(q) * r; const e = f.k === 'zone' && near(f.x, f.y, f.r * 1.7); a = Math.atan2((e ? e.y : f.y) - y, (e ? e.x : f.x) - x); }
        else if (f.k === 'ward') { const e = j === 0 && near(f.x, f.y, 560); a = e ? Math.atan2(e.y - f.y, e.x - f.x) : q; x += Math.cos(a) * 30; y += Math.sin(a) * 30; }
        else if (f.k === 'wall') { const w = u.L[j % 3]; x = w.x; y = w.y; const o = (this.rnd() - 0.5) * w.r * 1.4; x -= Math.sin(w.a) * o; y += Math.cos(w.a) * o; const e = near(x, y, 620); a = e && Math.abs(adiff(Math.atan2(e.y - y, e.x - x), f.a)) < 0.9 ? Math.atan2(e.y - y, e.x - x) : f.a; }
        else if (f.k === 'lane') { const s = ((i0 * 0.37 + j / src) % 1) * 1.5 - 0.95, o = ((j % 3) - 1) * f.hw * 0.55; x += Math.cos(f.a) * f.r * s - Math.sin(f.a) * o; y += Math.sin(f.a) * f.r * s + Math.cos(f.a) * o; }
        else { const w = u.L[(i0 + j) % 3]; x = w.x; y = w.y; const e = near(x, y, 620); a = e ? Math.atan2(e.y - y, e.x - x) + (this.rnd() - 0.5) * 0.1 : q; }
        if (T.solidAt(this.env, x, y)) { x = f.k === 'ward' ? p.x : f.x; y = f.k === 'ward' ? p.y : f.y; if (T.solidAt(this.env, x, y)) { x = p.x; y = p.y; } }
        const o = Object.assign({ x, y }, K.o, { dmg }); if (o.fz) { const e = near(f.k === 'lane' ? x : f.x, f.k === 'lane' ? y : f.y, 520), tx = e ? e.x + (this.rnd() - 0.5) * 60 : f.x + (this.rnd() - 0.5) * f.r, ty = e ? e.y + (this.rnd() - 0.5) * 60 : f.y + (this.rnd() - 0.5) * f.r; a = Math.atan2(ty - y, tx - x); o.life = Math.max(0.12, hyp(tx - x, ty - y) / o.spd); }
        this.emit('vol', { o: p.idx, s: u.si, x, y, a });
        for (let n = 0; n < per; n++) { const s = this.fireShot(null, Object.assign({}, o), a + (burst ? (n - 2) * 0.13 : 0)); s.o = p.idx; s.fu = 1; if (o.pull) { s.px = f.x; s.py = f.y; } s.dmg *= this.mult(p); if (o.fz && f.k === 'lane') { s.seen.add(f.id); s.n = 1; for (const c of f.chips) if (c && !u.ch.includes(c)) this.stamp(s, c.id, c.lv, 0); } /* 軌道會加速子彈，榴彈會飛過頭 */ for (const c of u.ch) if (c) this.stamp(s, c.id, c.lv, c.lv >= D.MAXLV); }
      }
    }
    // 破拆手第一次融合時，一定看得到自己兩招合成的「躍空縛網」
    fuseOffer(p) { // 自己的組合，加一張「實驗配方」：一半是自己的，另一半是沒學過的
      const F = p.skills.filter((s) => D.FUSE.f[s.id]).map((s) => s.id), G = p.skills.filter((s) => D.FUSE.s[s.id]).map((s) => s.id), own = this.sample(F.flatMap((a) => G.filter((b) => b !== a).map((b) => a + '+' + b)).filter((k) => k !== p.fuse), 2), lab = [];
      for (const a of F) for (const b of p.poolS) if (D.FUSE.s[b] && a !== b && !G.includes(b)) lab.push(a + '+' + b); for (const b of G) for (const a of p.poolS) if (D.FUSE.f[a] && a !== b && !F.includes(a)) lab.push(a + '+' + b);
      if (p.role === 'claw' && !p.fuse && F.includes('leap') && G.includes('hook') && !own.includes('leap+hook')) own[0] = 'leap+hook'; const l = [...own, ...this.sample(lab.filter((k) => k !== p.fuse), 3 - own.length)]; return l;
    }
    castUlt(p) {
      if (p.fuse && p.ult >= 200) { this.castFuse(p); return; } p.ult = Math.max(0, p.ult - 100); p.s.ults++; const dx = Math.cos(p.aim), dy = Math.sin(p.aim), r = p.role, lv = 1 + this.stage * 0.12; this.emit('ult', { p: p.idx, r, x: p.x, y: p.y, a: p.aim });
      if (r === 'ferry') { const c = {}; for (const q of this.players) if (!q.st) for (const s of q.skills) if (D.SKILLS[s.id].type === 'field') for (const h of s.chips) if (h && (!c[h.id] || c[h.id].lv < h.lv)) c[h.id] = h; this.addField(p, 'ferryman', { x: p.x + dx * 480, y: p.y + dy * 480, r: 480, hw: 85, t: 7, chips: Object.values(c).slice(0, 8) }); p.ultQ = 7; }
      if (r === 'guard') { const s = p.skills.find((q) => D.SKILLS[q.id].type === 'field'); this.addField(p, 'zone', { x: p.x, y: p.y, r: 250, t: 6, chips: s ? s.chips.slice() : [], dome: 1 }); this.bul = this.bul.filter((b) => hyp(b.x - p.x, b.y - p.y) > 250); for (const q of this.players) this.armor(q, 30, 60); p.ultQ = 6; }
      if (r === 'paper') { const s = p.skills.find((q) => D.SKILLS[q.id].type === 'shot'); for (let i = 0; i < 30; i++) this.later.push({ t: i * 0.065, f: () => { if (!p.st) this.fireShot(p, { k: 'swarm', x: p.x, y: p.y, spd: 560, r: 8, dmg: 20 * lv, life: 2, turn: 5 }, p.aim + Math.sin(i * 1.9) * 0.9, s ? s.chips : []); } }); p.ultQ = 2; }
      if (r === 'seal') { const L = this.reach(p, 480), s = p.skills.find((q) => D.SKILLS[q.id].type === 'field'); this.addField(p, 'hole', { x: p.x + dx * L, y: p.y + dy * L, r: 215, t: 3.4, chips: s ? s.chips.slice() : [], reap: 1 }); p.ultQ = 3; }
      if (r === 'tide') { this.waves.push({ id: this.nid++, fr: 1, o: p.idx, x: p.x, y: p.y, a: p.aim, hw: 260, d: 0, v: 520, max: 900, hit: new Set(), dmg: 60 * lv * this.mult(p) }); p.ultQ = 2; }
      if (r === 'claw') this.execute(p, 40 * lv);
      if (r === 'mask') { p.ramp = 8; p.own = 1; p.dist = Math.max(p.dist, 80); p.s.ramp++; for (const s of p.skills) s.cd = 0; p.ultQ = 8; }
    }
    updatePlayer(p, dt) {
      const I = p.inp, S = p.s; for (const s of p.skills) s.cd = Math.max(0, s.cd - dt); p.inv = Math.max(0, p.inv - dt); p.sync = Math.max(0, p.sync - dt); p.drumT = Math.max(0, p.drumT - dt); p.ultQ = Math.max(0, p.ultQ - dt); p.gunCd -= dt; p.leechCap = Math.min(14, p.leechCap + 13 * dt); p.lsT = (p.lsT == null ? D.TUNE.leechT : p.lsT) - dt; if (p.lsT <= 0) { p.lsT = D.TUNE.leechT; if (p.lsV > 0) this.sipHeal(p); } if (p.buffT > 0 && (p.buffT -= dt) <= 0) p.buff = null; if (p.arm > 0) p.arm = Math.max(0, p.arm - 1.2 * dt); this.charge(p, 0.35 * dt);
      if (p.st === 1) { p.bleed -= dt; p.vx = p.vy = 0; if (p.bleed <= 0) { p.st = 2; this.emit('dead', { p: p.idx }); } return; } if (p.st) return;
      let mx = I.mx, my = I.my, fire = I.fire, aimTo = Math.atan2(I.ay - p.y, I.ax - p.x);
      if (p.ramp > 0) {
        p.ramp -= dt; if (p.ramp <= 0) { this.endRamp(p, null); if (p.st) return; } else if (!p.own) {
          let b = null, bd = 1e9; for (const e of this.foes) { const d = hyp(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; b = e; } } for (const q of this.players) if (q !== p && !q.st) { const d = hyp(q.x - p.x, q.y - p.y) * 1.7; if (d < bd) { bd = d; b = q; } } const free = p.role === 'mask';
          if (b) { const a = Math.atan2(b.y - p.y, b.x - p.x), k = bd > 130 ? 0.6 : -0.3; if (!free) { mx = Math.cos(a) * k + mx * 0.55; my = Math.sin(a) * k + my * 0.55; } aimTo = a + Math.sin(this.t * 7 + p.idx) * 0.3; }
          fire = 1; p.rampCast = (p.rampCast || 0) - dt; if (p.rampCast <= 0) { p.rampCast = 0.55; const r = p.skills.map((s, i) => i).filter((i) => p.skills[i].cd <= 0); if (r.length) { p.aim = aimTo; this.cast(p, this.pick(r)); } }
        }
      } else if (p.dist > p.floor) p.dist = Math.max(p.floor, p.dist - dt * 3.8 * (p.imps.calm ? 2 : 1) * (this.contract === 'leak' ? 0.5 : 1));
      p.aim = aimTo; const px = p.x, py = p.y; p.iced = Math.max(0, (p.iced || 0) - dt); p.slow = p.holdOn ? 0.45 : p.iced > 0 ? 0.62 : 1; p.spd = (1 + 0.04 * p.up.spd + D.OVER.spd.per * p.over.spd) * (p.drumT > 0 ? 1.25 : 1); if (I.dash) { p.dashBuf = 0.14; I.dash = 0; } p.dashBuf -= dt;
      const mv = stepMove(p, mx, my, p.dashBuf > 0, dt, this.env); if (mv & 1) { p.dashBuf = 0; p.inv = Math.max(p.inv, 0.27); this.emit('dash', { p: p.idx, x: px, y: py }); } if (mv & 2) { this.emit('splash', { x: p.x, y: p.y, p: p.idx }); if (!p.rel.scale) { p.inv = 0; this.harm(p, 12, 'water'); } }
      if (p.st) return; if (p.dashT > 0 && p.imps.ghost) for (const f of this.fields) if (!f.st && this.inField(px, py, p.x, p.y, f, 10) && f.chips.some(Boolean)) { p.buff = f.chips.filter(Boolean); p.buffT = 4; }
      if (p.dashT <= 0 && T.zap(T.tileAt(this.env, p.x, p.y), this.t) === 2) this.harm(p, 10, 'zap');
      const tg = I.act && p.ramp <= 0 ? this.nearAct(p) : null, need = { ramp: 0.8, down: 1.6, hack: 0.9 }; if (tg && p.holdOn === tg.o) { p.hold += (dt / need[tg.k]) * (p.role === 'tide' && tg.k !== 'hack' ? 2 : 1); if (p.hold >= 1) { p.hold = 0; p.holdOn = null; if (tg.k === 'ramp') this.endRamp(tg.o, p); else if (tg.k === 'down') { this.raise(tg.o, 0.4); S.revive++; } else { tg.o.own = p.idx; tg.o.t = 14; S.hack++; this.addDist(p, 7); this.emit('hack', { x: tg.o.x, y: tg.o.y, p: p.idx }); } } } else { p.hold = 0; p.holdOn = tg ? tg.o : null; }
      if (I.cast) { for (let i = 0; i < 3; i++) if (I.cast & (1 << i)) p.buf[i] = 0.16; if (I.cast & 8) p.ultBuf = 0.2; I.cast = 0; }
      if (p.ramp <= 0 || p.own) { for (let i = 0; i < p.skills.length; i++) { p.buf[i] -= dt; if (p.buf[i] > 0 && p.skills[i].cd <= 0) { p.buf[i] = 0; this.cast(p, i); } } p.ultBuf -= dt; if (p.ultBuf > 0 && p.ult >= 100) { p.ultBuf = 0; this.castUlt(p); } }
      if (p.role === 'claw') { this.edgePass(p, px, py); if (p.edge) { let k = 0; for (const l of p.edge.L) if ((l.t -= dt) <= 0) k = 1; if (k) { p.edge.L = p.edge.L.filter((l) => l.t > 0); this.edgeSum(p); } } p.comboT -= dt; } let weak = 1; if (!fire && p.imps.aimer && !p.bot && p.gunCd <= 0) { const e = this.nearest(p, p.role === 'claw' ? 250 : 680); if (e) { p.aim = Math.atan2(e.y - p.y, e.x - p.x); fire = 1; weak = 0.85; } } p.weak = weak;
      if (p.role === 'claw') { if (fire && p.gunCd <= 0 && !(p.cutT > this.t)) this.swing(p); return; }
      if (fire && p.gunCd <= 0) {
        const g = D.ROLES[p.role].gun; p.gunCd = g.gap / (p.imps.hand ? 1.35 : 1) / (p.ramp > 0 ? 1.7 : 1) / (p.drumT > 0 ? 1.25 : 1); p.gunN++; const home = p.role === 'paper' && p.gunN % 4 === 0 ? 5 : 0, dmg = g.dmg * weak * (p.rel.rope ? 1.35 : 1) * (1 + this.stage * 0.04);
        if (g.back && p.dashT <= 0) { p.vx -= Math.cos(p.aim) * g.back; p.vy -= Math.sin(p.aim) * g.back; } // 後座力
        for (let j = 0; j < g.n; j++) { const k = g.volley ? j : 0, q = 22 - k * 26, sx = p.x + Math.cos(p.aim) * q, sy = p.y + Math.sin(p.aim) * q, w = T.solidAt(this.env, sx, sy); this.fireShot(p, { k: 'gun', x: w ? p.x : sx, y: w ? p.y : sy, spd: g.spd, r: g.r, dmg, life: g.life, turn: home, bn: g.bounce || 0 }, p.aim + (g.volley ? 0 : (j - (g.n - 1) / 2) * g.spread) + (this.rnd() - 0.5) * (g.n === 1 ? g.spread * 2 : 0.03), p.buff); }
        this.emit('gun', { p: p.idx, x: p.x + Math.cos(p.aim) * 24, y: p.y + Math.sin(p.aim) * 24, a: p.aim });
      }
    }
    nearest(p, r) { let b = null, bd = r; for (const e of this.foes) if (e.hp > 0 && !e.inv) { const d = hyp(e.x - p.x, e.y - p.y) - e.r; if (d < bd && (T.los(this.env, p.x, p.y, e.x, e.y))) { bd = d; b = e; } } return b; }
    raise(p, k) { p.st = 0; p.hp = p.maxHp * k; p.inv = 1.6; p.dist = p.floor; this.emit('revive', { p: p.idx, x: p.x, y: p.y }); }
    nearAct(p) {
      let b = null, bd = 95; for (const q of this.players) if (q !== p) { const k = q.st === 1 ? 'down' : !q.st && q.ramp > 0 && !q.own ? 'ramp' : null; if (!k) continue; const d = hyp(q.x - p.x, q.y - p.y) - (k === 'ramp' ? 30 : 0); if (d < bd) { bd = d; b = { k, o: q }; } }
      if (!b) for (const u of this.turrets) if (u.own < 0) { const d = hyp(u.x - p.x, u.y - p.y); if (d < bd) { bd = d; b = { k: 'hack', o: u }; } } return b;
    }

    /* ---------- 力場 ---------- */
    inField(px, py, x, y, f, pad) { if (f.k === 'wall' || f.k === 'mirror') return crossWall(px, py, x, y, f, pad); if (f.hw) return inLane(f, x, y, pad) || inLane(f, (px + x) / 2, (py + y) / 2, pad); return hyp(x - f.x, y - f.y) < f.r + (pad || 0) || segDist(f.x, f.y, px, py, x, y) < f.r; }
    touch(f, o, pad) { return f.k === 'wall' ? Math.abs((o.x - f.x) * Math.cos(f.a) + (o.y - f.y) * Math.sin(f.a)) < 26 + pad && Math.abs(-(o.x - f.x) * Math.sin(f.a) + (o.y - f.y) * Math.cos(f.a)) < f.r : f.hw ? inLane(f, o.x, o.y, pad * 0.5) : hyp(o.x - f.x, o.y - f.y) < f.r + pad * 0.5; }
    updateFields(dt) {
      for (const f of this.fields.slice()) {
        if (f.fu && !f.st) this.fuseTick(f, this.players[f.o], dt);
        f.t -= dt; f.hot = Math.max(0, f.hot - dt); if (f.st) { if (f.st === 2) { f.a += f.spin * dt; if (f.hp <= 0 || f.t <= 0) { f.t = 0; this.emit('shatterM', { x: f.x, y: f.y }); } } continue; }
        const own = this.players[f.o], C = {}; for (const c of f.chips) if (c) C[c.id] = c.lv; if (f.k === 'ward') { if (own.st) f.t = 0; f.x = own.x; f.y = own.y; } else if (C.seek && !f.dome) { let b = null, bd = 460; for (const e of this.foes) { const d = hyp(e.x - f.x, e.y - f.y); if (d < bd && d > 30) { bd = d; b = e; } } if (b) { const v = 40 + 10 * C.seek; f.x += ((b.x - f.x) / bd) * v * dt; f.y += ((b.y - f.y) / bd) * v * dt; } }
        f.tick -= dt; const tick = f.tick <= 0; if (tick) f.tick = 0.4; const m = tick ? this.mult(own) * (1 + this.stage * 0.18) : 1, pullR = f.k === 'hole' ? f.r * 2.6 : C.grav ? f.r * 1.5 : 0;
        for (const e of this.foes) {
          if (pullR && !big(e.k)) { const d = hyp(e.x - f.x, e.y - f.y); if (d < pullR && d > 8 && f.k !== 'wall') { const k = Math.min(d, (f.k === 'hole' ? 440 : 120) * (1 - d / (pullR * 1.2)) * dt); T.move(this.env, e, -((e.x - f.x) / d) * k, -((e.y - f.y) / d) * k, e.r, false); } }
          if (!this.touch(f, e, e.r)) continue; if (f.k === 'zone' || f.k === 'lane') e.slowT = 0.2; if (!tick) continue; const q = { o: own, kind: 'field' };
          if (f.k === 'hole') this.hurt(e, 7 * m, q); if (C.burn) e.burn += (3 + 2 * C.burn) * m; if (C.chill) this.chill(e, 8 + 4 * C.chill, C.chill >= 5, own, C.chill); if (C.rot) { e.rot += (4 + 3 * C.rot) * m; this.rust(e, C.rot, own); } if (C.burn) e.dotO = own; if (C.grav) this.press(e, C.grav); if (C.brine) { e.wet = 3; e.wetV = 0.06 + 0.04 * C.brine; } if (C.tag) this.addTag(e, 1, C.tag, own, C.tag >= 5); if (C.chain) { this.hurt(e, (5 + 4 * C.chain) * m, q); this.emit('arc', { x: f.x, y: f.y, x2: e.x, y2: e.y, o: f.o }); } if (C.quake) this.push(e, f.x, f.y, 90 + 50 * C.quake);
        }
        if (tick) for (const q of this.players) if (!q.st && this.covers(f, q)) { const v = this.regen(f); if (v > 0) this.heal(q, v * (this.fields.some((g) => { if (g === f || g.st) return false; const u = this.regen(g); return (u > v || (u === v && g.id < f.id)) && this.covers(g, q); }) ? D.STACK.heal : 1)); /* 重疊時只有最強的一座算全額 */ if (C.bulwark) this.armor(q, 0.6 + 0.4 * C.bulwark, 20 + 8 * C.bulwark); }
        if (f.k === 'totem') { f.cd -= dt; if (f.cd <= 0) { let b = null, bd = 560; for (const e of this.foes) if (e.hp > 0) { const d = hyp(e.x - f.x, e.y - f.y); if (d < bd && T.los(this.env, f.x, f.y, e.x, e.y)) { bd = d; b = e; } } if (b) { f.cd = 0.42; const s = this.fireShot(own, { k: 'turret', x: f.x, y: f.y, spd: 820, r: 6, dmg: 13 * (1 + this.stage * 0.06), life: 0.9 }, Math.atan2(b.y - f.y, b.x - f.x)); void s; } } }
        if (f.t <= 0) { const M = this.mult(own) * (1 + this.stage * 0.2); if (f.k === 'hole') { if (f.reap) for (const e of this.foes) if (hyp(e.x - f.x, e.y - f.y) < f.r * 1.3 && !boss(e.k) && e.hp < e.max * 0.45) this.hurt(e, e.hp + 1, { o: own, kind: 'exec' }); this.boom(f.x, f.y, f.r * 1.7, (f.reap ? 160 : 55) * M, own, 1); } if (C.blast) this.boom(f.x, f.y, f.k === 'ferryman' ? 260 : 150 + 8 * C.blast, (30 + 16 * C.blast) * M, own, 1); this.emit('fieldEnd', { x: f.x, y: f.y, r: f.r, s: f.ki, o: f.o, a: f.a, u: f.fus || 0 }); }
      }
      this.fields = this.fields.filter((f) => f.t > 0); for (const q of this.pulls) { q.t -= dt; for (const e of this.foes) if (!big(e.k)) { const d = hyp(e.x - q.x, e.y - q.y); if (d < q.r && d > 6) { const k = Math.min(d, 330 * dt); T.move(this.env, e, ((q.x - e.x) / d) * k, ((q.y - e.y) / d) * k, e.r, false); } } if (q.dmg) { q.k = (q.k || 0) - dt; if (q.k <= 0) { q.k = 0.25; for (const e of this.foes) if (hyp(e.x - q.x, e.y - q.y) < q.r) this.hurt(e, q.dmg, { o: q.o, kind: 'proc' }); } } } this.pulls = this.pulls.filter((q) => q.t > 0);
    }

    /* ---------- 傷害 ---------- */
    push(e, x, y, v) { if (big(e.k)) return; const d = hyp(e.x - x, e.y - y) || 1; e.kx += ((e.x - x) / d) * v; e.ky += ((e.y - y) / d) * v; }
    chill(e, v, aw, o, lv) { if (e.frz > 0 || e.frI > 0 || D.FOES[e.k].fix) return; const el = D.FOES[e.k].elite; e.chill += v * (el ? (el === 2 ? D.TUNE.chillBoss : 0.3) : 1); if (e.chill >= 100) { e.chill = 0; e.frz = (el ? 0.9 : 2) * (aw && !el ? 1.6 : 1); if (el === 2) e.frI = 4.9; e.frzA = aw; e.frzD = 0; e.frzO = o || null; e.frzL = lv || 1; this.emit('freeze', { x: e.x, y: e.y, r: e.r }); } }
    crack(e) { // 解凍或凍著被打死：碎開，把結凍期間挨的傷害分給周圍
      const v = e.frzD || 0, o = e.frzO; e.frz = 0; e.frzD = 0; if (v < 1) return; this.react(o, 'shatter', e); this.area(e.x, e.y, 150, v * (D.TUNE.crack[0] + D.TUNE.crack[1] * e.frzL), { o, kind: 'proc', n: 1 });
    }
    rust(e, lv, o) { if (!(e.rotT > 0)) e.rotL = 0; e.rotL = Math.min(10, (e.rotL || 0) + 1); e.rotV = lv; e.rotT = 4; e.dotO = o; } // 鏽蝕層數：越多越脆、打人越輕
    press(e, lv) { e.prsT = 2.5; e.prsV = D.TUNE.press[0] + D.TUNE.press[1] * lv; } // 重壓：範圍、連鎖、力場傷害提高
    addTag(e, n, lv, p, aw) { e.tag += n; if (e.tag < (aw ? 3 : 4)) return; e.tag = 0; const d = (18 + 14 * lv) * (p ? this.mult(p) : 1) * (1 + this.stage * 0.16); this.emit('boom', { x: e.x, y: e.y, r: 100, b: 0, c: 1, o: p ? p.idx : -1 }); for (const f of this.foes) if (f.hp > 0 && hyp(f.x - e.x, f.y - e.y) < 100 + f.r) { this.hurt(f, d, { o: p, kind: 'proc', n: 1 }); if (aw && f !== e) f.tag = Math.min(2, f.tag + 1); } }
    boom(x, y, r, dmg, o, b) { this.setOff(x, y, r); this.emit('boom', { x, y, r, b: b || 0, o: o ? o.idx : -1 }); for (const e of this.foes) if (e.hp > 0 && hyp(e.x - x, e.y - y) < r + e.r) { this.hurt(e, dmg, { o, kind: 'boom' }); this.push(e, x, y, 240); } }
    area(x, y, r, dmg, src, c) { this.emit('boom', { x, y, r, b: 0, c, o: src && src.o ? src.o.idx : -1 }); for (const e of this.foes) if (e.hp > 0 && hyp(e.x - x, e.y - y) < r + e.r) this.hurt(e, dmg, src); }
    hurt(e, dmg, q) {
      if (e.hp <= 0 || this.phase !== 'fight') return; const p = q.o; let crit = 0, el = D.FOES[e.k].elite;
      if (p && q.kind === 'shot' && ((p.imps.eye && this.rnd() < 0.2) || (q.crit && this.rnd() < q.crit))) { dmg *= 2; crit = 1; } if (e.frz > 0) dmg *= e.frzA ? 1.65 : 1.35; if (e.stun > 0 && el === 2) dmg *= 1.5; if (e.wet > 0) dmg *= 1 + e.wetV; if (e.fear > 0) dmg *= 1.4; if (e.rotT > 0) dmg *= 1 + e.rotL * (D.TUNE.rust[0] + D.TUNE.rust[1] * e.rotV); if (e.prsT > 0) dmg *= 1 + e.prsV * (q.kind === 'shot' ? 0.4 : 1); if (p && p.rel && p.rel.nail && el) dmg *= 1.25; if (el === 2 || !this.god) dmg *= this.heat; if (e.ward > 0 && !(e.wardN && q.n > 0)) dmg *= e.ward; if (el === 1 && !(q.n > 0)) dmg *= 0.6; if (e.inv) return;
      if (el === 2) this.dps = (this.dps || 0) + dmg; if (e.sh > 0) { dmg = Math.min(dmg, e.sh); e.sh -= dmg; e.flash = 0.08; if (p && p.s) p.s.dmg += dmg; this.emit('hit', { e: e.id, x: e.x, y: e.y - e.r, d: dmg, o: p ? p.idx : -1, n: q.n || 0, c: crit }); return; }
      if (e.dg && q.n > 0) e.dg.hit += dmg; // 切斷吸取：用穩壓之前的傷害算，不然保護期間怎麼打都切不斷
      if (el === 2 && D.BOSSES[e.k].tier >= 3) { const mt = D.SCALE[e.k === 'zero' ? 'minZ' : 'minT'][(e.form || 1) - 1], fl = Math.max(1, e.max * (1 - (e.al || 0) / mt)); if ((e.al || 0) < mt && e.hp - dmg < fl) { dmg = Math.max(0, e.hp - fl); e.cap = 0.5; } }
      dmg = Math.min(e.hp, dmg); e.hp -= dmg; if (e.frz > 0) e.frzD = (e.frzD || 0) + dmg; e.flash = 0.08; if (p && p.s) { p.s.dmg += dmg; if (q.n > 0) p.s.printed += dmg; } this.emit('hit', { e: e.id, x: e.x, y: e.y - e.r, d: dmg, o: p ? p.idx : -1, n: q.n || 0, c: crit });
      if (el === 2 && e.stun <= 0 && q.n > 0 && !e.noBrk) { e.brk += ((0.5 + 0.12 * Math.min(4, q.n)) / Math.pow(this.n, 1.35)) * (q.w || 1) * (q.kind === 'proc' ? 0.2 : 1) / (e.brkN || 1); if (e.brk >= 100) this.breakBoss(e); }
      if (e.own) { const b = this.bossL.find((q) => q.id === e.own); if (b && b.hp > 0 && dmg > 0) this.hurt(b, dmg * 0.6, { o: p, kind: 'proc', n: 0 }); if (this.phase !== 'fight') return; }
      if (e.hp <= 0) this.kill(e, p);
    }
    kill(e, p, how) {
      if (boss(e.k) && (e.form || 1) < D.lives(e.k, this.diff) && !this.bossL.some((b) => b !== e && b.hp > 0)) { this.reboot(e); return; }
      e.hp = 0; if (p && p.s) p.s.kill++; if (e.frz > 0) this.crack(e); this.emit('kill', { x: e.x, y: e.y, r: e.r, ty: e.ty, h: how || 0 }); if (e.onDie) e.onDie(e);
      if (boss(e.k)) { this.endMove(e); if (this.bossL.some((b) => b.hp > 0)) { for (const b of this.bossL) if (b.hp > 0) b.rage = 1; return; } if (this.safe && this.safe.st) { for (const v of this.safe.v) { v.h.k = 'belt'; if (!v.done) this.payback(); } this.safe.st = 0; } this.foes = this.foes.filter((f) => boss(f.k)); this.later = [{ t: 2.6, f: () => this.endStage() }]; this.bul = []; this.beams = []; this.tels = []; this.fields = []; this.links = []; this.waves = []; return; }
      const c = e.kid ? 0 : D.FOES[e.k].cost; if (e.k === 'hive') this.hatch(e, 2); if (e.k === 'frost') this.addHaz('ice', e.x, e.y, 85, 3.5); if (e.k === 'spitter') this.addHaz('gas', e.x, e.y, 80, 3);
      for (const q of this.players) { this.earn(q, (c * 0.42) / D.SCALE.n[this.n - 1]); if (q.role === 'seal' && this.fields.some((f) => !f.st && f.o === q.idx && this.touch(f, e, e.r))) for (const s of q.skills) s.cd = Math.max(0, s.cd - 0.4); if (q === p) this.charge(q, 0.7); }
      if (!e.kid && this.rnd() < 0.022) this.drops.push({ id: this.nid++, x: e.x, y: e.y, k: 0 });
      if (e.burn > 5 && e.burnA) { this.area(e.x, e.y, 110, e.burn * 0.8 + 10, { o: p, kind: 'proc' }); for (const f of this.foes) if (f.hp > 0 && hyp(f.x - e.x, f.y - e.y) < 130) { f.burn += e.burn * 0.5; f.burnA = 1; f.dotO = e.dotO; } }
      if (e.rot > 5) for (const f of this.foes) if (f.hp > 0 && hyp(f.x - e.x, f.y - e.y) < 170) { f.rot = Math.min(f.rot + e.rot * 0.6, f.max * 0.5 + 40); f.rotA = f.rotA || e.rotA; for (let i = 0; i < 4; i++) this.rust(f, e.rotV || 1, e.dotO); this.emit('arc', { x: e.x, y: e.y, x2: f.x, y2: f.y }); } if (e.fear > 0 && e.fearA) for (const f of this.foes) if (f.hp > 0 && !big(f.k) && hyp(f.x - e.x, f.y - e.y) < 160) { f.fear = 2; f.fearA = 1; }
    }
    shotHit(s, e) {
      const p = this.players[s.o], c = s.chips, A = (k) => s.aw & (1 << D.CH.indexOf(k)), src = { o: p, kind: 'shot', n: s.n, w: s.k === 'gun' ? 0.5 : 1, crit: A('amp') ? 0.2 : 0 }; let d = s.dmg; const frozen = e.frz > 0, el = D.FOES[e.k].elite, stg = 1 + this.stage * 0.1;
      if (c.guide) d *= 1 + (0.05 + 0.03 * c.guide) * Math.min(A('guide') ? 10 : 6, s.n); if (c.mad && p) { d *= 1 + (p.dist / 100) * (0.15 + 0.09 * c.mad); if (A('mad') && p.dist >= 80) src.crit = Math.max(src.crit, 0.3); } if (c.hunt && p && (s.prime == null || s.prime === e.id)) { if (p.huntE !== e.id) { p.huntE = e.id; p.huntN = 0; } d *= 1 + p.huntN * (0.025 + 0.007 * c.hunt); if (A('hunt') && p.huntN >= 10) src.crit = Math.max(src.crit, 0.3); p.huntN = Math.min(10, p.huntN + (s.k === 'slash' ? 1 : 0.25)); } if (c.exec && el === 2) d *= 1.04 + 0.03 * c.exec; if (c.fear && el === 2) d *= 1 + 0.05 * c.fear; if (s.hitN && c.pierce) d *= 1 + (A('pierce') ? 0.3 : 0.12) * Math.min(5, s.hitN); if (c.pierce) d *= 1 + 0.05 * c.pierce; s.hitN = (s.hitN || 0) + 1;
      if (c.brine) { e.wet = 3; e.wetV = 0.06 + 0.04 * c.brine; e.wetA = A('brine'); } this.hurt(e, d, src); const sk = s.spl ? Math.pow(D.TUNE.splProc, s.spl) : 1; if (s.px != null && !big(e.k)) { const q = hyp(s.px - e.x, s.py - e.y) || 1, v = Math.min(900, q * 6); e.kx = ((s.px - e.x) / q) * v; e.ky = ((s.py - e.y) / q) * v; e.daze = Math.max(e.daze || 0, 0.5); } if (s.push) this.push(e, s.x - Math.cos(s.a) * 40, s.y - Math.sin(s.a) * 40, s.push); const sm = { o: p, kind: 'proc', n: s.n };
      if (c.quake) { this.push(e, s.x - Math.cos(s.a) * 40, s.y - Math.sin(s.a) * 40, 150 + 70 * c.quake); e.slam = d * (0.5 + 0.2 * c.quake); e.slamA = A('quake'); e.slamO = p; e.slamT = 0.5; }
      if (c.burn) { if (e.rot > 14 && e.burn < 2) { const v = e.rot; e.rot = 0; this.react(p, 'toxic', e); this.area(e.x, e.y, 130, v * 1.2 + d * 0.5, sm); } e.burn = Math.min(e.burn + d * D.TUNE.burn(c.burn) * sk, 40 * stg + e.max * 0.06); if (A('burn')) e.burnA = 1; e.dotO = p; }
      if (c.rot) { e.rot = Math.min(e.rot + d * (D.TUNE.rot[0] + D.TUNE.rot[1] * c.rot), 60 * stg + e.max * 0.1); if (A('rot')) e.rotA = 1; this.rust(e, c.rot, p); } if (c.chill) this.chill(e, (8 + Math.min(24, d * 0.6)) * (0.6 + 0.25 * c.chill), A('chill'), p, c.chill);
      if (c.leech && p) { const v = d * (0.03 + 0.015 * c.leech); p.lsV = Math.min(14, (p.lsV || 0) + v); if (A('leech')) p.lsA = 1; if (s.mt) this.shareHeal(s, v * 0.5); }
      if (c.mend && p) { let q = null; for (const o of this.players) if (!o.st && o !== p && (!q || o.hp / o.maxHp < q.hp / q.maxHp)) q = o; q = q || p; const v = Math.min(p.leechCap, d * (0.03 + 0.015 * c.mend)); p.leechCap -= v; this.heal(q, v); if (A('mend') && q.dist > q.floor) q.dist = Math.max(q.floor, q.dist - 0.5); }
      if (c.bulwark && p) { const v = 0.18 * c.bulwark, cap = 14 + 5 * c.bulwark, own = cap * this.armK(p); const was = p.arm; this.armor(p, v, cap); if (A('bulwark') && was < own && p.arm >= own) { p.arm = own * 0.5; this.area(p.x, p.y, 170, 40 * stg * this.mult(p), sm); for (const f of this.foes) if (hyp(f.x - p.x, f.y - p.y) < 190) this.push(f, p.x, p.y, 520); } if (s.mt) for (const id of s.seen) { const f = this.fields.find((q) => q.id === id); if (f && f.o !== s.o) this.armor(this.players[f.o], v * 0.5, cap); } }
      if (c.blast) { const r = 64 + 8 * c.blast, k = (0.22 + 0.1 * c.blast) * sk; if (frozen) { this.crack(e); this.area(e.x, e.y, 125, d * (1 + 0.25 * c.blast), sm); } else this.area(s.x, s.y, r, d * k, sm); if (A('blast')) { const x = s.x, y = s.y; this.later.push({ t: 0.22, f: () => this.area(x, y, r * 1.25, d * k * 0.8, sm) }); } }
      if (c.chain) this.arcs(e, d * D.TUNE.chain(c.chain) * sk * (p && p.rel.coilr ? 1.5 : 1), 2 + Math.floor(c.chain / 2) + (p && p.rel.coilr ? 2 : 0), c, sm, p, A('chain') ? 1 : 0, d);
      if (c.grav) { this.press(e, c.grav); let n = 0; for (const f of this.foes) if (f !== e && !big(f.k) && n < 6) { const q = hyp(f.x - e.x, f.y - e.y); if (q < 90 + 10 * c.grav && q > 20) { n++; this.press(f, c.grav); f.kx -= ((f.x - e.x) / q) * (120 + 30 * c.grav); f.ky -= ((f.y - e.y) / q) * (120 + 30 * c.grav); if (A('grav')) f.daze = Math.max(f.daze || 0, 0.4); } } }
      if (c.tag) this.addTag(e, 1, c.tag, p, A('tag'));
      if (c.fold && s.k !== 'mini' && this.rnd() < 0.12 + 0.05 * c.fold && this.shots.length < 360) for (const q of [-1, 1]) { const t = this.fireShot(null, { k: 'mini', x: s.x, y: s.y, spd: 480, r: 6, dmg: d * 0.35, life: 1.2, turn: 6 }, s.a + Math.PI + q * 0.9); t.o = s.o; t.n = s.n; t.hit.add(e.id); if (A('fold')) { t.chips = Object.assign({}, c); delete t.chips.fold; t.m = s.m; t.aw = s.aw; } }
      if (c.exec && e.hp > 0 && el !== 2 && !D.FOES[e.k].fix && e.hp < e.max * (0.04 + 0.03 * c.exec)) { this.hurt(e, e.hp + 1, sm); this.emit('exec', { x: e.x, y: e.y }); if (A('exec')) this.area(e.x, e.y, 120, d * 0.8, sm); } if (c.void && this.pulls.length < 6 && this.rnd() < (0.08 + 0.03 * c.void) * (s.k === 'gun' ? 0.6 : 1)) { this.pulls.push({ id: this.nid++, x: e.x, y: e.y, r: A('void') ? 170 : 115, t: 0.8, T: 0.8, o: p, dmg: A('void') ? d * 0.18 : 0 }); }
      if (c.fear && !big(e.k) && this.rnd() < 0.06 + 0.03 * c.fear) { e.fear = 2.2; e.fearA = A('fear'); this.emit('fear', { x: e.x, y: e.y }); }
    }
    react(p, t, e) { if (p) p.s.react++; this.emit('react', { t, o: p ? p.idx : -1, x: e.x, y: e.y }); }
    sipHeal(p) { const v = p.lsV; p.lsV = 0; if (p.hp >= p.maxHp) { if (p.lsA) this.armor(p, v, 40); } else { this.heal(p, v); this.emit('lsteal', { p: p.idx, x: p.x, y: p.y, v: Math.round(v) }); } p.lsA = 0; } // 吸血先存著，每三秒回一次，一次最多 14
    shareHeal(s, v) { for (const id of s.seen) { const f = this.fields.find((q) => q.id === id); if (f && f.o !== s.o) { const q = this.players[f.o]; q.lsV = Math.min(14, (q.lsV || 0) + v); } } }
    arcs(e, dmg, n, c, sm, p, more, d) {
      if (e.burn > 18) { const v = e.burn; e.burn = 0; this.react(p, 'plasma', e); this.area(e.x, e.y, 120, v * 1.3 + d * 0.5, sm); } if (e.wet > 0 && e.wetA && !big(e.k)) e.daze = 0.7;
      const l = this.foes.filter((f) => f !== e && f.hp > 0 && hyp(f.x - e.x, f.y - e.y) < 215).sort((a, b) => hyp(a.x - e.x, a.y - e.y) - hyp(b.x - e.x, b.y - e.y)).slice(0, n); for (const f of l) { this.emit('arc', { x: e.x, y: e.y, x2: f.x, y2: f.y, o: sm.o ? sm.o.idx : -1 }); this.hurt(f, dmg, sm); if (c.burn) { f.burn += dmg * 0.5; f.dotO = p; } if (c.chill) this.chill(f, 7 * c.chill, 0, p, c.chill); if (f.wet > 0 && f.wetA && !big(f.k)) f.daze = 0.7; } if (more && l.length) { const f = l[l.length - 1]; for (const g of this.foes.filter((q) => q !== f && q !== e && q.hp > 0 && hyp(q.x - f.x, q.y - f.y) < 200).slice(0, n)) { this.emit('arc', { x: f.x, y: f.y, x2: g.x, y2: g.y }); this.hurt(g, dmg * 0.7, sm); } }
    }
    updateShots(dt) {
      const env = this.env, list = this.shots, n0 = list.length, bub = this.bul.filter((b) => b.k === 2), kegs = this.traps.filter((u) => u.k === 'bomb' && u.s === 0), gas = this.haz.filter((h) => h.k === 'gas').concat(this.traps.filter((u) => u.k === 'gas' && u.s === 2).map((u) => ({ x: u.x, y: u.y, r: D.TRAPS.gas.r, trap: u })));
      for (let i = 0; i < n0; i++) {
        const s = list[i], p = this.players[s.o]; s.life -= dt;
        if (s.life <= 0) { if (s.fz) { this.landArc(s); s.dead = 1; continue; } if (s.back > 0 && !s.ret && s.k !== 'blade') { s.back--; s.a += Math.PI; s.life = s.max * 0.9; s.dmg *= 0.5 + 0.1 * s.chips.ebb; s.hit.clear(); s.seen.clear(); } else { s.dead = 1; continue; } }
        if (s.k === 'blade') { if (!s.ret && s.life < s.max * 0.62) this.turnBack(s); if (s.ret && p) { const d = hyp(p.x - s.x, p.y - s.y); if (d < 34) { s.dead = 1; for (const q of p.skills) if (q.id === 'blade') q.cd = Math.max(0, q.cd - 0.25); continue; } const a = Math.atan2(p.y - s.y, p.x - s.x); s.a += clamp(adiff(a, s.a), -9 * dt, 9 * dt); } }
        if (s.turn && !s.fz && !(s.k === 'blade' && s.ret)) { let b = null, bd = 460; for (const e of this.foes) if (e.hp > 0 && !s.hit.has(e.id)) { const d = hyp(e.x - s.x, e.y - s.y) + Math.abs(adiff(Math.atan2(e.y - s.y, e.x - s.x), s.a)) * 90; if (d < bd) { bd = d; b = e; } } if (b) s.a += clamp(adiff(Math.atan2(b.y - s.y, b.x - s.x), s.a), -s.turn * dt, s.turn * dt); }
        const px = s.x, py = s.y; s.x += Math.cos(s.a) * s.spd * dt; s.y += Math.sin(s.a) * s.spd * dt;
        for (const f of this.fields) if (!s.seen.has(f.id) && this.inField(px, py, s.x, s.y, f)) {
          if (f.st === 2) { s.seen.add(f.id); f.hot = 0.1; if (s.n > 0) f.hp -= s.dmg; else if (!s.fz) { s.dead = 1; const nx = Math.cos(f.a), ny = Math.sin(f.a), vx = Math.cos(s.a), vy = Math.sin(s.a), q = vx * nx + vy * ny; if (this.rnd() < 0.4) this.shoot(px, py, Math.atan2(vy - 2 * q * ny, vx - 2 * q * nx), 330, 7, 7, 0); this.emit('block', { x: s.x, y: s.y, m: 1 }); break; } } else if (f.st) { s.seen.add(f.id); f.hp -= s.dmg; f.hot = 0.1; if (f.hp <= 0) { f.st = 0; f.t = f.T; this.emit('reclaim', { x: f.x, y: f.y }); } } else this.imprint(s, f);
        }
        if (s.dead || s.fz) continue; if (s.chips.rip && (s.cuts || 0) < 1 + s.chips.rip) for (const b of this.bul) if (!b.dead && b.k !== 2 && Math.abs(b.x - s.x) < 30 && Math.abs(b.y - s.y) < 30) { b.dead = 1; s.cuts = (s.cuts || 0) + 1; this.emit('pop', { x: b.x, y: b.y }); break; }
        if (s.o >= 0) for (const u of kegs) if (u.s === 0 && segDist(u.x, u.y, px, py, s.x, s.y) < 20 + s.r) { this.keg(u); if (s.pierce-- <= 0) { s.dead = 1; break; } } if (s.chips.burn) for (const z of gas) if (!z.lit && hyp(z.x - s.x, z.y - s.y) < z.r) { z.lit = 1; this.ignite(z); } if (s.dead) continue; for (const b of bub) if (!b.dead && hyp(b.x - s.x, b.y - s.y) < b.r + s.r) { if (s.n > 0) { b.dead = 1; this.emit('pop', { x: b.x, y: b.y }); } if (s.pierce-- <= 0) { s.dead = 1; break; } }
        if (s.dead) continue;
        for (const e of this.foes) {
          if (e.hp <= 0 || s.hit.has(e.id) || segDist(e.x, e.y, px, py, s.x, s.y) > e.r + s.r) continue; s.hit.add(e.id);
          if ((e.k === 'shield' || (e.k === 'gate' && !e.open)) && !s.n && s.k !== 'rail' && !s.chips.pierce && e.frz <= 0 && e.stun <= 0 && Math.abs(adiff(Math.atan2(py - e.y, px - e.x), e.face)) < 1.15) { this.emit('block', { x: s.x, y: s.y }); s.dead = 1; break; } this.shotHit(s, e); if (s.pierce-- <= 0) { s.dead = 1; break; }
        }
        if (s.dead) continue; if (s.wild) for (const q of this.players) if (q !== p && !q.st && !s.hit.has(-1 - q.idx) && hyp(q.x - s.x, q.y - s.y) < 17 + s.r) { s.hit.add(-1 - q.idx); q.inv = 0; this.harm(q, Math.min(12, s.dmg * 0.22), 'friend'); }
        if (s.x < -60 || s.y < -60 || s.x > env.w + 60 || s.y > env.h + 60) { if (s.k === 'blade' && !s.ret) this.turnBack(s); else if (s.k !== 'blade') s.dead = 1; continue; }
        if (T.solidAt(env, s.x, s.y)) {
          if (s.k === 'blade') { if (!s.ret) this.turnBack(s); continue; } if (s.bn > 0) { s.bn--; const hx = T.solidAt(env, s.x, py), hy = T.solidAt(env, px, s.y); const vx = Math.cos(s.a) * (hx || (!hx && !hy) ? -1 : 1), vy = Math.sin(s.a) * (hy || (!hx && !hy) ? -1 : 1); s.a = Math.atan2(vy, vx); s.x = px; s.y = py; s.hit.clear(); s.seen.clear(); this.emit('ping', { x: px, y: py }); continue; }
          s.dead = 1; if (s.chips.blast) this.area(px, py, 64 + 8 * s.chips.blast, s.dmg * (0.22 + 0.1 * s.chips.blast), { o: p, kind: 'proc', n: s.n }); else this.emit('wallhit', { x: px, y: py, o: s.o });
        }
      }
      this.shots = this.shots.filter((s) => !s.dead);
    }
    turnBack(s) { s.ret = true; s.hit.clear(); s.seen.clear(); s.life = 2.2; s.max = 99; }
    landArc(s) { const p = this.players[s.o]; this.setOff(s.x, s.y, 120); this.emit('boom', { x: s.x, y: s.y, r: 120, b: 1, o: s.o }); for (const e of this.foes) if (e.hp > 0 && hyp(e.x - s.x, e.y - s.y) < 120 + e.r) { this.shotHit(s, e); this.push(e, s.x, s.y, 200); } void p; }

    /* ---------- 敵方子彈 ---------- */
    shoot(x, y, a, spd, dmg, r, k) { if (this.bul.length < 520) { const b = { id: this.nid++, x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: r || 7, dmg, t: 7, k: k || 0, sp: null }; this.bul.push(b); return b; } return null; }
    updateBul(dt) {
      const env = this.env, add = [];
      for (const b of this.bul) {
        if (b.seg) { b.t = 1; for (const p of this.players) if (!p.st && !(p.inv > 0) && hyp(p.x - b.x, p.y - b.y) < 13 + b.r && !(this.lite && this.guarded(p, b.x, b.y))) this.harm(p, b.dmg * this.mvD, 'bullet'); if (this.phase !== 'fight') return; continue; } // 終審的鏈身：不會被護盾吸收，也不會打一下就消失
        const px = b.x, py = b.y; b.t -= dt; b.ag = (b.ag || 0) + dt; if (b.pz) { if (b.ag > b.pz[0] && b.ag < b.pz[0] + b.pz[1]) continue; if (b.ag >= b.pz[0] + b.pz[1]) { const q = b.pz[2] || 1; b.vx *= q; b.vy *= q; b.pz = null; } } if (b.w) { const c = Math.cos(b.w * dt), s = Math.sin(b.w * dt), vx = b.vx; b.vx = vx * c - b.vy * s; b.vy = vx * s + b.vy * c; } if (b.home) { const e = b.home, d = hyp(e.x - b.x, e.y - b.y); if (d < 46 || e.hp <= 0) { b.dead = 1; continue; } } if (b.k === 4 && (b.sq -= dt) <= 0) { b.dead = 1; this.splitOrb(b, b.x, b.y); continue; } if (b.k === 2) { const p = this.near(b.x, b.y); if (p) { const a = Math.atan2(p.y - b.y, p.x - b.x), v = hyp(b.vx, b.vy); b.vx += (Math.cos(a) * v - b.vx) * dt * 0.9; b.vy += (Math.sin(a) * v - b.vy) * dt * 0.9; } } b.x += b.vx * dt; b.y += b.vy * dt; if (b.t <= 0 || T.solidAt(env, b.x, b.y)) { b.dead = 1; if (b.k === 4) this.splitOrb(b, px, py); continue; }
        for (const f of this.fields) {
          if (f.st === 2) continue; if (f.st) { if (b.sp !== f.id && this.inField(px, py, b.x, b.y, f)) { b.sp = f.id; const a = Math.atan2(b.vy, b.vx), v = hyp(b.vx, b.vy); for (const q of [-0.3, 0.3]) add.push({ id: this.nid++, x: b.x, y: b.y, vx: Math.cos(a + q) * v, vy: Math.sin(a + q) * v, r: b.r, dmg: b.dmg, t: b.t, k: b.k, sp: f.id }); } } else if (f.k === 'wall' ? crossWall(px, py, b.x, b.y, f, 4) : (f.k === 'ward' || f.dome) && hyp(b.x - f.x, b.y - f.y) < f.r && hyp(px - f.x, py - f.y) >= f.r - 6) { b.dead = 1; f.hot = 0.1; this.emit('absorb', { x: b.x, y: b.y }); break; }
        }
        if (b.dead) continue; if (this.jobBusy && hyp(this.cart.x - b.x, this.cart.y - b.y) < 30 + b.r) { b.dead = 1; this.cart.hp -= b.dmg * 0.55 * D.DIFF[this.diff].dmg; this.emit('cartHit', { x: b.x, y: b.y }); continue; } for (const p of this.players) if (!p.st && hyp(p.x - b.x, p.y - b.y) < 13 + b.r) { if (p.inv > 0 && p.dashT > 0) continue; this.harm(p, b.dmg, 'bullet'); if (b.k === 3) p.iced = Math.max(p.iced || 0, 1.8); b.dead = 1; break; }
      }
      this.bul = this.bul.filter((b) => !b.dead); if (this.bul.length < 520) this.bul.push(...add);
    }
    near(x, y) { let b = null, bd = 1e9; for (const p of this.players) if (!p.st) { const d = hyp(p.x - x, p.y - y); if (d < bd) { bd = d; b = p; } } return b; }

    /* ---------- 小怪 ---------- */
    target(e) { if (e.fear > 0) { let b = null, bd = 500; for (const f of this.foes) if (f !== e && f.hp > 0) { const d = hyp(f.x - e.x, f.y - e.y); if (d < bd) { bd = d; b = f; } } return b; } if (!e.tgt || e.tgt.st || this.rnd() < 0.004) { let b = null, bd = 1e9; for (const p of this.players) if (!p.st) { const d = hyp(p.x - e.x, p.y - e.y) * (0.75 + this.rnd() * 0.5) * (p.role === 'guard' ? 0.75 : 1); if (d < bd) { bd = d; b = p; } } e.tgt = b; } return e.tgt; }
    updateFoes(dt) {
      const env = this.env, hurry = this.contract === 'rush' ? 1.25 : 1;
      for (const e of this.foes) {
        if (e.hp <= 0) continue; if (e.shell) e.frz = e.daze = e.chill = 0; /* 打不到的時候也凍不住，才不會把無敵拖長 */ const F = D.FOES[e.k]; e.flash = Math.max(0, e.flash - dt); e.chill = Math.max(0, e.chill - 6 * dt); e.slowT = Math.max(0, (e.slowT || 0) - dt); e.wet = Math.max(0, e.wet - dt); e.fear = Math.max(0, e.fear - dt); if (e.ward && (e.wardT = (e.wardT || 0) - dt) <= 0 && !boss(e.k)) e.ward = 0;
        if (e.burn > 0.5) { const v = Math.max(6, e.burn * 0.9) * dt; e.burn = Math.max(0, e.burn - v); e.ba = (e.ba || 0) + v; } if (e.rot > 0.5) { const v = Math.max(4, e.rot * 0.45) * dt; e.rot = Math.max(0, e.rot - v); e.ba = (e.ba || 0) + v; } if (e.ba > 6) { const d = e.ba; e.ba = 0; this.hurt(e, d, { o: e.dotO || null, kind: 'burn' }); if (e.hp <= 0) continue; }
        { const q = hyp(e.kx, e.ky); if (q > 1000) { e.kx *= 1000 / q; e.ky *= 1000 / q; } }
        if (hyp(e.kx, e.ky) > 20) { // 擊退：可以推進海裡、撞牆
          const fast = hyp(e.kx, e.ky) > 130, hit = T.move(env, e, e.kx * dt, e.ky * dt, e.r, fast && !big(e.k)); if (hit && e.slamT > 0 && e.slam) { const o = e.slamO, d = e.slam; e.slam = 0; if (e.slamA && !F.elite) e.daze = 1; this.emit('slam', { x: e.x, y: e.y, r: 40 }); this.hurt(e, d, { o, kind: 'proc' }); if (e.hp <= 0) continue; } const k = Math.exp(-7 * dt); e.kx *= k; e.ky *= k; if (!big(e.k) && !F.fly && T.tileAt(env, e.x, e.y) === T.WATER) { const p = e.tgt && e.tgt.s ? this.near(e.x, e.y) : null; if (p) p.s.drown++; this.emit('splash', { x: e.x, y: e.y }); this.kill(e, p, 1); continue; }
        } else { e.kx = e.ky = 0; } if (e.slamT > 0) e.slamT -= dt; const bt = !big(e.k) && T.belt(env, e.x, e.y); if (bt) T.move(env, e, bt[0] * T.BELT_V * dt, bt[1] * T.BELT_V * dt, e.r, false);
        if (!boss(e.k) && T.zap(T.tileAt(env, e.x, e.y), this.t) === 2 && (e.zt = (e.zt || 0) - dt) <= 0) { e.zt = 0.5; this.hurt(e, 26 * D.SCALE.stage[this.stage], { o: null, kind: 'zap' }); if (e.hp <= 0) continue; }
        if (e.rotT > 0) e.rotT -= dt; if (e.prsT > 0) e.prsT -= dt; if (e.frI > 0) e.frI -= dt; if (F.elite === 2 && (e.frz > 0 || e.daze > 0)) { e.al = (e.al || 0) + dt; e.cap = Math.max(0, (e.cap || 0) - dt); } /* 被凍住時，最短戰鬥時間照樣要走 */ if (e.frz > 0) { e.frz -= dt; e.w = 0; if (e.frz <= 0) this.crack(e); if (this.phase !== 'fight') return; continue; } if (e.daze > 0) { e.daze -= dt; e.w = 0; continue; } if (F.elite === 2) { this.updateBoss(e, dt); continue; } if (F.fix || F.dummy) continue;
        const p = this.target(e); if (!p) continue; const dx = p.x - e.x, dy = p.y - e.y, d = hyp(dx, dy) || 1, a = Math.atan2(dy, dx), v = F.spd * hurry * (e.slowT > 0 ? 0.45 : 1) * (1 - Math.min(0.5, e.chill / 200)) * (e.haste > 0 ? 1.35 : 1); if (e.haste > 0) e.haste -= dt; const dts = dt * hurry;
        e.lt -= dt; if (e.lt <= 0) { e.lt = 0.18 + this.rnd() * 0.08; e.see = (this.ev !== 'dark' || hyp(e.x - p.x, e.y - p.y) < 430) && T.los(env, e.x, e.y, p.x, p.y); e.way = e.see && T.los(env, e.x, e.y, p.x, p.y, true); } let gx = dx / d, gy = dy / d; if (!e.way) { const f = p.s ? this.flows[p.idx] : null, g = f && T.dir(env, f, e.x, e.y); if (g) { gx = g.x; gy = g.y; } }
        let mvx = 0, mvy = 0; const go = (f) => { mvx = gx * v * f; mvy = gy * v * f; }; e.at -= dts; if (e.act !== 'lunge' && e.act !== 'aim') { const fa = e.see ? a : Math.atan2(gy, gx), q = (e.k === 'shield' ? 2.1 : 7) * dt; e.face += clamp(adiff(fa, e.face), -q, q); }
        const bite = (dmg, r) => { if (e.fear > 0) { for (const f of this.foes) if (f !== e && f.hp > 0 && hyp(f.x - e.x, f.y - e.y) < e.r + f.r + 4 && this.rnd() < 0.2) this.hurt(f, 40 * D.SCALE.stage[this.stage], { o: null, kind: 'fear' }); return; } for (const q of this.players) if (!q.st && hyp(q.x - e.x, q.y - e.y) < r) this.harm(q, dmg, 'melee', e); };
        if (e.k === 'crawler' || e.k === 'shield') {
          const R = e.k === 'crawler' ? 118 : 100, W = e.k === 'crawler' ? 0.42 : 0.6; if (e.act === 'wind') { e.w = 1 - Math.max(0, e.at) / W; if (e.at <= 0) { e.act = 'lunge'; e.at = 0.24; e.la = e.face; e.w = 1; } } else if (e.act === 'lunge') { mvx = Math.cos(e.la) * 640; mvy = Math.sin(e.la) * 640; bite(F.dmg, e.r + 17); if (e.at <= 0) { e.act = ''; e.w = 0; e.at = 0.8 + this.rnd() * 0.5; } } else { go(1); if (e.way) { const sw = Math.sin(this.t * 3 + e.seed * 20) * 0.5; mvx += -gy * v * sw; mvy += gx * v * sw; } if (d < R && e.see && e.at <= 0) { e.act = 'wind'; e.at = W; } }
        } else if (e.k === 'gunner' || e.k === 'shade') {
          if (!e.see || d > 430) go(1); else if (d < 250) go(-0.9); else { const q = e.seed > 0.5 ? 0.7 : -0.7; mvx = -Math.sin(a) * v * q; mvy = Math.cos(a) * v * q; } if (e.at <= 0.45 && d < 640 && e.see) { e.w = clamp(1 - e.at / 0.45, 0, 1); mvx *= 0.3; mvy *= 0.3; if (e.at <= 0) { if (e.fear > 0) this.hurt(p, 30 * D.SCALE.stage[this.stage], { o: null, kind: 'fear' }); else this.shoot(e.x + Math.cos(e.face) * 20, e.y + Math.sin(e.face) * 20, e.face + (this.rnd() - 0.5) * 0.1, 330, F.dmg * (e.rotA && e.rot > 5 ? 0.7 : 1)); if (e.k === 'shade') for (const j of [-0.24, 0.24]) this.shoot(e.x + Math.cos(e.face) * 20, e.y + Math.sin(e.face) * 20, e.face + j, 330, F.dmg); e.shots = (e.shots || 0) + 1; this.emit('eshot', { x: e.x, y: e.y }); if (e.shots % 3) e.at = 0.13; else { e.at = 1.7 + this.rnd() * 0.8; e.w = 0; } } } else if (e.at <= 0) { e.at = 0.6; e.w = 0; }
        } else if (e.k === 'sniper') {
          if (e.act !== 'aim') { if (!e.see) go(1); else if (d < 420) go(-1); else if (d > 720) go(1); if (e.at <= 0 && d < 900 && e.see && !e.fear) { e.act = 'aim'; e.at = 1.15; e.face = a; e.tl = this.tel({ k: 'line', x: e.x, y: e.y, a, l: 1400, r: 9, dur: 1.15, foe: e.id }); } } else { if (e.at > 0.35) e.face += clamp(adiff(a, e.face), -1.6 * dt, 1.6 * dt); let L = 60; while (L < 1400 && !T.solidAt(env, e.x + Math.cos(e.face) * L, e.y + Math.sin(e.face) * L)) L += 24; Object.assign(e.tl, { x: e.x, y: e.y, a: e.face, l: L }); e.w = 1 - Math.max(0, e.at) / 1.15; if (e.at <= 0) { this.lineHit(e.x, e.y, e.face, L, 16, F.dmg); this.emit('snipe', { x: e.x, y: e.y, a: e.face, l: L }); e.act = ''; e.w = 0; e.at = 2.2 + this.rnd(); } }
        } else if (e.k === 'bomber') {
          if (e.act === 'fuse') { e.w = 1 - e.at / 0.6; if (e.at <= 0) { this.blastAll(e.x, e.y, 115, F.dmg, e); this.kill(e, null); continue; } } else { go(1); if (d < 72) { e.act = 'fuse'; e.at = 0.6; e.tl = this.tel({ k: 'circle', x: e.x, y: e.y, r: 115, dur: 0.6, foe: e.id }); } }
        } else if (e.k === 'lobber') { // 隔著牆丟
          if (d > 560) go(1); else if (d < 300 && e.see) go(-0.9); e.w = clamp(1 - e.at / 0.5, 0, 1); if (e.at <= 0 && d < 680) { e.at = 2.6 + this.rnd(); e.w = 0; const n = 1 + (this.stage > 3 ? 1 : 0); for (let i = 0; i < n; i++) { const tx = p.x + (p.vx || 0) * 0.5 + (i ? (this.rnd() - 0.5) * 220 : 0), ty = p.y + (p.vy || 0) * 0.5 + (i ? (this.rnd() - 0.5) * 220 : 0); this.tel({ k: 'circle', x: tx, y: ty, r: 82, dur: 1.15, f: (t) => this.blastAll(t.x, t.y, 82, F.dmg, null) }); this.emit('lob', { x: e.x, y: e.y, x2: tx, y2: ty }); } }
        } else if (e.k === 'chanter') { // 替同伴補血、加速
          if (d < 380) go(-1); else if (d > 620) go(0.8); e.w = clamp(1 - e.at / 0.6, 0, 1); if (e.at <= 0) { e.at = 2.6; e.w = 0; let n = 0; for (const f of this.foes) if (f !== e && f.hp > 0 && n < 5 && hyp(f.x - e.x, f.y - e.y) < 330) { n++; f.hp = Math.min(f.max, f.hp + f.max * 0.16); f.haste = 2.5; this.emit('mendE', { x: e.x, y: e.y, x2: f.x, y2: f.y }); } }
        } else if (e.k === 'thief') { // 專吃力場
          let q = null, bd = 900; for (const f of this.fields) if (!f.st && f.k !== 'ward' && f.k !== 'ferryman' && !f.dome) { const z = hyp(f.x - e.x, f.y - e.y); if (z < bd) { bd = z; q = f; } } if (q) { const z = Math.atan2(q.y - e.y, q.x - e.x); if (T.los(env, e.x, e.y, q.x, q.y, true)) { mvx = Math.cos(z) * v; mvy = Math.sin(z) * v; } else go(1); if (bd < 60) { mvx = mvy = 0; q.t -= dt * 4; e.w = 0.9; if (this.rnd() < 0.08) this.emit('eat', { x: q.x, y: q.y }); } else e.w = 0; } else { e.w = 0; go(d > 200 ? 0.7 : -0.4); if (d < 45) bite(F.dmg, e.r + 16); }
        } else if (e.k === 'warden') {
          if (e.act === 'charge') { mvx = Math.cos(e.la) * 760; mvy = Math.sin(e.la) * 760; bite(F.dmg, e.r + 18); if (e.at <= 0) { e.act = ''; e.at = 1.4; for (let i = 0; i < 14; i++) this.shoot(e.x, e.y, (i / 14) * TAU, 235, 10, 8); this.emit('slam', { x: e.x, y: e.y, r: 90 }); } } else if (e.act === 'aim') { e.w = 1 - Math.max(0, e.at) / 0.9; if (e.at > 0.3) { e.face = a; e.tl.a = a; } e.tl.x = e.x; e.tl.y = e.y; if (e.at <= 0) { e.act = 'charge'; e.la = e.face; e.at = 0.62; e.w = 0; } } else if (e.act === 'ring') { e.w = 1; if (e.at <= 0) { e.ring++; const o = e.ring * 0.17; for (let i = 0; i < 12; i++) this.shoot(e.x, e.y, (i / 12) * TAU + o, 215, 10, 8); this.emit('eshot', { x: e.x, y: e.y }); e.at = 0.32; if (e.ring >= 4) { e.act = ''; e.w = 0; e.at = 1.6; } } } else { if (d > 150 || !e.see) go(1); if (e.at <= 0 && e.see) { if (this.rnd() < 0.55) { e.act = 'aim'; e.at = 0.9; e.tl = this.tel({ k: 'lane', x: e.x, y: e.y, a, l: 520, r: 44, dur: 0.9, foe: e.id }); } else { e.act = 'ring'; e.ring = 0; e.at = 0.55; } } }
        } else if (this['fo_' + e.k]) { const m = this['fo_' + e.k](e, { F, p, d, a, v, gx, gy, dt, dts, go, bite }); if (e.hp <= 0) continue; if (m) { mvx = m[0]; mvy = m[1]; } }
        T.move(env, e, mvx * dt, mvy * dt, e.r, !!F.fly);
      }
      const L = this.foes; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j], dx = b.x - a.x, dy = b.y - a.y, m = (a.r + b.r) * 0.92; if (Math.abs(dx) > m || Math.abs(dy) > m) continue; const d = hyp(dx, dy) || 1; if (d < m) { const k = (m - d) * 0.28; if (!big(a.k)) T.move(env, a, -(dx / d) * k, -(dy / d) * k, a.r, false); if (!big(b.k)) T.move(env, b, (dx / d) * k, (dy / d) * k, b.r, false); } }
      this.foes = L.filter((e) => e.hp > 0 || (boss(e.k) && !this.bossL.some((b) => b.hp > 0)));
    }
    guarded(p, x, y) { return this.fields.some((f) => !f.st && ((f.k === 'wall' && crossWall(x, y, p.x, p.y, f)) || ((f.k === 'ward' || f.dome) && hyp(p.x - f.x, p.y - f.y) < f.r))); }
    lineHit(x, y, a, l, w, dmg) { const bx = x + Math.cos(a) * l, by = y + Math.sin(a) * l; for (const p of this.players) if (!p.st && segDist(p.x, p.y, x, y, bx, by) < w + 12) { if (this.guarded(p, x, y)) { this.emit('absorb', { x: p.x, y: p.y }); continue; } this.harm(p, dmg, 'line'); } }
    blastAll(x, y, r, dmg, by) { this.emit('boom', { x, y, r, b: 1, h: 1 }); this.setOff(x, y, r); for (const p of this.players) if (!p.st && hyp(p.x - x, p.y - y) < r + 10) this.harm(p, dmg, 'blast'); if (by) for (const e of this.foes) if (e !== by && !boss(e.k) && e.hp > 0 && hyp(e.x - x, e.y - y) < r + e.r) this.hurt(e, 45 * D.SCALE.stage[this.stage], { o: null, kind: 'boom' }); }
    capHint() { if (this.bossL.some((b) => b.cap > 0) && !(this.hint > 2)) this.hint = 13; }
    updateTels(dt) { for (const t of this.tels) { if (t.foe) { const e = this.foes.find((q) => q.id === t.foe); if (!e || e.hp <= 0 || e.frz > 0 || e.daze > 0 || (!e.act && t.t > 0)) { t.dead = 1; if (e && (e.frz > 0 || e.daze > 0)) { e.act = ''; e.at = 1; } continue; } } t.t += dt; if (t.t >= t.dur) { t.dead = 1; if (t.f) t.f(t); } } this.tels = this.tels.filter((t) => !t.dead); }

    /* ---------- 主機：共用 ---------- */
    waiting() { return this.players.filter((p) => !p.bot && !(this.phase === 'contract' || VOTE[this.phase] ? p.voted : p.done)); }
    waitTick(dt) { // 多人時，一半的人選好就開始倒數，免得一個人離開座位卡住全隊
      if (this.phase === 'over') return; const h = this.players.filter((p) => !p.bot).length, w = this.waiting(), k = this.phase + this.stage; if (this.waitK !== k) { this.waitK = k; this.waitT = 0; }
      if (h < 2 || !w.length || h - w.length < h / 2) { if (this.waitT) { this.waitT = 0; this.dirty(); } return; } if (!this.waitT) { this.waitT = D.SCALE.wait; this.dirty(); return; } this.waitT -= dt; if (this.waitT > 0) return; this.waitT = 0;
      if (this.phase === 'reward') { for (const p of w) p.bot = true; this.autoBots(); for (const p of w) { p.bot = false; if (this.phase === 'reward') p.done = true; } } else for (const p of w) if (this.phase === 'contract') p.voted = 'clean'; else if (VOTE[this.phase]) p.voted = this.offers[0]; else p.done = true; this.dirty(); this.checkDone();
    }
    heatUp(dt) { const [a] = D.SCALE.heat, t = this.heatT; this.heatT += dt; if (t < a && this.heatT >= a) { this.emit('heat', {}); this.dirty(); } }
    get heat() { const [a, b] = this.god ? D.SCALE.heat : D.SCALE.heatR, t = this.god ? this.heatT : this.room ? this.room.hot || 0 : 0; return t > a ? 1 + (t - a) / b : 1; }
    /* 主機登場／變身的畫面：播放時整場凍結（不計時、誰都不會受傷），真人都看完才開打。最多等 12 秒，免得有人卡住全隊 */
    showCut(f) { if (!this.hasHuman()) return; this.cutN = ((this.cutN || 0) + 1) % 10; this.cut = { g: this.god, f, n: this.cutN, t: 0 }; for (const p of this.players) p.seen = 0; this.dirty(); }
    cutTick(dt) { const c = this.cut; c.t += dt; if (c.t < 12 && this.players.some((p) => !p.bot && !p.seen)) return; this.cut = null; for (const p of this.players) { p.inp.cast = 0; p.inp.dash = 0; } this.dirty(); }
    spawnBoss() { this.heatT = 0; this.docOn = 0; this.allyBoss();
      const k = this.god, w = this.env.w; const mk = (x, y, v) => { const e = this.addFoe(k, x, y); Object.assign(e, { ph: 1, act: 'intro', at: 1.5, last: '', q: [], v: v || 0 }); if (D.lives(k, this.diff) > 1) { e.max0 = e.max; e.max *= D.SCALE.first; e.hp = e.max; } /* 有第二條命的主機，第一條命比較薄；後面幾條命照 max0 算，不受影響 */ this.bossL.push(e); return e; }; if (k === 'gate') { mk(w * 0.36, 300, 0); mk(w * 0.64, 300, 1); } else mk(w / 2, 300); this.boss = this.bossL[0]; this.emit('boss', { g: k }); this.dirty();
    }
    breakBoss(e) { this.endMove(e); e.brk = 0; e.brkN = (e.brkN || 1) * 1.35; e.stun = e.at = D.DIFF[this.diff].down; e.act = 'stun'; e.q = []; this.beams = []; this.links = []; this.tels = this.tels.filter((t) => t.k === 'warp'); this.emit('break', { x: e.x, y: e.y }); }
    strike(x, y, r, dmg, dur) { this.tel({ k: 'circle', x: clamp(x, 80, this.env.w - 80), y: clamp(y, 80, this.env.h - 80), r, dur, f: (t) => { this.emit('bolt', { x: t.x, y: t.y, r }); for (const p of this.players) if (!p.st && hyp(p.x - t.x, p.y - t.y) < r + 8) this.harm(p, dmg, 'bolt'); } }); }
    laneHit(x, y, a, l, r, dmg, dur, ev) { this.tel({ k: 'lane', x, y, a, l, r, dur, f: (t) => { for (const p of this.players) if (!p.st && segDist(p.x, p.y, t.x, t.y, t.x + Math.cos(t.a) * t.l, t.y + Math.sin(t.a) * t.l) < t.r + 8) this.harm(p, dmg, 'grid'); this.emit(ev || 'gridHit', { x: t.x, y: t.y, a: t.a, l: t.l, r: t.r }); } }); }
    hover(e, dt, cx, cy, ax, ay, k) { e.x += (this.env.w * cx + Math.sin(this.t * 0.35 + e.v * 3) * ax - e.x) * dt * k; e.y += (this.env.h * cy + Math.sin(this.t * 0.5 + e.v) * ay - e.y) * dt * k; }
    guards(e, k, n, ph) { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * TAU + 0.5; this.warp(k, clamp(this.env.w / 2 + Math.cos(a) * 480, 120, this.env.w - 120), clamp(this.env.h / 2 + Math.sin(a) * 360, 120, this.env.h - 120)); } void ph; }
    squad(e) { // 血量掉到門檻，固定叫一小隊；場上已經很多怪就跳過
      if (e !== this.bossL.find((b) => b.hp > 0)) return; const a = this.bossL.reduce((q, b) => q + Math.max(0, b.hp), 0) / this.bossL.reduce((q, b) => q + b.max, 0), lim = e.form ? [0.6] : [0.75, 0.4]; if (!(a < lim[e.sq || 0])) return;
      const k = (e.sq || 0) + 1; for (const b of this.bossL) b.sq = k; if (this.foes.filter((f) => !boss(f.k)).length > 4) return; const l = D.SQUAD[e.k], n = 1 + Math.ceil(this.n / 2); for (let i = 0; i < n; i++) this.warp(l[i % l.length]); this.emit('squad', { x: e.x, y: e.y - e.r });
    }
    A_quad(e, n) { // 象限停電：四塊地板三塊通電
      const W = this.env.w - 100, H = this.env.h - 100; let was = -1; for (let w = 0; w < n; w++) e.q.push({ t: 0.2 + w * 2.3, f: () => { let s = (this.rnd() * 4) | 0; if (s === was) s = (s + 1) % 4; was = s; const r = H / 12; for (let q = 0; q < 4; q++) if (q !== s) for (let i = 0; i < 3; i++) this.laneHit(50 + (q % 2) * W / 2 + r * 0.6, 50 + (q >> 1) * H / 2 + r * (1 + i * 2), 0, W / 2 - r * 1.2, r - 4, 26, 1.9); } }); e.at = 0.8 + n * 2.3;
    }
    updateBoss(e, dt) {
      if (e.act !== 'intro' && e.act !== 'reboot') e.al = (e.al || 0) + dt; e.cap = Math.max(0, (e.cap || 0) - dt);
      e.at -= dt; e.brk = Math.max(0, e.brk - 1.2 * dt); const L = this.alive; if (!L.length) return;
      for (const j of e.q) j.t -= dt; const due = e.q.filter((j) => j.t <= 0); e.q = e.q.filter((j) => j.t > 0); for (const j of due) j.f(); if (this.phase !== 'fight') return;
      if (e.act === 'reboot') { this.rebooting(e, dt); return; } if (e.act !== 'intro') this.squad(e); if ((this.hell || this.lite) && D.MOVES[e.k] && e.act !== 'intro') e.mc = (e.mc == null ? (this.hell ? 5 : 8) : e.mc) - dt; if (e.form >= 2 && e.mv) { this.moveStep(e, dt, L); return; } if (e.form >= 2) { this.form2(e, dt, L); return; }
      const sum = this.bossL.reduce((a, b) => a + Math.max(0, b.hp), 0) / this.bossL.reduce((a, b) => a + b.max, 0), r = e.k === 'gate' ? sum : e.hp / e.max, ph = r > 0.66 ? 1 : r > 0.33 ? 2 : 3;
      if (ph !== e.ph) { this.endMove(e); e.ph = ph; e.stun = 0; e.act = 'shift'; e.at = 2; e.q = []; this.beams = []; this.links = []; if (e === this.bossL.find((b) => b.hp > 0)) { this.bul = []; this.emit('phase', { i: ph, x: e.x, y: e.y, g: e.k }); } for (const p of L) { const d = hyp(p.x - e.x, p.y - e.y) || 1; if (d < 300) { p.vx = ((p.x - e.x) / d) * 900; p.vy = ((p.y - e.y) / d) * 900; } } if (e.k === 'thunder') this.guards(e, 'pylon', 3); if (e.k === 'yama') this.candles(e); if (e.k === 'mirror') this.shuffle(e, ph); return; }
      e.ward = 0; const pyl = this.foes.filter((f) => f.k === 'pylon'); if (pyl.length) e.ward = 0.35; if (e.k === 'gate') { const o = this.bossL.find((b) => b !== e && b.hp > 0); if (o && !(e.stun > 0) && e.act !== 'duel' && hyp(o.x - e.x, o.y - e.y) < 300) { e.ward = D.SCALE.twin; this.hint = 5; } }
      if (e.stun > 0) { e.stun -= dt; if (e.stun <= 0) { e.act = ''; e.at = 0.6; } return; } if (e.mv) { this.moveStep(e, dt, L); return; } this['ai_' + e.k](e, dt, ph, L); if (e.mv) return;
      if (e.k !== 'mirror') for (const p of L) if (hyp(p.x - e.x, p.y - e.y) < e.r + 14) this.harm(p, 14, 'touch');
      if (pyl.length > 1 && (e.grid = (e.grid || 0) - dt) <= 0) { e.grid = 0.3; pyl.forEach((a, i) => { const b = pyl[(i + 1) % pyl.length]; if (a !== b) for (const p of L) if (segDist(p.x, p.y, a.x, a.y, b.x, b.y) < 15) this.harm(p, 11, 'grid'); }); }
    }
    choose(e, pool, rest) { // 回傳要出的招；還在忙就回 null
      if (e.at > 0) return null; if (e.act && e.act !== 'rest') { e.act = 'rest'; e.at = rest[e.ph] * (e.rage ? 0.7 : 1); return null; } if ((this.hell || this.lite) && e.mc <= 0) { this.startMove(e); return null; } const op = pool.filter((q) => q[0] !== e.last && q[1] > 0); let R = this.rnd() * op.reduce((s, q) => s + q[1], 0), a = op[0][0]; for (const q of op) if ((R -= q[1]) <= 0) { a = q[0]; break; } e.last = e.act = a; this.emit('act', { a, x: e.x, y: e.y }); return a;
    }
    // 招式庫：很多主機共用，參數不同
    A_fan(e, n, m, gap, spd, k) { for (let i = 0; i < n; i++) e.q.push({ t: 0.45 + i * 0.6, f: () => { for (const p of this.alive) { const a = Math.atan2(p.y - e.y, p.x - e.x); for (let j = -m; j <= m; j++) this.shoot(e.x, e.y, a + j * gap, spd, 10, 8, k || 1); } this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.6 + n * 0.6; }
    A_spiral(e, n, arms, spd) { const d = this.rnd() < 0.5 ? 1 : -1, a0 = this.rnd() * TAU; for (let i = 0; i < n; i++) e.q.push({ t: 0.5 + i * 0.085, f: () => { for (let j = 0; j < arms; j++) this.shoot(e.x, e.y, a0 + d * i * 0.19 + (j / arms) * TAU, spd, 10, 8, 1); if (i % 3 === 0) this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.7 + n * 0.085; }
    A_strike(e, n, extra, dmg) { for (let i = 0; i < n; i++) e.q.push({ t: 0.15 + i * 0.5, f: () => { for (const p of this.alive) this.strike(p.x + p.vx * 0.35, p.y + p.vy * 0.35, 88, dmg, 0.85); for (let j = 0; j < extra; j++) this.strike(this.rnd() * this.env.w, this.rnd() * this.env.h, 88, dmg, 0.85); } }); e.at = n * 0.5 + 0.9; }
    A_beam(e, n, v) { v *= this.rnd() < 0.5 ? 1 : -1; const a0 = this.rnd() * TAU; for (let i = 0; i < n; i++) this.beams.push({ id: this.nid++, e, x: e.x, y: e.y, a: a0 + (i / n) * TAU, l: 1500, r: 13, v, t: 0, T: 6.2, on: 0 }); e.at = 6.2; e.q.push({ t: 1.1, f: () => this.emit('beam', { x: e.x, y: e.y }) }); }
    A_grid(e, dmg, n) { const v = this.rnd() < 0.5, W = this.env.w, H = this.env.h, len = v ? W : H; for (let w = 0; w < n; w++) e.q.push({ t: 0.1 + w * 1.15, f: () => { for (let x = 120 + (w % 2) * 95; x < len - 40; x += 190) this.laneHit(v ? x : 50, v ? 50 : x, v ? Math.PI / 2 : 0, (v ? H : W) - 100, 42, dmg, 1.05); } }); e.at = 0.6 + n * 1.15; }
    A_ring(e, n, spd) { for (let i = 0; i < n; i++) e.q.push({ t: 0.4 + i * 0.42, f: () => { const o = i * 0.13; for (let j = 0; j < 18; j++) this.shoot(e.x, e.y, (j / 18) * TAU + o, spd, 10, 8, 1); this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.7 + n * 0.42; }
    A_adds(e, l, n) { for (let i = 0; i < n; i++) e.q.push({ t: 0.1 + i * 0.12, f: () => this.warp(this.pick(l)) }); e.at = 1.2; }
    A_wave(e, n, dmg, spd) { for (let i = 0; i < n; i++) e.q.push({ t: 0.2 + i * 1.25, f: () => { const v = this.rnd() < 0.5, d = this.rnd() < 0.5 ? 1 : -1, L = v ? this.env.w : this.env.h, g = 190, gaps = [140 + this.rnd() * (L - 280 - g)]; gaps.push((gaps[0] + L * 0.45) % (L - 200)); this.waves.push({ id: this.nid++, fr: 0, v: v ? 1 : 0, p: d > 0 ? 20 : (v ? this.env.h : this.env.w) - 20, d, s: spd, w: 0.9, gaps, g, hit: new Set(), dmg }); this.emit('tidal', {}); } }); e.at = 1 + n * 1.25; }
    updateBeams(dt) { for (const b of this.beams) { b.t += dt; b.a += b.v * dt; b.x = b.e.x; b.y = b.e.y; b.on = b.t > 1.1 ? 1 : 0; if (b.on) { const x = b.x + Math.cos(b.a) * b.l, y = b.y + Math.sin(b.a) * b.l; for (const p of this.alive) if (segDist(p.x, p.y, b.x, b.y, x, y) < b.r + 12) this.harm(p, 15, 'beam'); } } this.beams = this.beams.filter((b) => b.t < b.T && b.e.hp > 0); }
    updateWaves(dt) {
      for (const w of this.waves) {
        if (w.fr) { const o = w.d; w.d += w.v * dt; const c = Math.cos(w.a), s = Math.sin(w.a), P = this.players[w.o]; w.cx = w.x + c * w.d; w.cy = w.y + s * w.d; const inn = (q, pad) => { const dx = q.x - w.x, dy = q.y - w.y, f = dx * c + dy * s; return f > o - 30 && f < w.d + 40 && Math.abs(-dx * s + dy * c) < w.hw + pad; }; for (const e of this.foes) if (e.hp > 0 && inn(e, e.r)) { if (!w.hit.has(e.id)) { w.hit.add(e.id); this.hurt(e, w.dmg, { o: P, kind: 'wave', n: 1 }); } if (!big(e.k)) { e.kx = c * 560; e.ky = s * 560; } } for (const q of this.players) if (!w.hit.has(-1 - q.idx) && inn(q, 16)) { w.hit.add(-1 - q.idx); if (q.st === 1) { this.raise(q, 0.5); P.s.revive++; } else if (!q.st) { this.heal(q, q.maxHp * 0.5); if (q.ramp > 0 && !q.own) this.endRamp(q, P); } } this.bul = this.bul.filter((b) => !inn(b, 0)); if (w.d > w.max) w.dead = 1; continue; }
        if (w.w > 0) { w.w -= dt; continue; } w.p += w.d * w.s * dt; const end = w.v ? this.env.h : this.env.w; if (w.p < 0 || w.p > end) w.dead = 1; for (const p of this.alive) { const a = w.v ? p.y : p.x, b = w.v ? p.x : p.y; if (Math.abs(a - w.p) < 26 && !w.hit.has(p.idx) && !w.gaps.some((g) => b > g && b < g + w.g)) { if (p.dashT > 0 || p.inv > 0.3) continue; w.hit.add(p.idx); this.harm(p, w.dmg, 'wave'); if (w.v) p.vy = w.d * 700; else p.vx = w.d * 700; } }
      } this.waves = this.waves.filter((w) => !w.dead);
    }
    zeroHint() { this.hint = this.links.some((l) => l.k === 1) ? 26 : this.links.some((l) => l.k === 2) ? 27 : this.tels.some((t) => t.k === 'pool') ? 28 : this.haz.some((h) => h.k === 'bad') ? 29 : this.fields.some((f) => f.st === 2) ? 30 : this.haz.some((h) => h.k === 'safe') ? 11 : this.tels.some((t) => t.k === 'name') ? 7 : this.refT > 0 ? 10 : this.hint12 > 0 ? 12 : 1; }
    updateLinks(dt) { // 債鎖、吸取、連帶判決
      for (const l of this.links) { l.t -= dt; if (l.k === 1) { if (this.drainLink(l, dt)) { l.dead = 1; if (this.phase !== 'fight') return; const G = l.G; if (--G.left <= 0) { l.e.dg = null; if (G.cut === G.n) { l.e.brk = Math.min(99, l.e.brk + 28); this.emit('drainOff', { x: l.e.x, y: l.e.y }); } else if (G.got > 1) this.emit('drained', { x: l.e.x, y: l.e.y }); } } continue; } if (l.k === 2) { if (this.oathLink(l)) l.dead = 1; if (this.phase !== 'fight') return; continue; } const e = l.e, p = this.players[l.p]; if (e.hp <= 0 || p.st || e.stun > 0) { l.dead = 1; continue; } if (l.T - l.t > 0.7) for (const f of this.fields) if (!f.st && (f.k === 'wall' ? crossWall(e.x, e.y, p.x, p.y, f) : f.hw ? [0.2, 0.4, 0.6, 0.8, 1].some((k) => inLane(f, e.x + (p.x - e.x) * k, e.y + (p.y - e.y) * k)) : segDist(f.x, f.y, e.x, e.y, p.x, p.y) < f.r)) { l.dead = 1; e.brk = Math.min(99, e.brk + 14); this.emit('snap', { x: (e.x + p.x) / 2, y: (e.y + p.y) / 2 }); break; } if (!l.dead && l.t <= 0) { l.dead = 1; p.inv = 0; this.harm(p, 32, 'debt'); p.cred = Math.max(0, p.cred - 20); e.hp = Math.min(e.max, e.hp + e.max * 0.015); this.emit('collect', { x: p.x, y: p.y }); } } this.links = this.links.filter((l) => !l.dead);
    }

    /* ---------- 陷阱與地上的危險區 ---------- */
    addHaz(k, x, y, r, T0, o) { if (this.haz.length > 44) { const i = this.haz.findIndex((h) => h.k !== 'safe' && !DAMK.includes(h.k)); if (i >= 0) this.haz.splice(i, 1); } const h = Object.assign({ id: this.nid++, k, x, y, r, t: T0, T: T0, tk: 0.35 }, o); this.haz.push(h); return h; }
    zoneTick(k, x, y, r) { // 毒氣、火、冷媒：對玩家和小怪都有效
      const sc = D.SCALE.stage[this.stage];
      for (const p of this.players) if (!p.st && p.dashT <= 0 && hyp(p.x - x, p.y - y) < r + 6) { if (k === 'gas') { this.sting(p, 4, 'gas'); this.addDist(p, 4); } else if (k === 'fire') this.sting(p, 7, 'fire'); else { this.sting(p, 2, 'ice'); p.iced = 0.7; } if (this.phase !== 'fight') return; }
      for (const e of this.foes) if (e.hp > 0 && !boss(e.k) && hyp(e.x - x, e.y - y) < r + e.r * 0.5) { if (k === 'gas' && e.k !== 'spitter') e.rot = Math.min(e.rot + 9 * sc, e.max * 0.4 + 40); else if (k === 'fire' && e.k !== 'torch') e.burn = Math.min(e.burn + 13 * sc, e.max * 0.4 + 40); else if (k === 'ice' && e.k !== 'frost') this.chill(e, 16, 0); }
    }
    ignite(z) { // 毒氣遇火：整團爆開
      this.emit('ignite', { x: z.x, y: z.y, r: z.r }); const sc = D.SCALE.stage[this.stage], r = z.r * 1.25; if (z.trap) { z.trap.mute = this.t + 5; z.trap.s = 0; } else z.t = 0;
      for (const p of this.players) if (!p.st && hyp(p.x - z.x, p.y - z.y) < r) this.harm(p, 15, 'blast'); for (const e of this.foes) if (e.hp > 0 && hyp(e.x - z.x, e.y - z.y) < r + e.r) { this.hurt(e, 95 * sc, { o: null, kind: 'boom' }); this.push(e, z.x, z.y, 320); } this.setOff(z.x, z.y, r);
    }
    keg(u) { if (u.s) return; u.s = 1; u.q = 0; u.fu = 0.75; const r = D.TRAPS.bomb.r; this.emit('fuse2', { x: u.x, y: u.y }); this.tel({ k: 'circle', x: u.x, y: u.y, r, dur: 0.75, f: () => {
      u.s = 3; const sc = D.SCALE.stage[this.stage]; this.emit('boom', { x: u.x, y: u.y, r, b: 1, h: 1, keg: 1 }); for (const p of this.players) if (!p.st && hyp(p.x - u.x, p.y - u.y) < r + 8) this.harm(p, 24, 'blast'); if (this.phase !== 'fight') return;
      for (const e of this.foes) if (e.hp > 0 && hyp(e.x - u.x, e.y - u.y) < r + e.r) { this.hurt(e, 170 * sc, { o: null, kind: 'boom' }); this.push(e, u.x, u.y, 620); } this.addHaz('fire', u.x, u.y, 62, 3.2); this.setOff(u.x, u.y, r + 20); } }); }
    setOff(x, y, r) { if (this.traps) for (const u of this.traps) if (u.k === 'bomb' && u.s === 0 && hyp(u.x - x, u.y - y) < r + 14) this.keg(u); }
    updateHaz(dt) {
      const fires = [], gas = [];
      for (const u of this.traps) { const K = D.TRAPS[u.k]; if (u.k === 'bomb') { if (u.s === 1) u.q = Math.min(1, u.q + dt / 0.75); continue; } if (this.t < u.mute) { u.s = 0; continue; }
        const c = (this.t + u.ph) % K.P; u.s = c < K.idle ? 0 : c < K.idle + K.warn ? 1 : 2; u.q = u.s === 0 ? c / K.idle : u.s === 1 ? (c - K.idle) / K.warn : (c - K.idle - K.warn) / (K.P - K.idle - K.warn); if (u.s !== 2) { u.tk = 0; continue; } if ((u.tk -= dt) <= 0) { u.tk = 0.4; this.zoneTick(u.k, u.x, u.y, K.r); if (this.phase !== 'fight') return; } if (u.k === 'fire') fires.push([u.x, u.y, K.r]); if (u.k === 'gas') gas.push({ x: u.x, y: u.y, r: K.r, trap: u }); }
      for (const h of this.haz) { if (DAMK.includes(h.k)) continue; h.t -= dt; const age = h.T - h.t;
        if (h.k === 'bad') { h.r = h.r0 + (h.r1 - h.r0) * clamp((age - 0.9) / (h.T * 0.55), 0, 1); if (age > 0.9 && (h.tk -= dt) <= 0) { h.tk = 0.45; for (const p of this.alive) if (hyp(p.x - h.x, p.y - h.y) < h.r) { this.sting(p, 8, 'court'); if (this.phase !== 'fight') return; } } continue; }
        if (h.k === 'anchor') { h.x += h.vx * dt; h.y += h.vy * dt; if (h.x < 130 || h.x > this.env.w - 130) h.vx *= -1; if (h.y < 130 || h.y > this.env.h - 130) h.vy *= -1; h.x = clamp(h.x, 130, this.env.w - 130); h.y = clamp(h.y, 130, this.env.h - 130); if (!this.links.some((l) => l.h === h)) h.t = 0; continue; }
        if (h.k === 'safe') { h.x += h.vx * dt; h.y += h.vy * dt; const R = h.r0 + 30; if (h.x < R || h.x > this.env.w - R) h.vx *= -1; if (h.y < R || h.y > this.env.h - R) h.vy *= -1; h.x = clamp(h.x, R, this.env.w - R); h.y = clamp(h.y, R, this.env.h - R); h.r = h.r0 + (h.r1 - h.r0) * clamp((age - 2) / (h.T - 3), 0, 1); if (age > 2 && (h.tk -= dt) <= 0) { h.tk = 0.45; for (const p of this.alive) if (hyp(p.x - h.x, p.y - h.y) > h.r) { this.sting(p, 9, 'court'); if (this.phase !== 'fight') return; } } }
        else if (h.k === 'mine') { if (age > 0.8 && (h.t <= 0 || this.alive.some((p) => hyp(p.x - h.x, p.y - h.y) < 66))) { h.t = 0; h.f(h); } }
        else { if ((h.tk -= dt) <= 0) { h.tk = 0.4; this.zoneTick(h.k, h.x, h.y, h.r); if (this.phase !== 'fight') return; } if (h.k === 'fire') fires.push([h.x, h.y, h.r]); if (h.k === 'gas' && h.t > 0) gas.push(h); } }
      for (const z of gas) if (fires.some((q) => hyp(q[0] - z.x, q[1] - z.y) < q[2] + z.r * 0.6)) { this.ignite(z); if (this.phase !== 'fight') return; }
      this.haz = this.haz.filter((h) => h.t > 0);
    }

    /* ---------- 新的小怪：每種一個函式，回傳要走的速度 ---------- */
    hatch(e, n) { if (this.foes.length > 38) return; for (let i = 0; i < n; i++) { const a = this.rnd() * TAU, f = this.addFoe('drone', e.x + Math.cos(a) * 20, e.y + Math.sin(a) * 20); f.kid = e.id; f.kx = Math.cos(a) * 260; f.ky = Math.sin(a) * 260; f.max = f.hp *= 0.8; } this.emit('hatch', { x: e.x, y: e.y }); }
    fo_drone(e, c) { const { p, d, v, dx, dy } = c; void dx; void dy; const a = c.a + Math.sin(this.t * 4 + e.seed * 30) * 0.7; if (d < e.r + 22 && e.at <= 0 && !e.fear) { e.at = 0.9; if (p.s) this.harm(p, c.F.dmg, 'melee', e); e.kx = -Math.cos(c.a) * 420; e.ky = -Math.sin(c.a) * 420; } return [Math.cos(a) * v, Math.sin(a) * v]; }
    fo_hive(e, c) { const kids = this.foes.filter((f) => f.kid === e.id && f.hp > 0).length; e.w = 0; if (kids < 5) { e.w = clamp(1 - e.at / 0.8, 0, 0.98); if (e.at <= 0) { e.at = 3.6; this.hatch(e, 2); } } else e.at = Math.max(e.at, 1); const k = c.d > 420 || !e.see ? 1 : c.d < 260 ? -0.8 : 0; return [c.gx * c.v * k, c.gy * c.v * k]; }
    fo_spitter(e, c) { const { p, d } = c; e.w = clamp(1 - e.at / 0.5, 0, 0.98); if (e.at <= 0 && d < 620 && p.s) { e.at = 3.6 + this.rnd(); e.w = 0; const x = p.x + p.vx * 0.55, y = p.y + p.vy * 0.55; this.tel({ k: 'circle', x, y, r: 74, dur: 1.1, f: (t) => { this.emit('gas', { x: t.x, y: t.y }); this.addHaz('gas', t.x, t.y, 96, 4.6); } }); this.emit('lob', { x: e.x, y: e.y, x2: x, y2: y, g: 1 }); } const k = d > 540 || (!e.see && d > 300) ? 1 : d < 300 && e.see ? -0.9 : 0; return [c.gx * c.v * k, c.gy * c.v * k]; }
    fo_torch(e, c) {
      const { p, d, a, dt } = c; if (e.act === 'wind') { e.w = Math.min(0.9, 1 - Math.max(0, e.at) / 0.65); if (e.at <= 0) { e.act = 'spray'; e.at = 1.4; e.w = 1; this.emit('spray', { x: e.x, y: e.y }); } return [0, 0]; }
      if (e.act === 'spray') { e.w = 1; e.tick = (e.tick || 0) - dt; if (e.tick <= 0) { e.tick = 0.22; for (const q of this.alive) if (hyp(q.x - e.x, q.y - e.y) < 205 && Math.abs(adiff(Math.atan2(q.y - e.y, q.x - e.x), e.face)) < 0.44 && !this.guarded(q, e.x, e.y)) this.sting(q, c.F.dmg, 'fire'); for (const h of this.haz) if (h.k === 'gas' && h.t > 0 && hyp(h.x - e.x - Math.cos(e.face) * 110, h.y - e.y - Math.sin(e.face) * 110) < h.r) this.ignite(h); } if (e.at <= 0) { e.act = ''; e.w = 0; e.at = 1.7; const x = e.x + Math.cos(e.face) * 125, y = e.y + Math.sin(e.face) * 125; if (T.walkAt(this.env, x, y)) this.addHaz('fire', x, y, 56, 2.6); } return [Math.cos(e.face) * 35, Math.sin(e.face) * 35]; }
      if (d < 165 && e.see && e.at <= 0 && p.s) { e.act = 'wind'; e.at = 0.65; e.face = a; } return [c.gx * c.v, c.gy * c.v];
    }
    fo_frost(e, c) { const { d, a } = c; if (e.see && d < 600) { e.w = clamp(1 - e.at / 0.5, 0, 0.98); if (e.at <= 0) { e.at = 2.5 + this.rnd() * 0.6; e.w = 0; for (let i = -2; i <= 2; i++) this.shoot(e.x, e.y, a + i * 0.2, 245, c.F.dmg, 8, 3); this.emit('eshot', { x: e.x, y: e.y }); } } else e.at = Math.max(e.at, 0.5); const k = d > 430 || !e.see ? 1 : d < 280 ? -0.9 : 0; return [c.gx * c.v * k - Math.sin(a) * (k ? 0 : 45), c.gy * c.v * k + Math.cos(a) * (k ? 0 : 45)]; }
    fo_miner(e, c) { const { d, a, v } = c; if (e.at <= 0) { e.at = 2; if (this.haz.filter((h) => h.own === e.id).length < 4 && T.walkAt(this.env, e.x, e.y)) { const x = e.x, y = e.y, dmg = c.F.dmg; this.addHaz('mine', x, y, 24, 14, { own: e.id, f: () => this.tel({ k: 'circle', x, y, r: 96, dur: 0.5, f: () => this.blastAll(x, y, 96, dmg, null) }) }); this.emit('mine', { x, y }); } } const q = e.seed > 0.5 ? 1 : -1; if (d < 240 && e.see) { const b = a + Math.PI + q * 0.6; return [Math.cos(b) * v, Math.sin(b) * v]; } if (d > 460 || !e.see) return [c.gx * v, c.gy * v]; return [-Math.sin(a) * v * q * 0.8, Math.cos(a) * v * q * 0.8]; }
    fo_phase(e, c) {
      const { p, d, a } = c; if (e.act === 'aim') { e.w = 1 - Math.max(0, e.at) / 0.62; if (e.at <= 0) { this.emit('slam', { x: e.x, y: e.y, r: 84 }); for (const q of this.alive) if (hyp(q.x - e.x, q.y - e.y) < 92) this.harm(q, c.F.dmg, 'melee', e); e.act = ''; e.w = 0; e.at = 2.2 + this.rnd(); } return [0, 0]; }
      if (e.at <= 0 && d < 620 && p.s && !e.fear) { const b = p.aim != null ? p.aim + Math.PI : a; let x = p.x + Math.cos(b) * 62, y = p.y + Math.sin(b) * 62; if (!T.walkAt(this.env, x, y)) { x = p.x - Math.cos(b) * 62; y = p.y - Math.sin(b) * 62; } if (T.walkAt(this.env, x, y)) { this.emit('blink', { x: e.x, y: e.y }); e.x = x; e.y = y; this.emit('blink', { x, y }); e.act = 'aim'; e.at = 0.62; this.tel({ k: 'circle', x, y, r: 84, dur: 0.62, foe: e.id }); return [0, 0]; } }
      const k = d > 380 || !e.see ? 1 : d < 260 ? -0.8 : 0; return [c.gx * c.v * k - Math.sin(a) * c.v * 0.6, c.gy * c.v * k + Math.cos(a) * c.v * 0.6];
    }
    fo_aegis(e, c) { for (const f of this.foes) if (f !== e && f.hp > 0 && f.k !== 'aegis' && !boss(f.k) && !D.FOES[f.k].fix && hyp(f.x - e.x, f.y - e.y) < 175) { f.ward = 0.3; f.wardN = 1; f.wardT = 0.25; } const o = this.foes.find((f) => f !== e && f.hp > 0 && !big(f.k) && f.k !== 'drone' && f.k !== 'aegis'); if (o && hyp(o.x - e.x, o.y - e.y) > 90 && T.los(this.env, e.x, e.y, o.x, o.y, true)) { const q = Math.atan2(o.y - e.y, o.x - e.x); return [Math.cos(q) * c.v, Math.sin(q) * c.v]; } const k = c.d > 380 || !e.see ? 1 : c.d < 240 ? -0.8 : 0; return [c.gx * c.v * k, c.gy * c.v * k]; }
    fo_cannon(e, c) { // 菁英：重砲車
      const { d, a } = c; if (e.act === 'aim') { e.w = 1 - Math.max(0, e.at) / 1.1; if (e.at > 0.4) { e.face += clamp(adiff(a, e.face), -1.4 * c.dt, 1.4 * c.dt); } e.tl.a = e.face; if (e.at <= 0) { e.act = ''; e.w = 0; e.at = 1.5; this.emit('gridHit', { x: e.x, y: e.y, a: e.face, l: 900, r: 34 }); this.lineHit(e.x, e.y, e.face, 900, 34, 26); for (let i = 1; i < 5; i++) { const x = e.x + Math.cos(e.face) * i * 130, y = e.y + Math.sin(e.face) * i * 130; if (T.solidAt(this.env, x, y)) break; if (T.walkAt(this.env, x, y)) this.addHaz('fire', x, y, 50, 2.6); } } return [0, 0]; }
      if (e.at <= 0 && d < 760) { const r = this.rnd(); if (r < 0.4 && e.see) { e.act = 'aim'; e.at = 1.1; e.face = a; e.tl = this.tel({ k: 'lane', x: e.x, y: e.y, a, l: 900, r: 34, dur: 1.1, foe: e.id }); } else if (r < 0.8 || this.foes.length > 14) { e.at = 3; for (let i = 0; i < 3; i++) for (const p of this.alive.slice(0, 3)) this.later.push({ t: i * 0.4, f: () => { if (e.hp <= 0 || p.st) return; const x = p.x + p.vx * 0.5 + (this.rnd() - 0.5) * 60, y = p.y + p.vy * 0.5 + (this.rnd() - 0.5) * 60; this.tel({ k: 'circle', x, y, r: 92, dur: 1.15, f: (t) => this.blastAll(t.x, t.y, 92, 18, null) }); this.emit('lob', { x: e.x, y: e.y, x2: x, y2: y }); } }); } else { e.at = 3; this.hatch(e, 4); } }
      const k = d > 480 || !e.see ? 1 : d < 260 ? -0.7 : 0; return [c.gx * c.v * k, c.gy * c.v * k];
    }

    /* ---------- 主機的新招 ---------- */
    splitOrb(b, x, y) { for (let i = 0; i < 8; i++) this.shoot(x, y, (i / 8) * TAU + 0.2, 235, 9, 6, 1); this.emit('slam', { x, y, r: 46 }); }
    A_orbs(e, n) { for (let i = 0; i < n; i++) e.q.push({ t: 0.4 + i * 0.28, f: () => { const p = this.pick(this.alive); if (!p) return; const b = this.shoot(e.x, e.y, Math.atan2(p.y - e.y, p.x - e.x) + (this.rnd() - 0.5) * 0.9, 165, 15, 15, 4); if (b) b.sq = 1.5 + this.rnd() * 0.5; this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.9 + n * 0.28; }
    A_maw(e, ph) { const x = this.env.w / 2, y = this.env.h * 0.55; this.tel({ k: 'whirl', x, y, r: 330 + ph * 20, dur: 4.2, whirl: 1, f: () => { for (let j = 0; j < 2; j++) for (let i = 0; i < 20; i++) this.shoot(x, y, (i / 20) * TAU + j * 0.16, 190 + j * 70, 10, 8, 1); this.emit('slam', { x, y, r: 260 }); } }); e.at = 2.2; }
    A_jaws(e, n) { // 捕獸夾：左右兩排往中間咬，只能往缺口跑
      for (let w = 0; w < n; w++) e.q.push({ t: 0.2 + w * 1.5, f: () => { for (const p of this.alive) { const o = this.rnd() * Math.PI; for (const s of [0, Math.PI]) for (let i = -4; i <= 4; i++) { const q = o + s + i * 0.23, x = p.x + Math.cos(q) * 235, y = p.y + Math.sin(q) * 235; if (T.solidAt(this.env, x, y)) continue; const b = this.shoot(x, y, q + Math.PI, 215, 11, 8, 1); if (b) { b.pz = [0, 0.75]; b.t = 2; } } } this.emit('jaws', { x: e.x, y: e.y }); } }); e.at = 0.8 + n * 1.5; }
    A_sigils(e, n, m) { // 監視鏡頭：在你周圍一圈，依序對著你當下的位置開槍
      for (const p of this.sample(this.alive, n)) for (let i = 0; i < m; i++) e.q.push({ t: 0.2 + i * 0.24, f: () => { if (p.st) return; const q = (i / m) * TAU + 0.5, x = clamp(p.x + Math.cos(q) * 270, 60, this.env.w - 60), y = clamp(p.y + Math.sin(q) * 270, 60, this.env.h - 60), a = Math.atan2(p.y - y, p.x - x); this.emit('blink', { x, y }); this.tel({ k: 'line', x, y, a, l: 760, r: 9, dur: 0.85, f: () => { this.lineHit(x, y, a, 760, 12, 16); this.emit('snipe', { x, y, a, l: 760 }); } }); } }); e.at = 1.2 + m * 0.24; }
    A_pend(e, T0, n) { const p = this.near(e.x, e.y), a0 = p ? Math.atan2(p.y - e.y, p.x - e.x) : 1.57, N = Math.round(T0 / 0.075), d = this.rnd() < 0.5 ? 1 : -1; for (let i = 0; i < N; i++) e.q.push({ t: 0.5 + i * 0.075, f: () => { const a = a0 + d * Math.sin((i / N) * TAU * 1.5) * 1.05; for (let j = 0; j < n; j++) this.shoot(e.x, e.y, a + (j - (n - 1) / 2) * 0.13, 300, 10, 8, 1); if (i % 4 === 0) this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.8 + T0; }
    A_mines(e, n) { for (let i = 0; i < n; i++) e.q.push({ t: 0.1 + i * 0.09, f: () => { let x = 0, y = 0; for (let k = 0; k < 12; k++) { x = 110 + this.rnd() * (this.env.w - 220); y = 110 + this.rnd() * (this.env.h - 220); if (this.alive.every((p) => hyp(p.x - x, p.y - y) > 130)) break; } this.emit('lob', { x: e.x, y: e.y, x2: x, y2: y }); this.addHaz('mine', x, y, 26, 5 + this.rnd() * 1.5, { f: () => { for (const [a, l] of [[0, 330], [Math.PI, 330], [Math.PI / 2, 330], [-Math.PI / 2, 330]]) this.laneHit(x, y, a, l, 18, 17, 0.6); } }); } }); e.at = 1.4; }
    A_rings(e, n) { for (let i = 0; i < n; i++) e.q.push({ t: 0.4 + i * 0.62, f: () => { const w = i % 3 === 2 ? 0 : i % 2 ? 0.42 : -0.42, m = i % 3 === 2 ? 12 : 17; for (let j = 0; j < m; j++) { const b = this.shoot(e.x, e.y, (j / m) * TAU + i * 0.2, 190, 10, 8, 1); if (b) b.w = w; } this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.7 + n * 0.62; }
    A_helix(e, n) { const a0 = this.rnd() * TAU; for (let i = 0; i < n; i++) e.q.push({ t: 0.4 + i * 0.09, f: () => { for (const d of [-1, 1]) for (const o of [0, Math.PI]) { const b = this.shoot(e.x, e.y, a0 + o + d * i * 0.24, 235, 10, 8, d > 0 ? 1 : 3); if (b) { b.w = d * 0.35; b.pz = [1.2, 0.5, 1.45]; } } if (i % 4 === 0) this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 0.8 + n * 0.09; }
    A_bounce(e, n, v) { // 折線雷射：碰牆反彈兩次
      for (let w = 0; w < v; w++) e.q.push({ t: 0.2 + w * 1.35, f: () => { const o = this.rnd() * TAU; for (let i = 0; i < n; i++) { let x = e.x, y = e.y, a = o + (i / n) * TAU; for (let s = 0; s < 3; s++) { let l = 20; while (l < 1800 && !T.solidAt(this.env, x + Math.cos(a) * l, y + Math.sin(a) * l)) l += 12; this.laneHit(x, y, a, l, 13, 19, 1.25 + s * 0.06); const nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l, bx = x + Math.cos(a) * (l - 14), by = y + Math.sin(a) * (l - 14), hx = T.solidAt(this.env, nx, by), hy = T.solidAt(this.env, bx, ny); a = Math.atan2(Math.sin(a) * (hy ? -1 : 1), Math.cos(a) * (hx ? -1 : 1)); x = bx; y = by; } } } }); e.at = 0.6 + v * 1.35; }
    A_reflux(e) { // 彈幕倒流：打出去的子彈停住，再從背後飛回來
      for (let w = 0; w < 4; w++) e.q.push({ t: 0.3 + w * 0.5, f: () => { for (let j = 0; j < 20; j++) this.shoot(e.x, e.y, (j / 20) * TAU + w * 0.16, 235 - w * 14, 10, 8, 1); this.emit('eshot', { x: e.x, y: e.y }); } });
      e.q.push({ t: 2.9, f: () => { this.emit('reflux', { x: e.x, y: e.y }); this.refT = 3; for (const b of this.bul) { if (b.k === 2 || b.k === 4) continue; const d = hyp(e.x - b.x, e.y - b.y) || 1; b.vx = ((e.x - b.x) / d) * 330; b.vy = ((e.y - b.y) / d) * 330; b.w = 0; b.k = 5; b.t = 6; b.home = e; b.ag = 0; b.pz = [0, 0.8]; } } }); e.at = 5.6;
    }
    A_feint(e, n) { // 假判決：先亮的那一邊是騙你的，真的落在另一邊
      const W = this.env.w - 100, H = this.env.h - 100; for (let i = 0; i < n; i++) e.q.push({ t: 0.1 + i * 2.5, f: () => { const v = this.rnd() < 0.6, s = this.rnd() < 0.5, at = (q) => (v ? [50 + (q ? W * 0.75 : W * 0.25), 50, Math.PI / 2, H, W * 0.25 - 6] : [50, 50 + (q ? H * 0.75 : H * 0.25), 0, W, H * 0.25 - 6]), A = at(s), B = at(!s); this.hint12 = 3; this.tel({ k: 'fake', x: A[0], y: A[1], a: A[2], l: A[3], r: A[4], dur: 0.75, f: () => { this.emit('feint', { x: e.x, y: e.y }); this.laneHit(B[0], B[1], B[2], B[3], B[4], 24, 1.35, 'gavel'); } }); } }); e.at = 0.4 + n * 2.5; }
    A_court(e) { const r = 340, x = this.env.w * (e.x > this.env.w / 2 ? 0.32 : 0.68), y = clamp(this.env.h * 0.6, r + 40, this.env.h - r - 40), a = this.rnd() * TAU; this.addHaz('safe', x, y, r, 11, { r0: r, r1: 185, vx: Math.cos(a) * 62, vy: Math.sin(a) * 40 }); this.emit('court', { x, y }); for (let i = 0; i < 4; i++) e.q.push({ t: 2.6 + i * 1.9, f: () => { for (const p of this.alive) { const q = Math.atan2(p.y - e.y, p.x - e.x); for (let j = -1; j <= 1; j++) this.shoot(e.x, e.y, q + j * 0.2, 260, 10, 8, 1); } this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 10.4; }
    A_cross(e, n) { const o = this.rnd() * 0.8; for (let w = 0; w < n; w++) e.q.push({ t: 0.1 + w * 1.05, f: () => { for (let i = 0; i < 4; i++) this.laneHit(e.x, e.y, o + w * 0.52 + (i * TAU) / 4, 1500, 50, 22, 1.05, 'gavel'); } }); e.at = 0.7 + n * 1.05; }
    A_replay(e) { // 調閱前科：連放前面主機的招牌技
      const S = { debt: () => { const W = this.env.w, H = this.env.h, sk = this.sample([0, 1, 2, 3, 4, 5], 2); for (let i = 0; i < 6; i++) if (!sk.includes(i)) this.laneHit(50, 130 + i * ((H - 230) / 5), 0, W - 100, 52, 18, 1.15); }, tideb: () => { const q = { q: [], at: 0 }; this.A_wave(q, 1, 20, 450); q.q[0].f(); }, gate: () => { for (const [x, v] of [[70, 0], [this.env.w - 70, Math.PI]]) { const g = 100 + this.rnd() * (this.env.h - 420); for (let y = 80; y < this.env.h - 60; y += 46) if (y < g || y > g + 220) this.shoot(x, y, v, 270, 11, 9, 1); } }, mirror: () => { const q = { q: [] }; this.A_sigils(q, Math.min(2, this.alive.length), 6); for (const j of q.q) this.later.push({ t: j.t, f: j.f }); }, thunder: () => { for (const p of this.alive) this.strike(p.x + p.vx * 0.3, p.y + p.vy * 0.3, 95, 20, 0.9); for (let i = 0; i < 6; i++) this.strike(this.rnd() * this.env.w, this.rnd() * this.env.h, 95, 20, 0.9); } };
      const L = [...new Set(this.beaten.filter((k) => S[k]))]; for (const k of this.sample(['debt', 'tideb', 'gate', 'mirror'], 4)) if (L.length < 2 && !L.includes(k)) L.push(k); L.push(e.k === 'yama' ? 'thunder' : L[0]); L.slice(0, 3).forEach((k, i) => e.q.push({ t: 0.3 + i * 2, f: () => { this.emit('ghost', { g: k, x: e.x, y: e.y }); S[k](); } })); e.at = 7;
    }
    A_nova(e) { e.act = 'nova'; e.at = 7; e.sh = e.shM = clamp((this.dpsA || 0) * 3.6, e.max * 0.012, e.max * 0.09); this.emit('nova', { x: e.x, y: e.y }); for (let w = 0; w < 5; w++) e.q.push({ t: 0.8 + w * 1.15, f: () => { for (let j = 0; j < 14; j++) this.shoot(e.x, e.y, (j / 14) * TAU + w * 0.22, 175, 9, 8, 1); this.emit('eshot', { x: e.x, y: e.y }); } }); }

    A_steal(e, fs) { fs.sort((x, y) => y.chips.filter(Boolean).length - x.chips.filter(Boolean).length); const f = fs[0]; e.q.push({ t: 0.7, f: () => { if (!this.fields.includes(f) || f.st) return; f.st = 1; f.t = f.T = 9; f.hp = 420 * D.SCALE.boss[this.n - 1] * this.ramped('hp'); this.emit('steal', { x: f.x, y: f.y, x2: e.x, y2: e.y }); for (let i = 0; i < 7; i++) e.q.push({ t: 0.35 + i * 0.22, f: () => { const q = Math.atan2(f.y - e.y, f.x - e.x); for (const w of [-0.08, 0.08]) this.shoot(e.x, e.y, q + w, 290, 10, 8, 1); } }); } }); e.at = 3; }
    A_name(e, n, L) { for (const p of this.sample(L, Math.min(L.length, n))) { const t = this.tel({ k: 'name', x: p.x, y: p.y, r: 60, dur: 3, p: p.idx, f: () => { if (p.st) return; if (this.fields.some((f) => !f.st && (f.k === 'wall' ? hyp(p.x - f.x, p.y - f.y) < f.r : this.touch(f, p, 10)))) { this.emit('spared', { x: p.x, y: p.y }); e.brk = Math.min(99, e.brk + 12); } else { p.inv = 0; this.harm(p, 14, 'name'); this.addDist(p, 60); this.emit('named', { x: p.x, y: p.y }); } } }); t.p = p.idx; } e.at = 1.6; }

    /* ---------- 最終主機的第二條命 ---------- */
    reboot(e) {
      this.endMove(e);
      e.form = (e.form || 1) + 1; if (e.k !== 'gate') e.v = 1; e.max0 = e.max0 || e.max; e.dr = 0; e.dg = null; e.duo = ''; e.max = e.max0 * (e.k === 'gate' ? 1.15 : D.SCALE.life[e.form - 1]); e.r = D.FOES[e.k].r * D.bigger(e.k, e.form); this.boss = e; this.bossL = [e]; e.inv = 1; e.hp = 1; e.al = 0; e.cap = 0; e.sq = 0; e.dv = 0; e.open = 0; Object.assign(e, { act: 'reboot', at: 2.6, q: [], brk: 0, brkN: 1, stun: 0, frz: 0, chill: 0, burn: 0, rot: 0, tag: 0, ward: 0, sh: 0, w: 0, last: '', nv: D.BOSSES[e.k].tier >= 3 ? 0 : 9, ph: 2 });
      for (const f of this.foes) if (f !== e) { f.hp = 0; this.emit('kill', { x: f.x, y: f.y, r: f.r, ty: f.ty, h: 0 }); } this.foes = this.foes.filter((f) => f === e || f.hp > 0); this.bul = []; this.tels = []; this.beams = []; this.links = []; this.waves = []; this.haz = []; this.later = []; this.heatT = 0; this.hint = 0;
      for (const p of this.players) { if (p.st) this.raise(p, 0.45); else this.heal(p, p.maxHp * 0.25); const d = hyp(p.x - e.x, p.y - e.y) || 1; if (d < 420) { p.vx = ((p.x - e.x) / d) * 1000; p.vy = ((p.y - e.y) / d) * 1000; } } this.emit('reboot', { x: e.x, y: e.y, g: e.k, f: e.form }); this.showCut(e.form); this.dirty();
    }
    rebooting(e, dt) { const cx = this.env.w / 2, cy = this.env.h * 0.42; e.x += (cx - e.x) * dt * 1.6; e.y += (cy - e.y) * dt * 1.6; e.w = clamp(1 - e.at / 2.6, 0, 1); e.hp = Math.max(1, e.max * clamp((e.w - 0.25) / 0.7, 0, 1)); if (e.at > 0) return; e.inv = 0; e.hp = e.max; e.act = ''; e.at = 0.9; e.w = 0; this.emit('form2', { x: e.x, y: e.y, g: e.k, f: e.form }); if (e.k === 'mirror') this.shuffle(e, 3); for (let i = 0; i < 3; i++) this.later.push({ t: i * 0.3, f: () => { for (let j = 0; j < 24; j++) this.shoot(e.x, e.y, (j / 24) * TAU + i * 0.13, 210, 9, 8, 1); } }); }
    form2(e, dt, L) {
      const r = e.hp / e.max, ph = r > 0.5 ? 2 : 3; e.ph = ph; e.ward = 0; this.dpsT = (this.dpsT || 0) + dt; if (this.dpsT > 1) { this.dpsA = (this.dpsA || 0) * 0.8 + (this.dps / this.dpsT) * 0.2; this.dps = 0; this.dpsT = 0; } if (this.refT > 0) this.refT -= dt; if (this.hint12 > 0) this.hint12 -= dt;
      const court = this.haz.some((h) => h.k === 'safe'); this.hint = e.sh > 0 ? 9 : this.refT > 0 ? 10 : court ? 11 : this.hint12 > 0 ? 12 : this.tels.some((t) => t.k === 'name') ? 7 : 1;
      if (e.stun > 0) { e.stun -= dt; if (e.stun <= 0) { e.act = ''; e.at = 0.6; } return; } for (const p of L) if (hyp(p.x - e.x, p.y - e.y) < e.r + 14) this.harm(p, 14, 'touch');
      if (e.act === 'nova') { e.open = 1; e.w = clamp(e.sh / e.shM, 0, 1); this.hover(e, dt, 0.5, 0.45, 0, 0, 1.5); if (e.sh <= 0) { e.open = 0; e.w = 0; this.emit('shbreak', { x: e.x, y: e.y }); this.breakBoss(e); return; } if (e.at <= 0) { e.sh = 0; e.open = 0; e.w = 0; this.emit('novaHit', { x: e.x, y: e.y }); for (const p of this.alive) { if (this.fields.some((f) => !f.st && (f.k === 'wall' ? hyp(p.x - f.x, p.y - f.y) < f.r : this.touch(f, p, 12)))) { this.emit('spared', { x: p.x, y: p.y }); continue; } p.inv = 0; this.harm(p, p.maxHp * 0.6, 'nova'); if (this.phase !== 'fight') return; } e.act = ''; e.at = 1.4; } return; }
      if (e.k === 'gate') { e.rage = 1; this.ai_gate(e, dt, ph, L); return; } if (e.k === 'mirror') { this.ai_mirror(e, dt, ph); return; }
      if (e.form === 3 && e.k === 'yama' && !court && e.act !== 'nova') { const r = Math.min(430, this.env.h / 2 - 60), a = this.rnd() * TAU; this.addHaz('safe', this.env.w / 2, this.env.h / 2, r, 40, { r0: r, r1: 270, vx: Math.cos(a) * 38, vy: Math.sin(a) * 24 }); this.emit('court', { x: this.env.w / 2, y: this.env.h / 2 }); }
      e.open = 0; if (e.at <= 0 && ((e.nv < 1 && r < 0.6) || (e.nv < 2 && r < 0.25))) { e.nv++; this.A_nova(e); return; }
      if (e.k === 'zero') { this.zero2(e, dt, ph, L, [0, 1, 0.75, 0.5]); return; }
      if (e.k === 'thunder' && this.volt(e, dt, ph)) return; if (e.k === 'yama' && this.judge(e, dt)) return;
      this.hover(e, dt, 0.5, 0.44, 300, 90, 0.7); const few = this.foes.length < 5, R = [0, 1, 0.75, 0.5]; let a;
      if (e.k === 'thunder') {
        const fs = this.fields.filter((f) => !f.st && f.k !== 'ward' && f.k !== 'ferryman' && !f.dome && !f.fus && f.t > 1.2); a = this.choose(e, [['quad', e.form > 2 ? 6 : 0], ['pend', 3], ['bounce', 4], ['reflux', 4], ['mines', 2.5], ['helix', 3], ['steal', fs.length ? 3 : 0], ['strike', 2], ['adds', few ? 1.5 : 0], ['replay', ph > 2 ? 3 : 0]], R);
        if (a === 'quad') this.A_quad(e, ph); if (a === 'pend') this.A_pend(e, 3, ph); if (a === 'bounce') this.A_bounce(e, 3 + (ph > 2), 2); if (a === 'mines') this.A_mines(e, 7 + this.n * 2); if (a === 'helix') this.A_helix(e, 26); if (a === 'strike') this.A_strike(e, 5, 3, 20); if (a === 'adds') this.A_adds(e, ['drone', 'aegis', 'frost', 'crawler'], 2 + this.n); if (a === 'steal') this.A_steal(e, fs);
      } else {
        a = this.choose(e, [['court', e.form > 2 ? 0 : 3], ['feint', 4], ['rings', 3], ['name', e.form > 2 ? 5 : 3], ['cross', 3.5], ['pend', 1.5], ['wave', 1.5], ['adds', few ? 1.5 : 0], ['replay', ph > 2 ? 4 : 1.5]], R);
        if (a === 'court') this.A_court(e); if (a === 'feint') this.A_feint(e, 2); if (a === 'rings') this.A_rings(e, 6); if (a === 'name') this.A_name(e, e.form > 2 ? 4 : 2, L); if (a === 'cross') this.A_cross(e, 3); if (a === 'pend') this.A_pend(e, 2.6, ph); if (a === 'wave') this.A_wave(e, 2, 21, 420); if (a === 'adds') this.A_adds(e, ['phase', 'torch', 'sniper', 'drone'], 1 + this.n);
      }
      if (a === 'reflux') this.A_reflux(e); if (a === 'replay') this.A_replay(e);
    }

    /* ---------- 高速移動（普通以上；無敵和穿盾只有崩潰）。每台一種走法，走完才回去出招 ---------- */
    startMove(e) {
      const go = (b, i) => { Object.assign(b, { act: 'move', at: 99, q: [], open: 0, dv: 0, w: 0, last: 'move', mv: { t: 0, n: 0, i } }); }; go(e, 0);
      if (e.k === 'gate') { const o = this.bossL.find((b) => b !== e && b.hp > 0 && !(b.stun > 0) && !['shift', 'intro', 'reboot'].includes(b.act)); if (o) go(o, 1); }
      this.emit('move', { g: e.k, x: e.x, y: e.y });
    }
    endMove(e, rest) {
      if (!e.mv) return; e.mv = null; e.shell = 0; e.inv = 0; e.w = 0; e.mc = (e.k === 'tideb' || e.k === 'yama' ? 13 : e.form >= 2 || e.ph > 1 ? 9 : 11) * (this.n > 1 ? 1 : 1.4) * (this.lite ? this.lite.gap : 1); this.bul = this.bul.filter((b) => b.seg !== e.id); for (const f of this.foes) if (f.own === e.id) { f.hp = 0; f.own = 0; } if (e.act === 'move') { e.act = 'rest'; e.at = rest || 0.8; }
    }
    get mvD() { return (this.n > 1 ? 1 : 0.8) * (this.lite ? this.lite.dmg : 1); }
    get mvS() { return this.lite ? this.lite.spd : 1; } // 整套動作的快慢；預警時間要跟著拉長
    get mvK() { return this.n > 1 ? 1 : 0.84; } // 一個人打：沒有隊友分散注意，移動招慢一點、隔久一點、零件和鏈身少一點
    moveStep(e, dt, L) { const m = e.mv; dt *= this.mvS; m.t += dt; e.at = 99; this.hint = (this.lite ? 20 : 14) + ['debt', 'tideb', 'gate', 'mirror', 'thunder', 'yama'].indexOf(e.k); this['mv_' + e.k](e, dt, L, m); }
    place(e, x, y) { const p = e.r + 58, X = clamp(x, p, this.env.w - p), Y = clamp(y, p, this.env.h - p), hit = X !== x || Y !== y; e.x = X; e.y = Y; return hit; } // 回傳有沒有碰到牆
    ram(e, dmg, pad) { for (const p of this.alive) if (hyp(p.x - e.x, p.y - e.y) < e.r + pad && !(this.lite && this.guarded(p, e.x, e.y)) && this.harm(p, dmg * this.mvD, 'melee')) { const d = hyp(p.x - e.x, p.y - e.y) || 1; p.vx = ((p.x - e.x) / d) * 750; p.vy = ((p.y - e.y) / d) * 750; if (this.phase !== 'fight') return; } }
    burst(x, y, n, spd) { for (let j = 0; j < n; j++) this.shoot(x, y, (j / n) * TAU + 0.1, spd, 10, 8, 1); }
    spear(x, y, a, dmg) { // 穿盾：紫線。站在護盾或牆後面只擋一半
      if (this.lite) { this.tel({ k: 'line', x, y, a, l: 1700, r: 10, dur: 0.9 / this.mvS, f: () => { this.emit('snipe', { x, y, a, l: 1700 }); this.lineHit(x, y, a, 1700, 15, dmg * this.mvD); } }); return; } // 普通、過載：一般紅線，護盾擋得住
      this.tel({ k: 'pierce', x, y, a, l: 1700, r: 15, dur: 0.9, f: () => { this.emit('spear', { x, y, a, l: 1700 }); const bx = x + Math.cos(a) * 1700, by = y + Math.sin(a) * 1700; for (const p of this.alive) if (segDist(p.x, p.y, x, y, bx, by) < 27) { const g = this.guarded(p, x, y); if (this.harm(p, dmg * this.mvD * (g ? 0.5 : 1), 'line') && g) this.emit('pierced', { x: p.x, y: p.y }); if (this.phase !== 'fight') return; } } });
    }
    // 清算：追擊。盯住最遠的人衝過去，越跑越快也越難轉彎，沿路掉硬幣，撞牆才停
    mv_debt(e, dt, L, m) {
      if (!m.s) { let p = null, bd = -1; for (const q of L) { const d = hyp(q.x - e.x, q.y - e.y); if (d > bd && !(L.length > 1 && m.p === q.idx)) { bd = d; p = q; } } p = p || L[0]; m.p = p.idx; m.s = 1; m.c = 0.75; m.a = Math.atan2(p.y - e.y, p.x - e.x); this.tel({ k: 'line', x: e.x, y: e.y, a: m.a, l: bd, r: 8, dur: 0.75 / this.mvS }); }
      const p = this.players[m.p], to = Math.atan2(p.y - e.y, p.x - e.x); m.c -= dt; if (m.s === 1) { e.w = clamp(1 - m.c / 0.75, 0, 0.85); if (m.c <= 0) { m.s = 2; m.c = 2.1; m.v = 280; m.k = 0; m.a = to; } return; }
      if (m.s === 3) { if (m.c <= 0) { if (++m.n >= 2 + (e.ph > 1)) this.endMove(e, 0.7); else m.s = 0; } return; }
      m.v = Math.min(640 * this.mvK, m.v + 480 * dt); if (!p.st) m.a += clamp(adiff(to, m.a), -1, 1) * Math.min(Math.abs(adiff(to, m.a)), (3 - m.v / 400) * dt); e.face = m.a; const hit = this.place(e, e.x + Math.cos(m.a) * m.v * dt, e.y + Math.sin(m.a) * m.v * dt);
      if ((m.k -= dt) <= 0) { m.k = 0.17; const b = this.shoot(e.x - Math.cos(m.a) * e.r, e.y - Math.sin(m.a) * e.r, 0, 0, 9, 9, 1); if (b) b.t = 2.2; } this.ram(e, 22, 16); if (this.phase !== 'fight' || !e.mv) return;
      if (hit || m.c <= 0) { if (hit) { this.emit('slam', { x: e.x, y: e.y, r: 130 }); this.burst(e.x, e.y, 12, 215); } e.w = 0; m.s = 3; m.c = hit ? 0.75 : 0.35; }
    }
    // 洩洪：潛行。沉下去，貼著人腳下游，再從水圈裡衝出來。水裡 1.8 秒打不到
    mv_tideb(e, dt, L, m) {
      if (m.t < 0.7) { e.w = m.t / 0.7; return; } if (!m.s) { m.s = 1; m.p = this.pick(L).idx; if (!this.lite) { e.inv = 1; e.shell = 1; } e.w = 1; this.emit('dive', { x: e.x, y: e.y }); } const u = m.t - 0.7, p = this.players[m.p].st ? this.near(e.x, e.y) : this.players[m.p]; if (!p) return;
      if (u < 0.9) { const a = Math.atan2(p.y - e.y, p.x - e.x) + Math.sin(u * 9) * 0.7, v = Math.min(720, hyp(p.x - e.x, p.y - e.y) * 5); this.place(e, e.x + Math.cos(a) * v * dt, e.y + Math.sin(a) * v * dt); return; }
      if (m.s === 1) { m.s = 2; const q = e.r + 60; m.x = clamp(p.x + p.vx * 0.25, q, this.env.w - q); m.y = clamp(p.y + p.vy * 0.25, q, this.env.h - q); this.tel({ k: 'circle', x: m.x, y: m.y, r: 155, dur: 0.9 / this.mvS }); } e.x += (m.x - e.x) * Math.min(1, 7 * dt); e.y += (m.y - e.y) * Math.min(1, 7 * dt); if (u < 1.8) return;
      e.x = m.x; e.y = m.y; this.endMove(e, 0.9); this.emit('surface', { x: e.x, y: e.y }); this.blastAll(e.x, e.y, 155, 24, null); if (this.phase !== 'fight') return; this.burst(e.x, e.y, 20, 235); if (e.ph > 1) { const q = { q: [], at: 0 }; this.A_wave(q, 1, 20, 420); q.q[0].f(); }
    }
    // 雙哨：飄移。繞著人甩尾，留下火痕，最後往圈內對衝；碰到稜鏡牆直接撞碎
    mv_gate(e, dt, L, m) {
      const C = L.reduce((a, p) => [a[0] + p.x / L.length, a[1] + p.y / L.length], [0, 0]); if (m.x == null) { m.x = C[0]; m.y = C[1]; m.a = Math.atan2(e.y - C[1], e.x - C[0]); if (m.i) { const o = this.bossL.find((b) => b !== e && b.mv); if (o && o.mv.a != null) m.a = o.mv.a + Math.PI; } m.d = 1; m.f = 0; m.g = 0.7; }
      if (!this.lite) for (const f of this.fields) if (f.k === 'wall' && !f.st && !f.fus && segDist(e.x, e.y, f.x - Math.sin(f.a) * f.r, f.y + Math.cos(f.a) * f.r, f.x + Math.sin(f.a) * f.r, f.y - Math.cos(f.a) * f.r) < e.r + 8) { f.t = 0; this.emit('crush', { x: f.x, y: f.y }); }
      if (m.t < 3.9) { m.x += (C[0] - m.x) * 0.8 * dt; m.y += (C[1] - m.y) * 0.8 * dt; m.a += (e.form ? 2.5 : 2.1) * this.mvK * dt * Math.min(1, m.t * 1.6); const R = 350 - 25 * m.t, x0 = e.x, y0 = e.y, k = Math.min(1, (m.t < 0.7 ? 5 : 11) * dt); this.place(e, e.x + (m.x + Math.cos(m.a) * R - e.x) * k, e.y + (m.y + Math.sin(m.a) * R - e.y) * k); e.face += clamp(adiff(Math.atan2(e.y - y0, e.x - x0) + 0.75, e.face), -9 * dt, 9 * dt);
        if (m.t > 0.6) { if ((m.f -= dt) <= 0) { m.f = 0.17; this.addHaz('fire', x0, y0, 40, 1.7); } if ((m.g -= dt) <= 0) { m.g = 0.6; const p = this.near(e.x, e.y); if (p) { const a = Math.atan2(p.y - e.y, p.x - e.x); for (const j of [-0.13, 0.13]) this.shoot(e.x, e.y, a + j, 270, 10, 8, 1); } this.emit('eshot', { x: e.x, y: e.y }); } this.ram(e, 20, 12); } return; }
      if (!m.s) { m.s = 1; m.b = Math.atan2(m.y - e.y, m.x - e.x); e.face = m.b; this.tel({ k: 'lane', x: e.x, y: e.y, a: m.b, l: 900, r: 52, dur: 0.8 / this.mvS }); } if (m.t < 4.7) { e.w = (m.t - 3.9) / 0.8; return; }
      if (this.place(e, e.x + Math.cos(m.b) * 1000 * dt, e.y + Math.sin(m.b) * 1000 * dt) || m.t > 5.4) { this.emit('slam', { x: e.x, y: e.y, r: 120 }); this.burst(e.x, e.y, 10, 215); this.endMove(e, 0.9); return; } this.ram(e, 24, 18);
    }
    // 鏡像：閃現。在人身邊連續換位，每個落點都留下一條會穿盾的瞄準線
    mv_mirror(e, dt, L, m) {
      const N = 3 + e.ph; if (m.n >= N) { if (m.t > N * 0.6 + 1) this.endMove(e, 0.6); return; } if (m.t < 0.35 + m.n * 0.6) return; const p = L[m.n % L.length], W = this.env.w, H = this.env.h; let x = 0, y = 0; for (let i = 0; i < 14; i++) { const a = this.rnd() * TAU, r = 300 + this.rnd() * 160; x = p.x + Math.cos(a) * r; y = p.y + Math.sin(a) * r; if (x > 130 && x < W - 130 && y > 130 && y < H - 130 && hyp(x - e.x, y - e.y) > 230) break; }
      m.n++; this.emit('blink', { x: e.x, y: e.y }); this.place(e, x, y); this.emit('blink', { x: e.x, y: e.y }); this.spear(e.x, e.y, Math.atan2(p.y + p.vy * 0.3 - e.y, p.x + p.vx * 0.3 - e.x), 17);
    }
    // 電網：分解部件追蹤。零件散開追人，核心在場上折線滑行，每停一次丟一支電矛
    mv_thunder(e, dt, L, m) {
      if (!m.s) { m.s = 1; m.c = 0.6; m.x = e.x; m.y = e.y; const n = this.n > 1 ? 4 : 2; this.emit('split', { x: e.x, y: e.y }); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.5, f = this.addFoe('part', e.x + Math.cos(a) * 80, e.y + Math.sin(a) * 80); Object.assign(f, { own: e.id, a, z: 0.6, pi: L[i % L.length].idx }); } }
      const P = this.foes.filter((f) => f.own === e.id && f.hp > 0), N = this.lite ? 3 : 4, back = m.n >= N; for (const f of P) {
        if (f.frz > 0 || f.daze > 0) continue; f.z -= dt; if (back) { f.x += (e.x - f.x) * 6 * dt; f.y += (e.y - f.y) * 6 * dt; continue; } let p = this.players[f.pi]; if (p.st) { p = this.near(f.x, f.y); if (!p) return; } if (f.z <= 0) f.a += clamp(adiff(Math.atan2(p.y - f.y, p.x - f.x), f.a), -2.1 * dt, 2.1 * dt); f.face = f.a; const v = f.z > 0 ? 260 : 345 * this.mvK; this.place(f, f.x + Math.cos(f.a) * v * dt, f.y + Math.sin(f.a) * v * dt);
        for (const q of L) if (!q.st && f.z <= 0 && hyp(q.x - f.x, q.y - f.y) < f.r + 15 && !(this.lite && this.guarded(q, f.x, f.y)) && this.harm(q, 14 * this.mvD, 'melee')) { f.a += Math.PI; f.z = 0.9; if (this.phase !== 'fight') return; }
      }
      if (back) { if ((m.c -= dt) <= 0) this.endMove(e, 0.8); return; } const d = hyp(m.x - e.x, m.y - e.y); if (d > 8) { const v = Math.min(d, 950 * dt); e.x += ((m.x - e.x) / d) * v; e.y += ((m.y - e.y) / d) * v; this.ram(e, 20, 12); return; }
      if ((m.c -= dt) > 0) return; if (m.t > 0.7) { m.n++; if (m.n >= N) { m.c = 0.7; return; } } for (let i = 0; i < 12; i++) { m.x = 190 + this.rnd() * (this.env.w - 380); m.y = 190 + this.rnd() * (this.env.h - 380); const q = hyp(m.x - e.x, m.y - e.y); if (q > 330 && q < 800) break; } m.c = 0.75; const p = this.pick(L); this.spear(e.x, e.y, Math.atan2(p.y + p.vy * 0.3 - e.y, p.x + p.vx * 0.3 - e.x), 19);
    }
    // 終審：蛇行。拖著一串鏈身左右穿場，走完停在場邊宣判，宣判的 2 秒打不到
    mv_yama(e, dt, L, m) {
      const W = this.env.w, H = this.env.h;
      if (!m.s) { m.s = 1; const l = e.x < W / 2 ? 0 : 1, ys = [0.3, 0.68, 0.34, 0.66], n = (this.lite ? 2 : 3) + (e.ph > 1), o = this.rnd() < 0.5 ? 0 : 1; m.w = []; for (let i = 0; i < n; i++) m.w.push([(i + l) % 2 ? W - 190 : 190, H * ys[(i + o) % 4]]); m.o = [e.x, e.y]; m.d = 0; m.h = [[e.x, e.y]]; for (let i = 0; i < (this.n > 1 ? 9 : 6); i++) { const b = this.shoot(e.x, e.y, 0, 0, 13, 20, 6); if (b) { b.seg = e.id; b.si = i; } } }
      if (m.s === 1) {
        const [tx, ty] = m.w[m.n], l = hyp(tx - m.o[0], ty - m.o[1]) || 1, ca = (tx - m.o[0]) / l, sa = (ty - m.o[1]) / l; m.d = Math.min(l, m.d + 520 * this.mvK * dt); const q = Math.sin((m.d / l) * Math.PI * Math.max(2, Math.round(l / 190))) * 105 * Math.min(1, l / 500); this.place(e, m.o[0] + ca * m.d - sa * q, m.o[1] + sa * m.d + ca * q); const h = m.h[0]; if (hyp(e.x - h[0], e.y - h[1]) > 9) { m.h.unshift([e.x, e.y]); if (m.h.length > 90) m.h.pop(); }
        for (const b of this.bul) if (b.seg === e.id) { let r = e.r * 0.9 + 30 + b.si * 46, i = 0, px = e.x, py = e.y; while (i < m.h.length) { const g = hyp(m.h[i][0] - px, m.h[i][1] - py); px = m.h[i][0]; py = m.h[i][1]; i++; if ((r -= g) <= 0) break; } b.x = px; b.y = py; } this.ram(e, 20, 14); if (this.phase !== 'fight' || !e.mv) return;
        if (m.d >= l) { m.o = [tx, ty]; m.d = 0; if (++m.n >= m.w.length) { m.s = 2; m.c = 2; if (!this.lite) { e.inv = 1; e.shell = 1; } this.bul = this.bul.filter((b) => b.seg !== e.id); this.emit('decree', { x: e.x, y: e.y }); for (const t of [0, 0.85]) this.later.push({ t: t + 0.01, f: () => { if (e.hp <= 0 || !e.mv) return; const w = W - 100, hh = H - 100, v = this.rnd() < 0.6, z = this.rnd() < 0.5 ? 0.75 : 0.25; if (v) this.laneHit(50 + w * z, 50, Math.PI / 2, hh, w * 0.25 - 6, 24, 1.1, 'gavel'); else this.laneHit(50, 50 + hh * z, 0, w, hh * 0.25 - 6, 24, 1.1, 'gavel'); } }); } } return;
      }
      if ((m.c -= dt) <= 0) this.endMove(e, 0.6);
    }

    /* ---------- 主機：各自的招式 ---------- */
    ai_debt(e, dt, ph, L) {
      this.hint = this.links.length ? 4 : 1; if (e.act !== 'jump') this.hover(e, dt, 0.5, 0.43, 330, 80, 0.7); const a = this.choose(e, [['fan', 3], ['chain', this.links.length || (this.safe && this.safe.st) ? 0 : 4], ['ledger', 3], ['jump', 3], ['coins', ph > 1 ? 3 : 0], ['adds', this.foes.length < 4 ? (ph > 1 ? 2.5 : 1.2) : 0], ['orbs', 3]], [0, 1.2, 0.95, 0.7]); if (a === 'orbs') this.A_orbs(e, 2 + ph);
      if (a === 'fan') this.A_fan(e, 2 + (ph > 1), 2 + ph, 0.14, 290); if (a === 'chain') { const T0 = this.sample(L, ph > 1 && L.length > 1 ? 2 : 1); for (const p of T0) this.links.push({ id: this.nid++, e, p: p.idx, t: 6, T: 6 }); this.emit('chain', { x: e.x, y: e.y }); e.at = 1.4; }
      if (a === 'ledger') { const W = this.env.w, H = this.env.h, rows = [0, 1, 2, 3, 4, 5].map((i) => 130 + i * ((H - 230) / 5)); for (let w = 0; w < 1 + (ph > 1); w++) e.q.push({ t: 0.1 + w * 1.3, f: () => { const skip = this.sample([0, 1, 2, 3, 4, 5], 2); rows.forEach((y, i) => { if (!skip.includes(i)) this.laneHit(50, y, 0, W - 100, 52, 18, 1.2); }); } }); e.at = 1.6 + 1.3 * (ph > 1); }
      if (a === 'jump') { for (let i = 0; i < ph; i++) e.q.push({ t: 0.1 + i * 1.35, f: () => { const p = this.pick(this.alive); if (!p) return; const x = clamp(p.x, 140, this.env.w - 140), y = clamp(p.y, 140, this.env.h - 140); e.w = 1; this.tel({ k: 'circle', x, y, r: 145, dur: 1, f: () => { e.x = x; e.y = y; e.w = 0; this.blastAll(x, y, 145, 24, null); for (let j = 0; j < 16; j++) this.shoot(x, y, (j / 16) * TAU, 230, 10, 8, 1); } }); } }); e.at = 0.4 + ph * 1.35; } if (a === 'coins') { for (let i = 0; i < 10 + ph * 3; i++) e.q.push({ t: i * 0.09, f: () => this.strike(this.rnd() * this.env.w, this.rnd() * this.env.h, 74, 16, 1.1) }); e.at = 2; } if (a === 'adds') this.A_adds(e, ['drone', 'drone', 'crawler', 'bomber'], 2 + this.n);
    }
    ai_tideb(e, dt, ph) {
      this.hint = 1; if (this.sluice(e, dt, ph, this.alive)) return; this.hover(e, dt, 0.5, 0.42, 360, 70, 0.6); const a = this.choose(e, [['wave', 4], ['bubble', 3], ['strike', 2.5], ['whirl', 2.5], ['ring', ph > 1 ? 3 : 1], ['adds', this.foes.length < 4 ? (ph > 1 ? 2 : 1) : 0], ['maw', ph > 1 ? 2.5 : 1]], [0, 1.1, 0.85, 0.6]); if (a === 'maw') this.A_maw(e, ph);
      if (a === 'wave') this.A_wave(e, 1 + ph, 20, 360 + ph * 30); if (a === 'strike') this.A_strike(e, 2 + ph, ph, 18); if (a === 'ring') this.A_ring(e, 2 + ph, 205); if (a === 'adds') this.A_adds(e, ['frost', 'crawler', 'drone', 'hive'], 1 + this.n); if (a === 'bubble') { const n = 5 + ph * 2 + this.n; for (let i = 0; i < n; i++) e.q.push({ t: 0.3 + i * 0.12, f: () => { const b = this.shoot(e.x, e.y, (i / n) * TAU, 120, 16, 19, 2); if (b) b.t = 9; } }); e.at = 1.8; }
      if (a === 'whirl') { for (let i = 0; i < 1 + ph; i++) { const p = this.alive[i % this.alive.length], x = clamp((p ? p.x : 800) + (this.rnd() - 0.5) * 300, 160, this.env.w - 160), y = clamp((p ? p.y : 500) + (this.rnd() - 0.5) * 300, 160, this.env.h - 160); this.tel({ k: 'whirl', x, y, r: 170, dur: 5, whirl: 1 }); } e.at = 1.6; }
    }
    ai_gate(e, dt, ph, L) {
      if (e.act === 'duel') return;
      const o = this.bossL.find((b) => b !== e && b.hp > 0); if (this.hint !== 5) this.hint = 1; let p = null, bd = -1; for (const q of L) { const d = (o ? hyp(q.x - o.x, q.y - o.y) : 0) - hyp(q.x - e.x, q.y - e.y) * 0.5; if (d > bd || !p) { bd = d; p = q; } } const a0 = Math.atan2(p.y - e.y, p.x - e.x); if (e.act !== 'dash') { e.face += clamp(adiff(a0, e.face), -1.7 * dt, 1.7 * dt); const d = hyp(p.x - e.x, p.y - e.y), v = e.act && e.act !== 'rest' ? 40 : 125 * (e.rage ? 1.35 : 1); if (d > 170) T.move(this.env, e, Math.cos(a0) * v * dt, Math.sin(a0) * v * dt, e.r, false); }
      if (e.act === 'dash' && e.dv) { if (T.move(this.env, e, Math.cos(e.da) * e.dv * dt, Math.sin(e.da) * e.dv * dt, e.r, false)) { e.dv = 0; e.open = 1; if (!e.form) e.at = Math.min(e.at, 1.6); this.emit('slam', { x: e.x, y: e.y, r: 120 }); for (let j = 0; j < 14; j++) this.shoot(e.x, e.y, (j / 14) * TAU, 220, 10, 8, 1); e.q.push({ t: 1.6, f: () => { e.open = 0; } }); } else for (const q of L) if (hyp(q.x - e.x, q.y - e.y) < e.r + 20) this.harm(q, 24, 'melee'); }
      const act = this.choose(e, [['dash', 4], ['fan', 3], ['wallb', 3], ['cross', e.form ? 3 : 0], ['mines', e.form ? 2 : 0], ['strike', e.v ? 3 : 1], ['ring', e.rage ? 4 : ph > 1 ? 2 : 0], ['jaws', 3], ['adds', this.foes.length < 4 ? (ph > 1 ? 2 : 0.8) : 0]], [0, 1.4, 1.1, 0.8]); if (act === 'cross') this.A_cross(e, 2); if (act === 'mines') this.A_mines(e, 5 + this.n); if (act === 'jaws') this.A_jaws(e, ph > 1 ? 2 : 1); if (act === 'adds') this.A_adds(e, ['drone', 'drone', 'shield', 'miner'], 1 + this.n); if (e.act === 'dash' && e.dv && ph > 1 && (e.tr = (e.tr || 0) - dt) <= 0) { e.tr = 0.09; this.addHaz('fire', e.x, e.y, 44, 3); } if (act === 'dash') { const go = () => { const q = this.near(e.x, e.y) || p, b = Math.atan2(q.y - e.y, q.x - e.x); e.dv = 0; e.open = 0; e.da = b; const t = this.tel({ k: 'lane', x: e.x, y: e.y, a: b, l: 1100, r: 52, dur: 0.95 }); e.face = b; e.q.push({ t: 0.95, f: () => { e.dv = 900; e.da = t.a; } }); }; if (e.form) { for (let i = 0; i < ph; i++) e.q.push({ t: 0.05 + i * 2.5, f: go }); e.at = 0.6 + ph * 2.5; } else { go(); e.at = 3.2; } } if (act === 'fan') this.A_fan(e, 2, 1 + ph, 0.16, 300); if (act === 'strike') this.A_strike(e, 2 + ph, 1, 18); if (act === 'ring') this.A_ring(e, 2 + ph, 210);
      if (act === 'wallb') { const v = e.v ? Math.PI : 0, x = e.v ? this.env.w - 70 : 70, gap = 100 + this.rnd() * (this.env.h - 420); for (let w = 0; w < 1 + ph; w++) e.q.push({ t: 0.6 + w * 0.8, f: () => { const g = gap + Math.sin(w * 1.3) * 130; for (let y = 80; y < this.env.h - 60; y += 46) if (y < g || y > g + 210) this.shoot(x, y, v, 250, 11, 9, 1); this.emit('eshot', { x, y: g }); } }); e.at = 1.2 + ph * 0.8; }
    }
    ai_mirror(e, dt, ph) {
      if (this.gloom(e, dt, ph)) return;
      const im = this.foes.filter((f) => f.k === 'image'); this.hint = im.length ? 6 : 1; e.y += Math.sin(this.t * 2) * 6 * dt; const a = this.choose(e, [['fan', 3], ['mirrors', this.fields.filter((f) => f.st === 2).length < 2 ? 4 : 0], ['shuffle', im.length ? 0 : 3], ['beam', ph > 1 ? 2.5 : 1], ['strike', 2], ['ring', ph > 1 ? 2 : 0], ['sigils', 3], ['adds', ph > 1 && this.foes.length < 6 ? 1.6 : 0], ['replay', e.form ? 4 : 0], ['bounce', e.form ? 3 : 0], ['cross', e.form ? 2.5 : 0], ['helix', e.form ? 2 : 0]], [0, 1.2, 0.95, 0.7]); if (a === 'replay') this.A_replay(e); if (a === 'bounce') this.A_bounce(e, 3, 2); if (a === 'cross') this.A_cross(e, 2); if (a === 'helix') this.A_helix(e, 20); if (a === 'sigils') this.A_sigils(e, 1 + (ph > 1), 5 + ph); if (a === 'adds') this.A_adds(e, ['phase', 'sniper', 'drone'], 1 + (this.n >> 1));
      if (a === 'fan') { this.A_fan(e, 2 + ph, 1 + ph, 0.17, 290); for (const f of im) for (let i = 0; i < 2; i++) e.q.push({ t: 0.75 + i * 0.6, f: () => { const p = this.near(f.x, f.y); if (p && f.hp > 0) for (let j = -1; j <= 1; j++) this.shoot(f.x, f.y, Math.atan2(p.y - f.y, p.x - f.x) + j * 0.2, 260, 9, 7, 1); } }); } if (a === 'beam') this.A_beam(e, 1 + ph, 0.34 + ph * 0.05); if (a === 'strike') this.A_strike(e, 2 + ph, ph, 19); if (a === 'ring') this.A_ring(e, 2 + ph, 215); if (a === 'shuffle') { this.shuffle(e, ph); e.at = 1.4; }
      if (a === 'mirrors') { const n = 2 + (ph > 1); for (let i = 0; i < n; i++) { const p = this.alive[i % this.alive.length] || e, k = 0.45 + this.rnd() * 0.2, x = e.x + (p.x - e.x) * k + (this.rnd() - 0.5) * 260, y = e.y + (p.y - e.y) * k + (this.rnd() - 0.5) * 200; const f = { id: this.nid++, k: 'mirror', ki: 14, o: 0, x: clamp(x, 120, this.env.w - 120), y: clamp(y, 120, this.env.h - 120), a: Math.atan2(p.y - e.y, p.x - e.x), r: 120, hw: 0, t: 14, T: 14, chips: [], m: 0, st: 2, tick: 0, hot: 0, hp: 260 * D.SCALE.boss[this.n - 1] * this.ramped('hp'), spin: (this.rnd() - 0.5) * 0.8 }; this.fields.push(f); } this.emit('mirrors', { x: e.x, y: e.y }); e.at = 1.2; }
    }
    shuffle(e, ph) { for (const f of this.foes) if (f.k === 'image') f.hp = 0; const P = this.sample([[0.22, 0.28], [0.5, 0.24], [0.78, 0.28], [0.25, 0.62], [0.75, 0.62], [0.5, 0.7]], 2 + Math.min(2, ph)), at = (q) => [this.env.w * q[0], this.env.h * q[1]]; this.emit('blink', { x: e.x, y: e.y }); [e.x, e.y] = at(P[0]); this.emit('blink', { x: e.x, y: e.y }); for (const q of P.slice(1)) { const [x, y] = at(q), f = this.addFoe('image', x, y); f.onDie = () => { for (let j = 0; j < 12; j++) this.shoot(x, y, (j / 12) * TAU, 200, 10, 8, 1); }; this.emit('blink', { x, y }); } }
    ai_thunder(e, dt, ph) {
      if (this.volt(e, dt, ph)) return;
      this.hint = this.foes.some((f) => f.k === 'pylon') ? 3 : 1; this.hover(e, dt, 0.5, 0.45, 260, 90, 0.6); const fs = this.fields.filter((f) => !f.st && f.k !== 'ward' && f.k !== 'ferryman' && !f.dome && !f.fus && f.t > 1.2), a = this.choose(e, [['spiral', 3], ['strike', 3], ['fan', 3], ['beam', ph > 1 ? 3 : 0], ['steal', ph > 1 && fs.length ? 6 : 0], ['adds', ph > 1 && this.foes.length < 6 ? 2 : 0], ['grid', ph > 2 ? 4 : 0], ['pend', 3], ['mines', ph > 1 ? 2.5 : 0]], [0, 1.15, 0.9, 0.65]); if (a === 'pend') this.A_pend(e, 2.6, 2); if (a === 'mines') this.A_mines(e, 5 + this.n);
      if (a === 'spiral') this.A_spiral(e, 34 + ph * 8, ph + 1, 205 + ph * 12); if (a === 'strike') this.A_strike(e, 3 + ph, ph, 20); if (a === 'fan') this.A_fan(e, 3, 2 + ph, 0.15, 300); if (a === 'beam') this.A_beam(e, ph + 1, 0.38 + ph * 0.06); if (a === 'adds') this.A_adds(e, ['crawler', 'drone', 'gunner', 'aegis'], 2 + this.n); if (a === 'grid') this.A_grid(e, 20, 2);
      if (a === 'steal') this.A_steal(e, fs);
    }
    candles(e) { this.guards(e, 'candle', 3); e.cand = 13; }
    /* ---------- 第七台：零號。第一條命叫出前面的主機，第二條命用隊伍最高級的晶片打你們 ---------- */
    ai_zero(e, dt, ph) {
      this.walked(dt); this.zeroHint(); this.hover(e, dt, 0.5, 0.43, 260, 60, 0.6); const few = this.foes.length < 4, a = this.choose(e, [['replay', 3], ['duo', 5], ['rings', 1.5], ['cross', 1.5], ['pend', 1.2], ['orbs', 1], ['shade', few ? 2.5 : 0], ['grid', ph > 2 ? 2.5 : 0]], [0, 1.1, 0.85, 0.6]);
      if (a === 'duo') this.A_duo(e, ph); if (a === 'replay') this.A_replay(e); if (a === 'rings') this.A_rings(e, 3 + ph); if (a === 'cross') this.A_cross(e, 1 + ph); if (a === 'pend') this.A_pend(e, 2.4, ph); if (a === 'orbs') this.A_orbs(e, 5 + ph); if (a === 'shade') this.A_adds(e, ['shade'], 1 + Math.ceil(this.n / 2)); if (a === 'grid') this.A_grid(e, 19, 3);
    }
    zero2(e, dt, ph, L, R) {
      this.walked(dt); this.zeroHint(); this.hover(e, dt, 0.5, 0.44, 300, 90, 0.7); if (!e.us && e.at <= 0 && e.form >= D.lives('zero', this.diff) && e.hp < e.max * 0.3) { e.act = e.last = 'theft'; this.A_theft(e); return; } const few = this.foes.length < 4, a = this.choose(e, [['copy', 6], ['duo', 6], ['drain', (e.dr || 0) < 2 && e.hp < e.max * 0.85 ? 4 : 0], ['quad', e.form > 2 ? 3 : 0], ['replay', 1], ['helix', 1], ['shade', few ? 2 : 0]], R);
      if (a === 'copy') this.A_copy(e, L, ph); if (a === 'duo') this.A_duo(e, ph); if (a === 'drain') this.A_drain(e, ph); if (a === 'quad') this.A_quad(e, 2); if (a === 'replay') this.A_replay(e); if (a === 'helix') this.A_helix(e, 24); if (a === 'shade') this.A_adds(e, ['shade'], 1 + Math.ceil(this.n / 2));
    }
    /* ---------- 零號：融合技、吸取、借用玩家的大招 ---------- */
    walked(dt) { if ((this.trT = (this.trT || 0) - dt) > 0) return; this.trT = 0.1; for (const p of this.players) { p.tr = p.tr || []; p.tr.push([p.x, p.y]); if (p.tr.length > 16) p.tr.shift(); } } // 記住每個人剛走過的路
    A_duo(e, ph) { // 融合技：兩台主機的招合成一招。優先抽這一輪打過的，不連續重複
      const K = Object.keys(D.DUO).filter((k) => k !== e.duo && (k !== 'oath' || this.alive.some((p) => p.skills.some((q) => D.SKILLS[q.id].type === 'field')))), w = (k) => 1 + 3 * D.DUO[k].g.filter((g) => this.beaten.includes(g)).length; let R = this.rnd() * K.reduce((a, k) => a + w(k), 0), k = K[0]; for (const q of K) if ((R -= w(q)) <= 0) { k = q; break; } e.duo = k; this.emit('duo', { d: k, x: e.x, y: e.y }); this['D_' + k](e, ph);
    }
    D_bill(e, ph) { // 潮汐帳單：海浪的兩個缺口會輪流被掃射，等它掃完再穿過去
      const W = this.env.w, H = this.env.h, g = 200; for (let i = 0; i < 1 + (ph > 1); i++) e.q.push({ t: 0.9 + i * 4.4, f: () => { const v = this.rnd() < 0.5, d = this.rnd() < 0.5 ? 1 : -1, L = v ? W : H, a = 120 + this.rnd() * (L * 0.5 - 240 - g / 2), gaps = [a, a + L * 0.45]; if (this.rnd() < 0.5) gaps.reverse(); this.waves.push({ id: this.nid++, fr: 0, v: v ? 1 : 0, p: d > 0 ? 20 : (v ? H : W) - 20, d, s: 330, w: 1.5, gaps, g, hit: new Set(), dmg: 20 }); this.emit('tidal', {}); for (let j = 0; j < 3; j++) this.later.push({ t: j * 1.45, f: () => { const m = gaps[j % 2] + g / 2; if (v) this.laneHit(m, 50, Math.PI / 2, H - 100, g / 2 - 8, 20, 1.15); else this.laneHit(50, m, 0, W - 100, g / 2 - 8, 20, 1.15); } }); } }); e.at = 1.4 + (1 + (ph > 1)) * 4.4;
    }
    D_cell(e, ph) { // 高壓水牢：棋盤格輪流淹水再通電，往隔壁沒水的格子跳
      const cw = (this.env.w - 100) / 4, ch = (this.env.h - 100) / 3, o = (this.rnd() * 2) | 0, n = 3 + (ph > 2); for (let i = 0; i < n; i++) e.q.push({ t: 0.9 + i * 1.75, f: () => { for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) if ((c + r + i + o) % 2) { const x = 50 + c * cw, y = 50 + r * ch; this.tel({ k: 'pool', x, y: y + ch / 2, l: cw, r: ch / 2, dur: i ? 1.6 : 2, f: () => { for (const p of this.alive) if (p.x > x + 6 && p.x < x + cw - 6 && p.y > y + 6 && p.y < y + ch - 6) this.harm(p, 21, 'grid'); } }); } this.later.push({ t: i ? 1.6 : 2, f: () => this.emit('zapPool', { x: e.x, y: e.y }) }); } }); e.at = 1.4 + n * 1.75;
    }
    D_post(e, ph) { // 鏡面哨站：兩側的鏡子來回反射雷射。帶晶片的子彈打破一面，那段就斷；一側全破就整招中斷
      const W = this.env.w, H = this.env.h, n = 3, M = [[], []], hp = 230 * D.SCALE.boss[this.n - 1] * this.ramped('hp'), T0 = 1.2 + (2 + ph) * 1.5; for (const s of [0, 1]) for (let i = 0; i < n; i++) { const f = { id: this.nid++, k: 'mirror', ki: 14, o: 0, x: s ? W - 110 : 110, y: 110 + ((H - 220) * (i + 0.2 + this.rnd() * 0.6)) / n, a: s ? Math.PI : 0, r: 80, hw: 0, t: T0 + 0.6, T: T0 + 0.6, chips: [], m: 0, st: 2, tick: 0, hot: 0, hp, spin: 0 }; M[s].push(f); this.fields.push(f); } this.emit('mirrors', { x: e.x, y: e.y });
      for (let w = 0; w < 2 + ph; w++) e.q.push({ t: 1 + w * 1.5, f: () => { const L = M.map((A) => this.sample(A.filter((f) => f.hp > 0 && this.fields.includes(f)), 3)); if (!L[0].length || !L[1].length) { e.q = []; e.at = 0.6; e.brk = Math.min(99, e.brk + 16); for (const f of [...L[0], ...L[1]]) f.t = 0.01; this.emit('duoOff', { x: e.x, y: e.y }); return; } const Z = []; for (let i = 0; i < 3; i++) { if (L[0][i]) Z.push(L[0][i]); if (L[1][i]) Z.push(L[1][i]); } for (let i = 0; i + 1 < Z.length; i++) { const a = Z[i], b = Z[i + 1]; this.laneHit(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), hyp(b.x - a.x, b.y - a.y), 13, 19, 1.15 + i * 0.07); } } }); e.at = T0;
    }
    D_oath(e, ph, L) { // 連帶判決：兩個人（一個人時是你和一個會動的證人）要一起站進同一個力場
      L = this.sample(this.alive, 4); const T0 = 7, mk = (p, o) => this.links.push(Object.assign({ id: this.nid++, k: 2, p: p.idx, t: T0, T: T0, boss: e }, o)); if (L.length < 2) { const p = L[0]; if (p) { const a = this.rnd() * TAU, h = this.addHaz('anchor', clamp(p.x + Math.cos(a) * 230, 140, this.env.w - 140), clamp(p.y + Math.sin(a) * 230, 140, this.env.h - 140), 30, T0 + 0.2, { vx: Math.cos(a + 1.9) * 62, vy: Math.sin(a + 1.9) * 62 }); mk(p, { h, e: h }); } } else { mk(L[0], { q2: L[1].idx, e: L[1] }); if (L.length > 3 && ph > 2) mk(L[2], { q2: L[3].idx, e: L[3] }); }
      this.emit('chain', { x: e.x, y: e.y }); for (let i = 0; i < 3; i++) e.q.push({ t: 2.2 + i * 1.5, f: () => { for (let j = 0; j < 12; j++) this.shoot(e.x, e.y, (j / 12) * TAU + i * 0.2, 170, 9, 8, 1); this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 6.4;
    }
    D_echo(e, ph) { // 雷擊證人：落雷沿著你一秒多前走過的路追上來，不要回頭
      const n = 14 + ph * 3; for (let i = 0; i < n; i++) e.q.push({ t: 0.9 + i * 0.22, f: () => { for (const p of this.alive) { const q = p.tr && p.tr[Math.max(0, p.tr.length - 9)]; if (!q) continue; if (i % 2 === 0) this.emit('echo', { x: q[0], y: q[1], p: p.idx }); this.strike(q[0], q[1], 58, 15, 0.62); } } }); e.at = 1.4 + n * 0.22;
    }
    A_drain(e, ph) { // 吸取：綠線連著就回血。拉遠、站進力場、用帶晶片的子彈打它，都能斷線；全部斷掉換它露出破綻
      const L = this.sample(this.alive, Math.min(3, Math.max(2, this.alive.length))), T0 = 5.5, G = { n: 0, cut: 0, left: 0, v: 0, hit: 0, need: e.max * 0.025, got: 0 }, cap = e.max * D.DRAIN[this.diff]; e.dr = (e.dr || 0) + 1; e.dg = G; const mk = (p) => { G.n++; G.left++; this.links.push({ id: this.nid++, k: 1, e, p: p.idx, t: T0, T: T0, G, far: Math.max(500, hyp(p.x - e.x, p.y - e.y) + 190), tk: 0.5 }); }; for (const p of L) mk(p); G.rate = cap / (G.n * (T0 - 0.8)); this.emit('drain', { x: e.x, y: e.y }); for (let i = 0; i < 2; i++) e.q.push({ t: 1.4 + i * 1.8, f: () => { for (let j = 0; j < 10; j++) this.shoot(e.x, e.y, (j / 10) * TAU + i * 0.3, 160, 9, 8, 1); this.emit('eshot', { x: e.x, y: e.y }); } }); e.at = 5.2;
    }
    drainLink(l, dt) { // 回傳 1 表示這條線結束了
      const e = l.e, p = this.players[l.p], G = l.G, cut = (w) => { G.cut++; this.emit('snap', { x: (e.x + p.x) / 2, y: (e.y + p.y) / 2, w }); return 1; }; if (e.hp <= 0 || p.st || e.stun > 0 || e.act === 'nova' || l.t <= 0) return 1; if (l.T - l.t < 0.8) return 0; if (hyp(p.x - e.x, p.y - e.y) > l.far) return cut('far'); if (this.fields.some((f) => !f.st && this.touch(f, p, 8)) && (l.fd = (l.fd || 0) + dt) > 1.2) return cut('field'); if (G.hit >= G.need) { G.hit -= G.need; return cut('shot'); }
      const v = Math.min(G.rate * dt, e.max - e.hp); e.hp += v; G.got += v; if ((l.tk -= dt) <= 0) { l.tk = 0.5; this.sting(p, 2, 'court'); this.emit('sip', { x: p.x, y: p.y, x2: e.x, y2: e.y }); } return 0;
    }
    oathLink(l) {
      const a = this.players[l.p], b = l.h || this.players[l.q2]; l.e = b; if (l.boss.hp <= 0 || l.boss.stun > 0 || a.st || (!l.h && b.st)) return 1; const ends = l.h ? [a] : [a, b];
      if (l.T - l.t > 0.8 && this.fields.some((f) => !f.st && this.touch(f, a, 10) && this.touch(f, b, l.h ? 34 : 10))) { l.boss.brk = Math.min(99, l.boss.brk + 14); for (const p of ends) this.emit('spared', { x: p.x, y: p.y }); this.emit('snap', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); return 1; }
      if (l.t <= 0) { for (const p of ends) { p.inv = 0; this.harm(p, 24, 'debt'); this.addDist(p, 25); this.emit('collect', { x: p.x, y: p.y, o: 1 }); } return 1; } return 0;
    }
    A_theft(e) { // 最後一條命剩三成時放一次：抽一位玩家的大招，照力場種類放出她的版本
      const L = this.players.filter((p) => p.st < 2), p = this.pick(L.filter((q) => q.fuse)) || this.pick(L) || this.players[0], f = p.fuse ? p.fuse.split('+')[0] : ({ paper: 'totem', guard: 'wall', seal: 'hole', tide: 'ward', ferry: 'lane', mask: 'zone', claw: 'leap' })[p.role]; e.us = 1; this.emit('theft', { p: p.idx, r: p.role, f, n: p.fuse || '', x: e.x, y: e.y, px: p.x, py: p.y }); this.bul = this.bul.filter((b) => b.seg); this['U_' + f](e); for (const j of e.q) j.t += 1.1; e.at += 1.1;
    }
    U_zone(e) { const x = this.env.w / 2, y = this.env.h / 2, R = Math.min(430, this.env.h / 2 - 90); e.q.push({ t: 0, f: () => this.addHaz('bad', x, y, 170, 7.5, { r0: 170, r1: R }) }); for (let i = 0; i < 5; i++) e.q.push({ t: 1.6 + i * 1.1, f: () => { for (let j = 0; j < 16; j++) this.shoot(x, y, (j / 16) * TAU + i * 0.2, 200, 10, 8, 1); this.emit('eshot', { x, y }); } }); e.at = 8; } // 反過來的共振場：圈裡會痛，圈外才安全
    U_wall(e) { const W = this.env.w - 100, n = 8, w = W / n; for (let s = 0; s < 2; s++) { const d = s ? -1 : 1; for (let i = 0; i < n; i++) e.q.push({ t: s * 3.6 + i * 0.34, f: () => this.laneHit(50 + w * ((d > 0 ? i : n - 1 - i) + 0.5), 50, Math.PI / 2, this.env.h - 100, w / 2 - 6, 22, 1.1) }); } e.at = 7.4; } // 一排鏡牆掃過去再掃回來
    U_ward(e) { this.A_court(e); for (let i = 0; i < 4; i++) e.q.push({ t: 3 + i * 1.8, f: () => { const p = this.pick(this.alive); if (p) this.strike(p.x, p.y, 95, 20, 1); } }); } // 只有她的護罩裡安全
    U_hole(e) { const W = this.env.w, y = this.env.h * 0.52; [0.27, 0.73, 0.5].forEach((k, i) => e.q.push({ t: i * 2.3, f: () => { const x = W * k; this.tel({ k: 'whirl', x, y, r: 330, dur: 3, whirl: 1, f: () => { for (let j = 0; j < 18; j++) this.shoot(x, y, (j / 18) * TAU, 230, 10, 8, 1); this.emit('slam', { x, y, r: 240 }); } }); } })); e.at = 8; }
    U_lane(e) { const go = (v) => { const p = this.pick(this.alive); if (!p) return; const a = v ? Math.PI / 2 : 0, x = v ? p.x : 50, y = v ? 50 : p.y, l = v ? this.env.h - 100 : this.env.w - 100; this.laneHit(x, y, a, l, 78, 24, 1.3); for (let i = 0; i < 10; i++) this.later.push({ t: 1.4 + i * 0.13, f: () => { const o = ((i % 3) - 1) * 52; this.shoot(v ? x + o : x + 10, v ? y + 10 : y + o, a, 620, 12, 9, 1); } }); }; for (let i = 0; i < 4; i++) e.q.push({ t: i * 1.6, f: () => go(i % 2) }); e.at = 7; }
    U_totem(e) { e.q.push({ t: 0, f: () => { [[0.2, 0.25], [0.8, 0.25], [0.5, 0.8]].forEach(([x, y], i) => this.beams.push({ id: this.nid++, e: { x: this.env.w * x, y: this.env.h * y, hp: 1 }, x: this.env.w * x, y: this.env.h * y, a: i * 2.1 + this.rnd(), v: i % 2 ? -0.3 : 0.3, l: 1500, r: 13, t: 0, T: 6.5, on: 0 })); this.emit('beam', { x: e.x, y: e.y }); } }); e.at = 6.8; }
    U_leap(e) { for (let i = 0; i < 4; i++) { let x = 0, y = 0; e.q.push({ t: i * 1.45, f: () => { const p = this.alive[i % this.alive.length]; if (!p) return; x = clamp(p.x + p.vx * 0.25, 150, this.env.w - 150); y = clamp(p.y + p.vy * 0.25, 150, this.env.h - 150); this.strike(x, y, 150, 24, 0.95); } }); e.q.push({ t: i * 1.45 + 0.93, f: () => { if (!x) return; this.emit('blink', { x: e.x, y: e.y }); e.x = x; e.y = y; for (let j = 0; j < 14; j++) this.shoot(x, y, (j / 14) * TAU, 230, 10, 8, 1); } }); } e.at = 6.2; }
    bomb2(e, n) { for (let i = 0; i < n; i++) e.q.push({ t: 0.3 + i * 0.75, f: () => { for (const p of this.sample(this.alive, 2)) { const x = p.x + p.vx * 0.3, y = p.y + p.vy * 0.3; this.strike(x, y, 84, 19, 0.85); for (let j = 0; j < 4; j++) this.later.push({ t: 0.5, f: () => this.strike(x + Math.cos(j * 1.571 + i * 0.785) * 135, y + Math.sin(j * 1.571 + i * 0.785) * 135, 58, 16, 0.75) }); } } }); e.at = 0.9 + n * 0.75; } // 轟爆：炸完往四個方向再炸一次
    quakes(e) { const x = e.x, y = e.y; for (let k = 0; k < 4; k++) e.q.push({ t: 0.3 + k * 0.5, f: () => { const n = 5 + k * 4; for (let i = 0; i < n; i++) if ((i + k) % 4) this.strike(x + Math.cos((i / n) * TAU + k) * (130 + k * 150), y + Math.sin((i / n) * TAU + k) * (130 + k * 150), 74, 18, 0.95); } }); e.at = 2.8; } // 地震：一圈一圈往外震，每圈都有空隙
    voids(e) { for (const p of this.sample(this.alive, 3)) e.q.push({ t: 0.3, f: () => this.addHaz('bad', p.x, p.y, 40, 5, { r0: 40, r1: 165 }) }); e.at = 2.6; } // 虛空：腳下的黑洞會長大
    teamChips() { const m = {}; for (const p of this.players) for (const s of p.skills) for (const c of s.chips) if (c) m[c.id] = (m[c.id] || 0) + c.lv * (p.bot ? 1 : 2); return Object.keys(m).sort((a, b) => m[b] - m[a]).slice(0, 5); } // 真人帶的算兩倍
    A_copy(e, L, ph) { // 每次輪到下一片晶片，畫面先寫出名字
      const C = this.teamChips(), c = C.length ? C[(this.copyN = (this.copyN || 0) + 1) % C.length] : 'amp', near = () => this.pick(this.alive) || L[0], zone = (k, n) => { for (let i = 0; i < n; i++) e.q.push({ t: 0.7 + i * 0.35, f: () => { const p = near(), x = clamp(p.x + p.vx * 0.3, 90, this.env.w - 90), y = clamp(p.y + p.vy * 0.3, 90, this.env.h - 90); this.tel({ k: 'circle', x, y, r: 84, dur: 0.85, f: () => this.addHaz(k, x, y, 84, 5) }); } }); e.at = 1.4 + n * 0.35; };
      this.emit('copy', { c, x: e.x, y: e.y }); if (c === 'split') this.A_fan(e, 3, 3, 0.17, 310); else if (c === 'burn') zone('fire', 5 + ph + this.n); else if (c === 'chill') zone('ice', 5 + ph + this.n); else if (c === 'rot') zone('gas', 4 + ph + this.n); else if (c === 'chain') this.A_bounce(e, 3 + (ph > 2), 2); else if (c === 'blast') this.bomb2(e, 3 + (ph > 2)); else if (c === 'quake') this.quakes(e); else if (c === 'leech' && (e.dr || 0) < 2) this.A_drain(e, ph); else if (c === 'seek' || c === 'leech' || c === 'guide') this.A_orbs(e, 7 + ph); else if (c === 'amp') this.A_rings(e, 6); else if (c === 'grav') this.A_maw(e, ph); else if (c === 'void') this.voids(e); else if (c === 'exec') this.A_name(e, 2, L); else if (c === 'ebb') this.A_reflux(e); else if (c === 'brine') this.A_wave(e, 2, 18, 380); else if (c === 'mend') { this.A_adds(e, ['shade'], 2); this.A_rings(e, 3); } else if (c === 'tag' || c === 'hunt') this.A_sigils(e, 2, 6); else if (c === 'rip') this.A_pend(e, 2.6, ph); else if (c === 'mad') this.A_helix(e, 26); else if (c === 'fear') this.A_feint(e, 2); else if (c === 'fold') this.D_echo(e, ph);
      else if (c === 'bulwark') { const hp = 200 * D.SCALE.boss[this.n - 1] * this.ramped('hp'); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; this.fields.push({ id: this.nid++, k: 'mirror', ki: 14, o: 0, x: e.x + Math.cos(a) * 150, y: e.y + Math.sin(a) * 150, a, r: 95, hw: 0, t: 9, T: 9, chips: [], m: 0, st: 2, tick: 0, hot: 0, hp, spin: 0.35 }); } this.emit('mirrors', { x: e.x, y: e.y }); this.A_rings(e, 3); }
      else if (c === 'pierce') { for (let i = 0; i < 4; i++) e.q.push({ t: 0.6 + i * 0.7, f: () => { for (const p of this.sample(this.alive, 2)) { const x = e.x, y = e.y, a = Math.atan2(p.y + p.vy * 0.25 - y, p.x + p.vx * 0.25 - x); this.tel({ k: 'line', x, y, a, l: 1700, r: 10, dur: 0.75, f: () => { this.emit('snipe', { x, y, a, l: 1700 }); this.lineHit(x, y, a, 1700, 15, 20); } }); } } }); e.at = 3.8; } else this.A_cross(e, 3);
    }
    ai_yama(e, dt, ph, L) {
      if (this.judge(e, dt)) return;
      const c = this.foes.filter((f) => f.k === 'candle'); if (e.cand > 0) { e.cand -= dt; if (e.cand < 11 && !c.length && !this.tels.some((t) => t.k === 'warp')) e.cand = 0; else if (e.cand <= 0 && c.length) { for (const f of c) this.kill(f, null); this.emit('toll', { x: e.x, y: e.y }); for (const p of L) { p.inv = 0; this.harm(p, p.maxHp * 0.45, 'toll'); } } } const named = this.tels.some((t) => t.k === 'name'); this.hint = c.length ? 8 : named ? 7 : 1; if (c.length) e.ward = 0.4;
      this.hover(e, dt, 0.5, 0.43, 300, 70, 0.6); const a = this.choose(e, [['verdict', 4], ['name', 4], ['spiral', 2.5], ['fan', 2], ['wave', ph > 1 ? 2.5 : 0], ['beam', ph > 1 ? 2.5 : 0], ['grid', ph > 2 ? 3 : 0], ['adds', ph > 1 && this.foes.length < 5 ? 1.5 : 0], ['rings', 3], ['feint', ph > 1 ? 3 : 0]], [0, 1.05, 0.8, 0.55]); if (a === 'rings') this.A_rings(e, 3 + ph); if (a === 'feint') this.A_feint(e, 1);
      if (a === 'spiral') this.A_spiral(e, 30 + ph * 8, ph + 1, 215); if (a === 'fan') this.A_fan(e, 3, 2 + ph, 0.14, 310); if (a === 'wave') this.A_wave(e, 2, 21, 400); if (a === 'beam') this.A_beam(e, ph + 1, 0.4); if (a === 'grid') this.A_grid(e, 20, 3); if (a === 'adds') this.A_adds(e, ['shield', 'phase', 'sniper', 'torch'], 1 + this.n);
      if (a === 'verdict') { const W = this.env.w - 100, H = this.env.h - 100; for (let i = 0; i < 2 + ph; i++) e.q.push({ t: 0.1 + i * 1.2, f: () => { const v = this.rnd() < 0.6, s = this.rnd() < 0.5; if (v) this.laneHit(50 + (s ? W * 0.75 : W * 0.25), 50, Math.PI / 2, H, W * 0.25 - 6, 24, 1.1, 'gavel'); else this.laneHit(50, 50 + (s ? H * 0.75 : H * 0.25), 0, W, H * 0.25 - 6, 24, 1.1, 'gavel'); } }); e.at = 1 + (2 + ph) * 1.2; }
      if (a === 'name') this.A_name(e, ph > 1 ? 2 : 1, L);
    }
    /* ---------- 洩洪的蓄洪池：潛水 → 踩開兩個水閥 → 放水擱淺 → 進水 ----------
       場上只剩一個人能動：水閥踩過就鎖住，一個一個來。兩人以上：要同時有人站著。有人倒地會自動換成單人規則，不會卡關 */
    damSink(e) {
      const d = this.dam, K = D.DAM, w = this.env.w, h = this.env.h, P = this.pick([[[0.16, 0.42], [0.84, 0.42]], [[0.2, 0.2], [0.8, 0.72]], [[0.8, 0.2], [0.2, 0.72]]]); d.st = 1; const TT = K.T[this.n > 1 ? 1 : 0]; d.t = TT; d.p = 0; d.jet = 1.6; e.q = []; Object.assign(e, { act: 'sink', at: 99, noBrk: 1, w: 0 });
      d.v = P.map(([x, y]) => this.addHaz('valve', w * x, h * y, K.r, 1, { p: 0, t: 0.02 })); d.h = this.addHaz('pool', w / 2, 475, 250, TT); this.emit('sink', { x: e.x, y: e.y }); this.emit('dive', { x: e.x, y: e.y });
    }
    sluice(e, dt, ph, L) { // 主機這邊：潛在水裡，從水下噴水柱
      const d = this.dam, K = D.DAM; if (!d) return false; if (d.st === 3) { this.hint = 33; if (e.mc <= 0) e.mc = 0.5; } /* 池子是乾的，不潛水 */ if (d.st === 0) { d.t -= dt; if (d.t > 0 || e.at > 0) return false; this.damSink(e); } if (d.st !== 1) return false;
      this.hint = L.length > 1 ? 32 : 31; e.act = 'sink'; e.at = 99; e.ward = K.ward; e.x += (this.env.w / 2 + Math.sin(this.t * 1.1) * 130 - e.x) * dt * 2.5; e.y += (475 - e.y) * dt * 2.5; d.jet -= dt;
      if (d.jet <= 0) { d.jet = 2.7 - ph * 0.25; for (const p of this.sample(L, Math.ceil(L.length / 2))) this.strike(p.x + p.vx * 0.3, p.y + p.vy * 0.3, 88, 14, 1.05); /* 一次只瞄一半的人，讓另一半站得住 */ if (ph > 1) this.burst(e.x, e.y, 6 + ph * 2, 150); } return true;
    }
    damTick(dt) {
      const d = this.dam, K = D.DAM, e = this.boss; if (!d || !d.st || !e || e.hp <= 0) return; const L = this.alive; d.t -= dt;
      if (d.st === 1) {
        const solo = L.length < 2, on = d.v.map((v) => v.k === 'valveOk' || L.some((p) => hyp(p.x - v.x, p.y - v.y) < K.r)); d.h.t = Math.max(0.01, d.t);
        if (!solo) d.p = clamp(d.p + (on[0] && on[1] ? dt / K.hold : -dt * 0.4), 0, 1);
        d.v.forEach((v, i) => { if (v.k === 'valveOk') return; const k = on[i] ? 'valveOn' : 'valve'; if (k !== v.k) { v.k = k; if (on[i]) this.emit('valve', { x: v.x, y: v.y, ok: 0 }); } if (solo) { v.p = clamp(v.p + (on[i] ? dt / K.hold : -dt * 0.4), 0, 1); if (v.p >= 1) { v.k = 'valveOk'; this.emit('valve', { x: v.x, y: v.y, ok: 1 }); } } else v.p = d.p; v.t = 0.02 + v.p * 0.98; });
        if (d.p >= 1 || d.v.every((v) => v.k === 'valveOk')) this.damDrain(e); else if (d.t <= 0) this.damFlood(e); return;
      }
      if (d.st === 2) { d.h.t = clamp(e.stun / K.down, 0.01, 1); if (e.stun <= 0) { d.st = 3; d.t = K.fill; d.h.k = 'fill'; d.h.T = K.fill; this.emit('fill', { x: d.h.x, y: d.h.y }); } return; }
      d.h.t = Math.max(0.01, d.t); if (d.t <= 0) this.damFill();
    }
    damEnd(e) { const d = this.dam; e.noBrk = 0; this.haz = this.haz.filter((h) => !DAMK.includes(h.k)); d.v = d.h = null; }
    damWater(wet) { this.env = T.pool(this.env, wet); this.envRev++; this.flowT = 0; for (const p of this.players) p.brain.ft = 0; this.dirty(); }
    damDrain(e) { // 水退了：主機擱淺，等於一次斷線，但不會讓之後的斷線變難
      const d = this.dam, K = D.DAM; this.damEnd(e); d.st = 2; this.damWater(false); d.h = this.addHaz('dry', this.env.w / 2, 475, 250, 1); this.endMove(e); Object.assign(e, { stun: K.down, at: K.down, act: 'stun', q: [], ward: 0 }); this.beams = []; this.links = []; this.tels = this.tels.filter((t) => t.k === 'warp'); this.emit('damout', { x: e.x, y: e.y });
    }
    damFlood(e) { const d = this.dam; this.damEnd(e); d.st = 0; d.t = D.DAM.wait[1] * 0.7; e.act = 'rest'; e.at = 1.6; this.emit('surface', { x: e.x, y: e.y }); this.emit('flood', { x: e.x, y: e.y }); const q = { q: [], at: 0 }; this.A_wave(q, 2, 20, 420); for (const j of q.q) this.later.push({ t: j.t, f: () => { if (e.hp > 0) j.f(); } }); } // 沒踩完：兩道洪水，主機照常打
    damFill() { // 水回來：還在池子裡的人會被沖到最近的岸邊
      const d = this.dam; this.damEnd(this.boss); d.st = 0; d.t = D.DAM.wait[1]; this.damWater(true); this.emit('dive', { x: this.env.w / 2, y: 475 });
      const wet = (o) => T.tileAt(this.env, o.x, o.y) === T.WATER, up = (o) => { const q = T.shore(this.env, o.x, o.y); o.x = q.x; o.y = q.y; }; for (const f of this.foes) if (!boss(f.k) && wet(f)) up(f); for (const q of this.drops) if (wet(q)) up(q);
      for (const p of this.players) { if (!wet(p) && !(p.dashT > 0 && !T.walkAt(this.env, p.x, p.y))) continue; up(p); p.lx = p.x; p.ly = p.y; p.vx = p.vy = p.dashT = 0; p.tp = ((p.tp || 0) + 1) & 255; if (p.st) continue; this.emit('splash', { x: p.x, y: p.y, p: p.idx }); if (!p.rel.scale) { p.inv = 0; this.harm(p, 12, 'water'); if (this.phase !== 'fight') return; } }
    }
    dashWet(p, I) { const a = hyp(I.mx, I.my) > 0.1 ? Math.atan2(I.my, I.mx) : p.aim; return [130, 178, 200].some((l) => T.tileAt(this.env, p.x + Math.cos(a) * l, p.y + Math.sin(a) * l) === T.WATER); } // AI 衝刺會不會掉進池子；沒按方向時會往瞄準的地方衝
    damFor(p) { // AI 該去哪個水閥：兩台以上的 AI 就自己包辦，不然補真人沒去的那個
      const d = this.dam; if (d && d.st === 3 && inPool(p.x, p.y)) return T.shore(T.pool(this.env, true), p.x, p.y); if (!d || d.st !== 1) return null; const V = d.v.filter((v) => v.k !== 'valveOk'), L = this.alive.filter((q) => !(q.ramp > 0 && !q.own)), far = (q, v) => hyp(q.x - v.x, q.y - v.y); if (!V.length) return null; if (this.alive.length < 2 || V.length < 2) return V.slice().sort((a, b) => far(p, a) - far(p, b))[0];
      const bots = L.filter((q) => q.bot || q === p), C = bots.length > 1 ? bots : L; let b = null, bd = 1e9; for (const x of C) for (const y of C) if (x !== y) { const s = far(x, V[0]) + far(y, V[1]); if (s < bd) { bd = s; b = [x, y]; } } return !b ? V[0] : b[0] === p ? V[0] : b[1] === p ? V[1] : null;
    }
    special(dt) { this.damTick(dt); if (this.phase !== 'fight') return; this.rodTick(dt); if (this.phase !== 'fight') return; this.glassTick(dt); if (this.phase !== 'fight') return; this.safeTick(dt); if (this.phase !== 'fight') return; this.duelTick(dt); if (this.phase !== 'fight') return; this.lawTick(dt); if (this.phase !== 'fight') return; for (const t of this.tels) { if (t.k === 'name') { const p = this.players[t.p]; t.x = p.x; t.y = p.y; if (p.st) t.dead = 1; } if (t.k === 'whirl' && t.t > 0.9) { for (const p of this.alive) { const d = hyp(p.x - t.x, p.y - t.y); if (d < t.r && d > 6 && p.dashT <= 0) { const k = 190 * dt; T.move(this.env, p, ((t.x - p.x) / d) * k, ((t.y - p.y) / d) * k, 15, false); if (d < 34) this.harm(p, 12, 'whirl'); } } } } }

    /* ---------- 雜項 ---------- */
    updateDrops(dt) { for (const d of this.drops) { d.t = (d.t || 0) + dt; for (const p of this.alive) if (hyp(p.x - d.x, p.y - d.y) < 46) { d.dead = 1; this.heal(p, p.maxHp * 0.25 * (p.rel.ash ? 2 : 1)); if (p.rel.ash) p.dist = Math.max(p.floor, p.dist - 15); this.emit('pickup', { x: d.x, y: d.y, q: d.k, p: p.idx }); break; } } this.drops = this.drops.filter((d) => !d.dead && d.t < 60 + (d.k ? 0 : 400)); }
    updateTurrets(dt) { for (const u of this.turrets) { if (u.own < 0) continue; u.t -= dt; if (u.t <= 0) { u.own = -1; continue; } u.cd -= dt; let b = null, bd = 700; for (const e of this.foes) if (e.hp > 0) { const d = hyp(e.x - u.x, e.y - u.y); if (d < bd && (u.cd > 0 || T.los(this.env, u.x, u.y, e.x, e.y))) { bd = d; b = e; } } if (!b) continue; u.a += clamp(adiff(Math.atan2(b.y - u.y, b.x - u.x), u.a), -6 * dt, 6 * dt); if (u.cd <= 0) { u.cd = 0.16; const p = this.players[u.own], s = this.fireShot(null, { k: 'turret', x: u.x + Math.cos(u.a) * 20, y: u.y + Math.sin(u.a) * 20, spd: 900, r: 5, dmg: 8 * D.SCALE.stage[this.stage], life: 0.9 }, u.a); s.o = p.idx; this.emit('gun', { p: p.idx, x: s.x, y: s.y, a: u.a, u: 1 }); } } }
    goal() { // 下一個要去的地方：給 AI 和畫面上的指引箭頭。永遠回傳走得到的一格
      if (this.jobBusy && this.room) return { x: this.cart.x, y: this.cart.y }; if (this.room || this.god) return null; const e = this.env, f = this.flows.find((q, i) => q && this.players[i].st < 2); let b = null, bd = 1e9; if (!f) return null;
      for (const r of e.rooms) if (r.st === 0) for (let y = r.r + 2; y < r.r + r.h - 2; y++) for (let x = r.c + 2; x < r.c + r.w - 2; x++) { const v = f[y * e.cols + x]; if (v >= 0 && v < bd) { bd = v; b = { x: (x + 0.5) * CELL, y: (y + 0.5) * CELL, r }; } }
      return b || (e.rooms.every((r) => r.st >= 2) ? { x: e.exit.x, y: e.exit.y, r: null } : null);
    }

    /* ---------- 電網的接地棒：蓄雷（兩格地板通電）→ 雷鎖定玩家 → 帶到發光的接地棒 → 電回它自己 ----------
       場上只剩一個人能動：只有一道雷。兩人以上：兩道，要打到不同的接地棒；只中一道，短路時間減半 */
    quadAt(i) { return { x: this.env.w * (i % 2 ? 0.75 : 0.25) + (i % 2 ? -12 : 12), y: this.env.h * (i > 1 ? 0.75 : 0.25) + (i > 1 ? -12 : 12) }; }
    quadOf(x, y) { return (x > this.env.w / 2 ? 1 : 0) + (y > this.env.h / 2 ? 2 : 0); }
    volt(e, dt, ph) { // 主機這邊：停在場中央蓄雷，照常會受傷
      const d = this.rod; if (!d) return false;
      if (!d.st) { d.t -= dt; if (d.t > 0 || e.at > 0 || this.foes.some((f) => f.k === 'pylon') || this.fields.some((f) => f.st === 2)) return false; this.voltOn(e); }
      const L = this.alive; this.hint = d.st > 1 ? 36 : L.length > 1 ? 35 : 34; e.act = 'volt'; e.at = 99; this.hover(e, dt, 0.5, 0.5, 0, 0, 2); d.jet -= dt; if (d.jet <= 0) { d.jet = 1.7; this.burst(e.x, e.y, 5 + ph * 2, 165); } return true;
    }
    voltOn(e) {
      const d = this.rod, K = D.ROD, L = this.alive, live = this.pick([[0, 1], [2, 3], [0, 2], [1, 3], [0, 3], [1, 2]]); Object.assign(d, { st: 1, t: K.aim[L.length > 1 ? 1 : 0], age: 0, tk: 0, jet: 1.4, live, got: [], need: Math.min(2, L.length) }); Object.assign(e, { q: [], w: 0, noBrk: 1 });
      d.v.forEach((v, i) => { v.k = live.includes(i) ? 'rod' : 'rodOn'; }); d.z = live.map((i) => this.addHaz('zap', this.env.w * (i % 2 ? 0.75 : 0.25), this.env.h * (i > 1 ? 0.75 : 0.25), 300, K.warn, { i }));
      d.m = this.sample(L, d.need).map((p) => this.addHaz('lure', p.x, p.y, K.r, d.t, { p: p.idx })); this.emit('volt', { x: e.x, y: e.y });
    }
    voltOff() { const d = this.rod; if (this.boss) this.boss.noBrk = 0; this.haz = this.haz.filter((h) => !['zap', 'zapOn', 'lure'].includes(h.k)); d.z = []; d.m = []; d.st = 0; d.t = D.ROD.wait[1]; for (const v of d.v) v.k = 'rod'; }
    rodTick(dt) {
      const d = this.rod, K = D.ROD, e = this.boss; if (!d) return; if (d.v.length < 4 || !this.haz.includes(d.v[0])) d.v = [0, 1, 2, 3].map((i) => { const q = this.quadAt(i); return this.addHaz('rod', q.x, q.y, K.near, 1); });
      if (!d.st) return; if (!e || e.hp <= 0 || e.act !== 'volt') { this.voltOff(); return; } // 換階段、被打斷：整套取消
      d.age += dt; for (const z of d.z) { if (z.k === 'zap') { z.t = Math.max(0.01, K.warn - d.age); if (d.age >= K.warn) { z.k = 'zapOn'; z.t = z.T; this.emit('gridHit', { x: z.x, y: z.y, a: 0, l: 0, r: 60 }); } } }
      if (d.age >= K.warn && (d.tk -= dt) <= 0) { d.tk = 0.5; for (const p of this.alive) if (p.dashT <= 0 && d.live.includes(this.quadOf(p.x, p.y)) && p.x > 50 && p.y > 50) { this.sting(p, 6, 'grid'); if (this.phase !== 'fight') return; } }
      d.t -= dt; if (d.st === 1) {
        for (const m of d.m) { let p = this.players[m.p]; if (p.st) { p = this.alive.find((q) => !d.m.some((x) => x !== m && x.p === q.idx)); if (!p) { m.gone = 1; m.t = 0; continue; } m.p = p.idx; } m.x = p.x; m.y = p.y; m.t = Math.max(0.01, d.t); }
        if (d.m.some((m) => m.gone)) { d.m = d.m.filter((m) => !m.gone); this.haz = this.haz.filter((h) => !h.gone); d.need = Math.max(1, d.m.length); } if (d.t > 0) return;
        d.st = 2; d.t = K.lock + 0.12; this.haz = this.haz.filter((h) => h.k !== 'lure'); for (const m of d.m) this.tel({ k: 'circle', x: clamp(m.x, 60, this.env.w - 60), y: clamp(m.y, 60, this.env.h - 60), r: K.r, dur: K.lock, f: (t) => this.voltHit(t) }); d.m = []; return;
      }
      if (d.t > 0) return; const n = d.got.length, need = d.need; this.voltOff();
      if (!n) { e.act = 'rest'; e.at = 1; this.emit('voltMiss', { x: e.x, y: e.y }); return; }
      const T0 = K.down[n >= need ? 0 : 1]; for (const i of d.got) d.v[i].k = 'rodOk'; this.later.push({ t: T0, f: () => { if (!d.st) for (const v of d.v) v.k = 'rod'; } }); Object.assign(e, { stun: T0, at: T0, act: 'stun', q: [], ward: 0 }); this.beams = []; this.links = []; this.emit('volted', { x: e.x, y: e.y, full: n >= need ? 1 : 0 });
    }
    voltHit(t) { // 落雷：離亮著的接地棒夠近就導走，但站在圈裡的人照樣會痛
      const d = this.rod, K = D.ROD, e = this.boss; this.emit('bolt', { x: t.x, y: t.y, r: t.r }); if (d && d.st === 2 && e) d.v.forEach((v, i) => { if (v.k === 'rodOn' && hyp(v.x - t.x, v.y - t.y) < K.near) { v.k = 'rodOk'; d.got.push(i); this.emit('earth', { x: v.x, y: v.y, x2: e.x, y2: e.y }); } });
      for (const p of this.players) if (!p.st && hyp(p.x - t.x, p.y - t.y) < t.r + 8) { this.harm(p, K.dmg, 'bolt'); if (this.phase !== 'fight') return; }
    }
    rodFor(p) { // AI：帶著雷就去接地棒（兩道雷分開走），沒帶雷就離開通電的格子
      const d = this.rod; if (!d || d.st !== 1) return null; const V = [0, 1, 2, 3].filter((i) => !d.live.includes(i)).map((i) => d.v[i]), far = (q, v) => hyp(q.x - v.x, q.y - v.y), i = d.m.findIndex((m) => m.p === p.idx), out = d.live.includes(this.quadOf(p.x, p.y));
      if (i < 0) return out ? V.slice().sort((a, b) => far(p, a) - far(p, b))[0] : null; if (d.m.length < 2) return V.slice().sort((a, b) => far(p, a) - far(p, b))[0];
      const o = this.players[d.m[1 - i].p]; if (p.bot && !o.bot) return far(o, V[0]) < far(o, V[1]) ? V[1] : V[0]; const s = far(p, V[0]) + far(o, V[1]) - far(p, V[1]) - far(o, V[0]); return s < 0 || (s === 0 && i === 0) ? V[0] : V[1];
    }
    /* ---------- 鏡像的反射鏡：關燈混進假影 → 站在鏡子旁讓它轉 → 照出倒影就離開 → 雷射反射回本體 ----------
       一個人：亮一面鏡子。兩人以上：亮兩面，只對一面停機時間減半；只剩一人能動時，對一面就算全對 */
    gloom(e, dt, ph) { // 主機這邊：四個一起開火，動作完全一樣，不會露餡
      const d = this.glass; if (!d) return false; if (!d.st) { d.t -= dt; if (d.t > 0 || e.at > 0) return false; this.lightsOff(e); }
      this.hint = d.st > 1 ? 39 : d.need > 1 ? 38 : 37; e.act = 'dark'; e.at = 99; if (d.st === 1 && (d.jet -= dt) <= 0) { d.jet = 2.2 - ph * 0.2; for (const f of d.s) { if (f.hp <= 0) continue; const p = this.near(f.x, f.y); if (p) for (let j = -1; j <= 1; j++) this.shoot(f.x, f.y, Math.atan2(p.y - f.y, p.x - f.x) + j * 0.24, 240, 9, 8, 1); } } return true;
    }
    lightsOff(e) {
      const d = this.glass, K = D.GLASS, L = this.alive, W = this.env.w, H = this.env.h, T0 = K.T[L.length > 1 ? 1 : 0], P = this.sample([[0.24, 0.27], [0.76, 0.27], [0.24, 0.73], [0.76, 0.73]], 4); for (const f of this.foes) if (f.k === 'image') f.hp = 0; this.fields = this.fields.filter((f) => f.k !== 'mirror'); this.beams = [];
      Object.assign(e, { q: [], w: 0, noBrk: 1, x: W * P[0][0], y: H * P[0][1] }); const im = P.slice(1).map(([a, b]) => { const x = W * a, y = H * b, f = this.addFoe('image', x, y); f.onDie = () => { for (let j = 0; j < 8; j++) this.shoot(x, y, (j / 8) * TAU, 190, 10, 8, 1); }; return f; });
      d.s = this.sample([e, ...im], 4); for (const f of d.s) this.emit('blink', { x: f.x, y: f.y }); d.lit = L.length > 1 ? this.pick([[0, 1], [2, 3]]) : [(this.rnd() * 4) | 0]; Object.assign(d, { st: 1, t: T0, jet: 1.5, ok: 0, need: d.lit.length }); const Q = this.sample(im, 2);
      d.lit.forEach((i, j) => { const v = d.v[i]; v.tg = Q[j]; v.p = 0; v.k = 'glassOn'; }); d.h = this.addHaz('dark', W / 2, H / 2, 0, T0); this.emit('lights', { x: W / 2, y: H / 2 });
    }
    lightsOn() { const d = this.glass; if (this.boss) this.boss.noBrk = 0; this.haz = this.haz.filter((h) => h.k !== 'dark'); d.st = 0; d.t = D.GLASS.wait[1]; d.s = []; d.lit = []; for (const v of d.v) { v.k = 'glass'; v.r = 0; v.tg = null; } }
    glassTick(dt) {
      const d = this.glass, K = D.GLASS, e = this.boss; if (!d) return; if (d.v.length < 4 || !this.haz.includes(d.v[0])) d.v = [[0.5, 0.17], [0.5, 0.83], [0.3, 0.5], [0.7, 0.5]].map(([x, y]) => this.addHaz('glass', this.env.w * x, this.env.h * y, 0, 1, { p: 0, tg: null }));
      for (const v of d.v) if (!v.tg) v.t = clamp(((Math.atan2(this.env.h / 2 - v.y, this.env.w / 2 - v.x) + TAU) % TAU) / TAU, 0.002, 1); if (!d.st) return; if (!e || e.hp <= 0 || e.act !== 'dark') { this.lightsOn(); return; } // 換階段、被打斷：整套取消
      d.t -= dt; const V = d.lit.map((i) => d.v[i]); if (d.st === 1) {
        d.h.t = Math.max(0.01, d.t); let busy = 0; for (const v of V) {
          const C = d.s.filter((f) => f.hp > 0), on = this.alive.some((p) => hyp(p.x - v.x, p.y - v.y) < K.r); if (on) busy = 1; v.p = on ? v.p + dt / K.step : 0;
          if (v.p >= 1 || v.tg.hp <= 0) { let i = d.s.indexOf(v.tg); do i = (i + 1) % d.s.length; while (!C.includes(d.s[i])); v.tg = d.s[i]; v.p = 0; this.emit('turn', { x: v.x, y: v.y, ok: v.tg === e ? 1 : 0 }); }
          v.k = v.tg === e ? 'glassOk' : 'glassOn'; v.r = Math.round(v.p * 1000); v.t = clamp(((Math.atan2(v.tg.y - v.y, v.tg.x - v.x) + TAU) % TAU) / TAU, 0.002, 1);
        }
        const need = Math.min(d.need, this.alive.length); d.ok = !busy && V.filter((v) => v.tg === e).length >= need ? d.ok + dt : 0; if (d.ok < K.hold && d.t > 0) return;
        d.st = 2; d.t = K.lock + 0.1; for (const v of V) { v.r = 0; this.laneHit(e.x, e.y, Math.atan2(v.y - e.y, v.x - e.x), hyp(v.x - e.x, v.y - e.y), 26, K.dmg, K.lock); } return;
      }
      if (d.t > 0) return; const got = V.filter((v) => v.tg === e).length, need = Math.min(d.need, this.alive.length), im = d.s.filter((f) => f !== e && f.hp > 0), bad = V.map((v) => v.tg).filter((f) => f !== e && f.hp > 0);
      for (const v of V) this.emit('glare', { x: v.x, y: v.y, x2: v.tg.x, y2: v.tg.y, ok: v.tg === e ? 1 : 0 }); this.lightsOn();
      if (!got) { for (const f of new Set(bad)) this.hurt(f, f.max * 9, { o: null, kind: 'boom' }); e.act = 'rest'; e.at = 1; this.emit('lightsMiss', { x: e.x, y: e.y }); return; }
      for (const f of im) { f.hp = 0; this.emit('blink', { x: f.x, y: f.y }); } const T0 = K.down[got >= need ? 0 : 1]; Object.assign(e, { stun: T0, at: T0, act: 'stun', q: [], ward: 0 }); this.links = []; this.emit('exposed', { x: e.x, y: e.y, full: got >= need ? 1 : 0 });
    }
    glassFor(p) { // AI：還沒照對的鏡子各派一個人去轉，優先派 AI
      const d = this.glass; if (!d || d.st !== 1) return null; const e = this.boss, lit = d.lit.map((i) => d.v[i]), L = this.alive.filter((q) => !(q.ramp > 0 && !q.own)), V = lit.filter((v) => v.tg !== e); if (lit.length - V.length >= Math.min(d.need, this.alive.length)) return null;
      const far = (q, v) => hyp(q.x - v.x, q.y - v.y), man = (v) => this.players.some((q) => q !== p && !q.bot && !q.st && far(q, v) < 130), W = p.bot ? V.filter((v) => !man(v)) : V, bots = L.filter((q) => q.bot || q === p), used = new Set(); for (const v of W) { const b = bots.filter((q) => !used.has(q)).sort((a, c) => far(a, v) - far(c, v))[0]; if (!b) break; if (b === p) return v; used.add(b); } return null;
    }
    /* ---------- 終審：天平。每個人一份重量，砝碼也是一份，全員上秤而且兩邊一樣重就過關 ---------- */
    judge(e, dt) {
      const d = this.law, K = D.LAW; if (!d || e.form > 2) return false;
      if (!d.st) { d.t -= dt; if (d.t > 0 || e.at > 0 || d.v.length < 2 || this.foes.some((f) => f.k === 'candle') || this.tels.some((t) => t.k === 'name' || t.k === 'warp') || this.haz.some((h) => h.k === 'safe')) return false; this.lawOn(e); }
      this.hover(e, dt, 0.5, 0.26, 180, 30, 0.6); e.act = 'judge'; e.at = 99; e.w = clamp(1 - d.t / d.T, 0, 0.85); this.hint = d.ok > 0 ? 48 : this.alive.length > 1 ? 47 : 46;
      if ((d.jet -= dt) <= 0) { d.jet = 1.5; const p = this.pick(this.alive); if (p) { const a = Math.atan2(p.y - e.y, p.x - e.x); for (const j of [-0.16, 0, 0.16]) this.shoot(e.x, e.y, a + j, 240, 10, 8, 1); this.emit('eshot', { x: e.x, y: e.y }); } } return true;
    }
    lawOn(e) {
      const d = this.law, K = D.LAW, n = this.alive.length, i = this.rnd() < 0.5 ? 0 : 1, P = d.v[i], a = (this.rnd() - 0.5) * 1.6 + (i ? Math.PI : 0); Object.assign(e, { q: [], noBrk: 1 }); this.beams = [];
      Object.assign(d, { st: 1, t: K.T[n > 1 ? 1 : 0], T: K.T[n > 1 ? 1 : 0], jet: 1.6, ok: 0, side: this.rnd() < 0.5 ? 0 : 1 }); d.w = this.addHaz('weight', P.x + Math.cos(a) * K.far, P.y + Math.sin(a) * K.far, K.wr, 1, { on: -1 }); this.emit('judge', { x: this.env.w / 2, y: this.env.h * K.y, n });
    }
    lawOff() { const d = this.law; if (this.boss) this.boss.noBrk = 0; this.haz = this.haz.filter((h) => h.k !== 'weight' && h.k !== 'weightOk'); for (const v of d.v) { v.k = 'pan'; v.r = 0; } d.st = 0; d.t = D.LAW.wait[1]; d.w = null; }
    pushW(w, dt) { // 人碰到砝碼就把它頂開；靠近秤盤會自己滑進去，進去就鎖住
      const K = D.LAW, W = this.env.w, H = this.env.h; let hit = 0; /* 進到秤盤範圍就自己滑進去，站在秤上的人不會把它頂出來 */ if (!this.law.v.some((v) => hyp(v.x - w.x, v.y - w.y) < K.r + 30)) for (const p of this.alive) { let dx = w.x - p.x, dy = w.y - p.y, q = hyp(dx, dy); if (q >= K.wr + 17) continue; if (q < 1) { dx = 1; dy = 0; q = 1; } w.x += (dx / q) * (K.wr + 17 - q); w.y += (dy / q) * (K.wr + 17 - q); hit = 1; }
      w.x = clamp(w.x, 145, W - 145); w.y = clamp(w.y, 145, H - 145); this.law.v.forEach((v, i) => { const dx = v.x - w.x, dy = v.y - w.y, q = hyp(dx, dy); if (q > K.r + 30) return; const s = Math.min(q, 260 * dt); if (q > 1) { w.x += (dx / q) * s; w.y += (dy / q) * s; } if (q < 40) { w.on = i; w.k = 'weightOk'; w.x = v.x; w.y = v.y; this.emit('weightOn', { x: v.x, y: v.y }); } }); return hit;
    }
    lawTick(dt) {
      const d = this.law, K = D.LAW, e = this.boss; if (!d || !e) return; if (e.form > 2) { if (d.v.length) { if (d.st) this.lawOff(); this.haz = this.haz.filter((h) => !d.v.includes(h)); d.v = []; } return; }
      if (d.v.length < 2 || !this.haz.includes(d.v[0])) { if (d.st) this.lawOff(); d.v = K.x.map((x) => this.addHaz('pan', this.env.w * x, this.env.h * K.y, 0, 1)); }
      if (!d.st) return; if (e.hp <= 0 || e.act !== 'judge' || !this.alive.length) { this.lawOff(); return; } // 換階段、換命：整套取消
      e.frI = Math.max(e.frI || 0, 0.2); e.frz = e.daze = 0; d.t -= dt; if (d.w.on < 0) this.pushW(d.w, dt);
      const L = this.alive, pre = L.length % 2 ? 0 : 1, on = (v) => L.filter((p) => hyp(p.x - v.x, p.y - v.y) < K.r), N = d.v.map((v) => on(v).length), S = d.v.map((v, i) => N[i] + (d.w.on === i ? 1 : 0) + (pre && d.side === i ? 1 : 0)), all = N[0] + N[1] === L.length, ok = all && S[0] === S[1] && d.w.on >= 0;
      d.v.forEach((v, i) => { v.k = ok ? 'panOk' : S[i] > S[1 - i] ? 'panHi' : S[i] < S[1 - i] ? 'panLo' : 'panLo'; v.r = S[i] * 4 + (S[0] === S[1] ? 2 : 0) + (pre && d.side === i ? 1 : 0); v.t = clamp(d.t / d.T, 0.002, 1); }); d.ok = ok ? d.ok + dt : 0;
      if (d.ok >= K.hold) { this.lawOff(); Object.assign(e, { stun: K.down, at: K.down, act: 'stun', q: [], ward: 0, w: 0 }); this.links = []; this.emit('acquit', { x: e.x, y: e.y }); this.hurt(e, e.max * K.hit, { o: null, kind: 'boom' }); return; }
      if (d.t > 0) return; const s = S[0] === S[1] ? (this.rnd() < 0.5 ? 0 : 1) : S[0] > S[1] ? 0 : 1, W = this.env.w - 100, H = this.env.h - 100; this.lawOff(); e.act = 'rest'; e.at = 1.6; e.w = 0; this.hint = 49; this.emit('guilty', { x: 50 + W * (s ? 0.75 : 0.25), y: this.env.h / 2 }); this.laneHit(50 + W * (s ? 0.75 : 0.25), 50, Math.PI / 2, H, W * 0.25 - 6, K.dmg, 1.3, 'gavel');
    }
    lawFor(p) { // AI：先把砝碼頂進最近的秤盤，其他人依序補到兩邊一樣重
      const d = this.law, K = D.LAW; if (!d || !d.st) return null; const L = this.alive, w = d.w, far = (q, v) => hyp(q.x - v.x, q.y - v.y), near = far(w, d.v[0]) < far(w, d.v[1]) ? 0 : 1, at = w.on >= 0 ? w.on : near;
      if (w.on < 0) { const C = L.filter((q) => q.bot || q === p || far(q, w) < 150).sort((a, b) => far(a, w) - far(b, w)); /* 真人已經在推就讓他推 */ if (C[0] === p) { const v = d.v[near], q = far(w, v) || 1, ux = (v.x - w.x) / q, uy = (v.y - w.y) / q, dx = p.x - w.x, dy = p.y - w.y, along = dx * ux + dy * uy, side = dx * uy - dy * ux; if (along < -20 && Math.abs(side) < 16) return { x: v.x, y: v.y }; if (along < -10) return { x: w.x - ux * 58, y: w.y - uy * 58 }; const s = side < 0 ? -1 : 1; return { x: w.x - ux * 40 + uy * 85 * s, y: w.y - uy * 40 - ux * 85 * s }; } }
      const pre = L.length % 2 ? 0 : 1, half = (L.length + 1 + pre) / 2, need = [0, 1].map((i) => half - (at === i ? 1 : 0) - (pre && d.side === i ? 1 : 0)), key = (q) => (far(q, d.v[0]) < K.r || far(q, d.v[1]) < K.r ? 0 : 10) + q.idx;
      for (const q of L.slice().sort((a, b) => key(a) - key(b))) { let i = far(q, d.v[0]) < far(q, d.v[1]) ? 0 : 1; if (need[i] <= 0) i = 1 - i; need[i]--; if (q === p) return { x: d.v[i].x + ((p.idx % 2) * 2 - 1) * 48, y: d.v[i].y + (p.idx > 1 ? 48 : -48) }; } return null;
    }
    /* ---------- 雙哨：引兩台對撞 ---------- */
    duelOn(A, B) {
      const d = this.duel, K = D.DUEL, L = this.alive, W = this.env.w, H = this.env.h, a = (this.rnd() - 0.5) * 1.2 + (this.rnd() < 0.5 ? Math.PI : 0), T = this.sample(L, 2), two = T.length > 1; d.x = W * (0.4 + this.rnd() * 0.2); d.y = H * (0.44 + this.rnd() * 0.12);
      this.beams = []; this.tels = this.tels.filter((t) => t.k !== 'lane' && t.k !== 'line'); Object.assign(d, { st: 1, t: K.T[two ? 1 : 0], T: K.T[two ? 1 : 0], two, jet: 1.3, ok: 0, go: 0 });
      d.v = [A, B].map((e, i) => { const s = i ? -1 : 1; Object.assign(e, { act: 'duel', at: 99, q: [], dv: 0, open: 0, w: 0, noBrk: 1, last: 'dash' }); return { e, p: two ? T[i] : T[0], x: clamp(d.x + Math.cos(a) * K.D * s, e.r + 60, W - e.r - 60), y: clamp(d.y + Math.sin(a) * K.D * s, e.r + 60, H - e.r - 60), h: this.addHaz('sight', e.x, e.y, 0, 1) }; });
      d.h = this.addHaz('meet', d.x, d.y, K.r, d.T); this.emit('duel', { x: d.x, y: d.y, two: two ? 1 : 0 });
    }
    duelOff() { const d = this.duel; for (const v of d.v) { v.e.noBrk = 0; if (v.e.act === 'duel') { v.e.act = 'rest'; v.e.at = 1; v.e.w = 0; } } this.haz = this.haz.filter((h) => !['meet', 'meetOk', 'sight', 'sightOk'].includes(h.k)); d.st = 0; d.t = D.DUEL.wait[1]; d.v = []; }
    duelMeet() { // 照現在的瞄準線衝，兩台最近會差多少、在哪裡
      const [a, b] = this.duel.v, s = D.DUEL.spd, X = b.e.x - a.e.x, Y = b.e.y - a.e.y, U = (Math.cos(b.a) - Math.cos(a.a)) * s, V = (Math.sin(b.a) - Math.sin(a.a)) * s, q = U * U + V * V, t = q < 1 ? 0 : clamp(-(X * U + Y * V) / q, 0, 1.3); return hyp(X + U * t, Y + V * t);
    }
    duelTick(dt) {
      const d = this.duel, K = D.DUEL; if (!d) return; const B = this.bossL.filter((b) => b.hp > 0);
      if (!d.st) { if (B.length < 2) return; d.t -= dt; if (d.t > 0 || B.some((b) => b.stun > 0 || b.mv || b.inv || b.frz > 0 || b.daze > 0 || b.form >= 2 || ['intro', 'reboot', 'shift'].includes(b.act))) return; this.duelOn(B[0], B[1]); return; }
      if (B.length < 2 || d.v.some((v) => v.e.act !== 'duel') || !this.alive.length) { this.duelOff(); return; } // 換階段、倒了一台：整套取消
      d.t -= dt; for (const v of d.v) { v.e.frI = Math.max(v.e.frI || 0, 0.2); v.e.frz = v.e.daze = 0; if (v.p.st) v.p = this.alive.find((q) => !d.v.some((u) => u.p === q)) || this.alive[0]; }
      if (d.st === 1) {
        d.h.t = Math.max(0.01, d.t); const k = Math.min(1, 5 * dt); for (const v of d.v) { const e = v.e; e.x += (v.x - e.x) * k; e.y += (v.y - e.y) * k; v.a = Math.atan2(v.p.y - e.y, v.p.x - e.x); e.face = v.a; e.w = clamp(1 - d.t / d.T, 0, 0.85); }
        d.ok = this.duelMeet() < K.near - 10 ? 1 : 0; d.h.k = d.ok ? 'meetOk' : 'meet'; for (const v of d.v) { const h = v.h; h.x = v.e.x; h.y = v.e.y; h.k = d.ok ? 'sightOk' : 'sight'; h.r = Math.round(hyp(v.p.x - h.x, v.p.y - h.y)); h.t = clamp(((v.a + TAU) % TAU) / TAU, 0.002, 1); }
        this.hint = d.ok ? 44 : d.two ? 43 : 42; if ((d.jet -= dt) <= 0) { d.jet = 1.1; for (const v of d.v) this.shoot(v.e.x, v.e.y, v.a, 250, 10, 8, 1); this.emit('eshot', { x: d.v[0].e.x, y: d.v[0].e.y }); }
        if (d.t > 0) return; d.st = 2; d.t = K.lock; for (const v of d.v) { v.h.t = clamp(((v.a + TAU) % TAU) / TAU, 0.002, 1); this.tel({ k: 'lane', x: v.e.x, y: v.e.y, a: v.a, l: 1100, r: 52, dur: K.lock }); } this.emit('locked', { x: d.x, y: d.y }); return;
      }
      this.hint = 45; if (d.st === 2) { if (d.t > 0) return; d.st = 3; d.t = 1.6; this.haz = this.haz.filter((h) => !['meet', 'meetOk', 'sight', 'sightOk'].includes(h.k)); }
      for (const v of d.v) { if (v.end) continue; const e = v.e; if (this.place(e, e.x + Math.cos(v.a) * K.spd * dt, e.y + Math.sin(v.a) * K.spd * dt)) { v.end = 1; this.emit('slam', { x: e.x, y: e.y, r: 120 }); this.burst(e.x, e.y, 12, 215); } for (const p of this.alive) if (hyp(p.x - e.x, p.y - e.y) < e.r + 18) { this.harm(p, K.dmg, 'melee'); if (this.phase !== 'fight') return; } }
      const [a, b] = d.v; if (!(a.end || b.end) && hyp(a.e.x - b.e.x, a.e.y - b.e.y) < K.near) {
        const x = (a.e.x + b.e.x) / 2, y = (a.e.y + b.e.y) / 2, q = Math.atan2(a.e.y - b.e.y, a.e.x - b.e.x); this.place(a.e, x + Math.cos(q) * 85, y + Math.sin(q) * 85); this.place(b.e, x - Math.cos(q) * 85, y - Math.sin(q) * 85); this.duelOff();
        for (const v of [a, b]) Object.assign(v.e, { stun: K.down, at: K.down, act: 'stun', q: [], ward: 0, w: 0 }); this.emit('clash', { x, y }); for (const v of [a, b]) { this.hurt(v.e, v.e.max * K.hit, { o: null, kind: 'boom' }); if (this.phase !== 'fight') return; } return;
      }
      if ((a.end && b.end) || d.t <= 0) { this.duelOff(); this.emit('clashMiss', { x: a.e.x, y: a.e.y }); }
    }
    duelFor(p) { // AI：被瞄準就去圈裡，跟真人湊在一起；鎖死之後往旁邊閃
      const d = this.duel; if (!d || !d.st || !d.v.some((v) => v.p === p)) return null; if (d.st === 1) { const o = d.v.map((v) => v.p).find((q) => q !== p), s = p.idx * 2 - 3; return o && !o.bot && p.bot && hyp(o.x - d.x, o.y - d.y) < 260 ? { x: o.x + s * 8, y: o.y + 24 } : { x: d.x + s * 8, y: d.y }; }
      const q = d.v[0], n = q.a + Math.PI / 2, s = Math.sign((p.x - d.x) * Math.cos(n) + (p.y - d.y) * Math.sin(n)) || (p.idx % 2 ? 1 : -1); return { x: clamp(p.x + Math.cos(n) * 220 * s, 70, this.env.w - 70), y: clamp(p.y + Math.sin(n) * 220 * s, 70, this.env.h - 70) };
    }
    /* ---------- 清算：扣押血量的保險箱 ---------- */
    seize(e) {
      const d = this.safe, K = D.SAFE, L = this.alive, n = d.n = Math.min(d.b.length, L.length), T0 = K.T[n - 1]; const B = d.b.length > n ? this.sample(d.b, n) : d.b; Object.assign(d, { st: 1, t: T0, T: T0, ok: 0, got: {} });
      for (const p of L) { const v = Math.floor(p.hp * K.take); p.hp -= v; d.got[p.idx] = v; this.emit('seize', { p: p.idx, x: p.x, y: p.y, d: v }); }
      d.v = B.map((h, i) => { const f = this.addFoe('vault', this.beltX(h, 0), h.y); f.hp = f.max = (e.max * K.hp[Math.min(4, L.length) - 1]) / n; f.bi = i; h.k = 'beltOn'; h.t = h.T = T0; this.emit('blink', { x: f.x, y: f.y }); return { f, h }; }); this.emit('vaults', { x: e.x, y: e.y });
    }
    beltX(h, q) { const a = this.env.w * 0.12, b = this.env.w * 0.88; return h.r === 1 ? a + (b - a) * q : b - (b - a) * q; }
    payback() { const d = this.safe; for (const p of this.alive) { const v = Math.ceil((d.got[p.idx] || 0) / d.n); if (!v) continue; p.hp = Math.min(p.maxHp, p.hp + v); this.emit('payback', { p: p.idx, x: p.x, y: p.y, d: v }); } }
    safeTick(dt) {
      const d = this.safe, K = D.SAFE, e = this.boss; if (!d) return; if (!d.b.length || !this.haz.includes(d.b[0])) d.b = K.y[Math.min(3, this.n) - 1].map((y, i) => this.addHaz('belt', this.env.w / 2, this.env.h * y, 1 + (i % 2), 1));
      if (!e || e.hp <= 0) return; if (e.sh > 0) { e.ward = 1; if (e.stun <= 0) this.hint = 41; d.up = 1; } else if (d.up) { d.up = 0; e.ward = 0; this.emit('shbreak', { x: e.x, y: e.y }); }
      if (!d.st) { d.t -= dt; if (d.t <= 0 && !(e.sh > 0) && !e.inv && e.stun <= 0 && !e.mv && !this.links.length && !['intro', 'reboot', 'shift'].includes(e.act)) this.seize(e); return; }
      d.t -= dt; const q = clamp(1 - d.t / d.T, 0, 1); if (!this.links.length && e.stun <= 0) this.hint = 40;
      for (const v of d.v) {
        if (v.done) continue; const f = v.f, h = v.h; h.t = Math.max(0.01, d.t);
        if (f.hp <= 0 || !this.foes.includes(f)) { v.done = 1; h.k = 'belt'; d.ok++; this.payback(); this.emit('unlock', { x: f.x, y: f.y, x2: e.x, y2: e.y }); this.hurt(e, (e.max * K.hit) / d.n, { o: null, kind: 'boom' }); if (this.phase !== 'fight' || e.hp <= 0) return; continue; }
        f.x = this.beltX(h, q); f.y = h.y; f.frz = f.daze = 0; for (const p of this.alive) if (Math.abs(p.y - h.y) < 40 && Math.abs(p.x - this.env.w / 2) < this.env.w * 0.38) T.move(this.env, p, (h.r === 1 ? 1 : -1) * K.push * dt, 0, 15, false);
        if (q >= 1) { v.done = 1; h.k = 'belt'; f.hp = 0; const s = (e.max * K.sh) / d.n; e.sh = (e.sh || 0) + s; this.emit('forfeit', { x: f.x, y: f.y, x2: e.x, y2: e.y }); }
      }
      if (d.v.some((v) => !v.done)) return; d.st = 0; d.t = K.wait[1]; d.v = []; if (d.ok < d.n || e.inv || e.act === 'shift' || e.stun > 0) return;
      this.endMove(e); Object.assign(e, { stun: K.down, at: K.down, act: 'stun', q: [] }); this.links = []; this.emit('bankrupt', { x: e.x, y: e.y });
    }
    /* ---------- AI 隊友 ---------- */
    think(p) {
      const I = p.inp, B = p.brain, env = this.env; I.act = 0; I.fire = 0; if (p.s.dmg > (B.d || 0) + 5) { B.d = p.s.dmg; B.sc = 0; } else B.sc = (B.sc || 0) + 0.1; const lead = this.players.find((q) => q !== p && !q.bot && !q.st) || null, twins = this.god === 'gate'; let tg = null, bd = 1e9;
      for (const e of this.foes) { if (e.hp <= 0) continue; let d = hyp(e.x - p.x, e.y - p.y) * (e.k === 'pylon' || e.k === 'candle' ? 0.35 : e.ward && boss(e.k) ? 3 : e.k === 'chanter' || e.k === 'thief' ? 0.7 : 1); if (twins && e.v === p.idx % 2) d *= 0.4; if (e.k === 'image') d *= 1.3; if (e.k === 'vault') d *= e.bi === p.idx % this.safe.n ? 0.2 : 0.35; if (!e.see && !boss(e.k)) d *= 1.6; if (d < bd) { bd = d; tg = e; } }
      const res = this.players.filter((q) => q !== p && ((q.st === 1) || (!q.st && q.ramp > 0 && !q.own))).sort((a, b) => hyp(a.x - p.x, a.y - p.y) - hyp(b.x - p.x, b.y - p.y)).find((q) => !this.players.some((o) => o !== p && o !== q && !o.st && o.ramp <= 0 && o.bot && hyp(o.x - q.x, o.y - q.y) + o.idx < hyp(p.x - q.x, p.y - q.y) + p.idx));
      let gx = p.x, gy = p.y, line = false; const dv = (this.dam && this.damFor(p)) || (this.rod && this.rodFor(p)) || (this.glass && this.glassFor(p)) || (this.duel && this.duelFor(p)) || (this.law && this.lawFor(p)); const claw = p.role === 'claw', want = claw ? 62 : p.role === 'guard' || p.role === 'mask' ? 210 : 330, nm = this.tels.find((t) => t.k === 'name' && t.p === p.idx) || this.bossL.find((b) => b.sh > 0 && b.k !== 'debt' && b.at < 2.3), lk = this.links.find((l) => l.p === p.idx && !l.k), ol = this.links.find((l) => (l.k === 2 && (l.p === p.idx || l.q2 === p.idx)) || (l.k === 1 && l.p === p.idx)), sd = (p.idx - (this.n - 1) / 2) * 62;
      if (ol) { const o = ol.k === 1 ? p : ol.h || this.players[ol.p === p.idx ? ol.q2 : ol.p], mx = ol.h ? o.x : (p.x + o.x) / 2, my = ol.h ? o.y : (p.y + o.y) / 2, f = this.fields.filter((q) => !q.st && q.t > 0.6).sort((a, b) => hyp(a.x - mx, a.y - my) - hyp(b.x - mx, b.y - my))[0]; if (f && !(ol.h && hyp(f.x - mx, f.y - my) > f.r)) { gx = f.x; gy = f.y; } else { gx = mx; gy = my; const i = p.skills.findIndex((s) => D.SKILLS[s.id].type === 'field' && s.cd <= 0); if (i >= 0) { I.ax = mx + 2; I.ay = my; I.cast |= 1 << i; } } } else if (nm || lk) { const f = this.fields.filter((q) => !q.st).sort((a, b) => hyp(a.x - p.x, a.y - p.y) - hyp(b.x - p.x, b.y - p.y))[0]; if (f && nm) { gx = f.x; gy = f.y; } else if (f && lk) { const a = Math.atan2(f.y - lk.e.y, f.x - lk.e.x); gx = f.x + Math.cos(a) * 120; gy = f.y + Math.sin(a) * 120; } else { const i = p.skills.findIndex((s) => D.SKILLS[s.id].type === 'field' && s.cd <= 0); if (i >= 0) { I.ax = nm ? p.x + 5 : (p.x + lk.e.x) / 2; I.ay = nm ? p.y : (p.y + lk.e.y) / 2; I.cast |= 1 << i; } } } else if (res) { gx = res.x; gy = res.y; if (hyp(gx - p.x, gy - p.y) < 85) { I.act = 1; gx = p.x; gy = p.y; } } else if (dv) { gx = dv.x; gy = dv.y; } else if (tg) {
        const d = hyp(tg.x - p.x, tg.y - p.y) || 1, w = want + tg.r, ra = Math.atan2(p.y - tg.y, p.x - tg.x) + (p.idx - (this.n - 1) / 2) * 0.12; if (T.los(env, p.x, p.y, tg.x, tg.y)) { gx = tg.x + Math.cos(ra) * w; gy = tg.y + Math.sin(ra) * w; } else { gx = tg.x; gy = tg.y; } const f = this.fields.filter((q) => !q.st && q.k !== 'hole' && q.t > 0.8).sort((a, b) => (a.o === p.idx) - (b.o === p.idx) || hyp(a.x - p.x, a.y - p.y) - hyp(b.x - p.x, b.y - p.y))[0]; void d;
        if (claw) { const E = p.edge, q = this.fields.filter((w) => !w.st && w.t > 0.5 && w.chips.some(Boolean) && !(E && E.ids.includes(w.id))).sort((a, b) => hyp(a.x - p.x, a.y - p.y) - hyp(b.x - p.x, b.y - p.y))[0]; if (q && (!E || E.n < 3 || E.L[0].t < 2) && hyp(q.x - p.x, q.y - p.y) < 380) { gx = q.x; gy = q.y; } } else if (f && hyp(f.x - p.x, f.y - p.y) < 420 && hyp(f.x - tg.x, f.y - tg.y) < (want < 300 ? 340 : 600)) { const a = f.hw ? f.a + (Math.abs(adiff(Math.atan2(tg.y - f.y, tg.x - f.x), f.a)) > 1.57 ? Math.PI : 0) : Math.atan2(tg.y - f.y, tg.x - f.x), b = f.k === 'ward' || f.dome ? 30 : f.k === 'wall' ? 90 : f.hw ? f.r * 0.9 : f.r * 0.7; gx = f.x - Math.cos(a) * b - Math.sin(a) * sd * (f.hw ? 0.5 : 1); gy = f.y - Math.sin(a) * b + Math.cos(a) * sd * (f.hw ? 0.5 : 1); line = true; } else if (lead && hyp(lead.x - p.x, lead.y - p.y) > 380) { gx = (gx + lead.x) / 2; gy = (gy + lead.y) / 2; }
      } else if (lead) { gx = lead.x + sd; gy = lead.y + 60; if (this.room || this.god) { /* 等下一波 */ } } else { const g = this.goal(); if (g) { gx = g.x; gy = g.y; } }
      if (!T.walkAt(env, gx, gy)) { const c = lead && !tg ? lead : tg || p; if (T.walkAt(env, c.x, c.y)) { gx = c.x; gy = c.y; } } const direct = T.los(env, p.x, p.y, gx, gy, true); let fd = null; if (!direct) { B.ft = (B.ft || 0) - 0.1; if (!B.f || B.ft <= 0 || hyp((B.gx || 0) - gx, (B.gy || 0) - gy) > 160) { B.ft = 0.6; B.gx = gx; B.gy = gy; B.f = T.flow(env, gx, gy, B.f); } fd = T.dir(env, B.f, p.x, p.y); }
      let best = -1e9, bx = 0, by = 0, here = 0; const nb = this.bul.filter((b) => Math.abs(b.x - p.x) < 230 && Math.abs(b.y - p.y) < 230), pyl = this.foes.filter((f) => f.k === 'pylon'), cx = p.x + (fd ? fd.x * 90 : 0), cy = p.y + (fd ? fd.y * 90 : 0);
      const dz = (x, y) => { let v = 0; for (const b of nb) { const dx = b.x - x, dy = b.y - y; for (const t of [0.08, 0.2, 0.32]) { const q = hyp(dx + b.vx * t, dy + b.vy * t); if (q < 29 + b.r) v += (29 + b.r - q) * 0.09; } } for (const t of this.tels) { if (t.k === 'warp' || t.k === 'name') continue; const u = 0.4 + t.t / t.dur; if (t.k === 'circle' || t.k === 'whirl') { const q = hyp(t.x - x, t.y - y); if (q < t.r + 24) v += (3 + (t.r + 24 - q) * 0.03) * u; } else if (segDist(x, y, t.x, t.y, t.x + Math.cos(t.a) * t.l, t.y + Math.sin(t.a) * t.l) < t.r + 24) v += (3.4 + (t.r + 24 - segDist(x, y, t.x, t.y, t.x + Math.cos(t.a) * t.l, t.y + Math.sin(t.a) * t.l)) * 0.012) * u; } for (const b of this.beams) if (segDist(x, y, b.x, b.y, b.x + Math.cos(b.a + b.v * 0.3) * b.l, b.y + Math.sin(b.a + b.v * 0.3) * b.l) < 48) v += 5; for (const w of this.waves) if (!w.fr) { const a = w.v ? y : x, b = w.v ? x : y, t = (a - w.p) * w.d; if (t > -30 && t < 420 && !w.gaps.some((g) => b > g + 22 && b < g + w.g - 22)) { let m = 1e9; for (const g of w.gaps) m = Math.min(m, Math.abs(g + w.g / 2 - b)); v += 2 + m * 0.012; } } for (const e of this.foes) { const q = hyp(e.x - x, e.y - y); if (q < e.r + (claw ? 24 : 70)) v += (e.r + (claw ? 24 : 70) - q) * 0.03; } for (const o of this.players) if (o !== p && !o.st && (o.ramp <= 0 || o.own)) { const q = hyp(o.x - x, o.y - y); if (q < 75) v += (75 - q) * 0.018; } if (!T.walkAt(env, x, y)) v += 6; else if (T.zap(T.tileAt(env, x, y), this.t + 0.25) >= 1) v += 4; for (const h of this.haz) { const q = hyp(h.x - x, h.y - y); if (h.k === 'safe') { if (q > h.r - 34) v += 5 + (q - h.r) * 0.02; } else if (h.k === 'mine') { if (q < 96) v += 3; } else if (DAMK.includes(h.k)) { if (h.k === 'fill' && T.tileAt(env, x, y) === T.FLOOR && inPool(x, y)) v += 4; if ((h.k === 'glassOn' || h.k === 'glassOk') && h !== dv && q < D.GLASS.r + 22) v += 2.5; if (h.k[0] === 'z' && Math.abs(x - h.x) < env.w / 4 - 10 && Math.abs(y - h.y) < env.h / 4 - 10) v += 3; } else if (q < h.r + 16) v += h.k === 'ice' ? 1.2 : 2.6; } for (const u of this.traps) if (u.s === 2 || (u.s === 1 && u.k !== 'bomb')) if (hyp(u.x - x, u.y - y) < D.TRAPS[u.k].r + 16) v += u.k === 'ice' ? 1.2 : 2.6; for (let i = 0; i < pyl.length && pyl.length > 1; i++) { const b = pyl[(i + 1) % pyl.length]; if (segDist(x, y, pyl[i].x, pyl[i].y, b.x, b.y) < 36) v += 4; } return v; };
      for (let i = 0; i < 9; i++) { const a = (i / 8) * TAU, sx = i === 8 ? 0 : Math.cos(a), sy = i === 8 ? 0 : Math.sin(a), x = p.x + sx * 56, y = p.y + sy * 56, D0 = dz(x, y); if (i === 8) here = D0; const s = -D0 * (I.act ? 0.5 : B.sc > 6 ? 0.3 : 1) - (fd ? hyp(cx - x, cy - y) * 0.022 : hyp(gx - x, gy - y) * 0.012) + (i === 8 ? 0.12 : 0); if (s > best) { best = s; bx = sx; by = sy; } }
      I.mx = bx; I.my = by; if (fd && here < 1.6 && !I.act) { I.mx = fd.x; I.my = fd.y; } else if (!fd && !tg && here < 1.6 && !I.act) { const q = hyp(gx - p.x, gy - p.y); if (q > 60) { I.mx = (gx - p.x) / q; I.my = (gy - p.y) / q; } } if (here > 3.2 && this.rnd() < 0.3 && !(env.sea && this.room) && !(this.dam && this.dashWet(p, I))) I.dash = 1; if (tg && this.rnd() < 0.16) { I.mx *= 0.2; I.my *= 0.2; } if (!tg) { I.ax = p.x + bx * 100; I.ay = p.y + by * 100; return; }
      const tt = bd / 950, ax = tg.x + (tg.vx || 0) * tt, ay = tg.y + (tg.vy || 0) * tt, ja = (this.rnd() - 0.5) * 34, see = T.los(env, p.x, p.y, tg.x, tg.y); const D1 = hyp(tg.x - p.x, tg.y - p.y); if (!(nm || lk) || !I.cast) { I.ax = ax + ja; I.ay = ay + ja; } const keg = this.traps.find((u) => u.k === 'bomb' && u.s === 0 && hyp(u.x - p.x, u.y - p.y) < 480 && this.alive.every((q) => hyp(q.x - u.x, q.y - u.y) > 175) && this.foes.filter((e) => e.hp > 0 && hyp(e.x - u.x, e.y - u.y) < 130).length > 1); if (keg && !I.cast) { I.ax = keg.x; I.ay = keg.y; I.fire = 1; } else I.fire = see && D1 < (claw ? 260 + tg.r : p.role === 'guard' || p.role === 'mask' ? 400 : 680) ? 1 : 0;
      B.t -= 0.1; if (B.t > 0 || (p.ramp > 0 && !p.own)) return; const hot = p.dist > 80 && this.rnd() < 0.93 && !p.own, foes = this.foes.length, thru = line || this.fields.some((f) => !f.st && f.chips.some(Boolean) && this.inField(p.x, p.y, ax, ay, f));
      if (p.ult >= (p.fuse && !(p.role === 'tide' && this.players.some((q) => q.st === 1)) && p.ult < 200 && this.rnd() > 0.006 ? 200 : 100) && see && (foes > 5 || this.god || this.foes.some((e) => D.FOES[e.k].elite === 1)) && (p.role !== 'tide' || this.players.some((q) => q.st === 1 || q.hp < q.maxHp * 0.5) || this.rnd() < 0.05)) { I.cast |= 8; B.t = 0.6; return; }
      for (let i = 0; i < p.skills.length; i++) {
        const s = p.skills[i]; if (s.cd > 0 || hot) continue; const K = D.SKILLS[s.id]; if (K.type === 'shot') { if (claw && (s.id === 'leap' || s.id === 'hook')) { if (see && D1 < (s.id === 'leap' ? 330 : 500) && (D1 > 150 || this.rnd() < 0.25) && here < 3) { I.ax = tg.x - (tg.x - p.x) / D1 * tg.r; I.ay = tg.y - (tg.y - p.y) / D1 * tg.r; I.cast |= 1 << i; B.t = 0.4; break; } } else if ((see || s.id === 'arc') && D1 < (s.id === 'burst' ? 260 : 620) && (thru || this.rnd() < 0.12)) { I.cast |= 1 << i; B.t = 0.5; break; } } else {
          if (this.fields.filter((f) => !f.st && f.o === p.idx).length && this.rnd() < 0.8) continue; const c = lead || p, a = Math.atan2(tg.y - c.y, tg.x - c.x), dd = hyp(tg.x - c.x, tg.y - c.y); if (dd > 750) continue; if (s.id === 'zone') { const m = Math.min(190, dd * 0.45); I.ax = c.x + Math.cos(a) * m; I.ay = c.y + Math.sin(a) * m; } else if (s.id === 'hole') { if (foes < 4 && !this.god) continue; I.ax = tg.x; I.ay = tg.y; } else if (s.id === 'ward' && !(p.hp < p.maxHp * 0.6 || nb.length > 3 || (lead && hyp(lead.x - p.x, lead.y - p.y) < 90) || this.rnd() < 0.03)) continue; else if ((s.id === 'lane' || s.id === 'wall') && !see) continue; I.cast |= 1 << i; B.t = 0.9; break;
        }
      }
    }

    /* ---------- 主迴圈 ---------- */
    update(dt) {
      if (this.phase !== 'fight') { this.waitTick(dt); return; } if (this.cut) { this.cutTick(dt); return; } this.t += dt; this.secs += dt; const F = () => this.phase !== 'fight'; const run = this.later.filter((l) => (l.t -= dt) <= 0); this.later = this.later.filter((l) => l.t > 0); for (const l of run) { l.f(); if (F()) return; }
      if (this.bossL.length && !this.bossL.some((b) => b.hp > 0)) return; if (this.bossL.length) this.heatUp(dt); this.flowT -= dt; if (this.flowT <= 0) { this.flowT = 0.25; for (const p of this.players) if (p.st < 2) this.flows[p.idx] = T.flow(this.env, p.x, p.y, this.flows[p.idx]); }
      this.bt = (this.bt || 0) - dt; if (this.bt <= 0) { this.bt = 0.1; for (const p of this.players) if (p.bot && !p.st) this.think(p); } for (const p of this.players) { this.updatePlayer(p, dt); if (F()) return; }
      for (const a of this.players) for (const b of this.players) if (a.idx < b.idx && !a.st && !b.st) { const dx = b.x - a.x, dy = b.y - a.y, d = hyp(dx, dy) || 1; if (d < 46) { const k = (46 - d) * 6 * dt; if (a.bot) T.move(this.env, a, -(dx / d) * k, -(dy / d) * k, 15, false); if (b.bot) T.move(this.env, b, (dx / d) * k, (dy / d) * k, 15, false); } }
      this.updateFields(dt); this.updateTurrets(dt); this.updateShots(dt); if (F()) return; this.updateFoes(dt); if (F()) return; this.capHint(); this.updateBul(dt); if (F()) return; this.updateBeams(dt); this.updateWaves(dt); this.updateLinks(dt); this.updateHaz(dt); if (F()) return; this.special(dt); if (F()) return; this.updateTels(dt); if (F()) return; this.updateDrops(dt); if (this.lab) this.labTick(dt); else if (this.pro) this.proTick(dt); else if (!this.god) { this.eventTick(dt); if (F()) return; if (this.room && !(this.room.grace > 0)) this.jobTick(dt); this.updateRooms(dt); } else this.allyDoc();
    }
    envMeta() { const e = T.pack(this.env); e.rooms = e.rooms.map((r) => ({ id: r.id, k: r.k, pair: r.pair, c: r.c, r: r.r, w: r.w, h: r.h, st: r.st || 0, rw: r.rw || 0 })); return e; }
    meta() {
      const S = D.ROUTE[this.stage], chip = (c) => (c ? [c.id, c.lv] : null);
      return { rid: this.rid, kind: this.kind, rev: this.metaRev, env: this.envRev, phase: this.phase, stage: this.stage, contract: this.contract, diff: this.diff, offers: this.phase === 'contract' || VOTE[this.phase] ? this.offers : null, over: this.over, deep: this.deep, fate: this.fate, pro: this.pro ? this.pro.i : null, secs: Math.round(this.wonAt || this.secs), land: this.path.m, ev: this.ev, paths: this.phase === 'contract' ? this.paths : null, allies: this.allies, sname: this.lab ? '練習場' : this.pro ? '序章' : S.boss ? D.BOSSES[this.god || this.gods[S.boss - 1]].name + '的機房' : D.LAND[this.path.m].name, heat: !!this.god && this.heat > 1, wait: this.phase !== 'fight' && this.waitT > 0 ? Math.ceil(this.waitT) : 0, god: this.god, cut: this.cut ? { g: this.cut.g, f: this.cut.f, n: this.cut.n } : null, hasBoss: this.bossL.length > 0, form: (this.boss && this.boss.form) || 1, lives: this.god ? D.lives(this.god, this.diff) : 1, beaten: this.beaten, maps: this.maps, route: D.ROUTE.slice(0, this.deep ? 10 : D.LEN).map((r, i) => (r.boss ? (i <= this.stage ? this.gods[r.boss - 1] : 'god') : this.trail[i] || 'fog')), next: D.ROUTE[this.stage + 1] ? (D.ROUTE[this.stage + 1].boss ? this.gods[D.ROUTE[this.stage + 1].boss - 1] : null) : null, rooms: this.env.rooms.map((r) => [r.st || 0, r.rw || 0]), doors: this.env.doors.map((d) => d.shut || 0),
        players: this.players.map((p) => ({ idx: p.idx, name: p.name, role: p.role, bot: p.bot, skills: p.skills.map((s) => ({ id: s.id, chips: s.chips.map(chip) })), imps: Object.keys(p.imps), rel: Object.keys(p.rel), fuse: p.fuse, cred: Math.floor(p.cred), organ: p.organ, floor: p.floor, hp: Math.ceil(p.hp), maxHp: p.maxHp, chMax: p.chMax, dcdMax: p.dcdMax, over: p.over, full: this.full(p), spd: 1 + 0.04 * p.up.spd + D.OVER.spd.per * p.over.spd, offer: p.offer, done: p.done, voted: p.voted, shop: this.phase === 'shop' ? p.shop : null, learn: this.phase === 'shop' ? p.learn : null, fc: this.phase === 'shop' ? this.forgeCost(p) : 0, quick: p.quick, pend: p.pend, roll: p.roll, s: this.phase === 'fight' ? null : p.s })) };
    }
  }
  return { World, cleanRun, KINDS, stepMove, adiff, segDist, clamp, TAU, boss, big };
});
