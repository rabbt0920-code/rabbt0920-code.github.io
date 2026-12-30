/* 主程式：選單、大廳、房主／客人、操作、戰鬥介面、選牌、工坊、解鎖紀錄、劇情、結算回報。 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s), D = window.DATA, S = window.Sim, T = window.Terrain, Net = window.Net, Snd = window.Sound, Save = window.Save, Touch = window.Touch, Story = window.Story, Run = window.Run, Board = window.Board, Keys = window.Keys, Lab = window.Lab, ic = window.Icons.svg, C = D.COLORS;
  const h = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const store = { get(k) { try { return JSON.parse(localStorage.getItem('echo2.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('echo2.' + k, JSON.stringify(v)); } catch { /* 無痕模式 */ } } };
  const set = Object.assign({ sfx: 0.7, bgm: 0.45, big: false, shake: true, flash: true, cur: 1, line: true, ctl: 'auto', auto: true, assist: 1, pad: 1, stick: 'float', q: 1, vib: true, ally: 1, fx: 1 }, store.get('set')), seen = store.get('seen') || {};
  const cleanName = (s) => [...String(s || '').normalize('NFKC').replace(/[\p{C}<>&"'`\\]/gu, '').trim()].slice(0, 8).join('');
  const stage = $('#stage'), veil = $('#veil'), modal = $('#modal'), phaseEl = $('#phase'), LV = (c) => (c[1] >= D.MAXLV ? '覺醒' : 'Lv' + c[1]);
  let view, scale = 1, screen = 'load', mode = null, host = null, client = null, world = null, lobby = null, me = 0, meta = null, envC = null, paused = false, sel = null, rate = {}, myRole = store.get('role') || 'ferry', diff = store.get('diff') || 'normal';
  if (!Object.hasOwn(D.ROLES, myRole) || !Save.has('r:' + myRole)) myRole = 'ferry'; if (!Object.hasOwn(D.DIFF, diff) || !Save.has('d:' + diff)) diff = 'normal';

  /* ---------- 版面、準心與彈窗 ---------- */
  // 手機：版面高度固定 540 左右、寬度跟著螢幕比例走，填滿整個畫面。電腦維持 1280×720
  const inset = document.createElement('div'); inset.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)'; document.body.append(inset);
  const isTouch = () => (set.ctl === 'touch' ? true : set.ctl === 'key' || Keys.on ? false : Touch.coarse());
  function fitTouch(w, H) {
    const port = H > w; document.documentElement.classList.toggle('port', port); if (port) return; if (/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName) && scale > 0 && view) return; // 鍵盤彈出時不重排
    const hh = Math.ceil(Math.max(540, (960 * H) / w)), ww = Math.ceil((hh * w) / H), c = getComputedStyle(inset); scale = H / hh; const l = Math.round(parseFloat(c.paddingLeft) / scale) || 0, r = Math.round(parseFloat(c.paddingRight) / scale) || 0;
    stage.style.width = ww + 'px'; stage.style.height = hh + 'px'; stage.style.setProperty('--sl', l + 'px'); stage.style.setProperty('--sr', r + 'px'); stage.style.transform = `scale(${scale}) translate(-50%,-50%)`; Touch.size(ww, hh, l, r); if (view) { view.sr = r; view.resize(scale, ww, hh, true); }
  }
  function fit() { const w = document.documentElement.clientWidth, H = document.documentElement.clientHeight; if (Touch.on) { fitTouch(w, H); return; } document.documentElement.classList.remove('port'); stage.style.width = stage.style.height = ''; scale = Math.min(w / 1280, H / 720); stage.style.transform = `scale(${scale}) translate(-50%,-50%)`; if (view) view.resize(scale); cursor(); }
  function cursor() { const px = Math.round([44, 60, 80][set.cur] * Math.max(0.75, Math.min(1.5, scale)) / 2) * 2; stage.style.setProperty('--cur', window.View.cursor(C[me] || C[0], Math.min(120, px))); }
  addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 250)); addEventListener('focusout', () => setTimeout(fit, 350));
  function applySet() { document.documentElement.style.setProperty('--fs', (set.big ? 1.12 : 1) * (isTouch() ? 1.04 : 1)); Touch.set(isTouch(), { auto: set.auto, assist: set.assist, pad: set.pad, stick: set.stick, vib: set.vib }); Snd.set(set.sfx, set.bgm); if (view) Object.assign(view.opt, set); store.set('set', set); fit(); }
  function show(id) { screen = id; document.querySelectorAll('.screen').forEach((e) => e.classList.toggle('on', e.id === 's-' + id)); $('#hud').hidden = $('#pad').hidden = id !== 'game'; stage.classList.toggle('aim', id === 'game'); }
  let tt = 0; function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }
  let onClose = null; function open(html, cb) { modal.innerHTML = html; modal.scrollTop = 0; veil.classList.add('on'); onClose = cb || null; (modal.querySelector('[data-focus]') || modal).focus({ preventScroll: true }); } function close() { veil.classList.remove('on'); const f = onClose; onClose = null; if (f) f(); }
  veil.addEventListener('pointerdown', (e) => { if (e.target === veil) close(); }); modal.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) close(); });
  document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.dataset.q) Snd.play('click', { vol: 0.4 }); });
  for (const n of ['pointerdown', 'keydown', 'touchend', 'click']) addEventListener(n, () => Snd.unlock(), { capture: true });
  const X = '<div class="row"><button class="btn" data-x data-focus>關閉</button></div>';
  function openHow() {
    const L = [['zone', '子彈穿過力場，就帶上力場裡的晶片', '一發變多發、著火、爆炸。穿過越多座越強，<b>隊友的力場比自己的更強</b>。準心旁邊會預告這一槍會帶上什麼。'], ['guide', '跟著地上的箭頭往前推', '進房間後門會關上，清光就開。岔路只能選一邊，看門上的招牌決定。每過一兩張地圖就會遇到一台主機。'], ['up', '晶片拿到重複的就升級', '清完房間按 <b>1、2、3</b> 選，不用停下來。升到 5 級會<b>覺醒</b>，多出全新效果。'], ['ult', '按 R 放招牌技', '每個角色不一樣，借隊友的力場會充得快很多。'], ['fus', '忍到第二段，放融合大招', '關掉主機後，可以把一座力場和一招發射<b>融合成大招</b>，兩招的晶片一起帶進去。同一顆鈕充滿兩段就會放出來，每關一台都能重選。'], ['bomb', '陷阱敵我不分', '毒氣、火焰、冷媒和炸藥桶也會傷到敵人。炸藥桶<b>一打就爆</b>，毒氣遇到火會整團炸開，把敵人引過去最划算。'], ['ghost', '失真太高會失控', '技能和裝備會累積失真。過 50 傷害提高但手會抖，到 100 身體會被搶走。隊友要靠過去<b>按住 F</b> 拉你回來。'], ['spd', '地形可以利用', '衝刺能跨過水面。把敵人推進水裡直接淹死，引到漏電地板上也會被電。']];
    open(`<h2>怎麼玩</h2><div class="howl">${L.map((l) => `<div><i>${ic(l[0] === 'up' ? 'amp' : l[0])}</i><span>${kt(l[1])}<small>${kt(l[2])}</small></span></div>`).join('')}</div>${Touch.on ? '<p class="keys">左半邊拖曳：移動。右半邊拖曳：瞄準開火，不碰時會自動開火。<br>技能鈕：點一下自動瞄準，按住拖曳指定位置，拖回原點放開就取消。<br>靠近倒地、失控的隊友或砲塔時，會出現動作鈕，按住就好。</p>' + X : `<p class="keys">${h(kt('WASD 移動　滑鼠瞄準　左鍵開火　空白鍵衝刺　技能：右鍵、Q、E　招牌技：R'))}<br>${h(kt('1、2、3 選晶片　T 重抽　F 互動　Esc 選單'))}</p>${X}`}`);
  }
  const kt = (s) => (Touch.on ? Touch.tx(s) : Keys.tx(s));
  function openSet(cb) {
    const N = { auto: ['開', '關'], vib: ['開', '關'], big: ['大', '標準'], shake: ['開', '關'], flash: ['開', '關'], line: ['開', '關'] }, sw = (k) => `<button class="btn sm" data-t="${k}">${N[k][set[k] ? 0 : 1]}</button>`, CUR = ['小', '中', '大'];
    const seg = (k, t, V) => `<div class="opt"><span>${t}</span><span class="seg">${V.map(([v, n]) => `<button class="btn sm ${set[k] === v ? 'on' : ''}" data-sg="${k}" data-v='${JSON.stringify(v)}'>${n}</button>`).join('')}</span></div>`;
    open(`<h2>設定</h2>${seg('ctl', '操作方式', [['auto', '自動'], ['touch', '觸控'], ['key', '鍵盤滑鼠']])}<div class="opt"><span>按鍵與手把</span><button class="btn sm" id="o-key">改按鍵</button></div>${Touch.on ? '' : seg('assist', '手把輔助瞄準', [[0, '關'], [1, '標準'], [2, '強']])}${Touch.on ? `<div class="opt"><span>自動開火</span>${sw('auto')}</div>${seg('stick', '移動搖桿', [['float', '跟著手指'], ['fixed', '固定位置']])}${seg('assist', '輔助瞄準', [[0, '關'], [1, '標準'], [2, '強']])}${seg('pad', '按鈕大小', [[0, '小'], [1, '中'], [2, '大']])}${seg('q', '畫面品質', [[0, '省電'], [1, '標準'], [2, '高']])}<div class="opt"><span>震動回饋</span>${sw('vib')}</div>` : ''}<div class="opt pc"><span>準心大小</span><span class="seg">${CUR.map((n, i) => `<button class="btn sm ${set.cur === i ? 'on' : ''}" data-cur="${i}">${n}</button>`).join('')}</span></div><div class="opt"><span>瞄準線</span>${sw('line')}</div><div class="opt"><label for="o1">音樂</label><input id="o1" type="range" min="0" max="1" step=".05" value="${set.bgm}"></div><div class="opt"><label for="o2">音效</label><input id="o2" type="range" min="0" max="1" step=".05" value="${set.sfx}"></div><div class="opt"><span>文字大小</span>${sw('big')}</div><div class="opt"><span>畫面震動</span>${sw('shake')}</div><div class="opt"><span>閃光效果</span>${sw('flash')}</div>${seg('fx', '特效量', [[2, '完整'], [1, '精簡'], [0, '極簡']])}${seg('ally', '隊友特效', [[2, '更淡'], [1, '淡'], [0, '原本']])}<div class="opt"><span>新手提示</span><button class="btn sm" id="o3">重新顯示一次</button></div>
    <p class="keys">音效：Kenney、OpenGameArt、Freesound（CC0）。字型：思源黑體、Chakra Petch（OFL）。連線：PeerJS（MIT）。版本 ${D.VERSION}</p>${X}`, cb);
    $('#o-key').onclick = () => { onClose = null; Keys.pane(open, () => openSet(cb)); };
    $('#o1').oninput = (e) => { set.bgm = +e.target.value; applySet(); }; $('#o2').oninput = (e) => { set.sfx = +e.target.value; applySet(); }; $('#o2').onchange = () => Snd.play('hit2'); $('#o3').onclick = () => { for (const k in seen) delete seen[k]; store.set('seen', seen); for (const k in tale) if (k[0] === 'r') delete tale[k]; store.set('tale', tale); toast('提示和無線電會重新出現'); };
    modal.querySelectorAll('[data-sg]').forEach((b) => { b.onclick = () => { const k = b.dataset.sg; set[k] = JSON.parse(b.dataset.v); applySet(); if (k === 'ctl') { const f = onClose; onClose = null; openSet(f); return; } modal.querySelectorAll(`[data-sg=${k}]`).forEach((q) => q.classList.toggle('on', q === b)); }; });
    modal.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { const k = b.dataset.t; set[k] = !set[k]; applySet(); b.textContent = N[k][set[k] ? 0 : 1]; }; }); modal.querySelectorAll('[data-cur]').forEach((b) => { b.onclick = () => { set.cur = +b.dataset.cur; applySet(); modal.querySelectorAll('[data-cur]').forEach((q) => q.classList.toggle('on', q === b)); }; });
  }
  // 手機：開始遊戲時順便切全螢幕、鎖橫向、不讓螢幕自動關。iPhone 的 Safari 不支援網頁全螢幕，要用「加入主畫面」
  const root = document.documentElement, fsOk = () => root.requestFullscreen && document.fullscreenEnabled, full = () => { if (Touch.on && fsOk() && !document.fullscreenElement) root.requestFullscreen({ navigationUI: 'hide' }).then(() => screen0.orientation && screen0.orientation.lock && screen0.orientation.lock('landscape')).catch(() => {}); }, screen0 = window.screen;
  let wake = null; const awake = async () => { if (!Touch.on || wake || !navigator.wakeLock) return; try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch { wake = null; } };
  document.addEventListener('visibilitychange', () => { Touch.clear(); if (document.hidden) { if (mode === 'solo' && world && world.phase === 'fight' && screen === 'game' && !veil.classList.contains('on')) menu(); } else if (screen === 'game') awake(); });
  $('#b-full').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (fsOk()) full(); else open(`<h2>全螢幕</h2><p>iPhone 的瀏覽器不能直接切全螢幕。</p><p>點分享鈕，選「加入主畫面」，再從主畫面打開，就會是全螢幕。</p>${X}`); };
  $('#b-how').onclick = openHow; $('#b-set').onclick = () => openSet();

  /* ---------- 主選單 ---------- */
  const nameEl = $('#t-name'), codeEl = $('#t-code'), msg = (s) => { $('#t-msg').textContent = s || ''; };
  nameEl.value = cleanName(store.get('name')) || '拆線人' + (10 + ((Math.random() * 90) | 0));
  const myName = () => { const n = cleanName(nameEl.value) || '拆線人'; nameEl.value = n; store.set('name', n); return n; };
  function goTitle(m) { show('title'); Snd.bgm('menu'); msg(m); drawTitle(); }
  function drawTitle() { $('#b-story').classList.toggle('dot', unread()); $('#b-altar small').textContent = `${Save.d.inc} 碎片`; $('#b-book small').textContent = `${Save.d.un.length} / ${D.UNLOCKS.length}`; $('#p-av').style.backgroundImage = `url(img/${myRole}.webp)`; $('#p-st').innerHTML = `出勤 <b>${Save.d.runs}</b>　通關 <b>${Save.d.st.wins}</b>`; $('#t-ver').textContent = 'v' + D.VERSION; drawNews(); drawCloud(); const q = Run.list()[0], b = $('#b-resume'); b.hidden = !q; $('.tmenu').classList.toggle('has', !!q); if (q) $('#b-resume small').textContent = `${KN[q.r.kind]}　${D.DIFF[q.r.diff].name}　${where(q.r)}`; }
  /* ---------- 更新日誌：內容寫在 data.js 的 NEWS，最新的放最前面 ---------- */
  function drawNews() { const N = D.NEWS, fresh = store.get('news') !== N[0].v; $('#b-news').innerHTML = `<header><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M7.500 7.500a6.400 6.400 0 0 0 0 9M16.500 7.500a6.400 6.400 0 0 1 0 9M4.500 4.500a10.600 10.600 0 0 0 0 15M19.500 4.500a10.600 10.600 0 0 1 0 15"/></svg><b>更新日誌</b><small lang="en">UPDATES</small>${fresh ? '<i lang="en">NEW</i>' : '<em>看全部</em>'}</header>` + N.slice(0, 3).map((n) => `<p><b>v${n.v}</b><span>${n.t}</span><u>${n.d}</u></p>`).join(''); }
  $('#b-news').onclick = () => { store.set('news', D.NEWS[0].v); open(`<h2>更新日誌</h2><div class="nlog">${D.NEWS.map((n) => `<section><h3><b>v${n.v}</b>${n.t}<u>${n.d}</u></h3><ul>${n.l.map((x) => `<li>${x}</li>`).join('')}</ul></section>`).join('')}</div>${X}`, drawNews); };
  /* ---------- 雲端存檔 ---------- */
  const CS = { off: '登入 Google，雲端存檔', sync: '雲端同步中', ok: '已存到雲端', err: '同步失敗，點這裡重試', later: '還沒決定要用哪份存檔' };
  function drawCloud() { const b = $('#b-cloud'); b.hidden = !Cloud.on; if (!Cloud.on) return; const u = Cloud.user; b.innerHTML = u && (Cloud.state === 'err' || Cloud.state === 'later') ? `<small class="${Cloud.state}" style="margin:0">${CS[Cloud.state]}</small>` : u ? `${h((u.displayName || u.email || 'Google 帳號').slice(0, 12))}<small class="${Cloud.state}">${CS[Cloud.state]}</small>` : Cloud.state === 'off' ? CS.off : CS[Cloud.state]; }
  const sumUp = (d) => `<b>${d.runs}</b> 次出勤、通關 <b>${d.st.wins}</b> 次<br>解鎖 <b>${d.un.length}</b> 項、碎片 <b>${d.inc}</b>`;
  const askSave = (q) => new Promise((ok) => { if (!$('#s-title').classList.contains('on')) { ok('later'); return; } let r = 'later'; const pick = (v) => { r = v; close(); };
    open(q.kind === 'both' ? `<h2>要用哪一份存檔？</h2><p>這台裝置和雲端都有新的進度，只能留一份繼續玩。沒選的那份會備份在這台裝置。</p><div class="cv"><button class="btn" id="cv-cloud"><strong>雲端存檔</strong><span>${sumUp(q.cloud)}</span><small>${q.at ? new Date(q.at).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</small></button><button class="btn" id="cv-here"><strong>這台裝置</strong><span>${sumUp(q.here)}</span><small>現在</small></button></div><div class="row"><button class="btn" data-x>之後再說</button></div>` : `<h2>這台裝置的存檔屬於別的帳號</h2><p>你剛登入的帳號還沒有雲端存檔。要把這台裝置的進度給它，還是從頭開始？</p><div class="row"><button class="btn" id="cv-here">用這台裝置的進度</button><button class="btn" id="cv-fresh">從頭開始</button><button class="btn" data-x>之後再說</button></div>`, () => ok(r));
    for (const [id, v] of [['#cv-cloud', 'cloud'], ['#cv-here', 'here'], ['#cv-fresh', 'fresh']]) if ($(id)) $(id).onclick = () => pick(v); });
  $('#b-cloud').onclick = async () => { if (!Cloud.user) { if (Cloud.state === 'sync') return; const e = await Cloud.login(); if (e) msg(e); drawTitle(); return; }
    if (Cloud.state === 'err' || Cloud.state === 'later') { await Cloud.sync(true); drawTitle(); return; }
    open(`<h2>雲端存檔</h2><p>${h(Cloud.user.email || '')}<br>強化、解鎖和累計紀錄會自動同步。換手機或電腦時，登入同一個帳號就能接著玩。</p><div class="row"><button class="btn" id="cl-out">登出</button><button class="btn" data-x data-focus>關閉</button></div>`); $('#cl-out').onclick = async () => { close(); await Cloud.logout(); drawTitle(); toast('已登出，進度仍留在這台裝置'); }; };
  function seat(name, role, o) { return Object.assign({ name, role, bot: false, ready: false, link: null, up: {}, un: [] }, o); }
  const KN = { solo: 'SOLO', ai: '帶 AI', co: '多人' };
  const mySeat = () => seat(myName(), myRole, { link: 'me', up: Save.d.up, un: Save.d.un });
  const BOTN = ['阿燈', '老K', '小薇', '石頭'];
  function addBot() { const used = lobby.seats.map((s) => s.role), ok = D.RO.filter((r) => Save.has('r:' + r)), role = ['guard', 'paper', 'ferry', 'seal', 'tide', 'mask', 'claw'].find((r) => ok.includes(r) && !used.includes(r)) || ok[(Math.random() * ok.length) | 0], n = BOTN.find((b) => !lobby.seats.some((s) => s.name === b)) || 'AI'; lobby.seats.push(seat(n, role, { bot: true, ready: true, up: Save.d.up, un: Save.d.un })); } // AI 沿用你的強化和解鎖
  // 第一次出勤前先放開場劇情，看過就不再出現
  const tale = store.get('tale') || {}, told = (k) => { tale[k] = 1; store.set('tale', tale); }, first = (go) => { if (tale.intro) go(); else { told('intro'); Story.play('intro', go, '出發'); } };
  /* 劇情檔案：主線和七位隊員的故事。看過的記在這台裝置，還沒看的亮一個點 */
  const unread = () => D.RO.some((r) => Array.from({ length: Save.d.st.file[r] }).some((_, i) => !tale['f:' + r + i]));
  function openTale() {
    const main = [['intro', '出勤前'], ['end1', '天亮之前'], ['end2', '沒有編號的檔案']];
    open(`<h2>劇情檔案</h2><div class="tl"><div class="tr"><i style="background-image:url(img/title.webp);background-position:50% 30%"></i><b>主線</b>${main.map(([k, n]) => (k === 'intro' || tale[k] ? `<button class="btn sm" data-main="${k}">${n}</button>` : `<span class="lk">${k === 'end1' ? '通關一次' : '六台主機都關過一次'}</span>`)).join('')}</div>${D.RO.map((r) => { const c = Save.d.st.file[r], can = Save.has('r:' + r); return `<div class="tr"><i style="background-image:url(img/${r}.webp)"></i><b>${D.ROLES[r].name}</b>${D.FILES.map((f, i) => (i < c ? `<button class="btn sm ${tale['f:' + r + i] ? '' : 'new'}" data-file="${r},${i}">${Lines.FILE[r][i].n}</button>` : i === c ? `<span class="lk">${can ? f.how(r) + `<em>+${f.gain} 碎片</em>` : '還沒有加入'}</span>` : '<span class="lk no">未解鎖</span>')).join('')}</div>`; }).join('')}</div><div class="row"><button class="btn" data-x data-focus>關閉</button></div>`, () => drawTitle());
    modal.querySelectorAll('[data-main]').forEach((b) => { b.onclick = () => { close(); Story.play(b.dataset.main, openTale, '回到檔案'); }; }); modal.querySelectorAll('[data-file]').forEach((b) => { b.onclick = () => { const [r, i] = b.dataset.file.split(','); told('f:' + r + i); close(); Story.file(r, +i, openTale); }; });
  }
  $('#b-story').onclick = openTale;
  for (const b of ['#b-solo', '#b-ai', '#b-host', '#b-join', '#b-resume']) $(b).addEventListener('click', () => { full(); awake(); });
  const offline = (kind, bots) => first(() => { mode = 'solo'; me = 0; lobby = { kind, seats: [mySeat()] }; while (bots--) addBot(); show('lobby'); drawLobby(); });
  $('#b-solo').onclick = () => offline('solo', 0); $('#b-ai').onclick = () => offline('ai', 2);
  async function makeRoom(cd) { const H = new Net.Host({ join: () => {}, leave: guestLeft, msg: guestMsg, ways: () => { if (lobby) drawLobby(); } }, cd), ok = await H.open(); if (ok && !H.taken) return H; H.close(); return H.taken ? 'taken' : null; }
  function openRoom(H, o) { host = H; mode = 'host'; lobby = Object.assign({ kind: 'co', code: H.code }, o); msg(''); show('lobby'); drawLobby(); if (Net.http && H.ways.lan) fetch('api/health').then((r) => r.json()).then((d) => { if (lobby) { lobby.urls = d.urls; drawLobby(); } }).catch(() => {}); }
  $('#b-host').onclick = () => first(async () => {
    const b = $('#b-host'); b.disabled = true; msg('正在開房間…'); const H = await makeRoom(); b.disabled = false; if (!H || H === 'taken') { msg('開不了房間。檢查網路，或改用「同 WiFi」的啟動檔。'); return; } me = 0; openRoom(H, { seats: [mySeat()] });
  });
  // 回到原位用的暗號：只存在這個分頁，只傳給房主，房主不會轉給別人
  function myKey() { let k = ''; try { k = sessionStorage.getItem('echo2.key') || ''; } catch { /* 無痕模式 */ } if (!k) { k = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); try { sessionStorage.setItem('echo2.key', k); } catch { /* 無痕模式 */ } } return k; }
  async function join() {
    const cd = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (cd.length !== 5) { msg('房號是 5 個英文字母或數字'); return; }
    const b = $('#b-join'); if (b.disabled) return; b.disabled = true; msg('正在找房間…'); const e = await connect(cd); b.disabled = false;
    msg(!e ? '' : e === 'peer-unavailable' ? '找不到這個房號' : '連不上。確認房號，或請對方重開一次房間。');
  }
  async function connect(cd, still) { // 成功回傳空字串，失敗回傳原因
    const cl = new Net.Client({ msg: hostMsg, snap: onSnap, lost: () => { if (client === cl) lost('和房主的連線斷了，按「加入」可以回到原位'); } }), ok = await cl.join(cd); if (!ok || client || host || world || (still && !still())) { cl.close(); return ok ? 'busy' : cl.err || 'fail'; }
    client = cl; mode = 'client'; hostHeard = performance.now(); cl.send({ k: 'hi', name: myName(), role: myRole, key: myKey(), v: D.VERSION, up: Save.d.up, un: Save.d.un }); return '';
  }

  /* ---------- 續玩：每過一站自動存一份，關掉網頁或房主離線都能從那一站重開 ---------- */
  const slotOf = () => (mode === 'solo' ? 'solo' : 'co'); let kept = null, waiting = 0, resuming = false;
  function keep(m) { // 房主和單機：存檔，並把同一份交給全隊，房主不在時誰都能接手
    if (m.phase === 'over') { Run.drop(m.rid); kept = null; return; } if (!world || (m.stage === 0 && m.phase === 'fight')) return;
    const o = { r: world.save(), kh: lobby.seats.map((s) => (s.link === 'me' ? (host ? Run.hash(myKey()) : '') : s.kh || '')) }; Run.put(slotOf(), Object.assign({ me, code: host ? host.code : '', key: host ? myKey() : '', own: true }, o)); if (host) { kept = Object.assign({ k: 'run' }, o); host.all(kept); }
  }
  function keepSent(m) { const r = S.cleanRun(m.r); if (r && r.kind === 'co' && client && r.players[me]) Run.put('co', { r, kh: Array.isArray(m.kh) ? m.kh.slice(0, 4) : [], me, key: myKey(), code: client.code, own: false }); }
  const where = (r) => `第 ${r.stage + 1} 站${r.phase === 'fight' ? '' : '（已打完）'}`, clock = (n) => `${Math.floor(n / 60)}:${String(Math.floor(n) % 60).padStart(2, '0')}`;
  function pickRun() {
    const L = Run.list(); if (!L.length) { drawTitle(); return; }
    open(`<h2>繼續上一輪</h2><p>從上次自動存檔的地方接著打，裝備、點數和時間都照舊。</p><div class="runs">${L.map((q) => `<div style="--c:${C[q.me]}"><i style="background-image:url(img/${q.r.players[q.me].role}.webp)"></i><span><b>${KN[q.r.kind]}　${D.DIFF[q.r.diff].name}　${where(q.r)}</b><small>${q.r.players.map((p) => D.ROLES[p.role].name).join('、')}<br>已戰鬥 ${clock(q.r.secs)}，存於 ${new Date(q.at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}</small></span><button class="btn main" data-go="${q.slot}" ${q === L[0] ? 'data-focus' : ''}>${q.slot === 'co' ? '重開房間' : '繼續'}</button><button class="btn sm" data-no="${q.slot}">放棄</button></div>`).join('')}</div><div class="row"><button class="btn" data-x>關閉</button></div>`);
    modal.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { const q = Run.get(b.dataset.go); close(); if (q) { if (q.slot === 'co') resumeCo(q, q.own); else resumeSolo(q); } }; });
    modal.querySelectorAll('[data-no]').forEach((b) => { b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定放棄？'; return; } const q = Run.get(b.dataset.no); if (q) Run.drop(q.r.rid); drawTitle(); if (Run.list().length) pickRun(); else close(); }; });
  }
  $('#b-resume').onclick = pickRun;
  function resumeSolo(q) { mode = 'solo'; me = q.me; diff = q.r.diff; lobby = { kind: q.r.kind, seats: q.r.players.map((p, i) => (i === me ? Object.assign(mySeat(), { role: p.role }) : seat(p.name, p.role, { bot: true, ready: true, up: p.up }))) }; world = new S.World({ run: q.r }); enterGame(); syncMeta(true); }
  async function resumeCo(q, own) { // own：先試著自己開；不是的話先看房間還在不在。同一個房號只會有一個人開得成，其他人會自動改成加入
    if (resuming) return; resuming = true; try {
      if (q.key) try { sessionStorage.setItem('echo2.key', q.key); } catch { /* 無痕模式 */ } msg('正在接回房間…'); if (!own && q.code && !(await connect(q.code))) { msg(''); return; }
      let H = q.code ? await makeRoom(q.code) : null; if (H === 'taken') { if (!(await connect(q.code))) { msg(''); return; } toast('原本的房號還被占著，換了一個新房號'); H = null; } if (!H) H = await makeRoom(); if (!H || H === 'taken') { msg('開不了房間。檢查網路後再試一次，進度還在。'); return; }
      const R = q.r; me = q.me; diff = R.diff; openRoom(H, { run: R, seats: R.players.map((p, i) => (i === me ? Object.assign(mySeat(), { role: p.role, kh: Run.hash(myKey()) }) : seat(p.name, p.role, { bot: !q.kh[i], away: !!q.kh[i], ready: true, kh: q.kh[i], up: p.up }))) });
    } finally { resuming = false; }
  }
  function lost(w) { const rid = mode === 'client' && meta && meta.phase !== 'over' && meta.rid, q = rid && Run.get('co'); leave(q && q.r.rid === rid ? '' : w); if (q && q.r.rid === rid) hostGone(q); }
  async function hostGone(q) {
    const my = ++waiting, on = () => my === waiting, t0 = performance.now(); open(`<h2>房主離線了</h2><p>進度停在${where(q.r)}，全隊的裝備都還在。</p><p id="hg" role="status">正在等房主回來，他一開房就會自動接上…</p><div class="row"><button class="btn main" id="hg-own" data-focus>由我接手開房</button><button class="btn" data-x>先離開</button></div><p class="keys">先離開也沒關係，之後按主選單的「繼續上一輪」還能接著打。</p>`, () => { waiting++; });
    $('#hg-own').onclick = () => { close(); resumeCo(q, true); };
    while (on() && performance.now() - t0 < 180000) { await new Promise((r) => setTimeout(r, 4000)); if (on() && !(await connect(q.code, on))) { close(); toast('房間接上了'); return; } } if (on()) $('#hg').textContent = '等了三分鐘還沒回來。可以由你接手，房號不變。';
  }
  codeEl.addEventListener('input', () => { if (Touch.on && codeEl.value.trim().length >= 5) codeEl.blur(); }); nameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameEl.blur(); });
  $('#b-join').onclick = () => first(join); codeEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); codeEl.blur(); first(join); } };
  function leave(m) { if (host) host.close(); if (client) client.close(); host = client = world = lobby = meta = envC = null; mode = null; paused = false; snaps = []; close(); Story.hush(); view.reset(); document.querySelectorAll('.intro').forEach((e) => e.remove()); goTitle(m); if (location.hash) history.replaceState(null, '', location.pathname + location.search); }
  $('#l-back').onclick = () => leave();

  /* ---------- 黑市工坊：永久強化 ---------- */
  $('#b-altar').onclick = () => { show('altar'); drawAltar(); }; $('#a-back').onclick = () => goTitle(''); $('#k-back').onclick = () => goTitle('');
  function drawAltar() {
    const d = Save.d, sp = Save.spent(); $('#a-inc').innerHTML = `<b>${d.inc}</b> 資料碎片`; $('#a-re').disabled = !sp; $('#a-re').textContent = sp ? `全部退回（${sp}）` : '全部退回';
    $('#altar').innerHTML = Object.keys(D.ALTAR).map((k) => { const A = D.ALTAR[k], n = d.up[k], full = n >= A.max, c = A.cost[n], lk = A.need && !Save.has(A.need); return `<button class="al ${full ? 'full' : ''}" data-k="${k}" ${lk || full || d.inc < c ? 'disabled' : ''}><i>${ic(lk ? 'lock' : k, null, 1.8)}</i><span><b>${A.name}</b><small>${lk ? `${howTo(A.need).replace('累計', '')}後解鎖` : A.per}</small><em>${Array.from({ length: A.max }, (_, i) => `<u class="${i < n ? 'on' : ''}"></u>`).join('')}</em></span><strong>${full ? '滿級' : c}</strong></button>`; }).join('');
    $('#altar').querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { if (Save.buy(b.dataset.k)) { Snd.play('lvup', { vol: 0.8 }); drawAltar(); } }; });
  }
  $('#a-re').onclick = () => { Save.refund(); Snd.play('coin'); drawAltar(); toast('資料碎片全數退回，可以重新分配'); };
  $('#a-code').onclick = () => {
    open(`<h2>存檔碼</h2><p>強化和解鎖存在這台電腦的瀏覽器裡。換電腦，或從「雙擊網頁」改成「啟動檔」時，用存檔碼搬過去。</p><textarea id="sv" spellcheck="false" aria-label="存檔碼">${Save.code()}</textarea><p id="sv-msg" role="status"></p><div class="row"><button class="btn" id="sv-copy">複製</button><button class="btn" id="sv-load">讀取上面的存檔碼</button><button class="btn" data-x data-focus>關閉</button></div>`, drawAltar);
    $('#sv-copy').onclick = async () => { $('#sv').value = Save.code(); $('#sv-msg').textContent = (await copy(Save.code())) ? '已複製' : '複製失敗，請手動選取'; }; $('#sv-load').onclick = () => { $('#sv-msg').textContent = Save.load($('#sv').value) ? '讀取完成，已換成這份存檔' : '這串存檔碼不完整，沒有改動你的存檔'; };
  };
  /* ---------- 解鎖紀錄 ---------- */
  $('#b-book').onclick = () => {
    show('book'); const d = Save.d, s = d.st; $('#k-sum').textContent = `出勤 ${d.runs} 次　通關 ${s.wins} 次　關掉 ${s.bossKills} 台主機　擊倒 ${s.kill.toLocaleString('en-US')}`;
    const I = (id) => { const [t, k] = id.split(':'); return ic({ c: k, s: k, t: k, i: k, r: 'user', b: 'host', d: 'elite' }[t]); };
    $('#book').innerHTML = D.UNLOCKS.slice().sort((a, b) => d.un.includes(a.id) - d.un.includes(b.id)).map((u) => { const on = d.un.includes(u.id), v = Math.min(u.need, u.get(s)); return `<div class="bk1 ${on ? 'on' : ''}"><i>${I(u.id)}</i><span><b>${D.unlockName(u.id)}</b><small>${u.how}</small>${on ? '' : `<em><u style="width:${(v / u.need) * 100}%"></u></em>`}</span><strong>${on ? '已解鎖' : `${Math.floor(v)}/${u.need}`}</strong></div>`; }).join('');
  };

  /* ---------- 大廳 ---------- */
  const pubSeats = () => lobby.seats.map((s) => ({ name: s.name, role: s.role, bot: s.bot, ready: s.ready, away: !!s.away, host: s.link === 'me' }));
  function pushLobby() { if (host) lobby.seats.forEach((s, i) => { if (s.link && s.link !== 'me') host.send(s.link, { k: 'lobby', seats: pubSeats(), you: i, code: lobby.code, diff, run: lobby.run ? lobby.run.stage + 1 : 0 }); }); drawLobby(); }
  const bestLine = (kind, d) => { const t = Board.best(kind, d); return t ? Board.show(t) : '還沒有紀錄'; };
  const soloBox = () => `<div class="sbox"><div><h3>一個人，八站，三台主機</h3><p>不能帶 AI。獨自出勤時，自己的力場也算隊友的，敵人的數量和血量會跟著調低。</p><p>通關時間會列入<b>單人排行榜</b>，只算戰鬥中的時間，選牌、逛診所和暫停都不計。</p><p class="my">${D.DIFF[diff].name}個人最佳　<b>${bestLine('solo', diff)}</b></p></div><div id="stop"></div></div>`;
  async function soloTop() { const e = $('#stop'), d = diff; if (!Board.on) { e.hidden = true; return; } e.innerHTML = `<h4>${D.DIFF[d].name}　前五名</h4><p>讀取中…</p>`; let l = null; try { l = await Board.top('solo', d); } catch { /* 沒網路就不顯示 */ } if (!e.isConnected || d !== diff) return; e.innerHTML = `<h4>${D.DIFF[d].name}　前五名</h4>` + (!l ? '<p>現在讀不到排行榜</p>' : l.length ? l.slice(0, 5).map((x, i) => `<p><u>${i + 1}</u><span>${h(x.n[0])}<small>${D.ROLES[x.r[0]].name}</small></span><b>${Board.show(x.t)}</b></p>`).join('') : '<p>還沒有人通關，等你來拿第一。</p>'); }
  function setRole(i, role) { const s = lobby.seats[i], b = lobby.seats.find((q) => q.bot && q.role === role); if (b) b.role = s.role; s.role = role; } // 和 AI 撞角就互換
  const howTo = (id) => (D.UNLOCKS.find((u) => u.id === id) || {}).how || '';
  function drawLobby() {
    if (!lobby || screen !== 'lobby') return; const own = mode !== 'client', hst = (s) => s.link === 'me' || s.host, all = lobby.seats.every((s) => hst(s) || s.ready), w = host && host.ways, solo = lobby.kind === 'solo', run = lobby.run, at = run ? run.stage + 1 || run : 0;
    $('#l-code').innerHTML = lobby.code ? `<b>${lobby.code}</b><button class="btn sm" id="l-copy">複製房號</button><small>${w ? (w.net ? (Touch.on ? '房主切到別的 App 會斷線，請保持開著' : '朋友在哪裡都能用房號加入') : '網路配對沒接上，只有同 Wi-Fi 能加入') + (lobby.urls && lobby.urls[0] ? '<br>同 Wi-Fi：' + h(lobby.urls[0]) : '') : `難度：${(D.DIFF[lobby.diff] || {}).name || ''}<br>等房主開始`}</small>` : `<h2>${solo ? 'SOLO 模式' : '選一位拆線人'}</h2>`;
    $('#l-diff').innerHTML = run ? `<b class="rs">${D.DIFF[own ? diff : lobby.diff].name}　第 ${at} 站</b>` : own ? Object.keys(D.DIFF).map((k) => { const ok = Save.has('d:' + k); return `<button class="btn sm ${k === diff ? 'on' : ''} ${ok ? '' : 'lk'}" data-d="${k}" title="${ok ? D.DIFF[k].tip : howTo('d:' + k) + '後解鎖'}">${D.DIFF[k].name}</button>`; }).join('') : ''; $('#l-diff').querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { if (!Save.has('d:' + b.dataset.d)) { toast(`${howTo('d:' + b.dataset.d)}後解鎖`); return; } diff = b.dataset.d; store.set('diff', diff); pushLobby(); }; });
    const cp = $('#l-copy'); if (cp) cp.onclick = () => { const pub = Net.http && !/^(localhost|127\.|\[)/.test(location.hostname), s = pub ? location.origin + location.pathname + '#' + lobby.code : lobby.code; if (Touch.on && pub && navigator.share) { navigator.share({ title: '殘響協定', text: `一起出勤，房號 ${lobby.code}`, url: s }).catch(() => {}); return; } copy(s).then((ok) => toast(ok ? (pub ? '邀請連結已複製' : '房號已複製') : '複製失敗，請手動抄房號')); };
    $('#l-go').innerHTML = own ? `<button class="btn main" id="l-start" ${all ? '' : 'disabled'}>${!all ? '等人準備' : run ? '繼續出勤' : '出勤'}</button>` : `<button class="btn ${lobby.seats[me].ready ? 'on' : 'main'}" id="l-ready">${lobby.seats[me].ready ? '準備好了' : '準備'}</button>`;
    if (own) $('#l-start').onclick = startGame; else $('#l-ready').onclick = () => client.send({ k: 'ready', v: !lobby.seats[me].ready });
    $('#seats').innerHTML = (solo ? [0] : [0, 1, 2, 3]).map((i) => { const s = lobby.seats[i]; if (!s && run) return '<div class="seat empty">空位</div>'; if (!s) return `<div class="seat empty">${own ? '<button class="btn sm" data-add>加一位 AI 隊友</button>' : '空位'}${lobby.code ? '<span>或等朋友加入</span>' : ''}</div>`; return `<div class="seat" style="--c:${C[i]}"><div class="art" style="background-image:url(img/${s.role}.webp)"></div>${own && i !== me && !run && !(lobby.kind === 'ai' && lobby.seats.length < 3) ? `<button class="x" data-kick="${i}">請出</button>` : ''}<div class="st ${(s.ready || hst(s)) && !s.away ? 'ok' : ''}">${s.away ? '還沒回來，AI 先頂著' : s.bot ? 'AI' : hst(s) ? (lobby.code ? '房主' : '出勤') : s.ready ? '準備好了' : '選擇中'}</div><div class="who"><b>${h(s.name)}${i === me ? '（你）' : ''}</b><span>${D.ROLES[s.role].name}</span></div></div>`; }).join('') + (solo ? soloBox() : '');
    if (solo) soloTop(); $('#seats').querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => { if (lobby.seats.length < 4) { addBot(); pushLobby(); } }; }); $('#seats').querySelectorAll('[data-kick]').forEach((b) => { b.onclick = () => { const s = lobby.seats.splice(+b.dataset.kick, 1)[0]; if (s && s.link) host.kick(s.link); pushLobby(); }; });
    const r = lobby.seats[me].role, R = D.ROLES[r];
    $('#rolebox').innerHTML = D.RO.map((k) => { const ok = Save.has('r:' + k); return `<button class="rb ${k === r ? 'on' : ''} ${ok ? '' : 'lk'}" data-r="${k}" style="background-image:url(img/${k}.webp)" title="${ok ? '' : howTo('r:' + k) + '後解鎖'}">${ok ? '' : `<i>${ic('lock')}</i>`}<span>${D.ROLES[k].name}</span></button>`; }).join('') + `<div class="rd"><p><b>${R.name}</b>${R.desc}　血量 ${R.hp}</p><p><em>天賦</em>${R.talent}</p><p><em>${Touch.on ? '招牌' : h(Keys.label('ult'))}</em><b>${R.ult.name}</b>${R.ult.desc}</p>${R.skills.map((s, i) => `<p><em>${Touch.on ? '技能' + (i + 1) : h(Keys.label('s' + (i + 1)))}</em><b>${D.SKILLS[s].name}</b>${D.SKILLS[s].desc}${R.chip[0] === i ? `<u>內含 ${D.CHIPS[R.chip[1]].name}</u>` : ''}</p>`).join('')}<p><em>專屬</em>${R.own.map((c) => `<span class="${Save.has('c:' + c) ? '' : 'off'}" title="${D.CHIPS[c].fx(1)}"><i style="color:${D.CHIPS[c].c}">${ic(c)}</i>${D.CHIPS[c].name}${Save.has('c:' + c) ? '' : '（未解鎖）'}</span>`).join('')}</p>${recOn(own ? diff : lobby.diff) ? D.BUILD[r].map((b) => `<p><em class="rec">${b.tag}</em><b>${b.name}</b>${b.c.filter((k) => Save.has('c:' + k)).slice(0, 4).map((k) => D.CHIPS[k].name).join('、')}</p>`).join('') : ''}</div>`;
    shrink($('#rolebox .rd'));
    $('#rolebox').querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => { if (run) { toast('續玩時不能換角色'); return; } if (!Save.has('r:' + b.dataset.r)) { toast(`${howTo('r:' + b.dataset.r)}後解鎖`); return; } myRole = b.dataset.r; store.set('role', myRole); if (mode === 'client') client.send({ k: 'role', role: myRole }); else { setRole(me, myRole); pushLobby(); } }; });
  }
  async function copy(s) { try { await navigator.clipboard.writeText(s); return true; } catch { const t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* 不支援 */ } t.remove(); return ok; } }

  /* ---------- 房主：處理客人 ---------- */
  const heard = new Map(); let hostHeard = 0, lastBeat = 0; // 心跳：8 秒沒聲音就當作離線
  function beat(now) {
    if (now - lastBeat < 1500) return; lastBeat = now;
    if (mode === 'client' && client && !client.closed) { client.send({ k: 'ping', t: now }); if (hostHeard && now - hostHeard > 8000) lost('和房主的連線斷了，按「加入」可以回到原位'); }
    if (host) for (const id of [...host.links.keys()]) { if (!heard.has(id)) heard.set(id, now); else if (now - heard.get(id) > 8000) { const l = host.links.get(id); heard.delete(id); host.drop(id); try { l.close(); } catch { /* 已經斷了 */ } } }
  }
  addEventListener('pagehide', () => { mark(); if (client) client.close(); if (host) host.close(); });
  const envMsg = () => ({ k: 'env', rev: world.envRev, e: world.envMeta() });
  function guestMsg(id, m) {
    if (!m || !lobby) return; heard.set(id, performance.now()); const i = lobby.seats.findIndex((s) => s.link === id), s = lobby.seats[i];
    if (m.k === 'ping') { host.send(id, { k: 'pong', t: m.t }); return; }
    if (m.k === 'hi') {
      if (s) return; if (m.v !== D.VERSION) { host.send(id, { k: 'bye', why: '兩邊遊戲版本不同，請用同一份檔案' }); return; }
      const name = cleanName(m.name) || '拆線人', role = typeof m.role === 'string' && Object.hasOwn(D.ROLES, m.role) ? m.role : 'ferry', up = {}, un = Array.isArray(m.un) ? m.un.filter((k) => D.LOCKED.has(k)) : []; for (const k in D.ALTAR) up[k] = Math.max(0, Math.min(D.ALTAR[k].max, (m.up && m.up[k]) | 0));
      const key = typeof m.key === 'string' && /^[0-9a-f]{32}$/.test(m.key) ? m.key : '', kh = key ? Run.hash(key) : '', mine = kh ? lobby.seats.findIndex((q) => q.kh === kh && q.link !== 'me') : -1;
      if (mine >= 0) { const o = lobby.seats[mine].link; if (o) { lobby.seats[mine].link = id; const l = host.links.get(o); heard.delete(o); host.drop(o); try { if (l) l.close(); } catch { /* 已經斷了 */ } } } // 舊連線還沒逾時就回來了：直接換成新連線
      if (lobby.run) { // 續玩的房間：本人回到原位，新朋友只能接手 AI
        const b = mine >= 0 ? mine : lobby.seats.findIndex((q) => q.bot && !q.kh); if (b < 0) { host.send(id, { k: 'bye', why: '這一輪的位子都有人了' }); return; } Object.assign(lobby.seats[b], { link: id, name, kh, bot: false, away: false, ready: true }); Snd.play('join', { vol: 0.7 }); pushLobby(); return;
      }
      if (mine >= 0 && !world) { Object.assign(lobby.seats[mine], { link: id, name, up, un, bot: false, ready: false }); pushLobby(); return; }
      if (world) { const free = lobby.seats.findIndex((q) => q.bot && !q.kh), b = mine >= 0 ? mine : free >= 0 ? free : lobby.seats.findIndex((q) => q.bot); if (b < 0 || world.phase === 'over') { host.send(id, { k: 'bye', why: '房間滿了' }); return; } Object.assign(lobby.seats[b], { bot: false, link: id, name, kh }); world.players[b].name = name; world.toBot(b, false); host.send(id, { k: 'start', you: b }); host.send(id, envMsg()); host.send(id, { k: 'meta', m: world.meta() }); if (kept) { kept.kh = lobby.seats.map((s) => (s.link === 'me' ? Run.hash(myKey()) : s.kh || '')); host.all(kept); } toast(name + (mine >= 0 ? ' 回來了' : ' 接手了一位 AI 隊友')); return; }
      if (lobby.seats.length >= 4) { const b = lobby.seats.findIndex((q) => q.bot); if (b < 0) { host.send(id, { k: 'bye', why: '房間滿了' }); return; } lobby.seats.splice(b, 1); }
      lobby.seats.push(seat(name, role, { link: id, up, un, kh })); Snd.play('join', { vol: 0.7 }); pushLobby(); return;
    }
    if (!s) return;
    if (m.k === 'role' && typeof m.role === 'string' && Object.hasOwn(D.ROLES, m.role) && !world && !lobby.run) { setRole(i, m.role); pushLobby(); } else if (m.k === 'ready' && !world) { s.ready = !!m.v; pushLobby(); } else if (m.k === 'cmd' && world) world.command(i, m.c); else if (m.k === 'i' && world) takeInput(world.players[i], m);
  }
  const num = (v, a, b) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : 0);
  function takeInput(p, m) { if (p.bot) return; const I = p.inp; I.mx = num(m.x, -1, 1); I.my = num(m.y, -1, 1); I.ax = num(m.a, -900, 9000); I.ay = num(m.b, -900, 9000); I.fire = m.f ? 1 : 0; I.act = m.c ? 1 : 0; I.cast |= m.s & 15; if (m.d) I.dash = 1; p.ack = m.n & 65535; }
  function guestLeft(id) { if (!lobby) return; const i = lobby.seats.findIndex((s) => s.link === id); if (i < 0) return; const s = lobby.seats[i]; toast(s.name + ' 離線了' + (world ? '，AI 先頂著' : '')); if (world) { Object.assign(s, { bot: true, link: null }); world.toBot(i, true); } else if (lobby.run) { Object.assign(s, { link: null, away: true, ready: true }); pushLobby(); } else { lobby.seats.splice(i, 1); pushLobby(); } }

  /* ---------- 客人：處理房主 ---------- */
  // 房主也可能是陌生人：文字裡能變成網頁程式碼的符號全部拿掉，角色只收認得的。地圖壓縮字串（z）只會拆成數字，不處理
  function scrub(v, d) { if (typeof v === 'string') return v.replace(/[<>&"'`\\]/g, ''); if (!v || typeof v !== 'object') return v; if (d > 12) return null; if (Array.isArray(v)) return v.map((x) => scrub(x, d + 1)); const o = {}; for (const k of Object.keys(v)) if (k !== '__proto__' && !/[<>&"'`]/.test(k)) o[k] = k === 'z' ? v[k] : scrub(v[k], d + 1); return o; }
  const knownRole = (L) => { if (Array.isArray(L)) for (const q of L) if (q && !(typeof q.role === 'string' && Object.hasOwn(D.ROLES, q.role))) q.role = 'ferry'; };
  function hostMsg(m0) {
    hostHeard = performance.now(); if (!m0 || typeof m0 !== 'object') return; const m = scrub(m0, 0); if (m.k === 'lobby') { if (!Array.isArray(m.seats) || !m.seats[m.you]) return; knownRole(m.seats); } if (m.k === 'meta' && m.m) knownRole(m.m.players);
    if (m.k === 'lobby') { const first = screen !== 'lobby'; lobby = { kind: 'co', seats: m.seats, code: m.code, diff: m.diff, run: m.run | 0 }; me = m.you; if (first) { snaps = []; meta = null; envC = null; show('lobby'); cursor(); Snd.bgm('menu'); } drawLobby(); } else if (m.k === 'start') { me = m.you; enterGame(); } else if (m.k === 'env') { try { envC = T.unpack(m.e); envC.rev = m.rev; } catch { leave('收到的地圖壞了，請重新加入'); } } else if (m.k === 'meta') setMeta(m.m); else if (m.k === 'run') keepSent(m); else if (m.k === 'rank') { if (rk) { rk.team = Math.max(0, Math.min(99, m.n | 0)); drawRank(); } } else if (m.k === 'e') { if (view && meta) { view.handle(m.e, me); talk(m.e); watch(m.e); } } else if (m.k === 'bye') { const w = m.why; client.closed = true; setTimeout(() => (w === '房主離開了' ? lost(w) : leave(w)), 0); } else if (m.k === 'pong') { rtt = rtt ? rtt * 0.7 + (performance.now() - m.t) * 0.3 : performance.now() - m.t; $('#net').textContent = Math.round(rtt) + ' ms'; }
  }
  let snaps = [], off = 1e15, rtt = 0, pred = null, hist = [], lastSeq = 0, lastTp = 0;
  function onSnap(b) {
    let f; try { f = Net.decode(b); } catch { return; } if (snaps.length && f.seq <= lastSeq && lastSeq - f.seq < 1000) return; lastSeq = f.seq; f.ack = f.players[me] ? f.players[me].ack : 0; const now = performance.now(); off = Math.min(off + 0.4, now - f.t * 1000); snaps.push(f); if (snaps.length > 12) snaps.shift(); reconcile(f);
  }
  function reconcile(f) { // 自己的角色先在本機動，再慢慢對齊房主算出來的位置
    const s = f.players[me]; if (!s) return; if (s.tp !== lastTp) { lastTp = s.tp; pred = null; hist = []; return; } if (!pred || s.st || (s.ramp > 0 && !s.own) || (meta && meta.phase !== 'fight')) { pred = null; return; }
    const q = hist.find((x) => x.n === s.ack); if (!q) return; const ex = s.x - q.x, ey = s.y - q.y, e = Math.hypot(ex, ey); if (e > 130) { pred.x = pred.lx = s.x; pred.y = pred.ly = s.y; hist = []; } else if (e > 1.5) { const nx = pred.x + ex * 0.22, ny = pred.y + ey * 0.22; if (!envC || !T.solidAt(envC, nx, ny)) { pred.x = nx; pred.y = ny; } for (const x of hist) { x.x += ex * 0.22; x.y += ey * 0.22; } } if (pred.dashT <= 0) { pred.ch = s.ch; pred.dcd = s.dcd; }
  }
  function interp() {
    if (!snaps.length) return null; const rt = (performance.now() - off) / 1000 - 0.075; let b = snaps[snaps.length - 1], a = b; for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].t <= rt) { a = snaps[i - 1]; b = snaps[i]; break; }
    if (rt >= b.t) a = b; const k = a === b ? 1 : S.clamp((rt - a.t) / (b.t - a.t || 1), 0, 1), out = Object.assign({}, b), mix = (n) => { if (a === b) return; const m = new Map(a[n].map((o) => [o.id, o])); out[n] = b[n].map((o) => { const p = m.get(o.id); if (!p) return o; const c = Object.assign({}, o); if (o.x != null) { c.x = p.x + (o.x - p.x) * k; c.y = p.y + (o.y - p.y) * k; if (Math.hypot(o.x - p.x, o.y - p.y) > (n === 'shots' ? 260 : 150)) { c.x = o.x; c.y = o.y; } } if (o.a != null) c.a = p.a + S.adiff(o.a, p.a) * k; if (o.aim != null) c.aim = p.aim + S.adiff(o.aim, p.aim) * k; if (o.face != null) c.face = p.face + S.adiff(o.face, p.face) * k; if (n === 'waves') { if (o.fr) c.d = p.d + (o.d - p.d) * k; else c.p = p.p + (o.p - p.p) * k; } return c; }); };
    out.st = a.st + (b.st - a.st) * k; for (const n of ['players', 'foes', 'shots', 'bul', 'fields', 'beams', 'turrets', 'tels', 'waves']) mix(n); return out;
  }

  /* ---------- 遊戲進行 ---------- */
  const env = () => (world ? world.env : envC);
  function startGame() {
    if (!lobby.seats.every((s) => s.link === 'me' || s.ready)) return; const old = !lobby.run && Run.get(slotOf());
    if (old && old.r.rid !== askNew) { open(`<h2>上一輪還沒打完</h2><p>${KN[old.r.kind]}　${D.DIFF[old.r.diff].name}，停在${where(old.r)}。開新的一輪打完第一站後，就會蓋掉它。</p><div class="row"><button class="btn main" id="ow-new" data-focus>開新的一輪</button><button class="btn" data-x>返回</button></div>`); $('#ow-new').onclick = () => { askNew = old.r.rid; close(); startGame(); }; return; }
    if (lobby.run) { const run = lobby.run; lobby.run = null; lobby.seats.forEach((s, i) => { s.bot = !s.link; s.away = false; run.players[i].bot = s.bot; run.players[i].name = s.name; }); world = new S.World({ run }); }
    else { Object.assign(lobby.seats[me], { up: Save.d.up, un: Save.d.un }); world = new S.World({ kind: lobby.kind, players: lobby.seats.map((s) => ({ name: s.name, role: s.role, bot: s.bot, up: s.up, un: s.un })), diff, bosses: Save.d.un.filter((k) => k[0] === 'b').map((k) => k.slice(2)) }); } if (host) lobby.seats.forEach((s, i) => { if (s.link && s.link !== 'me') host.send(s.link, { k: 'start', you: i }); }); enterGame(); syncMeta(true);
  }
  let askNew = '';
  function enterGame() { close(); rk = null; kept = null; view.reset(); Save.begin(); paused = false; snaps = []; off = 1e15; pred = null; hist = []; rate = {}; sel = null; hudKey = ''; hudHp = ''; passes = { own: 0, mate: 0 }; hint = null; earned = []; sentRev = -1; sentEnv = -1; cursor(); show('game'); $('#net').textContent = ''; if (mode === 'client') { meta = null; envC = null; } }
  let ticked = 0; const mark = () => { if (meta && meta.phase === 'fight' && meta.rid && meta.kind !== 'lab') Run.tick(meta.rid, world ? world.secs : snaps.length ? snaps[snaps.length - 1].st : 0); };
  setInterval(() => { if (screen === 'game' && performance.now() - ticked > 2000) { ticked = performance.now(); mark(); } }, 500);
  let sentRev = -1, sentEnv = -1, earned = [], waitEnd = 0;
  setInterval(() => { // 選牌倒數：一半的真人選好後才會出現
    const e = $('#waitbox'), on = waitEnd && meta && meta.phase !== 'fight' && meta.phase !== 'over' && screen === 'phase'; e.hidden = !on; if (!on) return; const p = meta.players[me], mine = !(meta.phase === 'contract' ? p.voted : p.done); e.classList.toggle('me', mine);
    put(e, `${mine ? '隊友在等你' : '等隊友選完'}　${Math.max(0, Math.ceil((waitEnd - performance.now()) / 1000))} 秒後自動${mine ? '幫你選' : '繼續'}`);
  }, 250);
  function syncMeta(force) { if (!world || (!force && world.metaRev === sentRev)) return; sentRev = world.metaRev; if (host && world.envRev !== sentEnv) host.all(envMsg()); sentEnv = world.envRev; const m = world.meta(); if (host) host.all({ k: 'meta', m }); setMeta(m); }
  function setMeta(m) {
    const was = meta; meta = m; const fight = m.phase === 'fight'; waitEnd = m.wait ? performance.now() + m.wait * 1000 : 0; if (mode === 'client' && envC && envC.rev === m.env) { m.rooms.forEach((r, i) => { if (envC.rooms[i]) { envC.rooms[i].st = r[0]; envC.rooms[i].rw = r[1]; } }); m.doors.forEach((v, i) => { if (envC.doors[i]) T.shutDoor(envC, envC.doors[i], v); }); }
    if (!was || was.phase !== m.phase || was.stage !== m.stage) { sel = null; if (m.kind !== 'lab') { Save.deposit(m, me); keep(m); } if (Save.fresh.length) { earned.push(...Save.fresh); toast('新解鎖：' + D.unlockName(Save.fresh[0]) + (Save.fresh.length > 1 ? ` 等 ${Save.fresh.length} 項` : '')); Snd.play('unlock', { vol: 0.7 }); Save.fresh.length = 0; } if (fight) { snaps = mode === 'client' ? snaps.slice(-1) : []; pred = null; hist = []; const b = D.ROUTE[m.stage].boss; if (m.kind === 'lab') { Snd.bgm('menu'); } else { if (!b) view.banner(m.sname, `第 ${m.stage + 1} 站，共 ${D.ROUTE.length} 站${m.ev ? `　突發：${D.EVENT[m.ev].name}` : ''}`, m.ev ? D.EVENT[m.ev].c : '#f3efe0', 2.2); Snd.bgm(b ? 'boss' : 'fight'); } } else Snd.play('card', { vol: 0.5 }); }
    if (m.cut) { if (!was || !was.cut || was.cut.n !== m.cut.n) bossIntro(m.cut); } else if (was && was.cut) { endIntro(); if (fight) call(was.cut.g + (was.cut.f > 1 ? was.cut.f : ''), 900); }
    if (fight && (!was || was.phase !== m.phase || was.stage !== m.stage)) { Story.hush(); if (!D.ROUTE[m.stage].boss && m.kind !== 'lab') { call(m.land, 1900); if (m.ev) call(m.ev, tale['r:' + m.land] ? 1900 : 9500); } } if (!fight) Story.hush();
    if (m.phase === 'over' && m.over === 'win' && (!was || was.phase !== 'over')) { const all = Object.keys(D.BOSSES).every((k) => Save.d.st.boss[k] > 0), k = !tale.end1 ? 'end1' : all && !tale.end2 ? 'end2' : null; if (k) { told(k); setTimeout(() => { if (meta === m) Story.play(k, null, '看結算'); }, 900); } }
    if (fight) show('game'); else { show('phase'); if (m.phase === 'over') Snd.bgm('menu'); drawPhase(); } hudKey = '';
  }
  function call(k, wait) { if (tale['r:' + k]) return; const st = meta.stage; setTimeout(() => { if (meta && meta.phase === 'fight' && meta.stage === st && !tale['r:' + k]) { told('r:' + k); Story.radio(k); } }, wait); } // 阿零的無線電，每句只講一次
  const send = (c) => { if (mode === 'client') client.send({ k: 'cmd', c }); else if (world) { world.command(me, c); syncMeta(); } };

  // 計時放在 Worker：切到別的分頁時，房主的遊戲也不會停
  let ticker; try { ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' }))); } catch { ticker = { set onmessage(f) { setInterval(f, 16); } }; }
  let last = performance.now(), acc = 0, seq = 0, tick = 0, evq = [], lastSend = 0, inN = 0;
  function step() {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; Keys.poll(dt); padAim();
    if (world && !(paused && mode === 'solo')) {
      acc += dt; let n = 0; while (acc >= 1 / 60 && n++ < 6) {
        acc -= 1 / 60; const p = world.players[me]; if (!p.bot) localInput(p.inp); world.update(1 / 60);
        if (world.events.length) { const ev = world.events; world.events = []; view.handle(ev, me); watch(ev); talk(ev); if (host && host.links.size) evq.push(...ev); } syncMeta();
        if (host && host.links.size && ++tick % 2 === 0) { if (world.phase === 'fight') host.snap(Net.encode(world, ++seq, now)); if (evq.length) { host.all({ k: 'e', e: compact(evq) }); evq = []; } }
      } if (acc > 0.2) acc = 0;
    }
    if (mode === 'client' && client && meta && meta.phase === 'fight' && now - lastSend > 30) { lastSend = now; sendInput(); }
    beat(now);
  }
  ticker.onmessage = step;
  const CAP = new Set(['pass', 'arc', 'boom', 'absorb', 'kill', 'ping', 'wallhit', 'gun', 'freeze', 'react', 'eshot', 'exec', 'pop', 'mendE']);
  function compact(ev) { // 合併傷害數字、限制特效數量，省流量
    const out = [], hit = new Map(), n = {}; for (const e of ev) { if (e.k === 'hit') { const id = e.e + '_' + e.o, q = hit.get(id); if (q) { q.d += e.d; q.n = Math.max(q.n, e.n); q.c |= e.c; } else if (hit.size < 24) { const c = { k: 'hit', e: e.e, x: e.x | 0, y: e.y | 0, d: e.d, o: e.o, n: e.n, c: e.c }; hit.set(id, c); out.push(c); } continue; } n[e.k] = (n[e.k] || 0) + 1; if (CAP.has(e.k) && n[e.k] > 8) continue; const c = {}; for (const k in e) c[k] = typeof e[k] === 'number' && k !== 'a' ? Math.round(e[k]) : typeof e[k] === 'number' ? Math.round(e[k] * 100) / 100 : e[k]; out.push(c); } for (const c of hit.values()) c.d = Math.round(c.d * 10) / 10; return out;
  }

  /* ---------- 操作 ---------- */
  const mouse = { x: 640, y: 300 }; let castQ = 0, dashQ = 0;
  const held = {}, live = () => screen === 'game' && !veil.classList.contains('on') && !Story.on;
  function pick(i) { const p = meta && meta.players[me]; if (!p || !p.quick || !p.quick[i]) return; const e = $(`#quick [data-i="${i}"]`); if (e) e.classList.add('go'); send({ cmd: 'quick', i }); }
  const PRESS = { s1: () => { castQ |= 1; }, s2: () => { castQ |= 2; }, s3: () => { castQ |= 4; }, ult: () => { castQ |= 8; }, dash: () => { dashQ = 1; }, p1: () => pick(0), p2: () => pick(1), p3: () => pick(2), roll: () => send({ cmd: 'roll' }) }, press = (a) => { if (PRESS[a]) PRESS[a](); };
  const PAGES = ['altar', 'book', 'board'], back = () => { if (Story.on) $('#st-skip').click(); else if (veil.classList.contains('on')) close(); else if (screen === 'game' || screen === 'phase') menu(); else if (PAGES.includes(screen)) goTitle(''); else if (screen === 'lobby' && Keys.on) leave(); };
  addEventListener('keydown', (e) => {
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return; if (e.code === 'Escape') { back(); return; } if (e.code === 'Tab' && world && world.lab && live()) { e.preventDefault(); labPane(); return; }
    if (!live() || e.ctrlKey || e.metaKey) return; const a = Keys.act(e.code); if (!a) return; if (!e.repeat) { held[a] = held[a] || new Set(); held[a].add(e.code); press(a); } e.preventDefault();
  });
  const drop = (c) => { for (const a in held) held[a].delete(c); }, down = (a) => (held[a] && held[a].size) || Keys.held[a] ? 1 : 0;
  addEventListener('keyup', (e) => drop(e.code)); addEventListener('blur', () => { for (const k in held) held[k].clear(); });
  addEventListener('pointermove', (e) => { if (Touch.on) return; const r = stage.getBoundingClientRect(); mouse.x = (e.clientX - r.left) / scale; mouse.y = (e.clientY - r.top) / scale; });
  stage.addEventListener('pointerdown', (e) => { if (Touch.on || !live() || e.target.closest('button')) return; const c = 'M' + e.button, a = Keys.act(c); if (!a) return; if (e.button) e.preventDefault(); held[a] = held[a] || new Set(); held[a].add(c); press(a); }); addEventListener('pointerup', (e) => drop('M' + e.button));
  addEventListener('contextmenu', (e) => { if (screen === 'game' || (Touch.on && !e.target.closest('input,textarea'))) e.preventDefault(); });
  Touch.init({ stage, live, env: () => env(), me: () => me, meta: () => meta, cast: (b) => { castQ |= b; }, dash: () => { dashQ = 1; }, no: () => Snd.play('no', { vol: 0.4 }) });
  function read() { if (Touch.on && view) return Touch.read(); const on = live(), w = view.toWorld(mouse.x, mouse.y), s = Keys.mv, k = Keys.on && Math.hypot(s.x, s.y) > 0; return { mx: !on ? 0 : k ? s.x : down('right') - down('left'), my: !on ? 0 : k ? s.y : down('down') - down('up'), ax: w.x, ay: w.y, fire: on ? down('fire') : 0, act: on ? down('use') : 0 }; }
  // 手把：把右搖桿的方向換成畫面上的準心，附近有敵人時稍微吸過去
  function padAim() {
    const e = $('#padx'), show = Keys.on && live() && meta && meta.phase === 'fight' && view; e.hidden = !show; if (!show) return; const p = world ? world.players[me] : pred || (snaps.length && snaps[snaps.length - 1].players[me]); if (!p) return; const d = Keys.dir; let a = Math.atan2(d.y, d.x), L = 130 + 330 * d.m, E = env();
    if (set.assist) { let b = null, bs = [0, 0.13, 0.24][set.assist]; for (const f of world ? world.foes : snaps.length ? snaps[snaps.length - 1].foes : []) { if (f.hp <= 0) continue; const l = Math.hypot(f.x - p.x, f.y - p.y), q = Math.abs(S.adiff(Math.atan2(f.y - p.y, f.x - p.x), a)) - Math.atan2(f.r || 20, l); if (l < 760 && q < bs && T.los(E, p.x, p.y, f.x, f.y)) { bs = q; b = f; } } if (b) { a = Math.atan2(b.y - p.y, b.x - p.x); L = Math.hypot(b.x - p.x, b.y - p.y); } }
    mouse.x = S.clamp((p.x + Math.cos(a) * L - view.cam.x) * view.z + 640, 20, 1260); mouse.y = S.clamp((p.y + Math.sin(a) * L - view.cam.y) * view.z + 360, 20, 700); e.style.transform = `translate(${mouse.x}px,${mouse.y}px)`;
  }
  Keys.init({ live, press, menu: () => menu(), back, say: toast, changed: () => { hudKey = ''; if (Touch.coarse()) applySet(); } });
  function localInput(I) { Object.assign(I, read()); I.cast |= castQ; if (dashQ) I.dash = 1; castQ = 0; dashQ = 0; }
  let predDash = 0; function sendInput() { const o = read(); inN = (inN + 1) & 65535; client.input({ k: 'i', n: inN, x: o.mx, y: o.my, a: Math.round(o.ax), b: Math.round(o.ay), f: o.fire, c: o.act, s: castQ, d: dashQ }); if (pred) { hist.push({ n: inN, x: pred.x, y: pred.y }); if (hist.length > 60) hist.shift(); } castQ = 0; dashQ = 0; }
  function predict(f, dt) { // 客人端：自己的移動不等網路
    const s = f.players[me], M = meta && meta.players[me]; if (!s || s.st || (s.ramp > 0 && !s.own) || !M || meta.phase !== 'fight' || meta.cut) { pred = null; return; } if (!pred) { const q = snaps[snaps.length - 1].players[me]; pred = { x: q.x, y: q.y, lx: q.x, ly: q.y, vx: q.vx, vy: q.vy, aim: q.aim, dashT: 0, dvx: 0, dvy: 0, ch: q.ch, dcd: q.dcd, slow: 1 }; hist = []; }
    pred.chMax = M.chMax; pred.dcdMax = M.dcdMax; pred.spd = M.spd * (s.drumT ? 1.25 : 1); const o = read(); if (dashQ) predDash = 0.14; predDash -= dt; pred.aim = Math.atan2(o.ay - pred.y, o.ax - pred.x); pred.slow = s.hold > 0 ? 0.45 : s.iced ? 0.62 : 1; let r = Math.min(dt, 0.05); while (r > 0) { const d = Math.min(r, 1 / 60); if (S.stepMove(pred, o.mx, o.my, predDash > 0, d, envC) & 1) predDash = 0; r -= d; } s.x = pred.x; s.y = pred.y; s.aim = pred.aim; if (pred.dashT > 0) { s.dashT = pred.dashT; s.vx = pred.vx; s.vy = pred.vy; }
  }
  function menu() {
    if (world && world.lab) { paused = true; const go = () => { paused = false; }; open(`<h2>練習場</h2><div class="row" style="justify-content:flex-start"><button class="btn main" data-x data-focus>繼續打靶</button><button class="btn" id="m-lab">調整搭配</button><button class="btn" id="m-set">設定</button><button class="btn" id="m-out">離開練習場</button></div><p class="keys">這裡的傷害和擊倒都不計入紀錄。</p>`, go); $('#m-lab').onclick = () => { onClose = null; labPane(); }; $('#m-set').onclick = () => { onClose = null; openSet(go); }; $('#m-out').onclick = () => { onClose = null; leave(); }; return; }
    if (mode === 'solo') paused = true; open(`<h2>${mode === 'solo' ? '暫停' : '選單'}</h2>${mode === 'solo' ? '' : '<p>多人連線時，遊戲不會停下來。</p>'}<div class="row" style="justify-content:flex-start"><button class="btn main" data-x data-focus>繼續</button><button class="btn" id="m-how">怎麼玩</button><button class="btn" id="m-set">設定</button><button class="btn" id="m-out">離開遊戲</button></div><p class="keys">每過一站會自動存檔。現在離開，下次可以從這一站的開頭繼續，賺到的資料碎片也都會留下。</p>`, () => { paused = false; }); $('#m-how').onclick = () => { onClose = null; openHow(); onClose = () => { paused = false; }; }; $('#m-set').onclick = () => { onClose = null; openSet(() => { paused = false; }); }; $('#m-out').onclick = () => { onClose = null; leave(); }; }
  $('#b-menu').onclick = () => menu();
  /* ---------- 練習場 ---------- */
  function buildLab(c) { const o = world && world.lab ? world.players[0] : null; world = new S.World({ kind: 'lab', diff: 'normal', lab: Object.assign({}, c, { at: o ? [o.x, o.y] : null }), players: [{ name: myName(), role: c.role, bot: false, up: {}, un: [] }] }); onClose = null; enterGame(); syncMeta(true); }
  function labPane() { paused = true; Lab.pane(open, close, (c) => { paused = false; if (world && world.lab) buildLab(c); }); }
  $('#b-lab').onclick = () => { full(); awake(); mode = 'solo'; me = 0; lobby = { kind: 'lab', seats: [mySeat()] }; buildLab(Lab.load()); labPane(); };
  $('#lb-set').onclick = labPane; $('#lb-zero').onclick = () => { if (world && world.lab) world.labZero(); }; let labT = 0;
  function labHud(f) { const e = $('#lab'), L = world && world.lab; e.hidden = !L; if (!L || performance.now() - labT < 180) return; labT = performance.now(); const n = (v) => Math.round(v * 10).toLocaleString('en-US'); put($('#lb-now'), n(L.now)); put($('#lb-avg'), n(L.avg)); put($('#lb-top'), n(L.top)); put($('#lb-sum'), n(L.sum)); put($('#lb-t'), L.t0 < 0 ? '打中靶子就開始算' : `已經打了 ${Math.max(0, L.t1 - L.t0).toFixed(1)} 秒`); void f; }

  /* ---------- 戰鬥介面 ---------- */
  let hudKey = '', hudHp = ''; const sx = (el, v) => { el.style.transform = `scaleX(${S.clamp(v, 0, 1).toFixed(3)})`; }, put = (e, s) => { if (e.textContent !== s) e.textContent = s; };
  const chipDot = (c) => (c ? `<i class="${c[1] >= D.MAXLV ? 'aw' : ''}" style="color:${D.CHIPS[c[0]].c}">${ic(c[0], null, 2.6)}<b>${c[1]}</b></i>` : '<i class="no"></i>');
  /* 流派推薦：只在輕鬆和普通出現。每人兩套（輸出、控場），身上的晶片明顯偏向一套之後，只推那一套 */
  const recOn = (d) => d === 'easy' || d === 'normal', idx = (b, kind, id) => { if (kind !== 'fuse') return b[kind].indexOf(id); const q = id.split('+').map((k) => b.s.indexOf(k)); return q[0] < 0 || q[1] < 0 ? -1 : q[0] + q[1]; };
  function rec(p, kind, ids) { // 回傳 {選項位置: 標籤文字}
    const out = {}; if (!recOn(meta.diff)) return out; const B = D.BUILD[p.role], lean = [0, 0]; p.skills.forEach((s) => s.chips.forEach((c) => { if (c) B.forEach((b, i) => { if (b.c.includes(c[0]) && !B[1 - i].c.includes(c[0])) lean[i] += 1 + c[1] * 0.5; }); }));
    const L = lean[0] - lean[1] >= 3 ? [B[0]] : lean[1] - lean[0] >= 3 ? [B[1]] : B; for (const b of L) { let r = -1; ids.forEach((id, i) => { const v = idx(b, kind, id); if (v >= 0 && (r < 0 || v < idx(b, kind, ids[r]))) r = i; }); if (r >= 0) out[r] = out[r] ? '推薦' : '推薦 ' + b.tag; } if (kind !== 'c') for (const k in out) out[k] = '推薦'; return out;
  }
  const REC = (t) => (t ? `<em class="rec">${t}</em>` : '');
  function drawQuick(m) {
    const e = $('#quick'); if (!m.quick) { e.hidden = true; return; } e.hidden = false; const rb = rec(m, 'c', m.quick.map((q) => q.id));
    e.innerHTML = `<h4>選一個${m.pend > 1 ? `<small>還有 ${m.pend} 次</small>` : ''}${m.roll > 0 ? `<button class="rr" id="q-roll">${Touch.on ? '' : h(Keys.label('roll')) + ' '}重抽 ×${m.roll}</button>` : ''}</h4>` + m.quick.map((q, i) => { const rc = REC(rb[i]);
      if (q.t === 'heal') return `<button class="qk" data-i="${i}" style="--k:#7ee08a"><kbd>${Touch.on ? i + 1 : h(Keys.label('p' + (i + 1)).replace('十字', ''))}</kbd><i>${ic('heal')}</i><span><b>包紮</b>回復 40% 血量</span></button>`; if (q.t === 'cred') return `<button class="qk" data-i="${i}" style="--k:#ffd65c"><kbd>${Touch.on ? i + 1 : h(Keys.label('p' + (i + 1)).replace('十字', ''))}</kbd><i>${ic('cred')}</i><span><b>撿零錢</b>45 信用點</span></button>`;
      const c = D.CHIPS[q.id], s = D.SKILLS[m.skills[q.s].id], f = s.type === 'field', aw = q.lv >= D.MAXLV; return `<button class="qk ${aw ? 'aw' : ''} ${q.t}" data-i="${i}" style="--k:${c.c}"><kbd>${Touch.on ? i + 1 : h(Keys.label('p' + (i + 1)).replace('十字', ''))}</kbd><i>${ic(q.id)}</i><span><b>${c.name}<u>${q.t === 'new' ? '新' : aw ? '覺醒' : `Lv${q.lv - 1} → ${q.lv}`}</u>${rc}</b>${aw ? c.aw : c.fx(q.lv)}<small>${q.t === 'new' ? '插進' : '在'}「${s.name}」${f ? '，隊友也能借' : ''}</small></span></button>`;
    }).join(''); e.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => pick(+b.dataset.i); }); const r = $('#q-roll'); if (r) r.onclick = () => send({ cmd: 'roll' });
  }
  function hud(f) {
    labHud(f);
    const p = f.players[me], m = meta.players[me], E = env(); if (!p || !m) return; const god = meta.god;
    if (hudKey !== 'ok') {
      hudKey = 'ok'; $('#self').style.setProperty('--c', C[me]); $('#where').textContent = meta.sname; $('#deal').textContent = meta.contract && meta.contract !== 'clean' && !god ? `${D.CONTRACTS[meta.contract].name}：${D.CONTRACTS[meta.contract].bad}` : '';
      const K = ['s1', 's2', 's3'].map((a) => h(Keys.label(a))); $('#slots').innerHTML = [0, 1, 2].map((i) => { const s = m.skills[i]; return s ? `<div class="sl ${D.SKILLS[s.id].type}" title="${D.SKILLS[s.id].name}"><div class="ic">${ic(s.id)}</div><div class="cd"></div><kbd>${K[i]}</kbd><div class="ch">${s.chips.map(chipDot).join('')}</div></div>` : `<div class="sl none"><kbd>${K[i]}</kbd></div>`; }).join('') + `<div class="ul ${m.fuse ? 'two' : ''}" title="${m.fuse ? '融合大招：' + D.FUSE.name(m.fuse) : ''}"><div class="fill"></div><div class="f2"></div><div class="ic">${ic('ult')}</div><kbd>${h(Keys.label('ult'))}</kbd><span>${D.ROLES[m.role].ult.name}</span></div>`;
      $('#cred').textContent = m.cred; $('#rels').innerHTML = m.rel.map((r) => `<i title="${D.RELICS[r].name}：${D.RELICS[r].desc}">${ic(r)}</i>`).join('') + m.imps.map((r) => `<i class="im" title="${D.IMPLANTS[r].name}：${D.IMPLANTS[r].desc}">${ic(r)}</i>`).join('');
      $('#team').innerHTML = meta.players.filter((q) => q.idx !== me).map((q) => `<div class="tm" data-i="${q.idx}" style="--c:${C[q.idx]}"><div class="f" style="background-image:url(img/${q.role}.webp)"></div><div><b>${h(q.name)}</b><div class="h"><i></i></div><div class="d"><i></i></div></div></div>`).join(''); drawQuick(m); const FM = god && meta.form > 1 && D.BOSSES[god]['form' + meta.form]; if (view) view.form = meta.form; $('#bname').textContent = god ? (FM ? FM.name : D.BOSSES[god].name) + (meta.heat ? '　過熱' : '') : ''; $('#blife').innerHTML = god && meta.lives > 1 ? Array.from({ length: meta.lives }, (_, i) => `<i class="${i > meta.lives - meta.form ? 'off' : ''}"></i>`).join('') : ''; $('#bossbar').classList.toggle('f2', meta.form > 1);
    }
    const cds = p.cds || []; document.querySelectorAll('#slots .sl:not(.none)').forEach((e, i) => { const v = cds[i] || 0; e.querySelector('.cd').style.transform = `scaleY(${v.toFixed(3)})`; e.classList.toggle('rdy', v <= 0); }); const ul = $('#slots .ul'); if (ul) { ul.querySelector('.fill').style.transform = `scaleY(${S.clamp(p.ult / 100, 0, 1).toFixed(3)})`; const F = p.ult >= 200 && meta.players[me].fuse; ul.querySelector('.f2').style.transform = `scaleY(${S.clamp(p.ult / 100 - 1, 0, 1).toFixed(3)})`; ul.classList.toggle('rdy', p.ult >= 100); ul.classList.toggle('fus', !!F); const nm = F ? D.FUSE.name(meta.players[me].fuse) : D.ROLES[meta.players[me].role].ult.name, sp = ul.querySelector('span'); if (sp.textContent !== nm) sp.textContent = nm; }
    sx($('#hpbar'), p.hp / p.maxHp); sx($('#armbar'), p.arm / p.maxHp); sx($('#distbar'), p.dist / 100); const k = `血量 ${Math.ceil(p.hp)} / ${p.maxHp}${p.arm >= 1 ? `　護甲 ${Math.ceil(p.arm)}` : ''}`; if (k !== hudHp) $('#hptxt').textContent = hudHp = k; put($('#disttxt'), p.ramp > 0 ? (p.own ? '限制解除中' : '失控中') : `失真 ${Math.round(p.dist)}`); $('.vd').classList.toggle('hi', p.dist >= 50);
    document.querySelectorAll('#team .tm').forEach((e) => { const q = f.players[+e.dataset.i], b = e.querySelectorAll('i'); if (!q) return; sx(b[0], q.st ? 0 : q.hp / q.maxHp); sx(b[1], q.dist / 100); const bad = q.st > 0 || (q.ramp > 0 && !q.own); e.classList.toggle('bad', bad); put(e.querySelector('b'), meta.players[q.idx].name + (q.st === 1 ? '　倒地' : q.st === 2 ? '　出局' : bad ? '　失控' : '')); });
    const B = god ? f.foes.filter((e) => D.FOES[D.FO[e.ty]].elite === 2) : []; if (god) banter(B, god, meta.form); $('#bossbar').hidden = !B.length; $('#hud').classList.toggle('god', B.length > 0); $('#stageinfo').hidden = !!B.length; if (B.length) { sx($('#bosshp'), B.reduce((a, e) => a + e.hpr, 0) / (god === 'gate' ? 2 : 1)); const st = B.some((e) => e.stun > 0); sx($('#bossbrk'), st ? 1 : Math.max(...B.map((e) => e.brk || 0)) / 100); put($('#bosshint'), st ? D.HINTS[2] : D.HINTS[f.hint] || ''); } else if (E && !god) { const R = E.rooms.find((r) => r.st === 1); put($('#goal'), world && world.lab ? '靶機打不壞，放心試' : R && f.job && JOBT[f.job.k] ? JOBT[f.job.k](f.job, f.cart) : R ? (f.wave[1] ? `第 ${f.wave[0]} 波，共 ${f.wave[1]} 波　剩 ${f.foes.length} 個` : '門要關了') : E.rooms.every((r) => r.st >= 2) ? '出口開了，跟著箭頭走' : '跟著箭頭往前推'); }
  }
  function greet(g, f, first) { // 第一條命的開場白看人說話；變身後的台詞固定
    if (f > 1) return first; const p = meta.players[me], s = Lines.open(g, p.role, Save.d.st, p.skills.flatMap((q) => q.chips), tale['l:' + g], first); tale['l:' + g] = s; store.set('tale', tale); return s;
  }
  // 特殊房間的目標，顯示在畫面上方
  const JOBT = { rush: (j) => (j.ok ? `限時清場　剩 ${j.v} 秒` : '超時了，照樣要清完'), hunt: (j) => (j.ok ? `懸賞目標　${j.v} 秒後逃走` : '目標跑了，清完剩下的'), bet: (j) => (j.ok ? '賭局：清完之前，誰都不能倒' : '賭輸了，清完剩下的'), cart: (j, c) => (!j.ok ? '貨車毀了，清完剩下的' : c && c.done ? '貨車到了，清完剩下的' : `貨車剩 ${j.v}%${c && !c.on ? '　靠近它才會走' : ''}`), tech: () => '把敵人清掉，救老周出來', doc: () => '把敵人清掉，救小滿出來', snitch: () => '把敵人清掉，救阿標出來' };
  function talk(ev) { for (const e of ev) if (e.k === 'ally') { const A = Lines.ALLY[e.w]; if (!A || !A[e.s]) continue; Story.hush(); Story.say(A.name, A[e.s], 'ally'); } }
  let said = ''; function banter(B, god, form) { // 血量剩一半、關機時各說一句
    const k = god + meta.stage, L = Lines.BOSS[god]; if (!said.startsWith(k)) said = k + '|'; if (!L) return; B = B.filter((e) => e.hpr > 0); const hp = B.reduce((a, e) => a + e.hpr, 0) / (B.length || 1);
    if (B.length && !said.includes('A')) said += 'A'; if (B.length && form === 1 && hp < 0.5 && !said.includes('H')) { if (Story.say(D.BOSSES[god].name, L.half)) said += 'H'; } if (!B.length && said.includes('A') && !said.includes('D')) { said += 'D'; Story.hush(); Story.say(D.BOSSES[god].name, L.down); }
  }
  function bossIntro(c) { // 主機登場畫面：先蓋住戰場，等圖載好、播完，再告訴房主「我看完了」；所有人都看完，世界才會動（見 sim.js 的 showCut）
    document.querySelectorAll('.intro').forEach((e) => e.remove()); castQ = 0; dashQ = 0; const g = c.g, f = c.f, B0 = D.BOSSES[g], B = f > 1 ? Object.assign({}, B0, B0['form' + f], { title: f === 3 ? '第三條命' : '第二條命' }) : B0, e = document.createElement('div'); e.className = 'intro' + (f > 1 ? ' f2' : ''); e.style.backgroundImage = `linear-gradient(90deg,rgba(6,10,20,.92),rgba(6,10,20,.3) 45%,transparent 62%),url(img/${g}.webp)`; e.innerHTML = `<div><p>${B.title}</p><h2 class="${B.name.length > 2 ? 'l' : ''}">${B.name}</h2><p class="q">${greet(g, f, B.line)}</p><p class="t"><b>對策</b>${B.tip}</p></div>`; stage.insertBefore(e, $('#s-load'));
    const im = new Image(); let on = 0; const go = () => { if (on++) return; setTimeout(() => { if (!e.isConnected) return; send({ cmd: 'seen', i: c.n }); setTimeout(() => { if (e.isConnected && !e.dataset.end && meta && meta.kind !== 'solo') e.insertAdjacentHTML('beforeend', '<p class="wt">等隊友看完…</p>'); }, 500); }, 2900); }; im.onload = im.onerror = go; im.src = `img/${g}.webp`; setTimeout(go, 5000);
  }
  function endIntro() { document.querySelectorAll('.intro').forEach((e) => { e.dataset.end = 1; e.style.opacity = 0; setTimeout(() => e.remove(), 350); }); castQ = 0; dashQ = 0; }

  // 新手提示：遇到了才講，一次一句
  let hint = null, passes = { own: 0, mate: 0 };
  function watch(ev) { for (const e of ev) if (e.k === 'pass' && e.o === me) { passes.own++; if (e.mt) passes.mate++; } else if (e.k === 'hurt' && e.p === me) { Touch.buzz(25); if (set.vib) Keys.buzz(90, 0.5); } }
  const bad = (p) => p.ramp > 0 && !p.own, tileNear = (f, v) => { const p = f.players[me], E = env(); if (!E) return false; for (let i = 0; i < 8; i++) if (v.includes(T.tileAt(E, p.x + Math.cos(i * 0.785) * 110, p.y + Math.sin(i * 0.785) * 110))) return true; return false; };
  const trapNear = (f, k) => { const e = env(), p = f.players[me]; return !!e && (e.traps || []).some((u, i) => u.k === k && f.traps[i] && f.traps[i].s < 3 && Math.hypot(u.x - p.x, u.y - p.y) < 330); };
  const claw = () => meta.players[me].role === 'claw';
  const HINTS = [
    ['ramp', (f) => f.players.some((p) => p.idx !== me && bad(p)), '隊友失控了！靠過去按住 F，把他拉回來', (f, t) => t > 5 || !f.players.some((p) => p.idx !== me && bad(p))],
    ['self', (f) => bad(f.players[me]), '殘響正在用你的身體，方向鍵還能勉強拉一點', (f, t) => t > 4],
    ['down', (f) => f.players.some((p) => p.idx !== me && p.st === 1), '按住 F 扶起倒地的隊友', (f, t) => t > 5 || !f.players.some((p) => p.idx !== me && p.st === 1)],
    ['quick', () => !!meta.players[me].quick, '按 1、2、3 選晶片，不用停下來', (f, t) => t > 8 || !meta.players[me].quick],
    ['move', (f, s) => s > 1.2, 'WASD 移動，滑鼠瞄準，按住左鍵開火。跟著地上的箭頭走', (f, t) => t > 5],
    ['edge', (f) => claw() && f.fields.some((q) => !q.st && q.m), '自己衝過力場，刀就帶上它的晶片，最多三座。再去砍敵人', (f, t) => t > 9 || f.players[me].en > 1],
    ['cut', (f) => claw() && f.bul.length > 6, '第三刀和躍斬會斬掉面前的子彈', (f, t) => t > 7],
    ['cast', (f) => !claw() && f.foes.length > 0, '按 Q 張開你的力場', (f, t) => t > 9 || f.fields.some((q) => q.o === me)],
    ['pass', (f) => !claw() && f.fields.some((q) => !q.st && q.o === me), '讓子彈穿過力場。準心旁邊會預告這一槍帶上什麼', (f, t) => t > 9 || passes.own > 12],
    ['mate', (f) => !claw() && f.fields.some((q) => !q.st && q.o !== me && q.m), '穿過隊友的力場更強，站到他的力場後面開火', (f, t) => t > 9 || passes.mate > 12],
    ['ult', (f) => f.players[me].ult >= 100, '招牌技充滿了，按 R 放出來', (f, t) => t > 9 || f.players[me].ult < 100],
    ['fuse2', (f) => !!meta.players[me].fuse && f.players[me].ult >= 100 && f.players[me].ult < 200, '先別按 R，忍到兩段全滿就是融合大招', (f, t) => t > 7 || f.players[me].ult < 100 || f.players[me].ult >= 200], ['fuse3', (f) => !!meta.players[me].fuse && f.players[me].ult >= 200, '融合大招好了，按 R 放出來', (f, t) => t > 9 || f.players[me].ult < 200],
    ['fork', () => !!env() && env().rooms.some((r) => r.k === 'fork' && r.st === 0) && env().rooms.filter((r) => r.k !== 'fork' && r.st === 0).length < 2, '前面是岔路，只能選一邊，看門上的招牌', (f, t) => t > 6],
    ['shield', (f) => f.foes.some((e) => D.FO[e.ty] === 'shield'), '防暴機擋得住普通子彈，先穿過力場再打', (f, t) => t > 6],
    ['water', (f) => tileNear(f, [T.WATER]), '衝刺可以跨過水面。把敵人推下去會直接淹死', (f, t) => t > 6], ['zap', (f) => tileNear(f, [3, 8]), '黃框地板會輪流漏電，閃黃光時離開。敵人也會被電', (f, t) => t > 6], ['belt', (f) => tileNear(f, [4, 5, 6, 7]), '輸送帶會帶著你走，也會帶著敵人走', (f, t) => t > 5],
    ['thief', (f) => f.foes.some((e) => D.FO[e.ty] === 'thief'), '吸電蟲會吃掉力場，先打牠', (f, t) => t > 5], ['chanter', (f) => f.foes.some((e) => D.FO[e.ty] === 'chanter'), '維修機會幫敵人補血，先拆掉', (f, t) => t > 5], ['lobber', (f) => f.foes.some((e) => D.FO[e.ty] === 'lobber'), '迫擊機隔著牆也打得到你，看到紅圈就走開', (f, t) => t > 5],
    ['bomb', (f) => trapNear(f, 'bomb'), '炸藥桶一打就爆，把敵人引到旁邊再開槍', (f, t) => t > 6], ['gast', (f) => trapNear(f, 'gas'), '毒氣閥會定時噴毒，敵人也會中毒。用火點燃會整團爆炸', (f, t) => t > 6], ['firet', (f) => trapNear(f, 'fire'), '噴火口亮起來就讓開，敵人踩到一樣會燒', (f, t) => t > 5], ['icet', (f) => trapNear(f, 'ice'), '冷媒閥會讓人變慢，敵人待久了會結凍', (f, t) => t > 5],
    ['hive', (f) => f.foes.some((e) => D.FO[e.ty] === 'hive'), '母巢機會一直生飛蜂機，先拆母巢', (f, t) => t > 5], ['spitter', (f) => f.foes.some((e) => D.FO[e.ty] === 'spitter'), '毒霧機會丟毒氣。毒氣遇到火會爆，可以反過來炸敵人', (f, t) => t > 5], ['torch', (f) => f.foes.some((e) => D.FO[e.ty] === 'torch'), '噴火機只燒得到正前方，繞到側面打', (f, t) => t > 5], ['frost', (f) => f.foes.some((e) => D.FO[e.ty] === 'frost'), '冷凍機的子彈會讓你變慢，打倒後會留下冰', (f, t) => t > 5], ['miner', (f) => f.foes.some((e) => D.FO[e.ty] === 'miner'), '佈雷機會沿路放地雷，靠近才會引爆', (f, t) => t > 5], ['phase', (f) => f.foes.some((e) => D.FO[e.ty] === 'phase'), '相位機會閃到你背後，看到紅圈就走開', (f, t) => t > 5], ['aegis', (f) => f.foes.some((e) => D.FO[e.ty] === 'aegis'), '護盾機替同伴擋普通子彈，穿過力場的子彈才打得進去', (f, t) => t > 5], ['cannon', (f) => f.foes.some((e) => D.FO[e.ty] === 'cannon'), '重砲車開火前會停下來瞄準，往旁邊讓', (f, t) => t > 5],
    ['dist', (f) => f.players[me].dist >= 50, '失真過 50：傷害提高，但手會抖。到 100 會失控', (f, t) => t > 6], ['turret', (f) => f.turrets.some((u) => u.own < 0 && Math.hypot(u.x - f.players[me].x, u.y - f.players[me].y) < 420), '靠近砲塔按住 F，可以駭過來用', (f, t) => t > 5],
  ];
  let fightT = 0; function hints(f, dt) { const p = f.players[me]; if (!p) return; if (meta.kind === 'lab') { $('#hint').hidden = true; return; } fightT = meta.phase === 'fight' ? fightT + dt : 0; if (hint) { hint.t += dt; if (hint.t > 1.4 && hint.h[3](f, hint.t)) hint = null; } if (!hint || HINTS.indexOf(hint.h) > 3) for (const q of HINTS.slice(0, hint ? 4 : 99)) if (!seen[q[0]] && q[1](f, fightT)) { seen[q[0]] = 1; store.set('seen', seen); hint = { h: q, t: 0 }; break; } const e = $('#hint'); e.hidden = !hint; if (hint) put(e, kt(hint.h[2])); }

  /* ---------- 選牌、委託、診所 ---------- */
  const mine = () => meta.players[me];
  const waitRow = (done) => `<div class="who2">${meta.players.map((p) => `<span class="${done(p) ? '' : 'w'}" style="--c:${C[p.idx]}">${h(p.name)}${done(p) ? ' 好了' : ' 選擇中'}</span>`).join('')}</div>`;
  const pips = (n) => `<em class="pp">${[1, 2, 3, 4, 5].map((i) => `<u class="${i <= n ? 'on' : ''}"></u>`).join('')}</em>`;
  function route() { const N = { alley: '巷', temple: '市', dock: '塢', power: '電', tower: '塔', god: '？', fog: '？' }; return `<div class="route">${meta.route.map((r, i) => `<i class="${i < meta.stage + (meta.phase === 'fight' ? 0 : 1) ? 'ok' : ''} ${i === meta.stage + 1 ? 'nx' : ''} ${(N[r] && r !== 'god') || (r === 'fog') ? '' : 'g'}">${N[r] || D.BOSSES[r].name[0]}</i>`).join('')}</div>`; }
  function rack(p, o) { // 技能與插槽；預設點兩個插槽互換。o.rep：正在選要換掉哪個技能；o.shop：診所
    o = o || {}; return `<div class="rack">${p.skills.map((s, i) => `<div class="rk ${o.rep ? 'can' : ''}" ${o.rep ? `data-rep="${i}"` : ''}><div class="n"><i>${ic(s.id)}</i>${D.SKILLS[s.id].name}<small>${D.SKILLS[s.id].type === 'field' ? '力場' : '發射'}</small></div><div class="so">${s.chips.map((c, j) => `<div><button class="sk ${c ? 'f' : ''} ${c && c[1] >= D.MAXLV ? 'aw' : ''} ${sel && sel.s === i && sel.c === j ? 'sel' : ''}" data-s="${i}" data-c="${j}" ${o.rep ? 'disabled' : ''} style="${c ? '--k:' + D.CHIPS[c[0]].c : ''}" title="${c ? D.CHIPS[c[0]].fx(c[1]) + (c[1] >= D.MAXLV ? '　' + D.CHIPS[c[0]].aw : '') : ''}">${c ? `<i>${ic(c[0], null, 2.2)}</i><span>${D.CHIPS[c[0]].name}<small>${LV(c)}</small></span>` : '空插槽'}</button>${o.shop && c ? `<p><button data-fg="${c[0]}" ${c[1] >= D.MAXLV || p.cred < p.fc ? 'disabled' : ''}>${c[1] >= D.MAXLV ? '滿級' : `升級 ${p.fc}`}</button><button data-ml="${i},${j}" title="拆掉換 ${15 * c[1]} 信用點">熔掉</button></p>` : ''}</div>`).join('')}</div></div>`).join('')}</div>`;
  }
  // 文字放不下就把這一塊慢慢縮小，其他地方不受影響
  function shrink(e) { e.style.removeProperty('--fs'); let k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs')) || 1; const lo = Touch.on ? 0.96 : 0.8; while (e.scrollHeight > e.clientHeight + 1 && k > lo) { k -= 0.03; e.style.setProperty('--fs', k.toFixed(2)); } }
  let skipAsk = -1; // 按過一次「都不要」的站
  function drawPhase() { paintPhase(); shrink(phaseEl); }
  function paintPhase() {
    if (!meta || meta.phase === 'fight') return; phaseEl.className = ''; const p = mine(); if (meta.phase === 'over') { drawOver(); return; }
    if (meta.phase === 'reward') {
      const o = p.offer, kd = o && o.kind, rep = kd === 'skill' && p.skills.length >= 3, ask = kd === 'skill' && !rep, wt = rep && sel && sel.id, roll = p.roll > 0 ? `<button class="btn sm" id="p-roll">重抽（剩 ${p.roll} 次）</button>` : '';
      const H = { skill: ['從殘響裡取出一項技能', rep ? (wt ? '再選要換掉哪一個。插在上面的晶片會留著' : '技能欄滿了，選了會換掉一個舊的') : Touch.tx('會放進 E 鍵') + '。技能多，流派才長得出來'], relic: ['從主機上拆下來的零件', '只能帶走一件，整輪有效'], refine: ['調校一片晶片', '選一片，直接升兩級'], fuse: [p.fuse ? '重選融合大招' : '選一個融合大招', (p.fuse ? `現在是「${D.FUSE.name(p.fuse)}」。` : '') + Touch.tx('和招牌技共用 R 鍵') + '：充滿一段放招牌技，忍到兩段全滿就放這招'] }[kd] || ['', ''];
      const rb = o && kd !== 'relic' && !(rep && p.skills.every((k) => D.BUILD[p.role][0].s.slice(0, 3).includes(k.id))) ? rec(p, kd === 'fuse' ? 'fuse' : kd === 'skill' ? 's' : 'c', o.ids) : {};
      const card = (id) => { const rc = REC(rb[o.ids.indexOf(id)]); if (kd === 'fuse') { const q = id.split('+'), own = q.map((k) => p.skills.find((s) => s.id === k)), lv = {}; own.forEach((s) => s && s.chips.forEach((c) => { if (c) lv[c[0]] = Math.max(lv[c[0]] || 0, c[1]); })); const L = Object.keys(lv), lab = own.some((s) => !s); return `<button class="fu fz ${lab ? 'lab' : ''}" data-take="${id}">${rc}<span class="two"><span class="seal rd">${ic(q[0], null, 2.1)}</span><i>＋</i><span class="seal">${ic(q[1], null, 2.1)}</span></span><h3>${D.FUSE.name(id)}${id === p.fuse ? '<small>　使用中</small>' : ''}</h3><p>${D.FUSE.desc(id)}</p><p class="foot">${L.length ? '帶入：' + L.map((k) => D.CHIPS[k].name + lv[k]).join('、') : '現在沒有晶片可以帶入'}</p>${lab ? `<p class="good">實驗配方：不用學會「${D.SKILLS[q[own[0] ? 1 : 0]].name}」也能用</p>` : ''}</button>`; } if (kd === 'skill') { const s = D.SKILLS[id]; return `<button class="fu ${s.type} ${wt === id ? 'on' : ''}" data-take="${id}">${rc}<span class="seal">${ic(id, null, 2.1)}</span><h3>${s.name}</h3><p><b>${s.type === 'field' ? '力場' : '發射'}</b>　冷卻 ${s.cd} 秒</p><p>${s.desc}</p></button>`; } if (kd === 'relic') { const r = D.RELICS[id]; return `<button class="fu" data-take="${id}"><span class="seal">${ic(id, null, 2.1)}</span><h3>${r.name}</h3><p>${r.desc}</p></button>`; } const c = D.CHIPS[id]; let lv = 0; p.skills.forEach((s) => s.chips.forEach((q) => { if (q && q[0] === id) lv = q[1]; })); const to = Math.min(D.MAXLV, lv + 2); return `<button class="fu" data-take="${id}">${rc}<span class="seal">${ic(id, null, 2.1)}</span><h3>${c.name}</h3>${pips(to)}<p>現在：${c.fx(lv)}</p><p><b>之後：</b>${c.fx(to)}</p>${to >= D.MAXLV ? `<p class="good">${c.aw}</p>` : ''}</button>`; };
      phaseEl.innerHTML = p.done || !o ? `<h2>收好了</h2><p class="sub">等隊友選完。這段時間可以重新排列晶片：點兩個插槽就會互換。</p>${rack(p)}${waitRow((q) => q.done)}` : `<h2>${H[0]}</h2><p class="sub">${H[1]}</p><div class="cards">${o.ids.map(card).join('')}</div>${rack(p, { rep: wt })}<div class="who2">${roll}<button class="btn sm" id="p-skip">${kd === 'fuse' ? (p.fuse ? '維持現在的融合' : '先不要融合') : ask && skipAsk === meta.stage ? `確定不學？之後要在診所花 ${D.LEARN} 點` : '都不要，換 35 信用點'}</button></div>`;
      const k = $('#p-skip'), r = $('#p-roll'); if (k) k.onclick = () => { if (ask && skipAsk !== meta.stage) { skipAsk = meta.stage; Snd.play('no'); drawPhase(); return; } skipAsk = -1; sel = null; send({ cmd: 'skip' }); }; if (r) r.onclick = () => { sel = null; Snd.play('card'); send({ cmd: 'roll' }); };
      phaseEl.querySelectorAll('[data-take]').forEach((b) => { b.onclick = () => { if (rep) { sel = { id: b.dataset.take }; drawPhase(); return; } Snd.play(kd === 'skill' ? 'socket' : 'lvup'); if (kd === 'fuse') Snd.play('big', { vol: 0.5 }); send({ cmd: 'take', id: b.dataset.take }); }; }); phaseEl.querySelectorAll('[data-rep]').forEach((b) => { b.onclick = () => { const id = sel.id; sel = null; Snd.play('socket'); send({ cmd: 'take', id, s: +b.dataset.rep }); }; });
    } else if (meta.phase === 'contract') {
      phaseEl.innerHTML = `${route()}<h2>選下一站</h2><p class="sub">第 ${meta.stage + 2} 站。票多的那張成立，平手就抽籤。${meta.allies.some((k) => k !== 'snitch') ? `下一台主機戰，${meta.allies.filter((k) => k !== 'snitch').map((k) => Lines.ALLY[k].name).join('、')}會來。` : ''}</p><div class="cards">${meta.offers.map((id) => { const c = D.CONTRACTS[id], v = meta.players.filter((q) => q.voted === id), w = meta.paths && meta.paths[id]; if (w) return `<button class="fu sh way ${p.voted === id ? 'on' : ''}" data-vote="${id}"><h3>${D.LAND[w.m].name}</h3><p class="evt" style="--c:${w.ev ? D.EVENT[w.ev].c : '#7ee08a'}"><b>${w.ev ? D.EVENT[w.ev].name : '一切平靜'}</b>${w.ev ? D.EVENT[w.ev].d : '沒有突發狀況'}</p><p class="frk">${w.f.map((k) => `<span style="--c:${D.FORKS[k].c}"><b>${D.FORKS[k].name}</b>${D.FORKS[k].desc}</span>`).join('')}</p><p class="ctr"><b>${c.name}</b>${c.bad}<br><span class="good">${c.good}</span></p><p class="foot">${v.map((q) => h(q.name)).join('、') || '　'}</p></button>`; return `<button class="fu sh ${p.voted === id ? 'on' : ''}" data-vote="${id}"><h3>${c.name}</h3><p><b>條件</b><br>${c.bad}</p><p><b>報酬</b><br><span class="good">${c.good}</span></p><p class="foot">${v.map((q) => h(q.name)).join('、') || '　'}</p></button>`; }).join('')}</div>${rack(p)}${waitRow((q) => q.bot || q.voted)}`;
      phaseEl.querySelectorAll('[data-vote]').forEach((b) => { b.onclick = () => { Snd.play('sign', { vol: 0.6 }); send({ cmd: 'vote', id: b.dataset.vote }); }; });
    } else if (meta.phase === 'shop') {
      const organ = Math.round(D.ROLES[p.role].hp * 0.15), LS = p.learn && D.SKILLS[p.learn], full3 = p.skills.length >= 3, swap = LS && full3 && sel && sel.learn && p.cred >= D.LEARN;
      const learn = !LS ? '' : `<button class="fu learn ${LS.type} ${swap ? 'on' : ''}" id="h-learn" ${p.cred < D.LEARN ? 'disabled' : ''}><span class="hd"><span class="seal">${ic(p.learn, null, 2.1)}</span><h3>${LS.name}</h3></span><p><b>${full3 ? '換技能' : Touch.tx('學會後放進 E 鍵')}</b>　${LS.type === 'field' ? '力場' : '發射'}，冷卻 ${LS.cd} 秒</p><p>${LS.desc}</p><p class="foot">${D.LEARN} 信用點　<small>${full3 ? '晶片會留著' : '技能'}</small></p></button>`;
      phaseEl.innerHTML = `<h2>地下診所</h2><p class="sub">信用點 <b class="cr">${p.cred}</b>　血量 ${p.hp} / ${p.maxHp}　基礎失真 ${p.floor}</p><div class="shop" style="--n:${Math.max(3, (p.shop || []).length + (LS ? 1 : 0))}">${(p.shop || []).map((id) => { const I = D.IMPLANTS[id]; return `<button class="fu" data-imp="${id}" ${p.cred < I.cost ? 'disabled' : ''}><span class="hd"><span class="seal">${ic(id, null, 2.1)}</span><h3>${I.name}</h3></span><p>${I.desc}</p><p class="foot">${I.cost} 信用點　<small>${I.part}${I.load ? `，失真 +${I.load}` : ''}</small></p></button>`; }).join('') || (learn ? '' : '<p class="sub" style="grid-column:1/-1">義體都裝完了</p>')}${learn}</div>${swap ? '<p class="sub pickone">選下面要換掉的技能，再點一次卡片可以取消</p>' : ''}<div class="svc"><button class="btn sm" id="h-heal" ${p.cred < 30 || p.hp >= p.maxHp ? 'disabled' : ''}>治療 45%（30 點）</button><button class="btn sm" id="h-org" ${p.organ >= 3 ? 'disabled' : ''}>賣器官：血量上限 -${organ}，得 60 點</button></div><div class="svc ov">${p.full ? ['hp', 'spd'].map((k) => { const n = p.over[k], M = D.OVER.max; return `<button class="btn sm" data-ov="${k}" ${n >= M || p.cred < D.OVER.cost ? 'disabled' : ''}><b>${D.OVER[k].name}</b>　${D.OVER[k].desc}<em>${Array.from({ length: M }, (_, i) => `<u class="${i < n ? 'on' : ''}"></u>`).join('')}</em>${n >= M ? '滿級' : D.OVER.cost + ' 點'}</button>`; }).join('') : `<p>身上的晶片全部升到 ${D.MAXLV} 級後，可以花 ${D.OVER.cost} 點加購血量上限或移動速度</p>`}</div>${rack(p, swap ? { rep: 1 } : { shop: 1 })}<div class="who2"><button class="btn ${p.done ? 'on' : 'main'}" id="h-done">${p.done ? '準備好了，等隊友' : '離開診所'}</button>${meta.players.filter((q) => q.idx !== me && !q.done).map((q) => `<span class="w" style="--c:${C[q.idx]}">${h(q.name)} 還在看</span>`).join('')}</div>`;
      const on = (id, c, s) => { const e = $(id); if (e) e.onclick = () => { if (s) Snd.play(s); send(c); }; }; { const e = $('#h-learn'); if (e) e.onclick = () => { if (full3) { sel = sel && sel.learn ? null : { learn: 1 }; Snd.play('card'); drawPhase(); return; } Snd.play('socket'); send({ cmd: 'learn', id: p.learn }); }; } phaseEl.querySelectorAll('[data-rep]').forEach((b) => { b.onclick = () => { sel = null; Snd.play('socket'); send({ cmd: 'learn', id: p.learn, s: +b.dataset.rep }); }; }); on('#h-heal', { cmd: 'heal' }, 'revive'); on('#h-org', { cmd: 'organ' }, 'no'); on('#h-done', { cmd: 'done' }, 'ready'); phaseEl.querySelectorAll('[data-ov]').forEach((b) => { b.onclick = () => { Snd.play('lvup'); send({ cmd: 'over', id: b.dataset.ov }); }; }); phaseEl.querySelectorAll('[data-imp]').forEach((b) => { b.onclick = () => { Snd.play('buy'); send({ cmd: 'imp', id: b.dataset.imp }); }; });
      phaseEl.querySelectorAll('[data-fg]').forEach((b) => { b.onclick = () => { Snd.play('lvup'); send({ cmd: 'forge', id: b.dataset.fg }); }; }); phaseEl.querySelectorAll('[data-ml]').forEach((b) => { b.onclick = () => { const [s, c] = b.dataset.ml.split(',').map(Number); sel = null; Snd.play('coin'); send({ cmd: 'melt', s, c }); }; });
    }
    phaseEl.querySelectorAll('.sk').forEach((b) => { b.onclick = () => { const s = +b.dataset.s, c = +b.dataset.c; if (sel && sel.s != null) { const a = sel; sel = null; if (a.s !== s || a.c !== c) { Snd.play('socket'); send({ cmd: 'swap', s: a.s, c: a.c, s2: s, c2: c }); } else drawPhase(); } else { sel = { s, c }; drawPhase(); } }; });
  }

  /* ---------- 排行榜 ---------- */
  let rk = null, bd = { kind: 'solo', diff: 'normal' }; const BK = { solo: '單人榜', team: '多人榜' };
  function startRank() { // 只在通關時算一次；續玩的場次時間是累計的
    rk = { team: 0 }; if (meta.over !== 'win' || !world) return; const H = world.players.filter((p) => !p.bot), kind = meta.kind === 'solo' ? 'solo' : meta.kind === 'co' && H.length > 1 ? 'team' : ''; if (!kind) return;
    Object.assign(rk, { kind, diff: meta.diff, e: { n: H.map((p) => p.name), r: H.map((p) => p.role), a: world.players.length - H.length, t: Math.max(1, Math.round(world.secs * 10)) } }); rk.old = Board.best(kind, meta.diff); rk.pb = Board.beat(kind, meta.diff, rk.e.t); sendRank();
  }
  async function sendRank() { const q = rk; if (!Board.on || !Cloud.user) { q.st = 'login'; drawRank(); return; } q.st = 'send'; drawRank(); try { q.res = await Board.submit(q.kind, q.diff, q.e); q.st = 'ok'; if (host && q.kind === 'team' && q.res.better) host.all({ k: 'rank', n: q.res.rank }); } catch (e) { console.warn('排行榜', e.code || e.message); q.st = 'err'; } drawRank(); }
  function drawRank() {
    const e = $('#rk'); if (!e || !rk || !meta || meta.phase !== 'over') return; e.hidden = meta.over !== 'win'; if (e.hidden) return; if (!rk.kind) { e.innerHTML = mode === 'client' && meta.kind === 'co' ? (rk.team ? `<b>多人榜第 ${rk.team} 名</b>` : '<span>隊伍成績由房主上傳排行榜</span>') : `<span>${meta.kind === 'ai' ? '帶 AI 的場次不列入排行榜，想上榜就打 SOLO 模式' : '兩位以上的真人一起通關，才會列入多人榜'}</span>`; return; }
    const s = rk.res; e.innerHTML = `<b>${Board.show(rk.e.t)}</b><span>${rk.pb ? (rk.old ? `個人新紀錄，快了 ${Board.show(rk.old - rk.e.t)}` : '第一筆個人紀錄') : `個人最佳 ${Board.show(rk.old)}`}</span>` + (rk.st === 'ok' ? (s.rank && s.better ? `<strong>${BK[rk.kind]}第 ${s.rank} 名</strong>` : s.better ? `<strong>已上傳，目前在前 ${Board.TOP} 名外</strong>` : `<span>榜上保留較快的 ${Board.show(s.best)}</span>`) : rk.st === 'send' ? '<span>正在上傳排行榜…</span>' : rk.st === 'err' ? '<button class="btn sm" id="rk-go">上傳失敗，再試一次</button>' : Board.on ? '<button class="btn sm" id="rk-go">登入 Google 上榜</button>' : ''); const b = $('#rk-go'); if (b) b.onclick = async () => { if (!Cloud.user) { const w = await Cloud.login(); if (w) toast(w); if (!Cloud.user) return; } sendRank(); };
  }
  $('#b-board').onclick = () => { bd.diff = Save.has('d:' + diff) ? diff : 'normal'; show('board'); drawBoard(); }; $('#d-back').onclick = () => goTitle('');
  async function drawBoard(force) {
    const { kind, diff: d } = bd, tab = (o, cur, k) => Object.keys(o).map((x) => `<button class="btn sm ${x === cur ? 'on' : ''}" data-${k}="${x}">${o[x].name || o[x]}</button>`).join('');
    $('#d-kind').innerHTML = tab(BK, kind, 'k'); $('#d-diff').innerHTML = tab(D.DIFF, d, 'd'); $('#d-kind').querySelectorAll('button').forEach((b) => { b.onclick = () => { bd.kind = b.dataset.k; drawBoard(); }; }); $('#d-diff').querySelectorAll('button').forEach((b) => { b.onclick = () => { bd.diff = b.dataset.d; drawBoard(); }; });
    const list = $('#board'), foot = $('#d-foot'), same = () => screen === 'board' && bd.kind === kind && bd.diff === d, pb = Board.best(kind, d), here = `這台裝置最佳　<b>${pb ? Board.show(pb) : '還沒有紀錄'}</b>`; foot.innerHTML = `<span>${here}</span>`;
    if (!Board.on) { list.innerHTML = '<p class="none">排行榜要在網頁版才看得到。</p>'; return; } list.innerHTML = '<p class="none">讀取中…</p>'; let l, m = null; try { [l, m] = await Promise.all([Board.top(kind, d, force), Board.mine(kind, d).catch(() => null)]); } catch { if (same()) { list.innerHTML = '<p class="none">現在讀不到排行榜，檢查網路後再試一次。<br><button class="btn" id="d-re">重新讀取</button></p>'; $('#d-re').onclick = () => drawBoard(true); } return; } if (!same()) return;
    const uid = Cloud.user && Cloud.user.uid; list.innerHTML = l.length ? l.map((x, i) => `<div class="bd ${x.id === uid ? 'me' : ''} ${i < 3 ? 'top' : ''}"><u>${i + 1}</u><span class="who3">${x.n.map((n, j) => `<span><i style="background-image:url(img/${x.r[j]}.webp)" title="${D.ROLES[x.r[j]].name}"></i>${h(n)}</span>`).join('')}${x.a ? `<small>＋${x.a} 位 AI</small>` : ''}</span><b>${Board.show(x.t)}</b><small>${x.at ? `${x.at.getFullYear()}.${x.at.getMonth() + 1}.${x.at.getDate()}` : ''}<br>v${x.v}</small></div>`).join('') : `<p class="none">${D.DIFF[d].name}難度還沒有人${kind === 'solo' ? '一個人' : '組隊'}通關。</p>`;
    foot.innerHTML = `<span>${here}</span>` + (uid ? `<span>${m ? `榜上紀錄　<b>${Board.show(m.t)}</b>` : '你在這張榜還沒有紀錄'}</span>${m ? '<button class="btn sm" id="d-del">移除我的紀錄</button>' : ''}` : '<span>登入 Google 後通關就會自動上榜</span>'); const x = $('#d-del'); if (x) x.onclick = async () => { if (!x.dataset.sure) { x.dataset.sure = 1; x.textContent = '確定移除？'; return; } x.disabled = true; try { await Board.remove(kind, d); toast('已從排行榜移除'); } catch { toast('沒有移除成功，稍後再試'); } if (same()) drawBoard(true); };
  }

  /* ---------- 結算與測試回報 ---------- */
  const QS = [['world', '新設定夠不夠賽博龐克？'], ['route', '往前推進和岔路，好不好玩？'], ['grow', '晶片升到後期，爽不爽？'], ['boss', '主機打起來如何？'], ['story', '劇情會想知道後續嗎？'], ['again', '會不會想再打一輪？']];
  function drawOver() {
    const P = meta.players, sum = (k) => P.reduce((a, p) => a + p.s[k], 0), f = (n) => Math.round(n).toLocaleString('en-US'), dmg = sum('dmg') || 1, win = meta.over === 'win', B = Save.bank, best = Math.max(...P.map((p) => p.s.maxPass));
    phaseEl.className = 'fin';
    phaseEl.innerHTML = `<h2>${win ? D.BOSSES[meta.beaten[meta.beaten.length - 1]].name + '已關機' : '全隊斷線'}</h2><p class="sub">${win ? '沉港安靜了一個晚上。備援系統會在天亮前上線。' : `倒在第 ${meta.stage + 1} 站：${h(meta.sname)}。阿零把你們拖了出來，碎片都還在。`}　${D.DIFF[meta.diff].name}難度，實際戰鬥 ${Math.floor(meta.secs / 60)} 分 ${meta.secs % 60} 秒</p><div class="res"><div class="facts"><div class="inc">得到資料碎片<b>+${B ? B.got : 0}</b></div><div>一發子彈最多穿過<b>${best} 座力場</b></div><div>借用隊友力場<b>${f(sum('mate'))} 次</b></div><div>覺醒的晶片<b>${P.reduce((a, p) => a + p.s.lv5, 0)} 片</b></div></div><div class="rkb" id="rk" hidden></div>${earned.length ? `<div class="newu"><b>新解鎖</b>${[...new Set(earned)].slice(0, 6).map((u) => `<span>${D.unlockName(u)}</span>`).join('')}${earned.length > 6 ? `<span>還有 ${earned.length - 6} 項</span>` : ''}</div>` : ''}
    <table><tr><th>拆線人</th><th>傷害</th><th>擊倒</th><th>借用力場</th><th>力場被借用</th><th>失控</th><th>拉回／扶起</th><th>倒地</th></tr>${P.map((p) => `<tr style="--c:${C[p.idx]}"><td>${h(p.name)}　${D.ROLES[p.role].name}</td><td>${f(p.s.dmg * 10)}</td><td>${p.s.kill}</td><td>${f(p.s.mate)}</td><td>${f(p.s.given)}</td><td>${p.s.ramp}</td><td>${p.s.save}／${p.s.revive}</td><td>${p.s.down}</td></tr>`).join('')}</table>
    <div class="rate">${QS.map((q) => `<div class="q">${q[1]}<span>${[1, 2, 3, 4, 5].map((n) => `<button data-q="${q[0]}" data-n="${n}" class="${rate[q[0]] === n ? 'on' : ''}" aria-label="${n} 分">${n}</button>`).join('')}</span></div>`).join('')}<input type="text" id="r-note" maxlength="200" placeholder="最無聊或最煩的是哪一段？（選填）" aria-label="補充意見" value="${h(rate.note || '')}"></div></div>
    <div class="who2"><button class="btn main" id="r-copy">複製測試回報</button>${mode === 'client' ? '<span style="--c:var(--soft)">等房主決定要不要再來一輪</span>' : '<button class="btn" id="r-again">回大廳再來一輪</button>'}<button class="btn" id="r-out">離開，去黑市工坊</button></div>`;
    if (!rk) startRank(); drawRank();
    phaseEl.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { rate[b.dataset.q] = +b.dataset.n; phaseEl.querySelectorAll(`[data-q=${b.dataset.q}]`).forEach((x) => x.classList.toggle('on', x === b)); Snd.play('card', { vol: 0.4 }); }; }); $('#r-note').oninput = (e) => { rate.note = e.target.value; };
    $('#r-copy').onclick = async () => { const t = `《殘響協定》回報 v${D.VERSION}\n難度：${D.DIFF[meta.diff].name}\n結果：${win ? '通關' : '第 ' + (meta.stage + 1) + ' 站失敗（' + meta.sname + '）'}，${meta.secs} 秒，${P.length} 人（真人 ${P.filter((p) => !p.bot).length}）\n打倒：${meta.beaten.map((b) => D.BOSSES[b].name).join('、') || '無'}\n${QS.map((q) => q[1] + ' ' + (rate[q[0]] || '未填') + '/5').join('\n')}\n意見：${rate.note || '無'}\n帶晶片傷害 ${Math.round((sum('printed') / dmg) * 100)}%，借用隊友力場 ${sum('mate')}，最多穿過 ${best} 座，失控 ${sum('ramp')}，拉回 ${sum('save')}，反應 ${sum('react')}，招牌技 ${sum('ults')}（融合 ${sum('fus')}）\n${P.map((p) => `${D.ROLES[p.role].name}${p.bot ? '(AI)' : ''}：傷害 ${Math.round(p.s.dmg * 10)}，倒地 ${p.s.down}，${p.fuse ? '融合「' + D.FUSE.name(p.fuse) + '」' + p.s.fus + ' 次，' : ''}${p.skills.map((s) => D.SKILLS[s.id].name + '[' + s.chips.filter(Boolean).map((c) => D.CHIPS[c[0]].name + c[1]).join('+') + ']').join(' ')}`).join('\n')}\n永久強化 ${Save.spent()} 碎片，出勤 ${Save.d.runs} 次`; toast((await copy(t)) ? '已複製，貼給我就能調整' : '複製失敗'); };
    const ag = $('#r-again'); if (ag) ag.onclick = () => { world = null; meta = null; lobby.seats.forEach((s) => { s.ready = s.bot; }); show('lobby'); Snd.bgm('menu'); pushLobby(); }; $('#r-out').onclick = () => { leave(); show('altar'); drawAltar(); };
  }

  /* ---------- 繪製 ---------- */
  let lt = performance.now();
  function hostFrame() {
    const w = world; for (const e of w.foes) e.hpr = Math.max(0, e.hp / e.max); for (const f of w.fields) f.tr = f.t / f.T; for (const t of w.tels) t.q = t.t / t.dur; for (const u of w.turrets) u.q = u.t / 14; for (const p of w.players) p.cds = p.skills.map((s) => s.cd / s.max); for (const l of w.links) { l.eid = l.e.id; l.q = l.t / l.T; } for (const q of w.pulls) q.q = q.t / q.T; for (const h of w.haz) h.q = h.t / h.T; for (const s of w.shots) if (s.fz) s.lf = S.clamp(s.life / s.max, 0, 1);
    return { job: Net.jobOf(w), cart: w.cart, players: w.players, foes: w.foes, shots: w.shots, bul: w.bul, fields: w.fields, tels: w.tels, beams: w.beams, turrets: w.turrets, links: w.links, waves: w.waves, drops: w.drops, pulls: w.pulls, haz: w.haz, traps: w.traps, hint: w.hint, st: w.t, exitT: w.exitT, wave: w.room && w.room.waves ? [w.room.wave, w.room.waves.length] : [0, 0] };
  }
  // 手機太燙或太慢時自動降一級畫質
  let slow = 0, slowN = 0; function quality(dt) { if (screen !== 'game' || meta.phase !== 'fight') return; slowN++; if (dt > 0.03) slow++; if (slowN < 240) return; if (slow > 130 && set.q > 0) { set.q--; applySet(); toast('畫面有點卡，已調低畫質。可以在設定改回來'); } slow = slowN = 0; }
  function render(now) {
    const dt = Math.min(0.05, (now - lt) / 1000); lt = now; requestAnimationFrame(render); if (!meta || (screen !== 'game' && screen !== 'phase')) return; const E = env(); if (!E || (mode === 'client' && E.rev !== meta.env)) return;
    const f = world ? hostFrame() : interp(); if (!f || !f.players[me]) return; if (screen === 'phase' && mode === 'client') return; if (mode === 'client') predict(f, dt); const tm = Touch.on ? Touch.frame(f, view) : null; view.draw(f, meta, E, me, paused && mode === 'solo' ? 0 : dt, screen === 'game' ? (Touch.on ? tm : mouse) : null); if (Touch.on) quality(dt); if (screen === 'game') { hud(f); hints(f, dt); } else $('#hint').hidden = true;
  }
  async function boot() {
    applySet(); const img = (n) => new Promise((ok) => { const i = new Image(); i.onload = i.onerror = ok; i.src = 'img/' + n + '.webp'; });
    await Promise.race([Promise.all([...['title', 's1', ...D.RO].map(img), ...(document.fonts ? ['900 40px "NDisp TC"', '500 20px "NS TC"', '700 20px "NS TC"', '600 20px "Chakra Petch"'].map((f) => document.fonts.load(f, '殘響7').catch(() => {})) : [])]), new Promise((r) => setTimeout(r, 8000))]); Object.keys(D.BOSSES).forEach(img);
    view = new window.View($('#game')); fit(); applySet(); goTitle(''); requestAnimationFrame(render); const c = location.hash.slice(1).toUpperCase(); if (/^[A-Z0-9]{5}$/.test(c)) { codeEl.value = c; msg('輸入名字後按「加入」'); }
  }
  if (/^(localhost|127\.0\.0\.1|)$/.test(location.hostname)) window.__echo = { get world() { return world; }, get meta() { return meta; }, get env() { return env(); }, get me() { return me; }, get mode() { return mode; }, get snaps() { return snaps; }, get pred() { return pred; }, get rtt() { return rtt; }, get host() { return host; }, get lobby() { return lobby; }, view: () => view, mouse, start: startGame, draw: drawLobby }; // 除錯與自動測試用
  boot();
  Cloud.start({ ask: askSave, change: () => { if ($('#s-title').classList.contains('on')) drawTitle(); } });
})();
