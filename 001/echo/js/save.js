/* 存檔：永久強化（黑市工坊）、解鎖紀錄、累計紀錄。存在這台裝置的瀏覽器，可以用存檔碼搬家，登入 Google 時另外同步到雲端（cloud.js）。 */
(function () {
  'use strict';
  const D = window.DATA, KEY = 'echo2.save';
  const blank = () => ({ v: 1, inc: 0, up: {}, un: [], runs: 0, best: 0, st: { bossKills: 0, maxPass: 0, react: 0, maxCred: 0, maps: 0, kill: 0, mate: 0, hack: 0, save: 0, revive: 0, ramp: 0, boss: {}, wins: 0, diffWin: {}, roleBoss: {}, roleWin: {}, rk: {}, lost: {}, file: {}, fate: {} } });
  const int = (v, m) => Math.max(0, Math.min(m || 1e9, Math.floor(+v) || 0));
  function clean(o) { // 讀進來的資料一律檢查，壞掉就用預設值
    const s = blank(); if (!o || typeof o !== 'object') o = {}; s.inc = int(o.inc, 1e6); s.runs = int(o.runs); s.best = int(o.best); for (const k in D.ALTAR) s.up[k] = int(o.up && o.up[k], D.ALTAR[k].max); const t = o.st || {}; for (const k in s.st) if (typeof s.st[k] === 'number') s.st[k] = int(t[k]);
    for (const k in D.BOSSES) s.st.boss[k] = int(t.boss && t.boss[k]); for (const k in D.DIFF) s.st.diffWin[k] = int(t.diffWin && t.diffWin[k]); for (const k of D.RO) s.st.roleBoss[k] = int(t.roleBoss && t.roleBoss[k]); for (const k of D.RO) { s.st.roleWin[k] = int(t.roleWin && t.roleWin[k]); s.st.file[k] = int(t.file && t.file[k], D.FILES.length); for (const g in D.BOSSES) { const q = int(t.rk && t.rk[k + ':' + g]); if (q) s.st.rk[k + ':' + g] = q; } } for (const k of ['cut', 'keep']) s.st.fate[k] = int(t.fate && t.fate[k]); for (const g in D.BOSSES) s.st.lost[g] = int(t.lost && t.lost[g], 1); s.un = Array.isArray(o.un) ? o.un.filter((k) => D.LOCKED.has(k)) : []; return s;
  }
  let raw = null; try { raw = JSON.parse(localStorage.getItem(KEY)); } catch { /* 無痕模式 */ }
  let d = clean(raw), fresh = [];
  const put = () => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* 無痕模式 */ } if (window.Save && window.Save.onput) window.Save.onput(); };
  function check() { for (const u of D.UNLOCKS) if (!d.un.includes(u.id) && u.get(d.st) >= u.need) { d.un.push(u.id); fresh.push(u.id); }
    for (const r of D.RO) while (d.st.file[r] < D.FILES.length && D.FILES[d.st.file[r]].ok(d.st, r)) { d.inc += D.FILES[d.st.file[r]].gain; d.st.file[r]++; fresh.push('f:' + r); } }
  if (raw) check(); // 門檻調低時，已經達標的人一開遊戲就解鎖
  const has = (id) => !D.LOCKED.has(id) || d.un.includes(id);
  const spent = () => Object.keys(D.ALTAR).reduce((a, k) => a + D.ALTAR[k].cost.slice(0, d.up[k]).reduce((x, y) => x + y, 0), 0);
  function buy(k) { const A = D.ALTAR[k], n = d.up[k]; if (n >= A.max || d.inc < A.cost[n] || (A.need && !has(A.need))) return false; d.inc -= A.cost[n]; d.up[k]++; put(); return true; }
  function refund() { d.inc += spent(); for (const k in d.up) d.up[k] = 0; put(); }

  /* 一輪之中，每過一站就入帳一次，中途離開也不會白打 */
  // 帳記在「這一輪」的編號底下、存在這台裝置：關掉網頁再續玩、或回到斷線前的房間，都不會重複入帳
  let bank = null; const BK = 'echo2.bank', CNT = ['react', 'kill', 'mate', 'hack', 'save', 'revive', 'ramp'];
  const banks = () => { try { const o = JSON.parse(localStorage.getItem(BK)); return Array.isArray(o) ? o.filter((b) => b && typeof b.rid === 'string') : []; } catch { return []; } }, hold = (l) => { try { localStorage.setItem(BK, JSON.stringify(l.slice(0, 3))); } catch { /* 無痕模式 */ } };
  function recall(rid) { const b = banks().find((x) => x.rid === rid); if (!b) return null; const s = {}; for (const k of CNT) s[k] = int(b.s && b.s[k]); return { rid, s, inc: Math.max(0, +b.inc || 0), beaten: int(b.beaten, 3), maps: int(b.maps, 9), got: int(b.got, 1e6) }; }
  const incOf = (m, p) => ((m.maps * 16 + m.beaten.length * 24 + (m.over ? 12 : 0) + (m.over === 'win' ? 60 : 0) + (m.fate === 'cut' || m.fate === 'keep' ? 80 : 0) + p.s.kill / 12) * D.DIFF[m.diff].gain);
  function begin() { bank = null; fresh = []; }
  function deposit(m, me) { // 只收和上次入帳的差額
    const p = m.players[me], rid = String(m.rid || ''); if (!bank || bank.rid !== rid) bank = recall(rid);
    if (!p || !p.s) { if (!bank && m.secs < 2 && m.stage === 0) { bank = { rid, s: {}, inc: 0, beaten: 0, maps: 0, got: 0 }; hold([bank, ...banks()]); } return null; } if (!bank) { bank = { rid, s: Object.assign({}, p.s), inc: incOf(m, p), beaten: m.beaten.length, maps: m.maps, got: 0 }; return null; }
    const t = d.st, B = bank, s = {}; for (const k of CNT) { t[k] += Math.max(0, Math.round(p.s[k] - (B.s[k] || 0))); s[k] = Math.max(p.s[k], B.s[k] || 0); } t.maxPass = Math.max(t.maxPass, p.s.maxPass); t.maxCred = Math.max(t.maxCred, Math.floor(p.s.maxCred)); t.maps += Math.max(0, m.maps - B.maps);
    for (const g of m.beaten.slice(B.beaten)) { t.bossKills++; t.boss[g] = (t.boss[g] || 0) + 1; t.lost[g] = 0; const rk = p.role + ':' + g; t.rk[rk] = (t.rk[rk] || 0) + 1; t.roleBoss[p.role] = (t.roleBoss[p.role] || 0) + 1; }
    const inc = incOf(m, p), add = Math.max(0, Math.round(inc) - Math.round(B.inc)); d.inc += add; bank = { rid, s, inc: Math.max(inc, B.inc), beaten: Math.max(m.beaten.length, B.beaten), maps: Math.max(m.maps, B.maps), got: B.got + add, over: m.over };
    if (m.over) { d.runs++; d.best = Math.max(d.best, m.stage + 1); if (m.over === 'win') { t.wins++; t.diffWin[m.diff] = (t.diffWin[m.diff] || 0) + 1; t.roleWin[p.role] = (t.roleWin[p.role] || 0) + 1; if (t.fate[m.fate] != null) t.fate[m.fate]++; if (m.fate === 'fell' && m.god) t.lost[m.god] = 1; } else if (m.god && t.lost[m.god] != null) t.lost[m.god] = 1; }
    hold([...(m.over ? [] : [bank]), ...banks().filter((b) => b.rid !== rid)]); check(); put(); return bank;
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
