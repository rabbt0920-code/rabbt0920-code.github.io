/* 通關排行榜（Firestore REST）。看榜不用登入；上榜要登入 Google，每人每榜只留最快的一筆。
   榜上只有遊戲內名字、角色、時間、日期、版本，不會送出 Google 名字或信箱。寫入限制見 firestore.rules。 */
(function () {
  'use strict';
  const C = window.CLOUD || {}, D = window.DATA, Cloud = window.Cloud, on = Cloud.on, TOP = 30, DB = `projects/${C.projectId}/databases/(default)/documents`, URL0 = (C.rest || 'https://firestore.googleapis.com') + '/v1/' + DB, PB = 'echo2.pb';
  const id = (kind, diff) => `${kind}-${diff}-${D.SEASON}`, cache = new Map();
  const name = (s) => [...String(s || '').normalize('NFKC').replace(/[\p{C}<>&"'`\\]/gu, '').trim()].slice(0, 8).join('') || '拆線人';
  async function api(path, method, body, auth) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 12000), H = { 'Content-Type': 'application/json' }; if (auth) H.Authorization = 'Bearer ' + (await Cloud.user.getIdToken());
    try { const r = await fetch(URL0 + path, { method, signal: ac.signal, headers: H, body: body ? JSON.stringify(body) : undefined }); if (r.status === 404 && method === 'GET') return null; const j = await r.json().catch(() => ({})); if (!r.ok) { const q = Array.isArray(j) ? j[0] : j, e = new Error('board'); e.code = (q && q.error && q.error.status) || r.status; throw e; } return j; } finally { clearTimeout(to); }
  }
  function parse(doc) { // 榜上的文字都是別人寫的：重新過濾一次，看不懂的那筆就跳過
    try {
      const f = doc.fields, L = (v) => (v.arrayValue.values || []).slice(0, 4).map((x) => String(x.stringValue || '')), n = L(f.n).map(name), r = L(f.r), t = +f.t.integerValue; if (!n.length || n.length !== r.length || !r.every((k) => Object.hasOwn(D.ROLES, k)) || !(t > 0 && t < 1e6)) return null;
      const at = new Date(f.at.timestampValue); return { id: doc.name.split('/').pop(), n, r, t, a: Math.max(0, Math.min(2, +f.a.integerValue | 0)), v: String(f.v.stringValue || '').replace(/[^\d.]/g, '').slice(0, 12), at: Number.isNaN(+at) ? null : at };
    } catch { return null; }
  }
  async function top(kind, diff, force) { // 同一張榜一分鐘內不重複下載
    const k = id(kind, diff), c = cache.get(k); if (c && !force && Date.now() - c.at < 60000) return c.l;
    const j = await api(`/boards/${k}:runQuery`, 'POST', { structuredQuery: { from: [{ collectionId: 'e' }], orderBy: [{ field: { fieldPath: 't' }, direction: 'ASCENDING' }], limit: TOP } }), l = (Array.isArray(j) ? j : []).map((x) => x.document && parse(x.document)).filter(Boolean); cache.set(k, { at: Date.now(), l }); return l;
  }
  const mine = async (kind, diff) => { if (!Cloud.user) return null; const j = await api(`/boards/${id(kind, diff)}/e/${encodeURIComponent(Cloud.user.uid)}`, 'GET'); return j ? parse(j) : null; };
  async function submit(kind, diff, e) { // 比自己舊紀錄快才送。回傳 {best 榜上的時間, better 這次有沒有刷新, rank 第幾名（榜外是 0）}
    const old = await mine(kind, diff), better = !old || e.t < old.t, S = (a) => ({ arrayValue: { values: a.map((x) => ({ stringValue: x })) } });
    if (better) await api(':commit', 'POST', { writes: [{ update: { name: `${DB}/boards/${id(kind, diff)}/e/${Cloud.user.uid}`, fields: { n: S(e.n.map(name)), r: S(e.r), a: { integerValue: String(e.a) }, t: { integerValue: String(e.t) }, v: { stringValue: D.VERSION } } }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }] }, true);
    const l = await top(kind, diff, better); return { best: better ? e.t : old.t, better, rank: l.findIndex((x) => x.id === Cloud.user.uid) + 1 };
  }
  async function remove(kind, diff) { await api(':commit', 'POST', { writes: [{ delete: `${DB}/boards/${id(kind, diff)}/e/${Cloud.user.uid}` }] }, true); cache.delete(id(kind, diff)); }
  // 個人最佳：沒登入也記在這台裝置
  let pb = {}; try { pb = JSON.parse(localStorage.getItem(PB)) || {}; } catch { /* 無痕模式 */ }
  const best = (kind, diff) => { const v = pb[id(kind, diff)]; return Number.isInteger(v) && v > 0 ? v : 0; };
  function beat(kind, diff, t) { const old = best(kind, diff); if (old && old <= t) return false; pb[id(kind, diff)] = t; try { localStorage.setItem(PB, JSON.stringify(pb)); } catch { /* 無痕模式 */ } return true; }
  const show = (t) => `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`;
  window.Board = { on, TOP, top, mine, submit, remove, best, beat, show };
})();
