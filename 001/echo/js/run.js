/* 續玩檔：每過一站存一份在這台裝置。單人（含帶 AI）和多人各一格，不會互相蓋掉。 */
(function () {
  'use strict';
  const S = window.Sim, KEY = 'echo2.run.', SLOTS = ['solo', 'co'];
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式 */ } }, gone = (k) => { try { localStorage.removeItem(k); } catch { /* 無痕模式 */ } };
  const hex = (v, n) => (typeof v === 'string' && v.length === n && /^[0-9a-f]+$/.test(v) ? v : '');
  function get(slot) { // {r 世界, at 時間, me 我是第幾位, code 房號, key 回到原位的暗號, kh 每個位子的暗號指紋, own 我是不是房主}
    const o = read(KEY + slot); if (!o) return null; const r = S.cleanRun(o.r); if (!r || (slot === 'co') !== (r.kind === 'co')) { gone(KEY + slot); return null; }
    const n = r.players.length, me = Number.isInteger(o.me) && o.me >= 0 && o.me < n ? o.me : 0, t = read(KEY + 'tick'); if (t && t.rid === r.rid && Number.isFinite(t.secs)) r.secs = Math.min(86400, Math.max(r.secs, t.secs)); // 沒打完的那一站，花掉的時間照算
    return { slot, r, me, at: +o.at || 0, code: /^[A-Z0-9]{5}$/.test(o.code || '') ? o.code : '', key: hex(o.key, 32), kh: Array.from({ length: n }, (_, i) => hex((o.kh || [])[i], 64)), own: !!o.own };
  }
  const put = (slot, o) => write(KEY + slot, Object.assign({ at: Date.now() }, o));
  function drop(rid) { for (const s of SLOTS) { const o = read(KEY + s); if (o && o.r && o.r.rid === rid) gone(KEY + s); } }
  const tick = (rid, secs) => write(KEY + 'tick', { rid, secs: Math.round(secs * 10) / 10 });
  const list = () => SLOTS.map(get).filter(Boolean).sort((a, b) => b.at - a.at);

  // SHA-256：存檔和其他玩家只看得到暗號的指紋，沒辦法拿去冒充別人。http 的區網沒有 crypto.subtle，所以自己算
  const K = [], H0 = []; { const root = (n, p) => ((Math.pow(n, 1 / p) % 1) * 2 ** 32) | 0; for (let n = 2; K.length < 64; n++) { let ok = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { ok = false; break; } if (ok) { if (H0.length < 8) H0.push(root(n, 2)); K.push(root(n, 3)); } } }
  function hash(s) {
    const b = [...s].map((c) => c.charCodeAt(0) & 255), n = b.length * 8; b.push(128); while (b.length % 64 !== 56) b.push(0); for (let i = 7; i >= 0; i--) b.push(i > 3 ? 0 : (n >>> (i * 8)) & 255); const H = H0.slice(), r = (x, k) => (x >>> k) | (x << (32 - k));
    for (let o = 0; o < b.length; o += 64) { const w = []; for (let i = 0; i < 64; i++) { if (i < 16) w[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3]; else { const x = w[i - 15], y = w[i - 2]; w[i] = (w[i - 16] + (r(x, 7) ^ r(x, 18) ^ (x >>> 3)) + w[i - 7] + (r(y, 17) ^ r(y, 19) ^ (y >>> 10))) | 0; } } let [a, c, d, e, f, g, h, k] = H; for (let i = 0; i < 64; i++) { const t = (k + (r(f, 6) ^ r(f, 11) ^ r(f, 25)) + ((f & g) ^ (~f & h)) + K[i] + w[i]) | 0, u = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) | 0; k = h; h = g; g = f; f = (e + t) | 0; e = d; d = c; c = a; a = (t + u) | 0; } [a, c, d, e, f, g, h, k].forEach((v, i) => { H[i] = (H[i] + v) | 0; }); }
    return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }
  window.Run = { get, put, drop, tick, list, hash };
})();
