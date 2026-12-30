/* 匿名對局統計：一輪結束（或中途離開）送一筆，用來調難度和效能。
   只有：版本、難度、模式、人數、角色、打到第幾站、哪台主機、結果、時間、是不是觸控、平均幀數。
   沒有名字、帳號、房號、裝置識別碼，也不存任何可以把兩筆連在一起的東西。設定裡可以關掉；瀏覽器開了「請勿追蹤」就預設不送。
   只有公開網頁會送，自己電腦上測試不會。寫入限制見 firestore.rules。 */
(function () {
  'use strict';
  const C = window.CLOUD || {}, D = window.DATA, KEY = 'echo2.stat', DB = `projects/${C.projectId}/databases/(default)/documents`, URL0 = (C.rest || 'https://firestore.googleapis.com') + '/v1/' + DB;
  const dnt = navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true, live = !!C.projectId && (C.rest || (location.protocol === 'https:' && location.hostname !== 'localhost'));
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }, write = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* 無痕模式 */ } };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v) || 0)), pick = (v, L, d) => (L.includes(v) ? v : d);
  let on = () => false, fs = 0, fn = 0, done = '';
  function clean(o, e) { // 送出前重新檢查一次，格式不對就不送
    const r = (Array.isArray(o.r) ? o.r : []).filter((k) => D.RO.includes(k)).slice(0, 4); if (!r.length || !D.DIFF[o.d]) return null;
    return { v: String(o.v).replace(/[^\d.]/g, '').slice(0, 12), d: o.d, k: pick(o.k, ['solo', 'co', 'ai'], 'ai'), h: r.length, b: clamp(o.b, 0, 4 - r.length), r, e, s: clamp(o.s, 0, 9), g: pick(o.g, Object.keys(D.BOSSES), ''), t: clamp(o.t, 0, 43200), m: !!o.m, f: clamp(o.f, 0, 240) };
  }
  async function send(o, e) {
    const d = clean(o, e); if (!d || !live || !on()) return false; const V = (x) => (typeof x === 'boolean' ? { booleanValue: x } : typeof x === 'number' ? { integerValue: String(x) } : Array.isArray(x) ? { arrayValue: { values: x.map(V) } } : { stringValue: x }), F = {}; for (const k in d) F[k] = V(d[k]);
    for (let i = 0; i < 3; i++) { // 每天只有三千個空位，抽到有人用過的就再抽一次。這樣就算有人亂灌，也不會用光雲端額度
      const id = new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String((Math.random() * 3000) | 0).padStart(4, '0');
      try { const r = await fetch(URL0 + ':commit', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: `${DB}/runs/${id}`, fields: F }, currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }] }) }); if (r.ok) return true; if (r.status !== 409) return false; } catch { return false; }
    } return false;
  }
  function tick(m, w, touch) { // 打的時候每兩秒記一次目前進度，只記在自己的裝置
    if (!on() || !m || !w || m.phase === 'over' || m.rid === done) return; const old = read(); if (old && old.rid !== m.rid) send(old, 'quit'); // 開了新的一輪，舊的就算中途離開
    const H = m.players.filter((p) => !p.bot); write({ rid: m.rid, at: Date.now(), v: D.VERSION, d: m.diff, k: m.kind, r: H.map((p) => p.role), b: m.players.length - H.length, s: m.stage, g: D.ROUTE[m.stage] && D.ROUTE[m.stage].boss && w.env ? w.env.god : '', t: w.secs, m: !!touch, f: fn > 60 ? fn / fs : (old && old.rid === m.rid && old.f) || 0 });
  }
  function end(m, w, touch) { if (!m || !w || m.rid === done) return; const o = read(); done = m.rid; write(null); if (o && o.rid === m.rid) { o.s = m.stage; o.t = w.wonAt || w.secs; o.m = !!touch; send(o, m.over === 'win' ? 'win' : 'lose'); } }
  const frame = (dt) => { if (dt > 0 && dt < 1) { fs += dt; fn++; if (fn > 3600) { fs /= 2; fn /= 2; } } };
  function boot(allow) { on = allow; const o = read(); if (!o) return; const R = window.Run.list().some((q) => q.r.rid === o.rid); if (!on()) write(null); else if (!R || Date.now() - o.at > 2592e5) { write(null); send(o, 'quit'); } } // 還能續玩的先不算離開，放了三天才算
  window.Stats = { tick, end, frame, boot, dnt, live, clear: () => write(null) };
})();
