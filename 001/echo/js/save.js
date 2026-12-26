/* 存檔：永久強化（黑市工坊）、解鎖紀錄、累計紀錄。存在這台裝置的瀏覽器，可以用存檔碼搬家，登入 Google 時另外同步到雲端（cloud.js）。 */
(function () {
  'use strict';
  const D = window.DATA, KEY = 'echo2.save';
  const blank = () => ({ v: 1, inc: 0, up: {}, un: [], runs: 0, best: 0, st: { bossKills: 0, maxPass: 0, react: 0, maxCred: 0, maps: 0, kill: 0, mate: 0, hack: 0, save: 0, revive: 0, ramp: 0, boss: {}, wins: 0, diffWin: {}, roleBoss: {} } });
  const int = (v, m) => Math.max(0, Math.min(m || 1e9, Math.floor(+v) || 0));
  function clean(o) { // 讀進來的資料一律檢查，壞掉就用預設值
    const s = blank(); if (!o || typeof o !== 'object') o = {}; s.inc = int(o.inc, 1e6); s.runs = int(o.runs); s.best = int(o.best); for (const k in D.ALTAR) s.up[k] = int(o.up && o.up[k], D.ALTAR[k].max); const t = o.st || {}; for (const k in s.st) if (typeof s.st[k] === 'number') s.st[k] = int(t[k]);
    for (const k in D.BOSSES) s.st.boss[k] = int(t.boss && t.boss[k]); for (const k in D.DIFF) s.st.diffWin[k] = int(t.diffWin && t.diffWin[k]); for (const k of D.RO) s.st.roleBoss[k] = int(t.roleBoss && t.roleBoss[k]); s.un = Array.isArray(o.un) ? o.un.filter((k) => D.LOCKED.has(k)) : []; return s;
  }
  let raw = null; try { raw = JSON.parse(localStorage.getItem(KEY)); } catch { /* 無痕模式 */ }
  let d = clean(raw), fresh = [];
  const put = () => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* 無痕模式 */ } if (window.Save && window.Save.onput) window.Save.onput(); };
  function check() { for (const u of D.UNLOCKS) if (!d.un.includes(u.id) && u.get(d.st) >= u.need) { d.un.push(u.id); fresh.push(u.id); } }
  const has = (id) => !D.LOCKED.has(id) || d.un.includes(id);
  const spent = () => Object.keys(D.ALTAR).reduce((a, k) => a + D.ALTAR[k].cost.slice(0, d.up[k]).reduce((x, y) => x + y, 0), 0);
  function buy(k) { const A = D.ALTAR[k], n = d.up[k]; if (n >= A.max || d.inc < A.cost[n]) return false; d.inc -= A.cost[n]; d.up[k]++; put(); return true; }
  function refund() { d.inc += spent(); for (const k in d.up) d.up[k] = 0; put(); }

  /* 一輪之中，每過一站就入帳一次，中途離開也不會白打 */
  let bank = null;
  const incOf = (m, p) => ((m.maps * 16 + m.beaten.length * 24 + (m.over ? 12 : 0) + (m.over === 'win' ? 60 : 0) + p.s.kill / 12) * D.DIFF[m.diff].gain);
  function begin() { bank = null; fresh = []; }
  function deposit(m, me) { // 只收和上次入帳的差額
    const p = m.players[me]; if (!p || !p.s) { if (!bank && m.secs < 2 && m.stage === 0) bank = { s: {}, inc: 0, beaten: 0, maps: 0, got: 0 }; return null; } if (!bank) { bank = { s: Object.assign({}, p.s), inc: incOf(m, p), beaten: m.beaten.length, maps: m.maps, got: 0 }; return null; }
    const t = d.st; for (const k of ['react', 'kill', 'mate', 'hack', 'save', 'revive', 'ramp']) t[k] += Math.max(0, Math.round(p.s[k] - (bank.s[k] || 0))); t.maxPass = Math.max(t.maxPass, p.s.maxPass); t.maxCred = Math.max(t.maxCred, Math.floor(p.s.maxCred)); t.maps += m.maps - bank.maps;
    for (const g of m.beaten.slice(bank.beaten)) { t.bossKills++; t.boss[g] = (t.boss[g] || 0) + 1; t.roleBoss[p.role] = (t.roleBoss[p.role] || 0) + 1; }
    const inc = incOf(m, p), add = Math.max(0, Math.round(inc) - Math.round(bank.inc)); d.inc += add; bank = { s: Object.assign({}, p.s), inc, beaten: m.beaten.length, maps: m.maps, got: bank.got + add, over: m.over };
    if (m.over) { d.runs++; d.best = Math.max(d.best, m.stage + 1); if (m.over === 'win') { t.wins++; t.diffWin[m.diff] = (t.diffWin[m.diff] || 0) + 1; } } check(); put(); return bank;
  }
  /* 存檔碼 */
  const sum = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36); };
  function code() { const s = JSON.stringify(d), b = btoa(unescape(encodeURIComponent(s))); return 'ECHO2.' + sum(b) + '.' + b; }
  function load(c) { const m = /^\s*ECHO2\.([a-z0-9]+)\.([A-Za-z0-9+/=]+)\s*$/.exec(c || ''); if (!m || sum(m[2]) !== m[1]) return false; try { d = clean(JSON.parse(decodeURIComponent(escape(atob(m[2]))))); check(); fresh = []; put(); return true; } catch { return false; } }
  function wipe() { d = clean(null); fresh = []; put(); }
  /* 給雲端用：parse 檢查內容、replace 換掉整份、backup 把沒選的那份留在這台裝置 */
  const parse = (o) => clean(o);
  function replace(o) { d = clean(o); check(); fresh = []; put(); }
  function backup(o) { try { localStorage.setItem(KEY + '.bak', JSON.stringify(o)); } catch { /* 無痕模式 */ } }
  check(); fresh = [];
  window.Save = { onput: null, parse, replace, backup, get d() { return d; }, get fresh() { return fresh; }, get bank() { return bank; }, has, spent, buy, refund, begin, deposit, code, load, wipe };
})();
