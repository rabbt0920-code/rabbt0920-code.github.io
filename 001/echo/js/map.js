/*
 * 地形：50px 一格。0 牆、1 地板、2 水（走不過去，子彈可以；衝刺能跨）、3/8 漏電地板（兩組輪流通電）、4~7 輸送帶（右下左上）
 * 關卡由「房間＋走廊」串成，中間一段是二選一的岔路。Boss 用沒有障礙的矩形大房間。
 */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(require('./data.js')); else root.Terrain = f(root.DATA); })(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';
  const C = 50, WALL = 0, FLOOR = 1, WATER = 2, ZAP = 3, BELT = [[1, 0], [0, 1], [-1, 0], [0, -1]], BELT_V = 115;
  const at = (e, c, r) => (c < 0 || r < 0 || c >= e.cols || r >= e.rows ? (e.sea ? WATER : WALL) : e.g[r * e.cols + c]);
  const solid = (e, c, r) => { if (c < 0 || r < 0 || c >= e.cols || r >= e.rows) return !e.sea; const i = r * e.cols + c; return e.g[i] === WALL || e.shut[i] === 1; };
  const tileAt = (e, x, y) => at(e, Math.floor(x / C), Math.floor(y / C));
  const solidAt = (e, x, y) => solid(e, Math.floor(x / C), Math.floor(y / C));
  const blocked = (e, c, r, fly) => { if (c < 0 || r < 0 || c >= e.cols || r >= e.rows) return true; const i = r * e.cols + c, g = e.g[i]; return g === WALL || e.shut[i] === 1 || (!fly && g === WATER); };
  const walkAt = (e, x, y) => !blocked(e, Math.floor(x / C), Math.floor(y / C), false);
  // 沿 x、y 分開移動，撞到就貼著牆滑
  function move(e, o, dx, dy, r, fly) {
    const h = r * 0.78, far = Math.max(Math.abs(dx), Math.abs(dy)); let hit = false; if (far > 40) { const n = Math.ceil(far / 40); for (let i = 0; i < n; i++) if (move(e, o, dx / n, dy / n, r, fly)) return true; return false; }
    if (dx) { let nx = o.x + dx; const s = dx > 0 ? 1 : -1, c = Math.floor((nx + s * h) / C), r0 = Math.floor((o.y - h + 1) / C), r1 = Math.floor((o.y + h - 1) / C); for (let q = r0; q <= r1; q++) if (blocked(e, c, q, fly)) { nx = s > 0 ? c * C - h - 0.01 : (c + 1) * C + h + 0.01; if ((nx - o.x) * s < 0) nx = o.x; hit = true; break; } o.x = nx; }
    if (dy) { let ny = o.y + dy; const s = dy > 0 ? 1 : -1, q = Math.floor((ny + s * h) / C), c0 = Math.floor((o.x - h + 1) / C), c1 = Math.floor((o.x + h - 1) / C); for (let c = c0; c <= c1; c++) if (blocked(e, c, q, fly)) { ny = s > 0 ? q * C - h - 0.01 : (q + 1) * C + h + 0.01; if ((ny - o.y) * s < 0) ny = o.y; hit = true; break; } o.y = ny; }
    return hit;
  }
  function belt(e, x, y) { const g = tileAt(e, x, y); return g >= 4 && g <= 7 ? BELT[g - 4] : null; }
  const zap = (g, t) => { if (g !== 3 && g !== 8) return 0; const p = (t + (g === 8 ? 2.4 : 0)) % 4.8; return p < 1.5 ? 2 : p > 4.05 ? 1 : 0; }; // 2 通電 1 預警
  function los(e, x0, y0, x1, y1, walk) { // walk：走得過去的直線（要避開水）
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / 22)), ox = walk && d ? (-(y1 - y0) / d) * 13 : 0, oy = walk && d ? ((x1 - x0) / d) * 13 : 0;
    for (let i = 1; i < n; i++) { const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n; if (walk) { if (!walkAt(e, x + ox, y + oy) || !walkAt(e, x - ox, y - oy)) return false; } else if (solidAt(e, x, y)) return false; }
    return true;
  }
  function flow(e, x, y, out) { // 從 (x,y) 往外算每一格的步數，敵人和 AI 沿著變小的方向走
    out = out && out.length === e.g.length ? out : new Int16Array(e.g.length); out.fill(-1); const q = flow.q && flow.q.length >= e.g.length ? flow.q : (flow.q = new Int32Array(e.g.length)); let h = 0, t = 0; const s = Math.floor(y / C) * e.cols + Math.floor(x / C); if (s < 0 || s >= out.length) return out; out[s] = 0; q[t++] = s;
    while (h < t) { const i = q[h++], c = i % e.cols, r = (i / e.cols) | 0, d = out[i] + 1; for (const [a, b] of BELT) { const nc = c + a, nr = r + b; if (blocked(e, nc, nr, false)) continue; const j = nr * e.cols + nc; if (out[j] < 0) { out[j] = d; q[t++] = j; } } }
    return out;
  }
  function dir(e, f, x, y) { // 回傳往目標的單位方向
    const c = Math.floor(x / C), r = Math.floor(y / C), i = r * e.cols + c; let b = f[i], bx = 0, by = 0; if (b == null) return null; if (b < 0) b = 9999;
    for (let a = -1; a <= 1; a++) for (let q = -1; q <= 1; q++) { if (!a && !q) continue; const nc = c + a, nr = r + q; if (blocked(e, nc, nr, false)) continue; if (a && q && (blocked(e, nc, r, false) || blocked(e, c, nr, false))) continue; const d = f[nr * e.cols + nc]; if (d >= 0 && d + (a && q ? 0.4 : 0) < b) { b = d + (a && q ? 0.4 : 0); bx = a; by = q; } }
    if (!bx && !by) return null; const tx = (c + bx + 0.5) * C - x, ty = (r + by + 0.5) * C - y, l = Math.hypot(tx, ty) || 1; return { x: tx / l, y: ty / l };
  }

  /* ---------- 產生關卡 ---------- */
  function arena(cols, rows) { const g = new Uint8Array((cols + 2) * (rows + 2)); for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) g[r * (cols + 2) + c] = FLOOR; const e = base(cols + 2, rows + 2, g, 'shrine'); e.rooms = [{ id: 0, c: 1, r: 1, w: cols, h: rows, k: 'boss' }]; e.start = { x: e.w / 2, y: e.h * 0.76 }; return e; }
  function base(cols, rows, g, theme) { return { cols, rows, w: cols * C, h: rows * C, g, shut: new Uint8Array(g.length), theme, sea: theme === 'temple' ? 1 : 0, rooms: [], doors: [], drops: [], turrets: [], traps: [] }; }

  function make(theme, rnd) {
    for (let t = 0; t < 30; t++) { const e = build(theme, rnd); if (e) return e; }
    throw new Error('地圖產生失敗');
  }
  function build(theme, rnd) {
    const I = (a, b) => a + Math.floor(rnd() * (b - a + 1)), LB = 46, M = 23; const rooms = [], doors = [], lamps = [], guns = [], traps = [], carve = []; // 先在「前進方向 a × 橫向 b」的抽象座標鋪，最後再轉向
    const R = (a0, b0, a1, b1) => carve.push([a0, b0, a1, b1]); const order = [['R', 'F', 'R'], ['F', 'R', 'R'], ['R', 'R', 'F']][I(0, 2)];
    let a = 2, b = M + I(-4, 4); R(a, b - 4, a + 7, b + 4); const st = { a: a + 3, b }; a += 7;
    const link = (b0, b1, len) => { // 從 b0 走到 b1 的走廊，會轉彎
      const m = a + Math.max(2, Math.floor(len / 2)); R(a, b0 - 2, m + 2, b0 + 2); R(m - 2, Math.min(b0, b1) - 2, m + 2, Math.max(b0, b1) + 2); R(m - 2, b1 - 2, a + len, b1 + 2); if (rnd() < 0.7) lamps.push([m, b1]); a += len;
    };
    const room = (b0, la, lb, k, a0) => { const r = { id: rooms.length, a0, b0: b0 - (lb >> 1), a1: a0 + la, b1: b0 - (lb >> 1) + lb, k, mb: b0 }; rooms.push(r); R(r.a0, r.b0, r.a1, r.b1); doors.push({ room: r.id, a: r.a0 - 1, b: b0 - 2, w: 1, h: 4 }, { room: r.id, a: r.a1, b: b0 - 2, w: 1, h: 4 }); return r; };
    for (const o of order) {
      if (o === 'R') { const nb = M + I(-6, 6), len = I(7, 9); link(b, nb, len); b = nb; const la = I(19, 23), lb = I(14, 17); room(b, la, lb, 'fight', a + 1); a += la + 1; } else {
        const bA = 10, bB = LB - 10, la = I(17, 20), lbA = I(13, 15), lbB = I(13, 15), a0 = a; R(a, b - 2, a + 5, b + 2); R(a + 2, bA - 2, a + 6, bB + 2); R(a + 4, bA - 2, a + 10, bA + 2); R(a + 4, bB - 2, a + 10, bB + 2); lamps.push([a + 4, M]);
        const s = a + 11; const A = room(bA, la, lbA, 'fork', s), B = room(bB, la, lbB, 'fork', s); A.pair = B.id; B.pair = A.id; a = s + la; R(a, bA - 2, a + 7, bA + 2); R(a, bB - 2, a + 7, bB + 2); R(a + 3, bA - 2, a + 7, bB + 2); a += 6; b = M + I(-4, 4); void a0;
      }
    }
    link(b, b, 5); const ex = { a: a + 4, b }; R(a, b - 4, a + 8, b + 4); a += 8;
    const LA = a + 2, G = new Uint8Array(LA * LB), set = (x, y, v) => { if (x > 0 && y > 0 && x < LA - 1 && y < LB - 1) G[y * LA + x] = v; }, get = (x, y) => (x < 0 || y < 0 || x >= LA || y >= LB ? 0 : G[y * LA + x]);
    if (theme === 'temple') G.fill(WATER);
    for (const [x0, y0, x1, y1] of carve) for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) set(x, y, FLOOR);
    const box = (x0, y0, w, h, v, only) => { for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) if (!only || get(x, y) === only) set(x, y, v); };
    for (const r of rooms) furnish(r);
    function clearBox(r, x0, y0, w, h, pad) { for (let x = x0 - pad; x < x0 + w + pad; x++) for (let y = y0 - pad; y < y0 + h + pad; y++) { if (x < r.a0 || y < r.b0 || x >= r.a1 || y >= r.b1) continue; if (get(x, y) !== FLOOR) return false; } return true; }
    function scatter(r, n, sizes, v) { let k = 0; for (let i = 0; i < 60 && k < n; i++) { let [w, h] = sizes[I(0, sizes.length - 1)]; if (rnd() < 0.5) [w, h] = [h, w]; const x = I(r.a0 + 2, r.a1 - w - 2), y = I(r.b0 + 2, r.b1 - h - 2); if (Math.abs(y + h / 2 - r.mb) < 2 + h / 2 && (x < r.a0 + 4 || x + w > r.a1 - 4)) continue; if (clearBox(r, x, y, w, h, 2)) { box(x, y, w, h, v); k++; } } }
    function furnish(r) {
      const w = r.a1 - r.a0, h = r.b1 - r.b0, ca = (r.a0 + r.a1) >> 1, cb = (r.b0 + r.b1) >> 1;
      if (theme === 'alley') scatter(r, I(5, 7), [[2, 4], [2, 5], [3, 3], [2, 3]], WALL);
      else if (theme === 'temple') {
        const v = I(0, 2); box(r.a0, r.b0, w, h, WATER); const mb = r.mb;
        if (v === 0) { box(r.a0, r.b0, w, h, FLOOR); box(r.a0 + 4, r.b0 + 3, w - 8, h - 6, WATER); box(ca - 3, cb - 3, 7, 6, FLOOR); box(r.a0 + 3, cb - 1, w - 6, 3, FLOOR); box(ca - 1, r.b0, 3, h, FLOOR); } // 回字廊
        if (v === 1) { const q = Math.floor(w / 3); for (let i = 0; i < 3; i++) box(r.a0 + i * q + (i ? 1 : 0), r.b0 + (i === 1 ? 0 : 1), q - (i ? 1 : 0), h - (i === 1 ? 0 : 2), FLOOR); box(r.a0, r.b0 + 3, w, 2, FLOOR); box(r.a0, r.b1 - 5, w, 2, FLOOR); } // 三座碼頭，只有兩條橋
        if (v === 2) { box(r.a0, mb - 3, w, 6, FLOOR); box(r.a0 + 3, r.b0, 5, h, FLOOR); box(r.a1 - 8, r.b0, 5, h, FLOOR); box(r.a0 + 3, r.b0, w - 6, 2, FLOOR); box(r.a0 + 3, r.b1 - 2, w - 6, 2, FLOOR); } // 工字棧橋
        box(r.a0, mb - 2, 4, 4, FLOOR); box(r.a1 - 4, mb - 2, 4, 4, FLOOR); for (let i = 0; i < 4; i++) { const x = I(r.a0 + 5, r.a1 - 6), y = I(r.b0 + 1, r.b1 - 2); if (clearBox(r, x, y, 1, 1, 1)) box(x, y, 1, 1, WALL); }
      } else if (theme === 'dock') { const d = I(0, 1) * 2; for (const y of [r.b0 + 2, r.b1 - 5]) box(r.a0 + 3, y, w - 6, 3, 4 + (y === r.b0 + 2 ? d : 2 - d)); scatter(r, I(3, 5), [[2, 2], [3, 2], [2, 4]], WALL); } else if (theme === 'power') { for (const [x, y] of [[r.a0 + 4, r.b0 + 3], [r.a1 - 6, r.b0 + 3], [r.a0 + 4, r.b1 - 5], [r.a1 - 6, r.b1 - 5]]) if (rnd() < 0.85) box(x, y, 2, 2, WALL); const n = I(3, 5); for (let i = 0; i < n * 4 && i < 24; i++) { const [zw, zh] = [[4, 4], [3, 7], [7, 3], [5, 3]][I(0, 3)], x = I(r.a0 + 2, r.a1 - zw - 2), y = I(r.b0 + 1, r.b1 - zh - 1); if (clearBox(r, x, y, zw, zh, 1)) box(x, y, zw, zh, i % 2 ? 3 : 8); } } else if (theme === 'tower') {
        const v = I(0, 2); if (v === 0) for (let x = r.a0 + 4; x < r.a1 - 3; x += 5) { box(x, r.b0 + 3, 1, 3, WALL); box(x, r.b1 - 6, 1, 3, WALL); } if (v === 1) { box(ca - 1, r.b0 + 3, 2, 3, WALL); box(ca - 1, r.b1 - 6, 2, 3, WALL); box(r.a0 + 5, cb - 1, 3, 2, WALL); box(r.a1 - 8, cb - 1, 3, 2, WALL); } if (v === 2) scatter(r, 5, [[1, 5], [2, 2], [1, 4]], WALL); for (let i = 0; i < 14; i++) { const [zw, zh] = rnd() < 0.5 ? [1, 5] : [6, 1], x = I(r.a0 + 2, r.a1 - zw - 2), y = I(r.b0 + 1, r.b1 - zh - 1); if (clearBox(r, x, y, zw, zh, 1)) box(x, y, zw, zh, i % 2 ? 3 : 8); }
      }
      if (rnd() < 0.55) for (let i = 0; i < 20; i++) { const x = I(r.a0 + 4, r.a1 - 5), y = I(r.b0 + 2, r.b1 - 3); if (get(x, y) === FLOOR && clearBox(r, x, y, 1, 1, 1)) { guns.push([x, y, r.id]); break; } }
      const M0 = D.TRAPMAP[theme] || {}, mine = []; for (const k in M0) for (let n = I(M0[k][0], M0[k][1]); n > 0; n--) for (let i = 0; i < 40; i++) { // 陷阱：彼此隔開，不擋門口
        const x = I(r.a0 + 4, r.a1 - 5), y = I(r.b0 + 1, r.b1 - 2); if (get(x, y) !== FLOOR || !clearBox(r, x, y, 1, 1, 1) || mine.some((q) => Math.hypot(q[0] - x, q[1] - y) < 5) || guns.some((q) => Math.hypot(q[0] - x, q[1] - y) < 3)) continue; mine.push([x, y]); traps.push([x, y, r.id, k, Math.round(rnd() * 90) / 10]); break; }
    }
    // 門一定要是地板
    for (const d of doors) box(d.a, d.b, d.w, d.h, FLOOR);
    // 轉向：讓每張圖前進的方向不同
    const o = ['E', 'E', 'W', 'N', 'S'][I(0, 4)], sw = o === 'N' || o === 'S', cols = sw ? LB : LA, rows = sw ? LA : LB, T = (x, y) => (o === 'E' ? [x, y] : o === 'W' ? [LA - 1 - x, y] : o === 'S' ? [y, x] : [y, LA - 1 - x]), g = new Uint8Array(cols * rows);
    const rot = { E: 0, S: 1, W: 2, N: 3 }[o]; for (let y = 0; y < LB; y++) for (let x = 0; x < LA; x++) { const [c, r] = T(x, y); let v = G[y * LA + x]; if (v >= 4 && v <= 7) v = 4 + (o === 'W' ? (v - 4 + 2) % 4 : sw ? (v - 4 + rot) % 4 : v - 4); g[r * cols + c] = v; }
    const e = base(cols, rows, g, theme), rect = (x0, y0, x1, y1) => { const p = T(x0, y0), q = T(x1 - 1, y1 - 1); return { c: Math.min(p[0], q[0]), r: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]) + 1, h: Math.abs(p[1] - q[1]) + 1 }; }, mid = (p) => { const q = T(p[0], p[1]); return { x: (q[0] + 0.5) * C, y: (q[1] + 0.5) * C }; };
    e.dir = o; e.rooms = rooms.map((r) => Object.assign({ id: r.id, k: r.k, pair: r.pair }, rect(r.a0, r.b0, r.a1, r.b1))); e.doors = doors.map((d) => Object.assign({ room: d.room }, rect(d.a, d.b, d.a + d.w, d.b + d.h))); e.start = mid([st.a, st.b]); e.exit = mid([ex.a, ex.b]); e.drops = lamps.map(mid); e.turrets = guns.map((q) => Object.assign(mid(q), { room: q[2] })); e.traps = traps.map((q) => Object.assign(mid(q), { room: q[2], k: q[3], ph: q[4] }));
    // 檢查：每一間房都走得到，而且房裡大部分地板連得起來
    const f = flow(e, e.start.x, e.start.y); if (f[Math.floor(e.exit.y / C) * cols + Math.floor(e.exit.x / C)] < 0) return null; for (const r of e.rooms) { let ok = 0, all = 0; for (let y = r.r; y < r.r + r.h; y++) for (let x = r.c; x < r.c + r.w; x++) { const i = y * cols + x; if (g[i] !== WALL && g[i] !== WATER) { all++; if (f[i] >= 0) ok++; } } if (all < 70 || ok < all * 0.93) return null; } if (e.drops.some((d) => f[Math.floor(d.y / C) * cols + Math.floor(d.x / C)] < 0)) e.drops = e.drops.filter((d) => f[Math.floor(d.y / C) * cols + Math.floor(d.x / C)] >= 0);
    return e;
  }
  // 洩洪機房中央的蓄洪池：10×5 格，切掉四個角。放水和進水都換一份新的地形，畫面才知道要重畫
  function pool(e, wet) { const o = Object.assign({}, e, { g: e.g.slice() }); for (let r = 7; r <= 11; r++) for (let c = 11; c <= 20; c++) if ((r > 7 && r < 11) || (c > 11 && c < 20)) o.g[r * e.cols + c] = wet ? WATER : FLOOR; return o; }
  function shore(e, x, y) { // 最近的一格岸上
    const c0 = Math.floor(x / C), r0 = Math.floor(y / C); let b = null, bd = 1e9; for (let r = r0 - 6; r <= r0 + 6; r++) for (let c = c0 - 6; c <= c0 + 6; c++) { if (blocked(e, c, r, false)) continue; const X = (c + 0.5) * C, Y = (r + 0.5) * C, d = Math.hypot(X - x, Y - y); if (d < bd) { bd = d; b = { x: X, y: Y }; } } return b || { x: e.start.x, y: e.start.y };
  }
  function shutDoor(e, d, v) { for (let r = d.r; r < d.r + d.h; r++) for (let c = d.c; c < d.c + d.w; c++) e.shut[r * e.cols + c] = v ? 1 : 0; d.shut = v ? 1 : 0; }
  // 傳給隊友：格子用行程編碼壓縮
  function pack(e) { let s = ''; const g = e.g; for (let i = 0; i < g.length;) { let j = i; while (j < g.length && g[j] === g[i] && j - i < 90) j++; s += String.fromCharCode(48 + g[i], 33 + (j - i)); i = j; } return { cols: e.cols, rows: e.rows, theme: e.theme, god: e.god, dir: e.dir, rooms: e.rooms, doors: e.doors, start: e.start, exit: e.exit, traps: e.traps, z: s }; }
  function unpack(o) { const g = new Uint8Array(o.cols * o.rows); let p = 0; for (let i = 0; i < o.z.length; i += 2) { const v = o.z.charCodeAt(i) - 48, n = o.z.charCodeAt(i + 1) - 33; g.fill(v, p, p + n); p += n; } const e = base(o.cols, o.rows, g, o.theme); Object.assign(e, { god: o.god, dir: o.dir, rooms: o.rooms, doors: o.doors, start: o.start, exit: o.exit, traps: o.traps || [] }); for (const d of e.doors) shutDoor(e, d, d.shut); return e; }
  return { C, WALL, FLOOR, WATER, BELT, BELT_V, at, solid, blocked, tileAt, solidAt, walkAt, move, belt, zap, los, flow, dir, arena, pool, shore, make, shutDoor, pack, unpack };
});
