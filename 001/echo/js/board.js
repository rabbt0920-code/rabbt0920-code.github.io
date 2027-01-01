/* 通關排行榜（Firestore REST）。看榜不用登入；上榜要登入 Google，每次通關各上傳一筆。
   每人每天全部的榜合計 5 次，換隊友名單會多給，破自己的最快紀錄不扣次數（數字在下面的 LIMIT，改了要連 firestore.rules 一起改）。
   榜上只有遊戲內名字、角色、時間、日期、版本，不會送出 Google 名字或信箱。寫入限制見 firestore.rules。 */
(function () {
  'use strict';
  const C = window.CLOUD || {}, D = window.DATA, Cloud = window.Cloud, on = Cloud.on, TOP = 30, DB = `projects/${C.projectId}/databases/(default)/documents`, URL0 = (C.rest || 'https://firestore.googleapis.com') + '/v1/' + DB, PB = 'echo2.pb', LIMIT = { day: 5, team: 2, extra: 6 };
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
  const S = (v) => ({ stringValue: v }), I = (v) => ({ integerValue: String(v) }), A = (l) => ({ arrayValue: { values: l.map(S) } }), num = (v) => +((v && v.integerValue) || 0), owns = (x) => !!Cloud.user && x.id.split('_')[0] === Cloud.user.uid;
  const bonus = (c) => Math.min(LIMIT.extra, Math.max(0, c - 1) * LIMIT.team);
  // 自己今天用掉幾次、每張榜的最快紀錄。日期用伺服器的時間算（台灣時間換日），電腦時鐘不準也沒關係
  async function count(kind, diff) {
    const uid = Cloud.user.uid, k = id(kind, diff), j = await api(':batchGet', 'POST', { documents: [`${DB}/rank/${uid}`, `${DB}/boards/${k}/e/${uid}`] }, true), hit = (s) => (j.find((x) => x.found && x.found.name.endsWith(s)) || {}).found, f = (hit(`/rank/${uid}`) || {}).fields, old = hit(`/e/${uid}`), t = new Date(Date.parse(j[0].readTime) + 288e5), d = t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(), b = {}, same = !!f && num(f.d) === d;
    if (f) for (const [q, v] of Object.entries(f.b.mapValue.fields || {})) b[q] = num(v); return { d, n: same ? num(f.n) : 0, p: same ? num(f.p) : 0, c: same ? (f.c.arrayValue.values || []).map((v) => v.stringValue) : [], b, k, r: f ? f.r.stringValue : '', i: f ? f.i.stringValue : '', at: f ? f.k.stringValue : '', best: b[k] || (old ? num(old.fields.t) : 0) };
  }
  const left = (s) => Math.max(0, LIMIT.day + bonus(s.c.length) - s.n);
  async function own(kind, diff) { // 這張榜上自己的紀錄，一次最多 30 筆
    const uid = Cloud.user.uid, k = id(kind, diff), at = (s, op) => ({ fieldFilter: { field: { fieldPath: '__name__' }, op, value: { referenceValue: `${DB}/boards/${k}/e/${s}` } } });
    const j = await api(`/boards/${k}:runQuery`, 'POST', { structuredQuery: { from: [{ collectionId: 'e' }], where: { compositeFilter: { op: 'AND', filters: [at(uid, 'GREATER_THAN_OR_EQUAL'), at(uid + '`', 'LESS_THAN')] } }, orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], limit: TOP } }); return j.filter((x) => x.document).map((x) => x.document.name);
  }
  const mine = async (kind, diff) => { if (!Cloud.user) return null; const [s, l] = await Promise.all([count(kind, diff), own(kind, diff)]); return { best: s.best, left: left(s), n: l.length }; };
  const abc = (a, b) => { const x = [...a], y = [...b]; for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return x[i].codePointAt(0) - y[i].codePointAt(0); return x.length - y.length; };
  // 每次通關各傳一筆。rid 是這一輪的編號：網路斷掉重送時，已經收到的不會再算一次。回傳 {full 次數用完、fast 破自己的紀錄、left 今天剩幾次、rank 第幾名（榜外是 0）}
  async function submit(kind, diff, e, rid) {
    const uid = Cloud.user.uid, s = await count(kind, diff), n = e.n.map(name), run = String(rid || '').slice(0, 40); let doc = s.i, fast = false;
    if (!(run && s.r === run && s.at === s.k)) {
      const m = kind === 'solo' ? '' : [...new Set(n)].sort(abc).join('<'), c = !m || s.c.includes(m) ? s.c : [...s.c, m], b = Object.assign({}, s.b); fast = !s.best || e.t < s.best; if (fast ? s.p >= 20 : s.n >= LIMIT.day + bonus(c.length)) return { full: true, left: 0, rank: 0 };
      if (fast) s.p++; else s.n++; doc = `${uid}_${s.d}_${fast ? 'p' + s.p : 'q' + s.n}`; b[s.k] = fast ? e.t : s.best; s.c = c; const at = [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }], B = {}; for (const q in b) B[q] = I(b[q]);
      await api(':commit', 'POST', { writes: [{ update: { name: `${DB}/boards/${s.k}/e/${doc}`, fields: { n: A(n), r: A(e.r), a: I(e.a), t: I(e.t), v: S(D.VERSION) } }, updateTransforms: at }, { update: { name: `${DB}/rank/${uid}`, fields: { d: I(s.d), n: I(s.n), p: I(s.p), c: A(c), b: { mapValue: { fields: B } }, k: S(s.k), i: S(doc), m: S(m), r: S(run) } }, updateTransforms: at }] }, true);
    }
    let rank = 0; try { rank = (await top(kind, diff, true)).findIndex((x) => x.id === doc) + 1; } catch { /* 已經上傳了，只是讀不到名次 */ } return { full: false, fast, left: left(s), rank };
  }
  async function remove(kind, diff) { for (let g = 0; g < 40; g++) { const l = await own(kind, diff); if (!l.length) break; await api(':commit', 'POST', { writes: l.map((x) => ({ delete: x })) }, true); if (l.length < TOP) break; } cache.delete(id(kind, diff)); }
  // 個人最佳：沒登入也記在這台裝置
  let pb = {}; try { pb = JSON.parse(localStorage.getItem(PB)) || {}; } catch { /* 無痕模式 */ }
  const best = (kind, diff) => { const v = pb[id(kind, diff)]; return Number.isInteger(v) && v > 0 ? v : 0; };
  function beat(kind, diff, t) { const old = best(kind, diff); if (old && old <= t) return false; pb[id(kind, diff)] = t; try { localStorage.setItem(PB, JSON.stringify(pb)); } catch { /* 無痕模式 */ } return true; }
  const show = (t) => `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`;
  window.Board = { on, TOP, LIMIT, top, mine, owns, submit, remove, best, beat, show };
})();
