/* 手機、平板的觸控操作：左搖桿移動、右搖桿瞄準、技能鈕可按住拖曳指定位置、輔助瞄準與自動開火。
 * 只負責把手指變成和鍵盤滑鼠一樣的輸入，遊戲規則完全相同，所以手機和電腦可以同房。 */
(function () {
  'use strict';
  const D = window.DATA, S = window.Sim, T = window.Terrain, hyp = Math.hypot, $ = (s) => document.querySelector(s);
  const coarse = () => matchMedia('(hover:none) and (pointer:coarse)').matches;
  const SR = 62, RANGE = { zone: 520, hole: 520, arc: 640, totem: 260, leap: 330, hook: 480 }, SIZE = { zone: 125, hole: 95, arc: 80, totem: 78 };
  // 按鈕中心到右下角的距離、半徑。要和 touch.css 的位置一致
  const POS = { rs: [140, 128, SR], dash: [280, 98, 40], s0: [264, 194, 40], s1: [188, 262, 40], s2: [94, 266, 40], ult: [354, 238, 40], act: [374, 106, 42] };
  let H = null, on = false, W = 1168, HH = 540, sr = 0, sl = 0, F = null, L = null, R = null, B = null, A = null, tgt = null, dir = 0, ov = null, ovT = 0, actK = null;
  const opt = { auto: true, assist: 1, pad: 1, stick: 'float' }, PS = [0.88, 1, 1.14];
  const at = (k) => { const p = POS[k], s = PS[opt.pad]; return { x: W - sr - p[0] * s, y: HH - p[1] * s, r: p[2] * s }; };
  const home = () => ({ x: sl + 134, y: HH - 122 }); // 固定搖桿的位置，也是浮動搖桿沒按時的位置
  const me = () => F && F.players[H.me()], skills = () => { const m = H.meta(); return m ? m.players[H.me()].skills : []; };

  /* ---------- 找目標 ---------- */
  const foes = () => { const p = me(), E = H.env(); return !p || !E ? [] : F.foes.filter((e) => e.hpr > 0).map((e) => ({ e, d: hyp(e.x - p.x, e.y - p.y), a: Math.atan2(e.y - p.y, e.x - p.x) })).filter((q) => q.d < 760).sort((a, b) => a.d - b.d); };
  const see = (q) => { const p = me(); return T.los(H.env(), p.x, p.y, q.e.x, q.e.y); };
  function nearest(l) { let b = null, bs = 1e9; for (const q of l) { const s = q.d * (tgt && tgt.e.id === q.e.id ? 0.78 : 1) * (D.FO[q.e.ty] === 'pylon' || D.FO[q.e.ty] === 'candle' || D.FO[q.e.ty] === 'vault' ? 0.6 : 1); if (s < bs && see(q)) { bs = s; b = q; } } return b; }
  function snap(l, a) { const lim = [0, 0.2, 0.36][opt.assist]; let b = null, bs = 1e9; if (!lim) return null; for (const q of l) { const da = Math.abs(S.adiff(q.a, a)); if (da > lim + Math.min(0.25, q.e.r / q.d)) continue; const s = da * 600 + q.d * 0.4; if (s < bs && see(q)) { bs = s; b = q; } } return b; }

  /* ---------- 目前的輸入 ---------- */
  const vec = (s, r) => { const x = s.x - s.ox, y = s.y - s.oy, d = hyp(x, y), k = Math.min(1, d / r); return { k, a: Math.atan2(y, x), x: d ? (x / d) * k : 0, y: d ? (y / d) * k : 0 }; };
  let aimed = { x: 0, y: 0, fire: 0 };
  function aim() {
    const p = me(); if (!p) return; const l = foes(), v = R && vec(R, SR * 0.8); tgt = nearest(l); const m = L && vec(L, SR);
    if (v && v.k > 0.22) { const q = snap(l, v.a); dir = v.a; aimed = q ? { x: q.e.x, y: q.e.y, fire: 1 } : { x: p.x + Math.cos(dir) * 330, y: p.y + Math.sin(dir) * 330, fire: 1 }; } else if (opt.auto && tgt) { dir = tgt.a; aimed = { x: tgt.e.x, y: tgt.e.y, fire: tgt.d < (skills().length && H.meta().players[H.me()].role === 'claw' ? 230 + tgt.e.r : 690) && !R ? 1 : 0 }; } else { if (m && m.k > 0.3) dir = m.a; aimed = { x: p.x + Math.cos(dir) * 230, y: p.y + Math.sin(dir) * 230, fire: 0 }; }
  }
  const fus = () => { const p = me(), m = H.meta(), f = m && m.players[H.me()].fuse; return p && f && p.ult >= 200 ? f.split('+')[0] : null; }; // 第二段充滿時，這顆鈕會放出哪種融合力場
  function spot(i, v) { // 技能要放在哪裡。v 有值＝玩家拖曳指定
    const p = me(), s = skills()[i], id = i === 3 ? fus() || 'ult' : s && s.id, far = (i === 3 && id === 'totem' ? 300 : RANGE[id]) || (id === 'ult' ? 480 : 300);
    if (v) { const d = Math.max(50, v.k * far); return { x: p.x + Math.cos(v.a) * d, y: p.y + Math.sin(v.a) * d }; }
    if (R && vec(R, SR * 0.8).k > 0.22 || !tgt) { const d = Math.min(far, 200); return { x: p.x + Math.cos(dir) * d, y: p.y + Math.sin(dir) * d }; }
    const d = id === 'zone' ? Math.min(190, tgt.d * 0.45) : id === 'totem' ? Math.min(150, tgt.d * 0.5) : Math.min(tgt.d, far); return { x: p.x + Math.cos(tgt.a) * d, y: p.y + Math.sin(tgt.a) * d };
  }
  function read() {
    if (!H.live()) return { mx: 0, my: 0, ax: aimed.x, ay: aimed.y, fire: 0, act: 0 };
    const m = L ? vec(L, SR) : null, dead = m && m.k > 0.16 ? 1 : 0, q = (n) => Math.round(n * 100) / 100, o = performance.now() < ovT ? ov : aimed;
    // 推過八成就當作全速，不用把搖桿推到底
    const g = dead ? Math.min(1, m.k / 0.8) / m.k : 0; return { mx: dead ? q(m.x * g) : 0, my: dead ? q(m.y * g) : 0, ax: o.x, ay: o.y, fire: aimed.fire, act: A ? 1 : 0 };
  }

  /* ---------- 手指 ---------- */
  const local = (e) => { const r = H.stage.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * HH }; };
  function down(e) {
    if (!on || e.pointerType === 'mouse' && e.button || !H.live()) return; const btn = e.target.closest('#hud button'); if (btn) { e.preventDefault(); if (e.pointerType !== 'mouse') btn.click(); return; } if (e.target.closest('button,input,a')) return; e.preventDefault(); const q = local(e), id = e.pointerId, hit = (k) => { const c = at(k); return hyp(q.x - c.x, q.y - c.y) < c.r * 1.16; };
    if (actK && !A && hit('act')) { A = { id }; return; } if (hit('dash')) { H.dash(); buzz(8); $('#p-dash').classList.add('hit'); setTimeout(() => $('#p-dash').classList.remove('hit'), 120); return; }
    if (!B) for (let i = 0; i < 4; i++) if (hit(i === 3 ? 'ult' : 's' + i)) { const p = me(); if (!p || (i < 3 && !skills()[i])) return; if (i === 3 ? p.ult < 100 : (p.cds || [])[i] > 0.12) { H.no(); return; } B = { id, i, ox: q.x, oy: q.y, x: q.x, y: q.y, drag: 0, out: 0 }; return; }
    if (q.x < W * 0.42) { if (opt.stick === 'fixed') { const c = home(); if (!L && hyp(q.x - c.x, q.y - c.y) < SR * 1.7) L = { id, ox: c.x, oy: c.y, x: q.x, y: q.y }; } else if (!L) L = { id, ox: Math.max(sl + 70, q.x), oy: Math.min(HH - 64, q.y), x: q.x, y: q.y }; } else if (!R) R = { id, ox: q.x, oy: q.y, x: q.x, y: q.y };
  }
  function move(e) {
    if (!on) return; const q = [L, R, B].find((s) => s && s.id === e.pointerId); if (!q) return; const p = local(e); q.x = p.x; q.y = p.y; const d = hyp(q.x - q.ox, q.y - q.oy);
    if (q === B) { if (d > 20) q.drag = q.out = 1; else if (q.out) q.drag = 0; } else if (d > SR * 1.35 && !(q === L && opt.stick === 'fixed')) { const k = 1 - (SR * 1.35) / d; q.ox += (q.x - q.ox) * k; q.oy += (q.y - q.oy) * k; } // 拖太遠時底座跟上，不會按到外面就失效
  }
  function up(e) {
    if (L && L.id === e.pointerId) L = null; if (R && R.id === e.pointerId) R = null; if (A && A.id === e.pointerId) A = null;
    if (B && B.id === e.pointerId) { const b = B; B = null; if (e.type === 'pointercancel' || !H.live() || !me() || (b.out && !b.drag)) return; ov = spot(b.i, b.drag ? vec(b, 84) : null); ovT = performance.now() + 170; buzz(12); H.cast(1 << b.i); }
  }
  function clear() { L = R = B = A = null; }
  let vib = true; const buzz = (n) => { if (vib && on && navigator.vibrate) try { navigator.vibrate(n); } catch { /* 不支援 */ } };

  /* ---------- 每一格更新 ---------- */
  function preview() {
    if (!B || !B.out) return null; if (!B.drag) return { cancel: 1 }; const p = me(), q = spot(B.i, vec(B, 84)), fz = B.i === 3 && fus(), id = fz || (B.i === 3 ? 'ult' : skills()[B.i].id), role = H.meta().players[H.me()].role;
    return { x: q.x, y: q.y, a: Math.atan2(q.y - p.y, q.x - p.x), k: SIZE[id] || (id === 'ult' && role === 'seal') ? 'spot' : id === 'wall' ? 'wall' : id === 'ward' ? 'self' : id === 'lane' || (id === 'ult' && role === 'ferry') ? 'lane' : 'line', r: fz ? { zone: 205, hole: 140, totem: 160, ward: 165 }[fz] || 190 : SIZE[id] || (id === 'ward' ? 92 : 190), l: fz === 'lane' ? 860 : id === 'ult' ? 960 : 490 };
  }
  const setC = (e, k, v) => { if (e['_' + k] !== v) { e['_' + k] = v; e.classList.toggle(k, v); } };
  function frame(f, view) {
    F = f; if (!on) return null; if (!H.live()) clear(); aim(); const p = me(), M = H.meta().players[H.me()]; if (!p) return null;
    const stick = (el, s, home) => { const c = s ? { x: s.ox, y: s.oy } : home, v = s ? vec(s, SR) : { x: 0, y: 0 }; el.style.transform = `translate(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px)`; el.firstElementChild.style.transform = `translate(${(v.x * 40).toFixed(1)}px,${(v.y * 40).toFixed(1)}px)`; setC(el, 'on', !!s); };
    stick($('#p-ls'), L, home()); stick($('#p-rs'), R, at('rs'));
    const d = $('#p-dash'), cd = p.ch > 0 ? 0 : p.dcd / (M.dcdMax || 1.5); d.querySelector('.cd').style.transform = `scaleY(${cd.toFixed(3)})`; setC(d, 'rdy', p.ch > 0);
    let b = null, bd = 95; for (const q of f.players) if (q !== p && q.idx !== H.me()) { const k = q.st === 1 ? '扶起' : !q.st && q.ramp > 0 && !q.own ? '拉回' : null; if (!k) continue; const n = hyp(q.x - p.x, q.y - p.y) - (k === '拉回' ? 30 : 0); if (n < bd) { bd = n; b = k; } } if (!b) for (const u of f.turrets) if (u.own < 0 && hyp(u.x - p.x, u.y - p.y) < 95) b = '駭入';
    if (p.st || p.ramp > 0) b = null; const a = $('#p-act'); if (b !== actK) { actK = b; a.hidden = !b; if (b) a.querySelector('b').textContent = b; else A = null; } if (b) { a.style.setProperty('--h', (Math.min(1, p.hold || 0) * 360).toFixed(0) + 'deg'); setC(a, 'hit', !!A); }
    document.querySelectorAll('#slots .sl,#slots .ul').forEach((e, i) => setC(e, 'press', !!B && (B.i === i)));
    view.look = { x: (Math.cos(dir) * (aimed.fire ? 60 : 30)), y: Math.sin(dir) * (aimed.fire ? 40 : 20) }; view.prevw = preview();
    return { x: (aimed.x - view.cam.x) * view.z + W / 2, y: (aimed.y - view.cam.y) * view.z + HH / 2 };
  }

  /* ---------- 文字：把鍵盤說法換成觸控說法 ---------- */
  const TX = [['先別按 R，忍到兩段全滿就是融合大招', '菱形鈕先別按，忍到兩段全滿就是融合大招'], ['融合大招好了，按 R 放出來', '融合大招好了，點金色的菱形鈕，按住拖曳可以指定位置'], ['和招牌技共用 R 鍵', '和招牌技共用菱形鈕'], ['隊友失控了！靠過去按住 F，把他拉回來', '隊友失控了！靠過去按住「拉回」鈕'], ['方向鍵還能勉強拉一點', '左搖桿還能勉強拉一點'], ['按住 F 扶起倒地的隊友', '靠近倒地的隊友，按住「扶起」鈕'], ['按 1、2、3 選晶片，不用停下來', '點上面的卡片選晶片，不用停下來'], ['WASD 移動，滑鼠瞄準，按住左鍵開火。跟著地上的箭頭走', '左邊拖曳移動，跟著地上的箭頭走。看得到敵人會自動開火，右邊拖曳可以自己瞄準'], ['按 Q 張開你的力場', '點技能鈕張開力場，按住拖曳可以指定位置'], ['招牌技充滿了，按 R 放出來', '招牌技充滿了，點發亮的菱形鈕'], ['靠近砲塔按住 F，可以駭過來用', '靠近砲塔，按住「駭入」鈕搶過來用'], ['按 1、2、3 選晶片', '點卡片選晶片'], ['會放進 E 鍵', '會放進第三個技能鈕'], ['清完房間按 <b>1、2、3</b> 選，不用停下來', '清完房間點上面的卡片選，不用停下來'], ['按 R 放招牌技', '點菱形鈕放招牌技'], ['<b>按住 F</b> 拉你回來', '<b>按住「拉回」鈕</b>救你'], ['按住 F', '按住動作鈕']];
  const tx = (s) => { if (on) for (const [a, b] of TX) if (s.includes(a)) { s = s.replace(a, b); break; } return s; };

  window.Touch = {
    get on() { return on; }, opt, read, frame, tx, clear, buzz, at, coarse, state: () => ({ L, R, B, A, tgt, aimed, dir }),
    init(h) { H = h; h.stage.addEventListener('pointerdown', down, { passive: false }); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); for (const n of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(n, (e) => { if (on) e.preventDefault(); }, { passive: false }); // 雙指縮放、連點放大都要鎖住。iPhone 會忽略網頁的「禁止縮放」設定，所以要自己擋
      document.addEventListener('touchstart', (e) => { if (on && e.cancelable && e.target.closest && e.target.closest('#hud button,#game')) e.preventDefault(); }, { passive: false });
      addEventListener('wheel', (e) => { if (on && e.ctrlKey) e.preventDefault(); }, { passive: false });
      if (window.visualViewport) visualViewport.addEventListener('resize', () => { if (!on || visualViewport.scale < 1.02) return; const m = $('meta[name=viewport]'), c = m.content; m.content = c.replace('initial-scale=1', 'initial-scale=1.0001'); setTimeout(() => { m.content = c; }, 60); }); // 萬一還是被放大，自動縮回來
      document.addEventListener('touchmove', (e) => { if (on && (e.touches.length > 1 || !e.target.closest('#modal,#book,#phase,.rd,input')) && e.cancelable) e.preventDefault(); }, { passive: false }); },
    size(w, h, l, r) { W = w; HH = h; sl = l; sr = r; }, set(v, o) { on = v; Object.assign(opt, o); vib = o.vib !== false; document.documentElement.classList.toggle('touch', v); document.documentElement.style.setProperty('--ps', PS[opt.pad]); clear(); },
  };
})();
