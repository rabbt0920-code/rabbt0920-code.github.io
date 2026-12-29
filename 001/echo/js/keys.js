/* 按鍵：鍵盤滑鼠和手把的對應、改按鍵、手把操作選單。畫面上寫的按鍵名稱都從這裡拿。 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s), KEY = 'echo2.keys';
  const ACT = [ // 代號、名稱、鍵盤滑鼠預設、手把預設（標準配置的按鈕編號）
    ['up', '往上', 'KeyW'], ['down', '往下', 'KeyS'], ['left', '往左', 'KeyA'], ['right', '往右', 'KeyD'],
    ['fire', '開火', 'M0', 7], ['s1', '技能一', 'M2', 6], ['s2', '技能二', 'KeyQ', 4], ['s3', '技能三', 'KeyE', 5], ['ult', '招牌技', 'KeyR', 3], ['dash', '衝刺', 'Space', 0], ['use', '互動（按住）', 'KeyF', 2],
    ['p1', '選第一張', 'Digit1', 14], ['p2', '選第二張', 'Digit2', 12], ['p3', '選第三張', 'Digit3', 15], ['roll', '重抽', 'KeyT', 8],
  ];
  const ALT = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', ShiftLeft: 'dash', Numpad1: 'p1', Numpad2: 'p2', Numpad3: 'p3' }; // 備用鍵，被改去做別的事就讓開
  const PN = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', '檢視鍵', '選單鍵', '左搖桿鈕', '右搖桿鈕', '十字上', '十字下', '十字左', '十字右', '主頁鍵'];
  const base = () => { const k = {}, p = {}; for (const a of ACT) { k[a[0]] = a[2]; if (a[3] != null) p[a[0]] = a[3]; } return { k, p }; }, okKey = (c) => typeof c === 'string' && (/^M[0-4]$/.test(c) || (/^[A-Za-z0-9]{1,20}$/.test(c) && !/^(Escape|Control|Meta)/.test(c)));
  let B = base(), map = {}, padMap = {};
  try { const o = JSON.parse(localStorage.getItem(KEY)); if (o) for (const a of ACT) { if (okKey(o.k && o.k[a[0]])) B.k[a[0]] = o.k[a[0]]; const n = o.p && o.p[a[0]]; if (a[3] != null && Number.isInteger(n) && n >= 0 && n < 17 && n !== 9) B.p[a[0]] = n; } } catch { /* 無痕模式 */ }
  function index() { map = Object.assign({}, ALT); for (const a in B.k) map[B.k[a]] = a; padMap = {}; for (const a in B.p) padMap[B.p[a]] = a; }
  function save() { index(); try { localStorage.setItem(KEY, JSON.stringify(B)); } catch { /* 無痕模式 */ } if (H) H.changed(); }
  index();
  const NAME = { M0: '左鍵', M1: '中鍵', M2: '右鍵', M3: '側鍵 1', M4: '側鍵 2', Space: '空白鍵', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', CapsLock: 'Caps', Backspace: '退格' };
  const kn = (c) => NAME[c] || String(c).replace(/^Key|^Digit/, '').replace(/^Numpad/, '數字'), label = (a) => (on ? (B.p[a] != null ? PN[B.p[a]] : '') : kn(B.k[a]));
  /* 文字裡的預設按鍵換成現在的按鍵 */
  function tx(s) {
    const move = ['up', 'left', 'down', 'right'].map((a) => kn(B.k[a])), mv = move.join('') === 'WASD' ? 'WASD' : move.join('、'), L = label, P = [L('p1'), L('p2'), L('p3')].join('、');
    return s.replace(/WASD 移動|方向鍵還能|滑鼠瞄準|左鍵|空白鍵|右鍵、Q、E|1、2、3|按住 F|F 互動|按 Q|按 R|：R|R 鍵|T 重抽|Esc 選單/g, (m) => ({ 'WASD 移動': (on ? '左搖桿' : mv) + ' 移動', 方向鍵還能: on ? '左搖桿還能' : m, 滑鼠瞄準: on ? '右搖桿瞄準' : m, 左鍵: L('fire'), 空白鍵: L('dash'), '右鍵、Q、E': [L('s1'), L('s2'), L('s3')].join('、'), '1、2、3': P, '按住 F': '按住 ' + L('use'), 'F 互動': L('use') + ' 互動', '按 Q': '按 ' + L('s2'), '按 R': '按 ' + L('ult'), '：R': '：' + L('ult'), 'R 鍵': L('ult') + ' 鍵', 'T 重抽': L('roll') + ' 重抽', 'Esc 選單': (on ? '選單鍵' : 'Esc') + ' 選單' })[m]);
  }

  /* ---------- 手把 ---------- */
  let H = null, on = false, prev = [], dir = { x: 1, y: 0, m: 0.6 }, mv = { x: 0, y: 0 }, held = {}, rep = 0, last = '', wait = null, mark = null;
  const dz = (x, y, d) => { const l = Math.hypot(x, y); if (l < d) return { x: 0, y: 0, l: 0 }; const k = Math.min(1, (l - d) / (0.95 - d)); return { x: (x / l) * k, y: (y / l) * k, l: k }; };
  function set(v) { if (on === v) return; on = v; document.documentElement.classList.toggle('pad', v); if (!v) { unmark(); held = {}; mv = { x: 0, y: 0 }; } if (H) H.changed(); }
  function pads() { try { return [...navigator.getGamepads()].filter((g) => g && g.connected && g.buttons.length > 9); } catch { return []; } }
  function poll(dt) { // 每一格問一次手把。回傳 true 表示正在用手把
    const L = pads(); if (!L.length) { if (on) set(false); prev = []; return false; }
    const g = L.find((p) => p.buttons.some((b) => b.pressed) || p.axes.slice(0, 4).some((v) => Math.abs(v) > 0.35)) || L[0], b = g.buttons.slice(0, 17).map((q) => q.pressed || q.value > 0.35), hit = b.map((v, i) => v && !prev[i]); prev = b;
    const l = dz(g.axes[0] || 0, g.axes[1] || 0, 0.18), r = dz(g.axes[2] || 0, g.axes[3] || 0, 0.22); if (hit.includes(true) || l.l > 0.25 || r.l > 0.25) set(true); if (!on || !H) return false;
    if (wait && wait.pad) { const i = hit.indexOf(true); if (i >= 0) { const w = wait; wait = null; if (i !== 9) bind('p', w.a, i); w.done(); } return true; }
    if (!H.live()) { held = {}; mv = { x: 0, y: 0 }; ui(hit, b, l, r, dt); return true; }
    unmark(); mv = l; if (r.l) dir = { x: r.x / r.l, y: r.y / r.l, m: r.l }; else if (l.l > 0.3 && !held.fire) dir = { x: l.x / l.l, y: l.y / l.l, m: 0.6 };
    held = {}; for (const i in padMap) if (b[i]) held[padMap[i]] = 1; hit.forEach((v, i) => { if (v) { if (i === 9) H.menu(); else if (padMap[i]) H.press(padMap[i]); } }); return true;
  }
  // 選單：十字鍵或左搖桿移動，A 確定，B 返回，右搖桿捲動
  const layer = () => ($('#s-story') && !$('#s-story').hidden ? $('#s-story') : $('#veil').classList.contains('on') ? $('#modal') : document.querySelector('.screen.on')), seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden'; };
  const list = () => { const y = layer(); return y ? [...y.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea,select')].filter(seen) : []; };
  function unmark() { if (mark) mark.classList.remove('pf'); mark = null; }
  function focus(e) { unmark(); mark = e; if (e) { e.classList.add('pf'); e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
  function go(dx, dy) {
    const L = list(); if (!L.length) return; if (!mark || !L.includes(mark)) { focus(L.find((e) => e.matches('[data-focus],.main')) || L[0]); return; } if (mark.type === 'range' && dx) { mark.value = +mark.value + dx * (+mark.step || 0.05); mark.dispatchEvent(new Event('input')); return; }
    const a = mark.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let best = null, bs = 1e9; for (const e of L) { if (e === mark) continue; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, f = dx ? (dx > 0 ? r.left - a.right : a.left - r.right) : dy > 0 ? r.top - a.bottom : a.top - r.bottom; if ((dx ? (x - ax) * dx : (y - ay) * dy) <= 4) continue; const o = dx ? Math.max(0, r.top - a.bottom, a.top - r.bottom) : Math.max(0, r.left - a.right, a.left - r.right), c = dx ? Math.abs(y - ay) : Math.abs(x - ax), v = Math.max(0, f) + o * 3 + c * 0.35; if (v < bs) { bs = v; best = e; } } if (best) focus(best);
  }
  function ui(hit, b, l, r, dt) {
    if (mark && (!mark.isConnected || !seen(mark))) unmark(); if (hit[1] || hit[9]) { H.back(); return; } if (hit[0]) { const L = list(); if (!mark || !L.includes(mark)) { focus(L.find((e) => e.matches('[data-focus],.main')) || L[0]); if (!L.length) return; } if (mark) mark.click(); return; }
    const d = b[12] || l.y < -0.6 ? 'u' : b[13] || l.y > 0.6 ? 'd' : b[14] || l.x < -0.6 ? 'l' : b[15] || l.x > 0.6 ? 'r' : ''; if (d !== last) { last = d; rep = 0.36; if (d) go(d === 'l' ? -1 : d === 'r' ? 1 : 0, d === 'u' ? -1 : d === 'd' ? 1 : 0); } else if (d && (rep -= dt) <= 0) { rep = 0.12; go(d === 'l' ? -1 : d === 'r' ? 1 : 0, d === 'u' ? -1 : d === 'd' ? 1 : 0); }
    if (Math.abs(r.y) > 0.2) { const y = layer(), s = y && [y, ...y.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)); if (s) s.scrollTop += r.y * 900 * dt; }
  }

  /* ---------- 改按鍵 ---------- */
  function bind(t, a, v) { const o = Object.keys(B[t]).find((q) => q !== a && B[t][q] === v); if (o) B[t][o] = B[t][a]; B[t][a] = v; save(); } // 撞到別的動作就互換
  function pane(open, back) {
    let tab = on || document.documentElement.classList.contains('touch') ? 'p' : 'k'; const draw = () => {
      const c = (t) => ACT.filter((a) => t === 'k' || a[3] != null).map((a) => `<div class="kb"><span>${a[1]}</span><button class="btn sm" data-a="${a[0]}">${t === 'k' ? kn(B.k[a[0]]) : PN[B.p[a[0]]]}</button></div>`).join('');
      open(`<h2>按鍵設定</h2><div class="opt"><span class="seg"><button class="btn sm ${tab === 'k' ? 'on' : ''}" data-tab="k">鍵盤滑鼠</button><button class="btn sm ${tab === 'p' ? 'on' : ''}" data-tab="p">手把</button></span></div><div class="kbs">${c(tab)}</div><p class="keys">${tab === 'k' ? '點一下按鈕，再按新的按鍵或滑鼠鍵。Esc 取消。方向鍵和左 Shift 也能移動、衝刺。' : pads().length ? '左搖桿移動，右搖桿瞄準，選單鍵暫停。點一下按鈕，再按手把上的新按鈕。' : '接上手把後按任意鍵就會啟用，選單也能用手把操作。左搖桿移動，右搖桿瞄準。'}</p><div class="row"><button class="btn" id="kb-re">全部還原</button><button class="btn main" id="kb-ok" data-focus>完成</button></div>`, () => { wait = null; back(); });
      const M = $('#modal'); M.querySelectorAll('[data-tab]').forEach((e) => { e.onclick = () => { wait = null; tab = e.dataset.tab; draw(); }; }); $('#kb-re').onclick = () => { const d = base(); B[tab] = d[tab]; save(); draw(); }; $('#kb-ok').onclick = () => { wait = null; H.back(); };
      M.querySelectorAll('[data-a]').forEach((e) => { e.onclick = () => { if (wait) return; if (tab === 'p' && !pads().length) { H.say('先接上手把，再按一下手把上的任意鍵'); return; } e.classList.add('on'); e.textContent = tab === 'k' ? '按新的按鍵…' : '按手把按鈕…'; setTimeout(() => { wait = { a: e.dataset.a, pad: tab === 'p', done: draw }; }, 60); }; });
    }; draw();
  }
  const grab = (c, e) => { if (!wait || wait.pad) { if (wait && c === 'Escape') { const w = wait; wait = null; e.preventDefault(); e.stopImmediatePropagation(); w.done(); } return; } const w = wait; wait = null; e.preventDefault(); e.stopImmediatePropagation(); if (c !== 'Escape' && okKey(c)) bind('k', w.a, c); setTimeout(w.done, 0); };
  addEventListener('keydown', (e) => { set(false); grab(e.code, e); }, true); addEventListener('mousedown', (e) => { grab('M' + e.button, e); }, true); addEventListener('click', (e) => { if (wait && !wait.pad) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  addEventListener('pointermove', (e) => { if (on && e.pointerType === 'mouse' && Math.hypot(e.movementX, e.movementY) > 6) set(false); }, true); addEventListener('pointerdown', (e) => { if (e.isTrusted) set(false); }, true);
  window.Keys = { init(h) { H = h; }, act: (c) => map[c], label, tx, poll, pane, get on() { return on; }, get mv() { return mv; }, get dir() { return dir; }, get held() { return held; }, buzz(ms, k) { if (on) for (const g of pads()) if (g.vibrationActuator && g.vibrationActuator.playEffect) g.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: k }).catch(() => {}); } };
})();
