/* 音效與音樂。音效內嵌在 sfx-data.js，直接雙擊 index.html 也能播。 */
(function () {
  'use strict';
  let ctx = null, master = null, top = null, sfxVol = 0.8, bgmVol = 0.5, ready = false;
  const buf = {}, last = {};
  const tracks = {};
  let cur = null, wanted = null;
  function b64(s) { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }
  function unlock() { // 瀏覽器規定要先有點擊才能出聲
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = sfxVol; top = ctx.createGain(); top.gain.value = sfxVol; top.connect(ctx.destination); // top 不經過壓縮器，給一定要聽到的聲音
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
      master.connect(comp); comp.connect(ctx.destination);
      for (const k in window.SFX_DATA) ctx.decodeAudioData(b64(window.SFX_DATA[k]), (b) => { buf[k] = b; }, () => {});
      ready = true;
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (wanted) bgm(wanted);
  }
  function play(name, o) {
    o = o || {};
    if (!ready || !buf[name] || sfxVol <= 0) return;
    const now = ctx.currentTime, gap = o.gap == null ? 0.045 : o.gap;
    if (last[name] && now - last[name] < gap) return;
    last[name] = now;
    const s = ctx.createBufferSource(); s.buffer = buf[name];
    s.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - 0.5) * (o.vary == null ? 0.1 : o.vary));
    const g = ctx.createGain(); g.gain.value = o.vol == null ? 0.7 : o.vol;
    if (o.len) { g.gain.setValueAtTime(g.gain.value, now + o.len * 0.6); g.gain.linearRampToValueAtTime(0.0001, now + o.len); }
    s.connect(g); const to = o.top ? top : master;
    if (o.top) { const m = master.gain; m.cancelScheduledValues(now); m.setValueAtTime(sfxVol * 0.5, now); m.linearRampToValueAtTime(sfxVol, now + 0.3); } // 其他音效先讓開
    if (ctx.createStereoPanner && o.pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); g.connect(p); p.connect(to); } else g.connect(to);
    s.start(); if (o.len) s.stop(now + o.len + 0.02);
  }
  // iPhone 不讓網頁調 <audio> 的音量，改用 Web Audio 的音量節點，否則兩首會一起大聲播
  const fixed = (() => { try { const a = new Audio(); a.volume = 0.5; return a.volume !== 0.5; } catch { return false; } })();
  function vol(a, v) { if (v === undefined) return a._g ? a._g.gain.value : a.volume; if (a._g) a._g.gain.value = v; else a.volume = v; }
  function bgm(name) {
    wanted = name;
    if (!ready) return;
    if (!tracks[name]) { const a = new Audio('bgm/' + name + '.mp3'); a.loop = true; if (fixed && ctx && /^http/.test(location.protocol)) { const s = ctx.createMediaElementSource(a), g = ctx.createGain(); g.gain.value = 0; s.connect(g); g.connect(ctx.destination); a._g = g; } else a.volume = 0; tracks[name] = a; }
    if (cur !== name) { cur = name; if (name !== 'menu') tracks[name].currentTime = 0; }
    if (!document.hidden) tracks[name].play().catch(() => {});
  }
  setInterval(() => { // 淡入淡出
    for (const k in tracks) {
      const a = tracks[k], t = k === cur ? bgmVol * (k === 'menu' ? 0.6 : 0.62) : 0, d = t - vol(a);
      if (Math.abs(d) > 0.004) vol(a, Math.max(0, Math.min(1, vol(a) + Math.sign(d) * Math.min(Math.abs(d), 0.05))));
      else if (t === 0 && !a.paused) a.pause();
      if (fixed && !a._g && k !== cur && !a.paused) a.pause();
    }
  }, 50);
  document.addEventListener('visibilitychange', () => { if (cur && tracks[cur]) { if (document.hidden) tracks[cur].pause(); else if (ready) tracks[cur].play().catch(() => {}); } });
  window.Sound = { unlock, play, bgm, set(s, b) { sfxVol = s; bgmVol = b; if (master) { master.gain.cancelScheduledValues(0); master.gain.value = s; top.gain.value = s; } } };
})();
