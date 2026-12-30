/* 像素光柵器：整個戰場畫在一張低解析度的點陣上，一格＝PX 個世界單位（一塊地板剛好 20×20 格）。
   所有圖形都是一格一格點上去的：沒有反鋸齒、沒有漸層，深淺用網點和色階表現。 */
(function () {
  'use strict';
  const PX = 2.5, B4 = new Uint8Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]), CC = {}, ST = {};
  const col = (h) => { let v = CC[h]; if (v === undefined) v = CC[h] = parseInt(h.slice(1, 3), 16) | (parseInt(h.slice(3, 5), 16) << 8) | (parseInt(h.slice(5, 7), 16) << 16); return v; };
  const mix = (a, b, k) => { const r = (a & 255) + ((b & 255) - (a & 255)) * k, g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * k, u = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * k; return (r & 255) | ((g & 255) << 8) | ((u & 255) << 16); };
  const RM = {}; const ramp = (h) => RM[h] || (RM[h] = (() => { const c = typeof h === 'string' ? col(h) : h; return [mix(c, 0x140a08, 0.72), mix(c, 0x1c0e0a, 0.42), c, mix(c, 0xffffff, 0.5), 0xffffff]; })()); // 0 最深 … 2 本色 … 4 白
  const style = (s) => { if (typeof s !== 'string') return s && s.px ? s.px() : { c: 0, a: 0 }; let v = ST[s]; if (v) return v; if (s[0] === '#') { if (s.length === 4) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]; v = { c: col(s), a: 1 }; } else { const m = s.match(/[\d.]+/g).map(Number); v = { c: m[0] | (m[1] << 8) | (m[2] << 16), a: m[3] == null ? 1 : m[3] }; if (Object.keys(ST).length > 3000) for (const k in ST) delete ST[k]; } return (ST[s] = v); };

  const CI = new Map(); function circle(q) { // 圓周上的格子，每種半徑只算一次：[x, y, 第幾圈的位置 0~1, …]
    const id = Math.round(q * 2); let L = CI.get(id); if (L) return L; const r = id / 2, n = Math.ceil(r * 7), o = []; let lx = 1e9, ly = 0; for (let i = 0; i < n; i++) { const X = Math.round(Math.cos((i / n) * 6.28319) * r), Y = Math.round(Math.sin((i / n) * 6.28319) * r); if (X === lx && Y === ly) continue; lx = X; ly = Y; o.push(X, Y, i / n); } L = Float32Array.from(o); if (CI.size > 900) CI.clear(); CI.set(id, L); return L;
  }

  class Raster {
    constructor(px) { this.px = px || PX; this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d'); this.w = this.h = 0; this.a = 255; }
    begin(x0, y0, x1, y1) { const p = this.px; this.ox = Math.floor(x0 / p); this.oy = Math.floor(y0 / p); const w = Math.ceil(x1 / p) - this.ox + 1, h = Math.ceil(y1 / p) - this.oy + 1; if (w > this.w || h > this.h || w < this.w - 60) { this.w = this.cv.width = w + 6; this.h = this.cv.height = h + 6; this.im = this.cx.createImageData(this.w, this.h); this.b = new Uint32Array(this.im.data.buffer); } else this.b.fill(0); this.a = 255; }
    flush(ctx) { this.cx.putImageData(this.im, 0, 0); ctx.drawImage(this.cv, 0, 0); this.b.fill(0); }
    X(x) { return Math.floor(x / this.px) - this.ox; } Y(y) { return Math.floor(y / this.px) - this.oy; }
    put(x, y, c, a) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const i = y * this.w + x, b = this.b; if (a === undefined) a = this.a; if (a >= 250) { b[i] = (0xff000000 | c) >>> 0; return; } const d = b[i], e = d >>> 24; if (!e) { b[i] = ((a << 24) | c) >>> 0; return; }
      const o = a + (e * (255 - a)) / 255, k = a / o; b[i] = ((o << 24) | mix(d & 0xffffff, c, k)) >>> 0;
    }
    dith(x, y) { return B4[(((y + this.oy) & 3) << 2) | ((x + this.ox) & 3)]; }
    box(x, y, w, h, c, a) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.put(i, j, c, a); }
    dot(x, y, n, c, a) { const o = (n / 2) | 0; this.box(this.X(x) - o, this.Y(y) - o, n, n, c, a); }
    plus(x, y, n, c, a) { const X = this.X(x), Y = this.Y(y); for (let i = -n; i <= n; i++) { this.put(X + i, Y, c, a); if (i) this.put(X, Y + i, c, a); } }
    /* 每一格都問 fn 要什麼顏色。fn(dx, dy, d², X, Y)，單位是格；回傳負數＝不畫 */
    shade(x, y, r, fn) {
      const R = Math.max(0, r / this.px), n = Math.ceil(R), cx = this.X(x), cy = this.Y(y), R2 = R * R, w = this.w, h = this.h, b = this.b, y0 = Math.max(-n, -cy), y1 = Math.min(n, h - 1 - cy), ox = this.ox, oy = this.oy;
      if (this.lo && R > 14) { // 低畫質：大面積的特效一次算 2×2 格，花紋也跟著放粗
        const e = (cx + ox) & 1, f = (cy + oy) & 1, x0 = Math.max(-n, -cx); for (let j = y0 + ((y0 + f) & 1); j <= y1; j += 2) { const v = R2 - j * j; if (v < 0) continue; const m = Math.sqrt(v), a = Math.max(x0, -Math.floor(m)), z = Math.min(Math.floor(m), w - 1 - cx); for (let i = a + ((a + e) & 1); i <= z; i += 2) { const c = fn(i, j, i * i + j * j, (cx + i + ox) >> 1, (cy + j + oy) >> 1); if (c < 0) continue; const X = cx + i, Y = cy + j; if (this.a >= 250) { const k = Y * w + X, q = (0xff000000 | c) >>> 0; b[k] = q; if (X + 1 < w) b[k + 1] = q; if (Y + 1 < h) { b[k + w] = q; if (X + 1 < w) b[k + w + 1] = q; } } else { this.put(X, Y, c); this.put(X + 1, Y, c); this.put(X, Y + 1, c); this.put(X + 1, Y + 1, c); } } } return;
      }
      for (let j = y0; j <= y1; j++) { const v = R2 - j * j; if (v < 0) continue; const m = Math.floor(Math.sqrt(v)), a = Math.max(-m, -cx), z = Math.min(m, w - 1 - cx), k = (cy + j) * w + cx, Y = cy + j + oy; for (let i = a; i <= z; i++) { const c = fn(i, j, i * i + j * j, cx + i + ox, Y); if (c >= 0) { if (this.a >= 250) b[k + i] = (0xff000000 | c) >>> 0; else this.put(cx + i, cy + j, c); } } }
    }
    disc(x, y, r, c, den, a) { // 圓形網點，最常用，所以不經過 fn
      den = den == null ? 16 : den; if (a == null) a = this.a; const R = Math.max(0, r / this.px), n = Math.floor(R), cx = this.X(x), cy = this.Y(y), w = this.w, b = this.b, q = (0xff000000 | c) >>> 0, all = den >= 16, op = a >= 250; for (let j = Math.max(-n, -cy), e = Math.min(n, this.h - 1 - cy); j <= e; j++) { const m = Math.floor(Math.sqrt(R * R - j * j)), k = (cy + j) * w + cx, d = ((cy + j + this.oy) & 3) << 2; for (let i = Math.max(-m, -cx), z = Math.min(m, w - 1 - cx); i <= z; i++) if (all || B4[d | ((cx + i + this.ox) & 3)] < den) { if (op) b[k + i] = q; else this.put(cx + i, cy + j, c, a); } }
    }
    ring(x, y, r, c, th, seg, ph, a, fr) { // seg＝段數（0 整圈），fr＝每段亮多少
      const R = r / this.px, cx = this.X(x), cy = this.Y(y); if (R < 0.5) return; th = th || 1; fr = fr || 0.6; if (cx + R + th < 0 || cy + R + th < 0 || cx - R - th > this.w || cy - R - th > this.h) return;
      for (let k = 0; k < th; k++) { const L = circle(R - k), n = L.length; for (let i = 0; i < n; i += 3) { if (seg) { const v = L[i + 2] * seg + (ph || 0); if (v - Math.floor(v) > fr) continue; } this.put(cx + L[i], cy + L[i + 1], c, a); } }
    }
    arc(x, y, r, a0, a1, c, th, a) { const cx = this.X(x), cy = this.Y(y); for (let k = 0; k < (th || 1); k++) { const q = r / this.px - k, n = Math.max(1, Math.ceil(Math.abs(a1 - a0) * q * 1.15)); let lx = 1e9, ly; for (let i = 0; i <= n; i++) { const u = a0 + ((a1 - a0) * i) / n, X = Math.round(cx + Math.cos(u) * q), Y = Math.round(cy + Math.sin(u) * q); if (X === lx && Y === ly) continue; lx = X; ly = Y; this.put(X, Y, c, a); } } }
    line(x0, y0, x1, y1, c, th, on, off, ph, a) { // on／off 是虛線長度（格）
      let X = x0 / this.px - this.ox, Y = y0 / this.px - this.oy; const dx = x1 / this.px - this.ox - X, dy = y1 / this.px - this.oy - Y, n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)))); if (n > 4000 || n !== n) return; th = th || 1; const o = ((th - 1) / 2) | 0, sx = dx / n, sy = dy / n, st = Math.abs(dx) > Math.abs(dy); for (let i = 0; i <= n; i++, X += sx, Y += sy) { if (on && (((i + (ph || 0)) % (on + off)) + on + off) % (on + off) >= on) continue; const px = Math.floor(X), py = Math.floor(Y); if (th === 1) this.put(px, py, c, a); else for (let k = 0; k < th; k++) st ? this.put(px, py - o + k, c, a) : this.put(px - o + k, py, c, a); }
    }
    /* 轉過角度的長方形範圍，fn(u, v, X, Y)：u 沿著方向、v 垂直，單位是世界單位 */
    rect(x, y, a, u0, v0, u1, v1, fn) {
      const c = Math.cos(a), s = Math.sin(a), p = this.px; let ax = 1e9, ay = 1e9, bx = -1e9, by = -1e9; for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) { const X = x + u * c - v * s, Y = y + u * s + v * c; ax = Math.min(ax, X); bx = Math.max(bx, X); ay = Math.min(ay, Y); by = Math.max(by, Y); }
      const X0 = Math.max(0, this.X(ax)), X1 = Math.min(this.w - 1, this.X(bx) + 1), Y0 = Math.max(0, this.Y(ay)), Y1 = Math.min(this.h - 1, this.Y(by) + 1), ox = this.ox, oy = this.oy, lo = this.lo && (u1 - u0) * (v1 - v0) > 9000 && Math.min(u1 - u0, v1 - v0) > 60, T = lo ? 2 : 1, H = lo ? 1 : 0.5;
      for (let j = lo ? Y0 + ((Y0 + oy) & 1) : Y0; j <= Y1; j += T) { const wy = (j + oy + H) * p - y; let i0 = X0, i1 = X1; // 先算出這一列真正落在範圍裡的格子，斜的長條才不會白跑整個外框
        for (const [g, k, lo0, hi0] of [[c, wy * s, u0, u1], [-s, wy * c, v0, v1]]) { if (Math.abs(g) < 1e-6) { if (k < lo0 || k > hi0) i1 = -1; continue; } let A = (lo0 - k) / g, B = (hi0 - k) / g; if (A > B) { const t = A; A = B; B = t; } i0 = Math.max(i0, Math.floor((A + x) / p - ox - 1)); i1 = Math.min(i1, Math.ceil((B + x) / p - ox + 1)); }
        for (let i = lo ? i0 + ((i0 + ox) & 1) : i0; i <= i1; i += T) { const wx = (i + ox + H) * p - x, u = wx * c + wy * s, v = -wx * s + wy * c; if (u < u0 || u > u1 || v < v0 || v > v1) continue; const q = lo ? fn(u, v, (i + ox) >> 1, (j + oy) >> 1) : fn(u, v, i + ox, j + oy); if (q >= 0) { this.put(i, j, q); if (lo) { this.put(i + 1, j, q); this.put(i, j + 1, q); this.put(i + 1, j + 1, q); } } } }
    }
    spr(s, x, y, o) { // 貼圖章。o: a 透明、t 換色（整張單色）、f 函式換色
      if (!s) return; const X = this.X(x) - (s.w >> 1), Y = this.Y(y) - (s.h >> 1), d = s.d, w = s.w; if (X > this.w || Y > this.h || X + w < 0 || Y + s.h < 0) return; const a = (o && o.a) || this.a, t = o && o.t, f = o && o.f; for (let j = 0, k = 0; j < s.h; j++) for (let i = 0; i < w; i++, k++) { const c = d[k]; if (!c) continue; let q = c & 0xffffff; if (t != null) q = t; else if (f) { q = f(q, i, j); if (q < 0) continue; } this.put(X + i, Y + j, q, a); }
    }
    bolt(x0, y0, x1, y1, seed, c, th) { // 閃電：折線一格一格走，白芯加色邊
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(3, Math.round(L / 34)), nx = -(y1 - y0) / (L || 1), ny = (x1 - x0) / (L || 1), P = [[x0, y0]]; for (let i = 1; i < n; i++) { const h = Math.sin(i * 12.9898 + Math.floor(seed) * 78.233) * 43758.5453, s = (h - Math.floor(h) - 0.5) * 38; P.push([x0 + ((x1 - x0) * i) / n + nx * s, y0 + ((y1 - y0) * i) / n + ny * s]); } P.push([x1, y1]);
      for (let i = 0; i < n; i++) this.line(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], c, (th || 1) + 2); for (let i = 0; i < n; i++) this.line(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], 0xffffff, th || 1);
      for (let i = 1; i < n; i += 2) { const [x, y] = P[i], h = Math.sin(i * 4.1 + Math.floor(seed) * 9.7); this.line(x, y, x + nx * 26 * h + (x1 - x0) * 0.04, y + ny * 26 * h + (y1 - y0) * 0.04, c, 1); }
    }
  }

  /* 少數輔助圖形（瞄準線、門、貨車）沿用 canvas 的寫法，但落筆一樣是硬邊像素 */
  class Shim {
    constructor(r) { this.r = r; this.S = []; this.m = [1, 0, 0, 1, 0, 0]; this.p = []; this.dash = []; this.globalAlpha = 1; this.lineWidth = 1; this.fillStyle = '#000000'; this.strokeStyle = '#000000'; this.lineDashOffset = 0; }
    save() { this.S.push([this.m.slice(), this.globalAlpha, this.lineWidth, this.fillStyle, this.strokeStyle, this.dash, this.lineDashOffset]); } restore() { const s = this.S.pop(); if (s) [this.m, this.globalAlpha, this.lineWidth, this.fillStyle, this.strokeStyle, this.dash, this.lineDashOffset] = s; }
    transform(a, b, c, d, e, f) { const m = this.m; this.m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; } translate(x, y) { this.transform(1, 0, 0, 1, x, y); } scale(x, y) { this.transform(x, 0, 0, y, 0, 0); } rotate(a) { const c = Math.cos(a), s = Math.sin(a); this.transform(c, s, -s, c, 0, 0); }
    setLineDash(d) { this.dash = d; } beginPath() { this.p = []; } clip() {} drawImage() {}
    at(x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
    moveTo(x, y) { this.p.push([this.at(x, y)]); this.l = [x, y]; } lineTo(x, y) { if (!this.p.length) this.moveTo(x, y); else { this.p[this.p.length - 1].push(this.at(x, y)); this.l = [x, y]; } } closePath() { const q = this.p[this.p.length - 1]; if (q) q.push(q[0]); }
    ellipse(x, y, a, b, o, s, e, cc) { const n = Math.max(8, Math.ceil(Math.abs(e - s) * Math.sqrt(Math.max(a, b)) * 0.9)), c = Math.cos(o), z = Math.sin(o); if (cc) this.p.push([]); for (let i = 0; i <= n; i++) { const u = s + ((e - s) * i) / n, X = Math.cos(u) * a, Y = Math.sin(u) * b, px = x + X * c - Y * z, py = y + X * z + Y * c; if (cc && !i) this.p[this.p.length - 1].push(this.at(px, py)); else this.lineTo(px, py); } } arc(x, y, r, s, e, cc) { this.ellipse(x, y, r, r, 0, s, e, cc); }
    rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); } quadraticCurveTo(a, b, x, y) { const [p, q] = this.l || [a, b]; for (let i = 1; i <= 8; i++) { const k = i / 8, u = 1 - k; this.lineTo(u * u * p + 2 * u * k * a + k * k * x, u * u * q + 2 * u * k * b + k * k * y); } this.l = [x, y]; }
    grad() { const S = []; return { addColorStop: (k, c) => S.push([k, c]), px: () => (S.length ? style(S[(S.length / 2) | 0][1]) : { c: 0, a: 0 }) }; } createLinearGradient() { return this.grad(); } createRadialGradient() { return this.grad(); }
    fill() { this.fillP(this.p); } fillP(P) {
      const s = style(this.fillStyle), a = Math.round(s.a * this.globalAlpha * 255), r = this.r; if (a < 6) return; const E = []; let y0 = 1e9, y1 = -1e9; for (const q of P) for (let i = 0; i < q.length; i++) { const A = q[i], B = q[(i + 1) % q.length], ax = A[0] / r.px - r.ox, ay = A[1] / r.px - r.oy, bx = B[0] / r.px - r.ox, by = B[1] / r.px - r.oy; if (ay === by) continue; E.push(ay < by ? [ay, by, ax, (bx - ax) / (by - ay)] : [by, ay, bx, (ax - bx) / (ay - by)]); y0 = Math.min(y0, ay, by); y1 = Math.max(y1, ay, by); }
      for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(r.h - 1, y1); y++) { const Y = y + 0.5, X = []; for (const e of E) if (Y >= e[0] && Y < e[1]) X.push(e[2] + (Y - e[0]) * e[3]); X.sort((m, n) => m - n); for (let i = 0; i + 1 < X.length; i += 2) for (let x = Math.max(0, Math.round(X[i])); x < Math.min(r.w, Math.round(X[i + 1])); x++) r.put(x, y, s.c, a); }
    }
    stroke() { const s = style(this.strokeStyle), a = Math.round(s.a * this.globalAlpha * 255), r = this.r; if (a < 6) return; const z = Math.hypot(this.m[0], this.m[1]), th = Math.max(1, Math.round((this.lineWidth * z) / r.px)), D = this.dash.length ? [Math.max(1, Math.round((this.dash[0] * z) / r.px)), Math.max(1, Math.round(((this.dash[1] || this.dash[0]) * z) / r.px))] : null; for (const q of this.p) { let o = this.lineDashOffset / r.px; for (let i = 0; i + 1 < q.length; i++) { r.line(q[i][0], q[i][1], q[i + 1][0], q[i + 1][1], s.c, th, D && D[0], D && D[1], Math.round(o), a); o += Math.max(Math.abs(q[i + 1][0] - q[i][0]), Math.abs(q[i + 1][1] - q[i][1])) / r.px; } } }
    fillRect(x, y, w, h) { this.fillP([[this.at(x, y), this.at(x + w, y), this.at(x + w, y + h), this.at(x, y + h)]]); } strokeRect(x, y, w, h) { const p = this.p; this.p = []; this.rect(x, y, w, h); this.stroke(); this.p = p; }
  }

  /* ---------- 圖章 ---------- */
  function ascii(rows, pal, half) { if (half) rows = rows.concat(rows.slice(0, -1).reverse()); const w = Math.max(...rows.map((r) => r.length)), h = rows.length, d = new Uint32Array(w * h); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = pal[r[i]]; if (c != null) d[j * w + i] = (0xff000000 | (typeof c === 'string' ? col(c) : c)) >>> 0; } }); return { w, h, d }; }
  function outline(s, c) { const w = s.w + 2, h = s.h + 2, d = new Uint32Array(w * h), at = (x, y) => (x < 0 || y < 0 || x >= s.w || y >= s.h ? 0 : s.d[y * s.w + x]); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = at(x - 1, y - 1); d[y * w + x] = v || (at(x - 2, y - 1) || at(x, y - 1) || at(x - 1, y - 2) || at(x - 1, y) ? (0xff000000 | c) >>> 0 : 0); } return { w, h, d }; }
  function epx(s) { const w = s.w, h = s.h, d = new Uint32Array(w * h * 4), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : s.d[y * w + x]); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1), k = y * 2 * w * 2 + x * 2; d[k] = C === A && C !== D && A !== B ? A : p; d[k + 1] = A === B && A !== C && B !== D ? B : p; d[k + w * 2] = D === C && D !== B && C !== A ? C : p; d[k + w * 2 + 1] = B === D && B !== A && D !== C ? D : p; } return { w: w * 2, h: h * 2, d }; }
  const N = 32; function turn(s, a) { // 轉成 32 個方向之一：先放大四倍修邊再取樣，線條不會斷
    const i = ((Math.round((a / 6.283185) * N) % N) + N) % N; if (!s.R) s.R = []; if (s.R[i]) return s.R[i]; if (!i) return (s.R[0] = s); const b = s.E || (s.E = epx(epx(s))), q = Math.ceil(Math.hypot(s.w, s.h)) | 1, d = new Uint32Array(q * q), c = Math.cos((i / N) * 6.283185), z = Math.sin((i / N) * 6.283185), o = (q - 1) / 2; for (let y = 0; y < q; y++) for (let x = 0; x < q; x++) { const X = Math.floor(((x - o) * c + (y - o) * z + s.w / 2) * 4), Y = Math.floor((-(x - o) * z + (y - o) * c + s.h / 2) * 4); if (X >= 0 && Y >= 0 && X < b.w && Y < b.h) d[y * q + x] = b.d[Y * b.w + X]; } return (s.R[i] = { w: q, h: q, d });
  }
  /* 從圖檔切一格：在原圖上轉好角度才縮，縮完硬邊、對到這張圖自己的 20 色 */
  const tc = document.createElement('canvas'), tg = tc.getContext('2d', { willReadFrequently: true }), IC = {};
  function sheet(im, cell, i, pal, size, a, oc, key) {
    const st = ((Math.round((a / 6.283185) * N) % N) + N) % N, id = key + i + '_' + size + '_' + st + '_' + oc; if (IC[id]) return IC[id]; if (!im.complete || !im.naturalWidth) return null; const z = size + 2; tc.width = tc.height = z; tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high'; tg.translate(z / 2, z / 2); tg.rotate((st / N) * 6.283185); tg.drawImage(im, (i % 3) * cell, ((i / 3) | 0) * cell, cell, cell, -size / 2, -size / 2, size, size); const u = tg.getImageData(0, 0, z, z).data, d = new Uint32Array(z * z), P = pal[i].map(col), M = new Map();
    for (let k = 0; k < z * z; k++) { if (u[k * 4 + 3] < 120) continue; const r = u[k * 4], g = u[k * 4 + 1], b = u[k * 4 + 2], m = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10); let v = M.get(m); if (v === undefined) { let bd = 1e9; for (const c of P) { const e = (c & 255) - r, f = ((c >> 8) & 255) - g, h = ((c >> 16) & 255) - b, q = e * e * 2 + f * f * 4 + h * h * 3; if (q < bd) { bd = q; v = c; } } M.set(m, v); } d[k] = (0xff000000 | v) >>> 0; }
    let s = { w: z, h: z, d }; if (oc != null) s = outline(s, oc); return (IC[id] = s);
  }
  /* 零件組裝：一塊塊有受光面的裝甲板拼成敵人。q＝上下對稱 */
  function build(w, h, ops, q) {
    const d = new Uint32Array(w * h), set = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) d[y * w + x] = (0xff000000 | c) >>> 0; }; for (const o of ops) { const [k, x, y, a, b] = o, R = ramp(k === 'o' ? b : o[5]); const run = (m) => { const Y = (v) => (m ? h - 1 - v : v);
      if (k === 'p') { for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) set(x + i, Y(y + j), !i || !j || i === a - 1 || j === b - 1 ? 0x0c0806 : (m ? j === b - 2 : j === 1) || i === 1 ? R[3] : (m ? j === 1 : j === b - 2) || i === a - 2 ? R[1] : R[2]); } else if (k === 'b') { for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) set(x + i, Y(y + j), R[2]); }
      else if (k === 'o') { const r = a; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const e = i * i + j * j; if (e > r * r + r * 0.6) continue; const l = i + (m ? -j : j); set(x + i, Y(y + j), e > (r - 1) * (r - 1) + r * 0.6 ? 0x0c0806 : l < -r * 0.55 ? R[3] : l > r * 0.75 ? R[1] : R[2]); } } }; run(0); if (q) run(1); }
    return { w, h, d };
  }
  window.Px = { PX, B4, N, col, mix, ramp, style, Raster, Shim, ascii, outline, turn, sheet, build };
})();
