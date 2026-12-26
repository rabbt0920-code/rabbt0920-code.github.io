/* 雲端存檔：Google 登入（Firebase Auth）＋每人一份存檔（Firestore REST）。沒填設定、沒登入時完全不連網。 */
(function () {
  'use strict';
  const C = window.CLOUD || {}, Save = window.Save, D = window.DATA, KEY = 'echo2.cloud', on = !!(C.apiKey && C.authDomain && C.projectId) && location.protocol !== 'file:';
  let link = null; try { link = JSON.parse(localStorage.getItem(KEY)); } catch { /* 無痕模式 */ } // {uid, rev 上次同步的雲端版本, sum 上次同步的內容}
  let auth = null, user = null, state = on ? 'off' : 'none', loading = null, timer = 0, busy = null, ask = null, listen = () => {};
  const keep = (v) => { link = v; try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* 無痕模式 */ } };
  const set = (s) => { state = s; listen(); };
  const now = () => JSON.stringify(Save.d), blank = (d) => !d.inc && !d.runs && !d.un.length && !Object.values(d.up).some(Boolean) && !d.st.kill;
  const js = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('load')); }; document.head.appendChild(s); });
  function boot() { // 用到才載入登入元件
    if (!loading) loading = (async () => { if (!window.firebase) await js('js/fb-app.js'); if (!window.firebase.auth) await js('js/fb-auth.js'); if (!window.firebase.apps.length) window.firebase.initializeApp(C); auth = window.firebase.auth(); auth.languageCode = 'zh-TW'; })().catch((e) => { loading = null; throw e; });
    return loading;
  }
  const URL0 = (C.rest || 'https://firestore.googleapis.com') + `/v1/projects/${C.projectId}/databases/(default)/documents/saves/`;
  async function api(method, query, body) {
    const t = await user.getIdToken(), ac = new AbortController(), to = setTimeout(() => ac.abort(), 12000);
    try { const r = await fetch(URL0 + encodeURIComponent(user.uid) + (query || ''), { method, signal: ac.signal, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); if (r.status === 404 && method === 'GET') return null; const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error((j.error && j.error.status) || 'HTTP ' + r.status); e.code = (j.error && j.error.status) || r.status; throw e; } return j; } finally { clearTimeout(to); }
  }
  async function pull() { const j = await api('GET'); if (!j) return null; let d = null; try { d = Save.parse(JSON.parse(j.fields.data.stringValue)); } catch { /* 內容壞掉 */ } return { rev: j.updateTime, d, at: +((j.fields.at || {}).integerValue || 0) }; }
  async function push(rev) { // rev 是「我以為的雲端版本」，對不上就拒絕，不會蓋掉別台裝置的進度
    const s = now(), pre = rev ? 'currentDocument.updateTime=' + encodeURIComponent(rev) : 'currentDocument.exists=false', j = await api('PATCH', '?' + pre, { fields: { data: { stringValue: s }, at: { integerValue: String(Date.now()) }, ver: { stringValue: D.VERSION } } });
    keep({ uid: user.uid, rev: j.updateTime, sum: s });
  }
  const take = (c) => { Save.replace(c.d); keep({ uid: user.uid, rev: c.rev, sum: now() }); };
  async function run() {
    const c = await pull(), mine = link && link.uid === user.uid, dirty = !mine || link.sum !== now();
    if (c && !c.d) { const e = new Error('bad'); e.code = 'BAD'; throw e; }
    if (!c) { // 雲端還沒有存檔
      if (link && !mine && !blank(Save.d)) { const r = await ask({ kind: 'other' }); if (r === 'later') return later(); if (r === 'fresh') Save.replace(null); }
      await push(null); return;
    }
    if (mine && link.rev === c.rev) { if (dirty) await push(c.rev); return; } // 雲端沒人動過，送出新進度
    if (!dirty || blank(Save.d) || JSON.stringify(c.d) === now()) { take(c); return; } // 這台沒有新進度，拿雲端的
    const r = await ask({ kind: 'both', cloud: c.d, at: c.at, here: Save.d }); if (r === 'later') return later(); Save.backup(r === 'cloud' ? Save.d : c.d); if (r === 'cloud') take(c); else await push(c.rev);
  }
  let paused = false; function later() { paused = true; }
  function sync(force) { // 同一時間只跑一次；中途又有新進度就再補一次
    if (!user || (paused && !force)) return Promise.resolve(false); if (busy) return busy; paused = false; clearTimeout(timer); timer = 0; set('sync');
    busy = (async () => { try { for (let i = 0; i < 3; i++) { try { await run(); break; } catch (e) { if (i < 2 && /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED|^409$/.test(String(e.code))) continue; throw e; } } set(paused ? 'later' : 'ok'); return !paused; } catch (e) { console.warn('雲端存檔', e.code || e.message); set('err'); timer = setTimeout(() => sync(), 30000); return false; } finally { busy = null; if (user && state === 'ok' && link && link.sum !== now()) changed(); } })();
    return busy;
  }
  function changed() { if (!user || busy || paused) return; clearTimeout(timer); timer = setTimeout(() => sync(), 2500); }
  const WHY = { 'auth/popup-blocked': '瀏覽器擋住了登入視窗，請允許彈出視窗再試一次', 'auth/unauthorized-domain': '這個網址還沒加入允許登入的名單', 'auth/network-request-failed': '連不上 Google，檢查網路再試一次', 'auth/web-storage-unsupported': '無痕模式或封鎖 Cookie 時不能登入' };
  async function login() { try { await boot(); const p = new window.firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); const r = await auth.signInWithPopup(p); user = r.user; try { localStorage.setItem(KEY + '.on', '1'); } catch { /* 無痕模式 */ } return (await sync(true)) ? '' : state === 'later' ? '' : '登入成功，但存檔沒有同步，稍後會自動再試'; } catch (e) { if (/popup-closed|cancelled/.test(e.code || '')) return ''; return WHY[e.code] || '登入失敗，稍後再試一次'; } }
  async function logout() { if (busy) await busy; if (state === 'ok' && link && link.sum !== now()) await sync(); clearTimeout(timer); timer = 0; user = null; paused = false; try { localStorage.removeItem(KEY + '.on'); } catch { /* 無痕模式 */ } set('off'); if (auth) await auth.signOut().catch(() => {}); }
  async function start(o) { listen = o.change; ask = o.ask; if (!on) return; let was = null; try { was = localStorage.getItem(KEY + '.on'); } catch { /* 無痕模式 */ } if (!was) return; set('sync'); try { await boot(); let first = true; auth.onAuthStateChanged((u) => { if (!first) return; first = false; user = u; if (u) sync(); else { try { localStorage.removeItem(KEY + '.on'); } catch { /* 無痕模式 */ } set('off'); } }); } catch { set('err'); } }
  Save.onput = changed; // 每次存檔後排一次上傳
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) sync(); }); addEventListener('online', () => { if (user && state === 'err') sync(); });
  window.Cloud = { on, start, login, logout, sync, get state() { return state; }, get user() { return user; } };
})();
