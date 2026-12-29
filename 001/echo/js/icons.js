/* 圖示：全部自己畫的 24×24 線條 SVG，選單和戰鬥畫面共用。 */
(function () {
  'use strict';
  const P = {
    rail: '<path d="M2 12h20M14 7l8 5-8 5M5 8v8M8.5 9v6"/>', swarm: '<path d="M4 19c4-1 5-6 9-7M4 12c4 0 6-4 11-5M9 21c3-2 6-3 10-3"/><path d="M12 9l4 2-3 3M14 4l4 3-4 3M18 15l3 3-3 3"/>',
    blade: '<path d="M12 3a9 9 0 1 1-8.5 6M3 3l.6 6.2L9.6 8"/><path d="M12 8a4 4 0 1 0 4 4"/>', burst: '<path d="M4 12h5M9 12l11-8M9 12l12-3M9 12l12 0M9 12l12 3M9 12l11 8"/>',
    zone: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5" stroke-dasharray="3 2.6"/>', wall: '<path d="M10 2l5 3v17l-5-3zM2 12h6M17 9l5-3M17 12h5M17 15l5 3"/>',
    ward: '<path d="M12 2l8 3.5V12c0 5-3.500 8-8 10-4.500-2-8-5-8-10V5.500z"/><circle cx="12" cy="11" r="3"/>', hole: '<circle cx="12" cy="12" r="3.200" fill="currentColor"/><path d="M12 4a8 8 0 0 1 8 8M12 20a8 8 0 0 1-8-8M20.500 5.500A11 11 0 0 1 21 17M3.500 18.500A11 11 0 0 1 3 7"/>',
    split: '<path d="M3 12h7M10 12l9-7M10 12h11M10 12l9 7M16 4.500l3.300.3-.8 3.200M16 19.500l3.300-.3-.8-3.200"/>', burn: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2.500-7 2 1 3 2.500 3 4.500C13 9 13 5 12 2z"/>',
    chill: '<path d="M12 2v20M3.300 7l17.400 10M3.300 17L20.700 7M9.500 3.500L12 6l2.500-2.500M9.500 20.500L12 18l2.500 2.500"/>', chain: '<path d="M13 2L5 13h6l-2 9 10-13h-6z"/>',
    leech: '<path d="M12 21S3.500 15 3.500 8.800A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8.500 1.800C20.500 15 12 21 12 21z"/><path d="M12 10v6M9 13h6"/>', blast: '<path d="M12 2l2 6 6-2-3 5.500 5 3.500-6 1 .5 6-4.500-4-4.500 4 .5-6-6-1 5-3.500L4 6l6 2z"/>',
    seek: '<circle cx="12" cy="12" r="7"/><path d="M12 1.500v6M12 16.500v6M1.500 12h6M16.500 12h6"/>', amp: '<path d="M5 14l7-7 7 7M5 20l7-7 7 7"/>',
    legs: '<path d="M8 2v8l5 5v5h7v-3l-4-2-2-4V2zM3 13h3M2 17h6M3 21h6"/>', ghost: '<path d="M4 21V10a8 8 0 0 1 16 0v11l-3-2.500-2.500 2.500-2.500-2.500L9.500 21 7 18.500z"/><path d="M9 10h.1M15 10h.1"/>',
    aimer: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M12 8v8M8 12h8"/>', dummy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', hand: '<path d="M7 22v-6l-3-4 2-1 3 3V5h2.500v6V3H14v8V5h2.500v7V8H19v8l-2 6z"/>',
    spine: '<path d="M12 2v20M8 4h8M7 8.500h10M7 13h10M8 17.500h8"/>', calm: '<rect x="8" y="2" width="8" height="5"/><path d="M9 7v12l3 3 3-3V7M9 12h6"/>',
    disc: '<circle cx="12" cy="12" r="6"/><path d="M12 6v12M6 12h12M2 5l3 3M22 5l-3 3M2 19l3-3M22 19l-3-3"/>', arc: '<path d="M3 19C5 7 15 3 19 14"/><path d="M15 12l4 3 2-5"/><circle cx="4" cy="19" r="2"/><path d="M14 21h8"/>',
    lane: '<path d="M2 6h20M2 18h20M5 9l3 3-3 3M11 9l3 3-3 3M17 9l3 3-3 3"/>', totem: '<path d="M12 12L5 21M12 12l7 9M12 12v9"/><rect x="7" y="6" width="9" height="6"/><path d="M16 8h6M16 10.5h6"/>', ferryman: '<path d="M2 5h20M2 19h20M4 12h13M12 7l5 5-5 5M20 9v6"/>',
    pierce: '<path d="M2 12h18M15 7l5 5-5 5"/><path d="M7 5v14M11.500 5v14"/>', grav: '<circle cx="12" cy="12" r="3"/><path d="M12 2v5M9.500 5L12 7.500 14.500 5M12 22v-5M9.500 19L12 16.500l2.500 2.500M2 12h5M5 9.500L7.500 12 5 14.500M22 12h-5M19 9.500L16.500 12l2.500 2.500"/>',
    rot: '<path d="M12 3c4 5 6 8 6 11.500a6 6 0 0 1-12 0C6 11 8 8 12 3z"/><path d="M10 13h.1M14 13h.1M10 17c1.500-1.200 2.500-1.200 4 0"/>', fortune: '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6"/>',
    guide: '<path d="M3 20l9-17 9 17-9-5z"/>', ebb: '<path d="M20 7H8a5 5 0 0 0 0 10h9M13 13l4 4-4 4"/>', bulwark: '<path d="M4 4h16v7c0 5-4 8-8 10-4-2-8-5-8-10zM12 4v17M4 11h16"/>', quake: '<path d="M2 20h20M4 20l3-7 3 4 3-11 3 8 2-3 2 9"/>',
    leap: '<path d="M4 20C4 9 10 4 18 5"/><path d="M18 5l-5-2M18 5l-3 5"/><path d="M10 21l10-8M14 21l6-5"/>', hook: '<path d="M3 21L14 10"/><path d="M14 10c-3-4 1-8 5-6 3 2 2 6-1 7"/><path d="M18 11l-3 1 1-4"/>',
    rip: '<path d="M5 4c9 1 14 7 14 16"/><path d="M5 4c5 4 8 9 8 15"/><path d="M3 14h6M3 14l3-3M3 14l3 3"/>', hunt: '<circle cx="12" cy="12" r="8"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6"/><path d="M9 15l6-6"/>',
    tag: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M12 8v8M8 12h8"/>', fold: '<rect x="9" y="9" width="6" height="6"/><path d="M9 9L5 5M15 9l4-4M9 15l-4 4M15 15l4 4"/><circle cx="4" cy="4" r="2"/><circle cx="20" cy="4" r="2"/><circle cx="4" cy="20" r="2"/><circle cx="20" cy="20" r="2"/>', exec: '<rect x="4" y="3" width="16" height="18"/><path d="M8 8l8 8M16 8l-8 8"/>', void: '<circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 3c6 0 9 4 9 9M12 21c-6 0-9-4-9-9"/>',
    mend: '<path d="M12 3c3.500 4.500 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2.500-6.500 6-11z"/><path d="M12 11v6M9 14h6"/>', brine: '<path d="M2 8c3-3 5 3 8 0s5 3 8 0 3 0 4 1M2 14c3-3 5 3 8 0s5 3 8 0 3 0 4 1M2 20c3-3 5 3 8 0s5 3 8 0 3 0 4 1"/>',
    mad: '<path d="M3 17a9 9 0 0 1 18 0"/><path d="M12 17l5-7M3 17h3M18 17h3M6 10l2 1.5M12 8v2.5"/>', fear: '<circle cx="7" cy="12" r="4"/><circle cx="17" cy="12" r="4"/><path d="M11 9l2-2M11 15l2 2M5.5 10.5l3 3M8.5 10.5l-3 3M15.5 10.5l3 3M18.5 10.5l-3 3"/>',
    heart: '<path d="M12 21S3.500 15 3.500 8.800A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8.500 1.800C20.500 15 12 21 12 21z"/><path d="M5 12h4l2-3 2 5 1.500-2H19"/>', coil: '<path d="M4 6h16M4 18h16M6 6c0 4 4 2 4 6s-4 2-4 6M12 6c0 4 4 2 4 6s-4 2-4 6"/>',
    bell: '<circle cx="12" cy="12" r="2.5"/><path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/>', ash: '<path d="M9 2h6M10 2v6l-4 9a3 3 0 0 0 3 5h6a3 3 0 0 0 3-5l-4-9V2M7.5 15h9"/>', nail: '<path d="M12 2l4 7v7H8V9zM8 19h8M8 22h8"/>', rope: '<path d="M7 3h10v18H7zM10 6h4M10 9h4M10 12h4M10 15h4"/>',
    drum: '<path d="M8 3h8l4 18H4zM12 17l5-11M7 17h10"/>', fuse: '<rect x="6" y="8" width="12" height="8"/><path d="M2 12h4M18 12h4M9 12l2-2 2 4 2-2"/>', ledger: '<path d="M5 3h14v18H5zM9 3v18M12 8h4M12 12h4M12 16h4"/>', scale: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 4v5.5M12 14.5V20M4 12h5.5M14.5 12H20"/>',
    bolt: '<rect x="3" y="5" width="18" height="14"/><path d="M3 9h18M6 15h5M15 15h3"/>', shard: '<path d="M12 2l5 8-3 12-7-9z"/><path d="M12 2l-1 12 3 8M17 10l-6 4"/>', coilr: '<path d="M12 2v4M12 18v4M7 6h10M7 18h10M8 6c0 4 8 2 8 6s-8 2-8 6"/><path d="M3 9l3 3-3 3M21 9l-3 3 3 3"/>', page: '<path d="M6 2h9l4 4v16l-3-2-2 2-2-2-2 2-2-2-2 2z"/><path d="M9 9h6M9 13h6"/>',
    fus: '<circle cx="8.500" cy="12" r="6.500"/><circle cx="15.500" cy="12" r="6.500"/><path d="M12 9.500v5M9.500 12h5"/>',
    bomb: '<circle cx="11" cy="14" r="7.500"/><path d="M16 8.500l2.500-2.500M18.500 6c1-2 2.500-2 3-3.500M8 13a3.500 3.500 0 0 1 3-2.500"/>',
    elite: '<path d="M12 2l9 4v6c0 5-4 8-9 10-5-2-9-5-9-10V6z"/><path d="M12 7v6M12 16.5v.1"/>', spring: '<rect x="3" y="6" width="18" height="14"/><path d="M9 6V3h6v3M12 10v6M9 13h6"/>', vault: '<rect x="3" y="4" width="18" height="16"/><circle cx="12" cy="12" r="4"/><path d="M12 6v2M12 16v2M6 12h2M16 12h2"/>', forge: '<path d="M14.5 6a4.5 4.5 0 0 0-6 5.5L3 17l4 4 5.5-5.5a4.5 4.5 0 0 0 5.5-6L15 12l-3-3z"/>',
    dmg: '<path d="M20 3l-9 11M20 3l1 5-8 8M8 13l4 4M5 21l5-5M3 19l3 3"/>', hp: '<path d="M12 2l8 3.500V12c0 5-3.500 8-8 10-4.500-2-8-5-8-10V5.500z"/><path d="M12 8v8M8 12h8"/>', spd: '<path d="M4 4h5l2 8 7 3a3 3 0 0 1 2 3v2H4zM1 9h2M1 13h2"/>', cd: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>', field: '<path d="M3 12h7M14 12h7M10 5v14M14 5v14"/>', ult: '<path d="M12 2l3 7 7 .6-5.300 4.800L18.500 22 12 18l-6.500 4 1.800-7.600L2 9.600 9 9z"/>',
    cred: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v5c0 1.700 3 3 7 3s7-1.300 7-3V6M5 11v6c0 1.700 3 3 7 3s7-1.300 7-3v-6"/>', roll: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>', head: '<rect x="6" y="6" width="12" height="12"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4M10 12h4M12 10v4"/>', life: '<path d="M3 8h15v8H3zM18 10.5h3v3h-3M10.5 9.5L8 12.5h4L9.5 15"/>', heal: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>', lock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 4-7 8-7s8 2 8 7M9 8h6"/>',
    host: '<rect x="4" y="2" width="16" height="6"/><rect x="4" y="9" width="16" height="6"/><rect x="4" y="16" width="16" height="6"/><path d="M8 5h.1M8 12h.1M8 19h.1M12 5h5M12 12h5M12 19h5"/>',
    radio: '<path d="M2 12h3l2-6 3 12 3-15 3 15 2-6h4"/>',
  };
  const svg = (k, c, w) => `<svg viewBox="0 0 24 24" fill="none" stroke="${c || 'currentColor'}" stroke-width="${w || 1.9}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k]}</svg>`;
  const cache = {};
  function img(k, c) { // 給 canvas 用
    const id = k + c; if (!cache[id]) { const i = new Image(); i.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg(k, c, 2.200).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" ').replace(/currentColor/g, c)); cache[id] = i; } return cache[id];
  }
  window.Icons = { svg, img };
})();
