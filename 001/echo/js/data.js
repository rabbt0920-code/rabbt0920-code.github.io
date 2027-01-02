/* 殘響協定 第 3 版：所有名稱、說明、數值。調平衡先改這裡。 */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.DATA = f(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = '2.5.5', SEASON = 2, MAXLV = 5; // SEASON：平衡大改時加 1，排行榜就換新的一季，舊榜保留
  const pc = (x) => Math.round(x * 100) + '%';

  /* ---------- 技能：shot 會飛、會穿過力場；field 替穿過的子彈蓋上晶片 ---------- */
  const SKILLS = {
    rail:  { name: '磁軌砲',   type: 'shot',  cd: 3.0,  desc: '極快的一發，貫穿整條線，也打得穿盾。' },
    swarm: { name: '蜂群',     type: 'shot',  cd: 4.6,  desc: '六枚會自己找目標的飛彈。' },
    blade: { name: '回力刃',   type: 'shot',  cd: 4.0,  desc: '飛出去再飛回手上，來回都能穿過力場。' },
    burst: { name: '霰射',     type: 'shot',  cd: 2.6,  desc: '近距離九發散彈，能把敵人推進海裡或撞上牆。' },
    disc:  { name: '彈跳碟',   type: 'shot',  cd: 3.8,  desc: '三片飛碟，碰到牆會反彈六次，可以反覆穿過力場。' },
    arc:   { name: '榴彈',     type: 'shot',  cd: 4.2,  desc: '拋過牆頭，在你指的位置爆炸。' },
    zone:  { name: '共振場',   type: 'field', cd: 7.5,  dur: 5.5, desc: '在你指的位置張開圓形力場，裡面的敵人變慢。' },
    wall:  { name: '稜鏡牆',   type: 'field', cd: 8,    dur: 6,   desc: '在面前立一道牆，擋住敵人的子彈，自己人的穿得過去。' },
    ward:  { name: '隨身護罩', type: 'field', cd: 9.5,  dur: 4.5, desc: '跟著你走的護罩，吸收敵人的子彈。' },
    hole:  { name: '黑洞',     type: 'field', cd: 10,   dur: 3.2, desc: '把敵人吸到同一點，最後塌縮爆炸。' },
    lane:  { name: '加速軌道',   type: 'field', cd: 8.5,  dur: 6,   desc: '沿著瞄準方向鋪一條軌道，子彈在裡面飛得更快。' },
    totem: { name: '自動砲座',     type: 'field', cd: 9,    dur: 9,   desc: '架一座小砲台，會自己開火，它的子彈也帶著力場的晶片。' },
    // 破拆手專屬
    leap:  { name: '躍斬',     type: 'shot',  cd: 4.4, own: 'claw', desc: '跳到準心位置劈下，擊殺退還一半冷卻。起跳點留下一小圈力場。' },
    hook:  { name: '鋼索',     type: 'shot',  cd: 4.8, own: 'claw', desc: '小怪拉過來，大怪和主機則把自己拉過去。沒勾到就往前滑。' },
  };
  const SK = Object.keys(SKILLS).concat(['ferryman']); // ferryman：中繼手招牌技用的長廊
  SKILLS.ferryman = { name: '高速通道', type: 'field', cd: 0, dur: 7, hidden: 1, desc: '' };

  /* ---------- 晶片手感數值：調流派強弱先改這裡 ---------- */
  const TUNE = { leechT: 3, splProc: 0.7, five: 0.78, burn: (e) => 0.15 + 0.07 * e, chain: (e) => 0.18 + 0.06 * e, chillBoss: 0.24, crack: [0.5, 0.1], rust: [0.01, 0.004], rot: [0.22, 0.1], press: [0.2, 0.08] };

  /* ---------- 晶片：每人每種只有一片，重複拿就升級。e 是有效等級，隊友的力場 ×1.25 ---------- */
  const CHIPS = {
    split:   { name: '分裂', c: '#dfe9ff', fx: (e) => `一發變三發，每發 ${pc(split(e))} 傷害`,            field: '力場多撐一些時間', aw: '五連分裂：一發變五發' },
    burn:    { name: '灼熱', c: '#ffcf4a', fx: (e) => `點燃敵人，再燒 ${pc(TUNE.burn(e))} 傷害`,        field: '裡面的敵人著火', aw: '野火：燒死的敵人會爆開，把火傳出去' },
    chill:   { name: '冷凍', c: '#8fd8ff', fx: (e) => `寒氣 ×${(0.6 + 0.25 * e).toFixed(2)}，滿了結凍；解凍碎開，炸出期間傷害的 ${pc(TUNE.crack[0] + TUNE.crack[1] * e)}`, field: '裡面的敵人慢慢結凍', aw: '絕對零度：凍更久，結凍時多受 65% 傷害' },
    chain:   { name: '連鎖', c: '#b79bff', fx: (e) => `電弧跳到 ${2 + Math.floor(e / 2)} 個敵人，${pc(TUNE.chain(e))} 傷害`, field: '定時電擊裡面的敵人', aw: '擴散：電弧會再跳一輪' },
    leech:   { name: '汲取', c: '#7ee08a', fx: (e) => `傷害的 ${(3 + 1.5 * e).toFixed(1)}% 變成血量，每 3 秒回一次`, field: '幫裡面的隊友回血', aw: '溢流：滿血時改成護甲' },
    blast:   { name: '爆裂', c: '#ffe3a1', fx: (e) => `命中爆炸，${pc(0.22 + 0.1 * e)} 範圍傷害`,          field: '力場結束時大爆炸', aw: '二次引爆：原地再炸一次' },
    seek:    { name: '追蹤', c: '#c9b0ff', fx: (e) => `會轉彎追敵人，傷害 +${pc(0.05 * e)}`,               field: '力場會飄向敵人', aw: '連續鎖定：打中後會再找下一個' },
    amp:     { name: '增幅', c: '#f2efe2', fx: (e) => `傷害 +${pc(0.18 + 0.08 * e)}，體積變大`,             field: '力場變大', aw: '巨大化：再大一倍，兩成機率爆擊' },
    pierce:  { name: '穿刺', c: '#ffe08a', fx: (e) => `傷害 +${pc(0.05 * e)}，多貫穿 ${1 + Math.floor(e / 2)} 個，每個再 +12%，無視盾牌`, field: '', aw: '串燒：每貫穿一個改成 +30%' },
    grav:    { name: '重力', c: '#9aa7ff', fx: (e) => `拉攏並重壓：爆炸、連鎖、力場傷害 +${pc(TUNE.press[0] + TUNE.press[1] * e)}`, field: '拉攏並重壓裡面的敵人', aw: '重力井：被拉到的敵人會暈一下' },
    rot:     { name: '腐蝕', c: '#b5d65a', fx: (e) => `腐蝕 ${pc(TUNE.rot[0] + TUNE.rot[1] * e)}；每層受傷 +${(100 * (TUNE.rust[0] + TUNE.rust[1] * e)).toFixed(1)}%、攻擊 -2%，最多 10 層`, field: '裡面的敵人被腐蝕', aw: '崩解：每層改成攻擊 -3.5%' },
    // 角色專屬
    guide:   { name: '轉發', c: '#3fe0cf', own: 'ferry', fx: (e) => `每穿過一座力場，傷害再 +${pc(0.05 + 0.03 * e)}`, field: '', aw: '全速：最多能疊十座，而且越飛越快' },
    ebb:     { name: '回彈', c: '#59f0c0', own: 'ferry', fx: (e) => `飛到盡頭會掉頭再飛一次，傷害 ${pc(0.5 + 0.1 * e)}`, field: '', aw: '來回：可以掉頭兩次' },
    bulwark: { name: '裝甲', c: '#ffd98a', own: 'guard', fx: (e) => `命中替射手和你補 ${(0.18 * e).toFixed(1)} 點護甲`,  field: '替裡面的隊友補護甲', aw: '過壓：護甲補滿時震開周圍' },
    quake:   { name: '震波', c: '#f0dc9a', own: 'guard', fx: (e) => `推開敵人，撞牆再受 ${pc(0.5 + 0.2 * e)} 傷害`,    field: '定時把敵人往外推', aw: '重擊：撞牆的敵人會暈一秒' },
    tag:     { name: '標記', c: '#c9a8ff', own: 'paper', fx: (e) => `標記滿四層就引爆，${Math.round((18 + 14 * e) * 10)} 傷害`, field: '定時標記裡面的敵人', aw: '連鎖引爆：三層就爆，還會標記旁邊的敵人' },
    fold:    { name: '子機', c: '#e2b8ff', own: 'paper', fx: (e) => `${pc(0.12 + 0.05 * e)} 機率分出兩架追蹤子機`,      field: '', aw: '蜂巢：子機會帶著同樣的晶片' },
    exec:    { name: '格式化', c: '#b9e35a', own: 'seal',  fx: (e) => `血量低於 ${pc(0.04 + 0.03 * e)} 直接清除，對主機多 ${pc(0.04 + 0.03 * e)} 傷害`, field: '', aw: '連帶清除：清除時爆炸' },
    void:    { name: '塌縮', c: '#8fbf3f', own: 'seal',  fx: (e) => `${pc(0.08 + 0.03 * e)} 機率在命中處開出小黑洞`,    field: '', aw: '事件視界：小黑洞變大，也會傷人' },
    mend:    { name: '修復', c: '#8fe8e0', own: 'tide',  fx: (e) => `傷害的 ${(3 + 1.5 * e).toFixed(1)}% 治療血最少的隊友`, field: '幫裡面的隊友回血', aw: '深層修復：治療時也降低失真' },
    brine:   { name: '導電液', c: '#6fc8ff', own: 'tide',  fx: (e) => `敵人 3 秒內多受 ${pc(0.06 + 0.04 * e)} 傷害`,      field: '裡面的敵人沾上導電液', aw: '短路：沾濕的敵人被連鎖打中會麻痺' },
    mad:     { name: '超載', c: '#d3a6ff', own: 'mask',  fx: (e) => `射手失真越高越痛，最多 +${pc(0.15 + 0.09 * e)}`,    field: '', aw: '臨界：失真 80 以上，三成機率爆擊' },
    fear:    { name: '誤判', c: '#b88cff', own: 'mask',  fx: (e) => `${pc(0.06 + 0.03 * e)} 機率讓敵人打同伴並多受 40% 傷害；對主機 +${pc(0.05 * e)}`,       field: '', aw: '擴散感染：中招的敵人死亡時傳給旁邊的敵人' },
    rip:     { name: '反刃', c: '#8fc4ff', own: 'claw',  fx: (e) => `刀每次斬掉 ${1 + e} 發子彈並彈回去，帶著刀上的晶片；子彈則會抵消沿路的彈幕`, field: '', aw: '迴風：斬掉的數量加倍' },
    hunt:    { name: '獵殺', c: '#c4d4ff', own: 'claw',  fx: (e) => `連續打同一個敵人，每下 +${pc(0.025 + 0.007 * e)}，最多十層`, field: '', aw: '鎖喉：疊滿後三成機率爆擊' },
  };
  function split(e) { return Math.min(0.52, 0.31 + 0.035 * e); }
  const CH = Object.keys(CHIPS);
  const REACT = { shatter: '碎冰', plasma: '電漿', toxic: '毒爆' };

  /* ---------- 角色 ---------- */
  const ROLES = {
    ferry: { name: '中繼手', hp: 100, skills: ['rail', 'zone'],  chip: [1, 'split'], own: ['guide', 'ebb'],
      gun: { gap: 0.13, dmg: 7, spd: 980, n: 1, spread: 0.03, life: 0.85, r: 5 }, talent: '轉發：隊友的子彈穿過你的力場，傷害再 +12%。',
      ult: { name: '高速通道', desc: '鋪出貫穿全場的通道，帶著全隊所有力場晶片。' }, desc: '連射。替隊友的子彈鋪路。' },
    guard: { name: '重裝員', hp: 150, skills: ['burst', 'ward'], chip: [1, 'leech'], own: ['bulwark', 'quake'],
      gun: { gap: 0.42, dmg: 7, spd: 860, n: 5, spread: 0.13, life: 0.42, r: 5, back: 100 }, talent: '掩護：附近的隊友受到的傷害 -18%。',
      ult: { name: '防火牆', desc: '罩下巨大護盾，擋住所有子彈，裡面的隊友傷害減半。' }, desc: '近身散彈，血最厚。' },
    paper: { name: '無人機手', hp: 90, skills: ['swarm', 'wall'], chip: [1, 'burn'], own: ['tag', 'fold'],
      gun: { gap: 0.34, dmg: 8, spd: 900, n: 3, spread: 0.05, life: 0.8, r: 5, volley: 1 }, talent: '自動標定：每四輪普攻，有一輪會自動追蹤。',
      ult: { name: '飽和攻擊', desc: '兩秒內連射三十枚追蹤彈。' }, desc: '三連發，會追人的彈藥最多。' },
    seal:  { name: '重力技師', hp: 115, skills: ['blade', 'hole'], chip: [1, 'blast'], own: ['exec', 'void'],
      gun: { gap: 0.48, dmg: 27, spd: 720, n: 1, spread: 0.01, life: 0.95, r: 9 }, talent: '回收：敵人死在力場裡，你的技能冷卻 -0.4 秒。',
      ult: { name: '奇異點', desc: '超大黑洞，塌縮時清除血量低的敵人。' }, desc: '重砲慢射，把敵人吸成一團。' },
    tide:  { name: '急救員', hp: 105, skills: ['disc', 'lane'], chip: [1, 'chill'], own: ['mend', 'brine'], lock: 1,
      gun: { gap: 0.24, dmg: 11, spd: 760, n: 1, spread: 0.02, life: 1.15, r: 6, bounce: 1 }, talent: '搶救：扶人、拉人快一倍，隊友在你的力場裡會緩慢回血。',
      ult: { name: '全員重啟', desc: '往前推出一道衝擊波，捲走敵人，經過的隊友回血，倒地的站起來。' }, desc: '子彈會在牆上反彈，負責撐住全隊。' },
    mask:  { name: '超頻者', hp: 95, skills: ['arc', 'totem'], chip: [1, 'amp'], own: ['mad', 'fear'], lock: 1,
      gun: { gap: 0.1, dmg: 6, spd: 840, n: 1, spread: 0.12, life: 0.5, r: 5 }, talent: '超頻：失真 50 以上時，傷害加成變成 +60%。失控時還能自己走。',
      ult: { name: '解除限制', desc: '主動失控 8 秒，但完全聽你的，傷害加倍，技能幾乎沒有冷卻。' }, desc: '雙槍亂射，失真越高越強。' },
    claw:  { name: '破拆手', hp: 125, skills: ['leap', 'hook'], chip: [0, 'chain'], own: ['rip', 'hunt'], lock: 1, melee: 1,
      gun: { gap: 0.3, dmg: 15, spd: 0, n: 1, spread: 0, life: 0, r: 0 }, talent: '人就是子彈：自己穿過力場，刀就帶上它的晶片，最多三座。砍中回護甲，碰到主機不會受傷。',
      ult: { name: '斷線處刑', desc: '在敵人之間連續閃斬，場上力場越多，斬得越多次。' }, desc: '近戰三連斬，第三刀會斬掉子彈。' },
  };
  const RO = Object.keys(ROLES);
  /* 流派推薦（輕鬆、普通才顯示）：配對模擬挑出來的，每人兩套。s 技能、c 晶片，越前面越優先 */
  const two = (s, a, b) => [{ tag: '輸出', name: a[0], s, c: a[1].split(' ') }, { tag: '控場', name: b[0], s, c: b[1].split(' ') }];
  const BUILD = {
    ferry: two(['disc', 'totem', 'swarm', 'rail', 'zone'],  ['轉發彈幕', 'guide split burn chain amp seek'], ['凍結航線', 'chill grav guide blast pierce ebb']),
    guard: two(['disc', 'totem', 'swarm', 'burst', 'ward'], ['震波散彈', 'quake split burn chain amp seek'], ['鐵壁寒流', 'bulwark chill quake blast seek pierce']),
    paper: two(['totem', 'hole', 'lane', 'swarm', 'wall'],  ['標記彈雨', 'split burn chain amp seek tag'], ['腐蝕蜂巢', 'rot grav fold tag chain seek']),
    seal:  two(['totem', 'zone', 'disc', 'blade', 'hole'],  ['分裂重砲', 'split burn chain amp seek exec'], ['黑洞處刑', 'rot grav void exec blast chain']),
    tide:  two(['totem', 'rail', 'burst', 'disc', 'lane'],  ['追蹤彈跳', 'split burn chain amp seek brine'], ['急凍救護', 'mend chill brine chain seek blast']),
    claw:  two(['totem', 'zone', 'ward', 'swarm', 'blade'], ['獵殺連斬', 'hunt chain split amp burn seek'], ['反刃屏障', 'rip chill blast grav leech pierce']),
    mask:  two(['blade', 'burst', 'swarm', 'totem', 'arc'], ['超載亂射', 'mad split burn chain amp seek'], ['失控冰爆', 'mad chill fear blast seek chain']),
  };

  const IMPLANTS = {
    legs:  { name: '雙發推進', part: '腿',   cost: 70, load: 6, desc: '衝刺可以連用兩次。' },
    ghost: { name: '相位步',   part: '腿',   cost: 80, load: 8, desc: '衝刺穿過力場後，普攻帶著它的晶片 4 秒。' },
    eye:   { name: '弱點標定', part: '眼',   cost: 80, load: 8, desc: '兩成機率打出兩倍傷害。' },
    hand:  { name: '過熱扳機', part: '手',   cost: 75, load: 8, desc: '普攻射速 +35%。' },
    spine: { name: '長效電容', part: '脊椎', cost: 75, load: 6, desc: '力場多撐一半時間，再大一點。' },
    calm:  { name: '鎮定迴路', part: '脊椎', cost: 70, load: 0, desc: '失真消退快一倍，基礎失真 -12。' },
    heart: { name: '備用心臟', part: '心',   cost: 85, load: 6, desc: '最大血量 +25%，並補滿增加的部分。' },
    coil:  { name: '感應線圈', part: '手',   cost: 85, load: 6, desc: '招牌技充能快 40%。' },
    aimer: { name: '自瞄義眼',   part: '眼',   cost: 90, load: 8, desc: '沒按開火時，自動瞄準並攻擊最近的敵人，傷害 85%。自己按住開火就照你的準心打。' },
  };

  /* ---------- 融合大招：力場決定形狀，發射決定攻擊。招牌技充到 200% 就會變成它 ---------- */
  const FUSE = {
    f: { // n 名稱前半、d 說明、k 威力係數
      zone:  { n: '共振', d: '張開巨大的圓形力場，從邊緣往內', k: 1 },
      wall:  { n: '鏡陣', d: '立起三面鏡牆，往前方一起', k: 1 },
      ward:  { n: '衛星', d: '大護罩跟著你走、擋下子彈，以你為中心往外', k: 1 },
      hole:  { n: '塌縮', d: '開一個大黑洞把敵人吸成一團，從四周往中心', k: 1 },
      lane:  { n: '超導', d: '鋪出又長又寬的軌道，沿著軌道往前', k: 1 },
      totem: { n: '砲陣', d: '架起三座砲台，各自瞄準敵人', k: 1 },
      leap:  { n: '躍空', d: '跳到準心位置劈開刀陣，每秒自動再斬一圈，並從刀陣往外', k: 1 }, // 破拆手專屬，不需要力場技能
    },
    s: { // n 名稱後半、d 說明、gap 間隔、c 一次幾發、o 子彈
      rail:  { n: '貫流', d: '射出貫穿光束',   gap: 0.5,  c: 3, o: { k: 'rail',  spd: 2300, r: 11, dmg: 40, life: 0.6, pierce: 99 } },
      swarm: { n: '蜂潮', d: '放出追蹤飛彈',   gap: 0.36, c: 4, o: { k: 'swarm', spd: 540,  r: 8,  dmg: 21, life: 1.8, turn: 4.6 } },
      blade: { n: '迴旋', d: '甩出貫穿的旋刃', gap: 0.7,  c: 3, o: { k: 'saw',   spd: 620,  r: 22, dmg: 34, life: 1.3, pierce: 99, turn: 1.6 } },
      burst: { n: '怒爆', d: '噴出扇形散彈',   gap: 0.5,  c: 10, o: { k: 'burst', spd: 900,  r: 7,  dmg: 11, life: 0.5, push: 200 } },
      disc:  { n: '亂流', d: '射出會反彈的飛碟', gap: 0.55, c: 3, o: { k: 'disc', spd: 660,  r: 13, dmg: 27, life: 2.4, pierce: 3, bn: 6 } },
      arc:   { n: '轟炸', d: '落下爆炸榴彈',   gap: 0.42, c: 2, o: { k: 'arc',   spd: 620,  r: 10, dmg: 46, fz: 1 } },
      leap:  { n: '斬陣', d: '劈出大片刀影',   gap: 0.55, c: 3, o: { k: 'cres',  spd: 700,  r: 34, dmg: 34, life: 0.75, pierce: 99 } },
      hook:  { n: '縛網', d: '射出鋼索，把小怪拖回來', gap: 0.6, c: 4, o: { k: 'hook', spd: 1050, r: 13, dmg: 36, life: 0.5, pierce: 99, pull: 1 } },
    },
    k: { 'zone+rail': 0.21, 'zone+swarm': 0.82, 'zone+blade': 0.75, 'zone+burst': 1.09, 'zone+disc': 0.88, 'zone+arc': 0.66, 'wall+rail': 1.05, 'wall+swarm': 1.36, 'wall+blade': 1.24, 'wall+burst': 2.34, 'wall+disc': 1.46, 'wall+arc': 0.97, 'ward+rail': 2.15, 'ward+swarm': 1.83, 'ward+blade': 2.18, 'ward+burst': 3.54, 'ward+disc': 2.02, 'ward+arc': 0.94, 'hole+rail': 0.29, 'hole+swarm': 0.57, 'hole+blade': 0.11, 'hole+burst': 0.82, 'hole+disc': 0.59, 'hole+arc': 0.29, 'lane+rail': 1.42, 'lane+swarm': 1.51, 'lane+blade': 1.54, 'lane+burst': 2.62, 'lane+disc': 1.05, 'lane+arc': 0.89, 'totem+rail': 0.81, 'totem+swarm': 0.98, 'totem+blade': 0.95, 'totem+burst': 1.06, 'totem+disc': 1.04, 'totem+arc': 0.66, 'zone+leap': 0.68, 'wall+leap': 0.96, 'ward+leap': 1.55, 'hole+leap': 0.9, 'lane+leap': 1.3, 'totem+leap': 0.72, 'zone+hook': 0.62, 'wall+hook': 0.86, 'ward+hook': 1.98, 'hole+hook': 0.9, 'lane+hook': 1.35, 'totem+hook': 0.77, 'leap+rail': 1.9, 'leap+swarm': 1.2, 'leap+blade': 0.92, 'leap+burst': 1.95, 'leap+disc': 1.06, 'leap+arc': 0.71, 'leap+hook': 2.1 }, // 個別威力修正。刻意保留約 50% 的強弱差距，讓流派有個性
    name: (id) => { const [a, b] = id.split('+'); return FUSE.f[a].n + FUSE.s[b].n; },
    desc: (id) => { const [a, b] = id.split('+'); return FUSE.f[a].d + FUSE.s[b].d + '。'; },
    ids: () => Object.keys(FUSE.f).flatMap((a) => Object.keys(FUSE.s).filter((b) => b !== a).map((b) => a + '+' + b)),
  };

  /* ---------- 主機零件：關掉主機之後三選一 ---------- */
  const RELICS = {
    bell:   { name: '共鳴器',   desc: '借用隊友力場時，你的技能冷卻也會縮短。' },
    ash:    { name: '濃縮藥劑',     desc: '撿到的急救罐多回一倍血，並降低 15 失真。' },
    nail:   { name: '破甲釘',   desc: '對主機和監工的傷害 +25%。' },
    rope:   { name: '過壓彈匣',   desc: '普攻傷害 +35%。' },
    drum:   { name: '節拍器',   desc: '施放力場後 3 秒內，跑速和射速 +25%。' },
    fuse:   { name: '斷保險絲', desc: '失真 70 以上，傷害 +35%。' },
    ledger: { name: '清算的帳本', desc: '身上每 20 信用點，傷害 +1.5%，最多 +40%。', boss: 'debt' },
    scale:  { name: '洩洪的閥門', desc: '衝刺冷卻 -35%，掉進水裡不會受傷。',        boss: 'tideb' },
    bolt:   { name: '雙哨的通行碼', desc: '力場冷卻 -25%。',                        boss: 'gate' },
    shard:  { name: '鏡像的備份', desc: '發射技能有三成機率再放一次。',            boss: 'mirror' },
    coilr:  { name: '電網的線圈', desc: '所有電弧多跳兩個目標，傷害 +50%。',       boss: 'thunder' },
    page:   { name: '終審的緩刑書', desc: '每一區第一次倒地時，自己站起來。',        boss: 'yama' },
  };

  const CONTRACTS = {
    clean: { name: '乾淨的委託', bad: '沒有附帶條件',      good: '全隊回復 25% 血量' },
    rush:  { name: '趕工件',     bad: '敵人快 25%',        good: '每人多 45 信用點', cred: 45 },
    dense: { name: '清倉',       bad: '敵人多 40%',        good: '每清一間房，多選一次晶片', extra: 1 },
    leak:  { name: '漏電區',     bad: '失真消退減半',      good: '每人多 55 信用點', cred: 55 },
    thin:  { name: '拆掉護甲',     bad: '受到的傷害 +30%',   good: '每清一間房，多選一次晶片', extra: 1 },
    elite: { name: '督工到場',   bad: '最後一間多一隻監工', good: '每人多 70 信用點', cred: 70 },
  };
  // 岔路兩邊的招牌
  const FORKS = {
    elite: { name: '重兵區', desc: '有監工，多選一次晶片', c: '#ff4b36' },
    spring:{ name: '醫療站', desc: '回復 45% 血量，失真歸零', c: '#7ee08a' },
    vault: { name: '金庫', desc: '每人 60 信用點', c: '#ffd65c' },
    forge: { name: '改裝間', desc: '隨機一片晶片升一級', c: '#ffb14d' },
    // 特殊房間：有自己的目標（sim.js 的 startJob）
    rush:  { name: '限時清場', desc: '時間內清完，多選一次晶片', c: '#ff9a5c', sp: 1 },
    cart:  { name: '護送貨車', desc: '貨車平安出去，多選一次晶片', c: '#7fd0ff', sp: 1 },
    hunt:  { name: '懸賞目標', desc: '45 秒內擊倒，多選一次晶片', c: '#ff6c8f', sp: 1 },
    bet:   { name: '黑市賭局', desc: '押 40，沒人倒地就拿回 100', c: '#e6c86a', sp: 1 },
    // 救人：老周、小滿下一場主機戰會來幫忙；阿標是情報商人，當場付錢買情報，之後回報他查到的事
    tech:  { name: '求救：老周', desc: '機房的老技師', c: '#8fe8e0', sp: 1, who: 1 },
    doc:   { name: '求救：小滿', desc: '地下診所的醫生', c: '#9df0a8', sp: 1, who: 1 },
    snitch:{ name: '求救：阿標', desc: '情報商人，花錢買情報', c: '#d9b0ff', sp: 1, who: 1 },
  };
  const PAIR = { base: ['elite', 'spring', 'vault', 'forge'], sp: ['rush', 'cart', 'hunt', 'bet'], who: ['tech', 'doc', 'snitch'] };
  const JOB = { rush: 26, hunt: 45, bet: [40, 100], snitch: 60, cart: { hp: [80, 62], spd: 62, near: 270 } }; // 秒數；押多少、拿回多少；阿標給多少；貨車血量＝第一個數＋第二個數×人數
  // 突發狀況：整站都生效，選路線時就看得到
  const EVENT = {
    dark: { name: '全區停電', d: '看不遠，敵人也一樣', c: '#8fa6c8' },
    tide: { name: '海水倒灌', d: '每隔一陣子淹水，雙方都變慢', c: '#5cc8f0', P: 16, on: 5.5 },
    riot: { name: '機器內鬨', d: '敵人多兩成，但會互相攻擊', c: '#ffb14d' },
    raid: { name: '空投轟炸', d: '紅圈會落在身邊，敵人也會被炸', c: '#ff7a5c' },
  };
  // 每張地圖自己的名字和招牌敵人；min 最早第幾站會出現
  const LAND = { alley: { name: '貨櫃屋巷', foe: ['crawler', 'drone'], min: 0 }, temple: { name: '水上黑市', foe: ['hive', 'spitter'], min: 1 }, dock: { name: '乾船塢', foe: ['torch', 'bomber'], min: 1 }, power: { name: '變電層', foe: ['frost', 'drone'], min: 1 }, tower: { name: '企業塔底層', foe: ['phase', 'gunner'], min: 3 }, deep: { name: '沒有編號的樓層', foe: ['shade'], min: 99 } };
  const LOAD = { chip: 3, skill: 5 };

  /* ---------- 敵人 ---------- */
  const FOES = {
    crawler: { name: '爬行機', hp: 46,  r: 17, spd: 190, dmg: 12, cost: 1 },
    gunner:  { name: '警衛機', hp: 62,  r: 18, spd: 115, dmg: 9,  cost: 1.7 },
    shield:  { name: '防暴機', hp: 115, r: 23, spd: 95,  dmg: 16, cost: 2.6 },
    sniper:  { name: '狙擊機',   hp: 54,  r: 17, spd: 90,  dmg: 28, cost: 2.4 },
    bomber:  { name: '自爆機',   hp: 40,  r: 16, spd: 235, dmg: 26, cost: 1.5 },
    lobber:  { name: '迫擊機',   hp: 70,  r: 19, spd: 85,  dmg: 18, cost: 2.2 },
    chanter: { name: '維修機',   hp: 85,  r: 19, spd: 100, dmg: 0,  cost: 2.4 },
    thief:   { name: '吸電蟲',   hp: 58,  r: 16, spd: 215, dmg: 8,  cost: 1.8 },
    drone:   { name: '飛蜂機',   hp: 20,  r: 12, spd: 225, dmg: 7,  cost: 0.6, fly: 1 },
    hive:    { name: '母巢機',   hp: 150, r: 26, spd: 60,  dmg: 0,  cost: 3.2 },
    spitter: { name: '毒霧機',   hp: 78,  r: 19, spd: 90,  dmg: 0,  cost: 2.2 },
    torch:   { name: '噴火機',   hp: 105, r: 21, spd: 120, dmg: 8,  cost: 2.4 },
    frost:   { name: '冷凍機',   hp: 74,  r: 18, spd: 95,  dmg: 8,  cost: 2.1 },
    miner:   { name: '佈雷機',   hp: 62,  r: 17, spd: 170, dmg: 20, cost: 1.9 },
    phase:   { name: '相位機',   hp: 66,  r: 17, spd: 140, dmg: 20, cost: 2.3 },
    aegis:   { name: '護盾機',   hp: 120, r: 22, spd: 90,  dmg: 0,  cost: 2.7 },
    cannon:  { name: '重砲車',   hp: 1250, r: 42, spd: 58, dmg: 22, cost: 12, elite: 1 },
    warden:  { name: '監工',     hp: 1300, r: 38, spd: 105, dmg: 22, cost: 12, elite: 1 },
    pylon:   { name: '電塔',     hp: 320, r: 26, spd: 0,   dmg: 0,  cost: 0, fix: 1 },
    candle:  { name: '倒數器', hp: 300, r: 24, spd: 0,   dmg: 0,  cost: 0, fix: 1 },
    image:   { name: '假影',     hp: 260, r: 50, spd: 0,   dmg: 0,  cost: 0, fix: 1 },
    debt:    { name: '清算',     hp: 56000,  r: 62, dmg: 18, elite: 2 },
    tideb:   { name: '洩洪',     hp: 39500,  r: 66, dmg: 18, elite: 2 },
    gate:    { name: '哨兵機甲', hp: 68500,  r: 50, dmg: 20, elite: 2 },
    mirror:  { name: '鏡像',     hp: 138000, r: 50, dmg: 19, elite: 2 },
    thunder: { name: '電網',     hp: 270000, r: 74, dmg: 20, elite: 2 },
    yama:    { name: '終審',     hp: 430000, r: 70, dmg: 21, elite: 2 },
    dummy:   { name: '靶機',     hp: 300, r: 26, spd: 0, dmg: 0, cost: 0, dummy: 1 }, // 練習場專用，放最後
    dummyb:  { name: '主機靶',   hp: 9000, r: 52, spd: 0, dmg: 0, cost: 0, fix: 1, dummy: 1 },
    part:    { name: '電網零件', hp: 240,  r: 24, spd: 0, dmg: 14, cost: 0, fix: 1 }, // 電網解體時追人的零件，打它本體也會痛
    shade:   { name: '影子', hp: 105, r: 19, spd: 150, dmg: 10, cost: 2.6 }, // 長得像隊伍裡的人，開三發
    zero:    { name: '零號', hp: 520000, r: 68, dmg: 20, elite: 2 },
    vault:   { name: '保險箱', hp: 300, r: 36, spd: 0, dmg: 0, cost: 0, fix: 1 }, // 清算扣押血量用的
  };
  const FO = Object.keys(FOES);
  const BOSSES = {
    debt:    { tier: 1, name: '清算', title: '追債主機', line: '「呼吸也在計費。你們欠很久了。」', tip: '血量被扣押時，趕在保險箱送走前打開它，血就會回來' },
    tideb:   { tier: 1, name: '洩洪', title: '防洪主機', line: '「水位過高。損失由住戶自行負擔。」', tip: '它潛進水裡時，去踩開兩個水閥把水放掉' },
    gate:    { tier: 2, name: '雙哨', title: '邊境主機', line: '「查無通行碼。開始清除。」', tip: '兩台一起瞄準時，站到中間的圈裡，等它們衝過來再閃開',
      form2: { name: '雙哨・合體', line: '「單機作業失敗。執行合體程序。」', tip: '它會連續衝撞。引它撞牆，護盾會打開一下子' } },
    mirror:  { tier: 2, name: '鏡像', title: '監控主機', line: '「你們每個人，我都有備份。」', tip: '關燈時去轉鏡子，照出倒影的那個才是本體',
      form2: { name: '鏡像・全頻', line: '「備份還原完成。這次，我有所有人的招式。」', tip: '它會用別台主機的招式，先找出本體' } },
    thunder: { tier: 3, name: '電網', title: '供電主機', line: '「你們身上的電，也是我的。」', tip: '被雷鎖定時，站到發光的接地棒旁邊，再閃開',
      form2: { name: '電網・逆流', line: '「斷電？我有備用電源。」', tip: '打出去的彈幕會倒流，留意背後。它蓄力時打破護盾，或站進力場' },
      form3: { name: '電網・全域停電', line: '「整個港區的電，都給我。」', tip: '四塊地板會有三塊通電，快跑到沒亮紅線的那一塊' } },
    yama:    { tier: 3, name: '終審', title: '判決主機', line: '「判決早就寫好了。我只是在等時間到。」', tip: '天平出現時，把砝碼推上秤，再站上另一邊，兩邊要一樣重', lock: 1,
      form2: { name: '終審・死刑', line: '「上訴駁回。即刻執行。」', tip: '第一次亮的是假判決，看清楚再跑。縮圈時待在綠圈裡' },
      form3: { name: '終審・終焉', line: '「庭審結束。本區全數註銷。」', tip: '綠圈外整場都有傷害。所有人會同時被宣判，圈裡要先放好力場' } },
    zero:    { tier: 4, name: '零號', title: '最初的主機', line: '「喂？你那邊現在幾點？」', tip: '她會把兩台主機的招合成一招。先看清楚招名，再決定往哪裡走',
      form2: { name: '零號・你們', line: '「你們帶了誰來，我都認得。」', tip: '她會用你們等級最高的晶片，也會吸血。綠線連上時跑遠，或站進力場' },
      form3: { name: '零號・四點十七分', line: '「再陪我一下。快天亮了。」', tip: '四塊地板會有三塊通電。血量剩三成時，她會借走你們其中一個人的大招' } },
  };
  /* 零號的融合技：n 名稱、g 合成的兩台主機、d 解法 */
  const DUO = {
    bill: { n: '潮汐帳單', g: ['tideb', 'debt'], d: '缺口會輪流被掃射，掃完再穿過去' }, cell: { n: '高壓水牢', g: ['tideb', 'thunder'], d: '跳到隔壁沒有水的格子' }, post: { n: '鏡面哨站', g: ['gate', 'mirror'], d: '打破鏡子，雷射就會斷' },
    oath: { n: '連帶判決', g: ['debt', 'yama'], d: '被綁住的兩個，一起站進同一個力場' }, echo: { n: '雷擊證人', g: ['thunder', 'mirror'], d: '雷會追著你走過的路，不要回頭' },
  };
  const DRAIN = { easy: 0.012, normal: 0.018, hard: 0.024, abyss: 0.03 }; // 零號一次吸取最多回多少血（佔這條命的比例）
  // 主機有幾條命：最高難度依序一、二、三條，其他難度只有最後一台兩條
  const bigger = (g, f) => (f > 1 && BOSSES[g].tier === 2 ? 1.25 : f > 2 ? 1.18 : 1); // 變身後放大幾倍
  const lives = (g, diff) => (diff === 'abyss' ? Math.min(3, BOSSES[g].tier) : BOSSES[g].tier >= 3 ? 2 : 1);
  // 主機戰血量掉到門檻時，固定叫來的一小隊
  const SQUAD = { debt: ['drone', 'bomber', 'drone'], tideb: ['frost', 'crawler', 'drone'], gate: ['shield', 'drone', 'miner'], mirror: ['phase', 'drone', 'sniper'], thunder: ['aegis', 'drone', 'crawler'], yama: ['torch', 'phase', 'drone'], zero: ['shade', 'shade', 'drone'] };
  // 洩洪的蓄洪池：wait 第一次和之後隔幾秒潛水、T 潛多久（一個人、兩人以上）、hold 水閥要站多久、ward 潛水時受到的傷害、down 擱淺幾秒、fill 水回來前的預告、r 水閥大小
  /* 鏡像的反射鏡：wait 第一次／之後隔幾秒，T 關燈多久（一個人／多人），step 鏡子幾秒換一個目標，hold 照對之後幾秒就提早開火，lock 雷射預告，r 站多近會轉，down 停機幾秒（全對／只對一面） */
  // 終審的天平：wait 幾秒後開始（第一次、之後），T 秒數（單人、多人），r 秤盤大小，x、y 秤盤位置，far 砝碼離秤盤多遠，
  // hold 平衡要撐幾秒，hit 炸傷（佔主機血量的比例），down 停機秒數，dmg 失衡那一側的傷害
  const LAW = { wait: [13, 28], T: [17, 15], r: 125, x: [0.31, 0.69], y: 0.52, wr: 36, far: 250, hold: 1, hit: 0.02, down: 3, dmg: 30 };
  // 雙哨對撞：wait 幾秒後開始（第一次、之後），T 瞄準秒數（單人、多人），lock 瞄準線鎖死到衝出去的秒數，spd 衝撞速度，
  // D 離圈中心多遠，r 圈的大小，near 多近算撞上，hit 各扣多少血（佔自己血量的比例），down 停機秒數，dmg 撞到人的傷害
  const DUEL = { wait: [10, 23], T: [3.6, 4.4], lock: 0.75, spd: 1100, D: 470, r: 115, near: 125, hit: 0.015, down: 2.5, dmg: 24 };
  // 清算的保險箱：wait 幾秒後扣押（第一次、之後），T 走完輸送帶的秒數（1、2、3 座），take 扣走現有血量的比例，
  // hp 保險箱總血量（1、2、3、4 人）、hit 打開時炸傷、sh 沒打開的護盾（都是佔主機血量的比例），down 全部打開的停機秒數，push 輸送帶推人的速度，y 輸送帶的位置（1、2、3 座）
  const SAFE = { wait: [9, 20], T: [18, 14, 15], take: 0.2, hp: [0.021, 0.019, 0.009, 0.014], hit: 0.045, sh: 0.03, down: 3, push: 50, y: [[0.36], [0.3, 0.7], [0.22, 0.52, 0.82]] };
  const GLASS = { wait: [10, 22], T: [13, 12], step: 1.1, hold: 0.7, lock: 0.9, r: 88, down: [4.5, 2.2], dmg: 22 };
  /* 電網的接地棒：wait 第一次／之後隔幾秒，aim 帶著雷跑的時間（一個人／多人），lock 鎖定到落下，warn 地板通電前的預告，down 短路幾秒（全中／只中一道），r 落雷範圍，near 離接地棒多近才算 */
  const ROD = { wait: [10, 21], aim: [4.4, 4.4], lock: 0.8, warn: 1.8, down: [4.5, 2.2], r: 108, near: 100, dmg: 24 };
  const DAM = { wait: [9, 22], T: [18, 15], hold: 1, ward: 0.6, down: 5.5, fill: 2.5, r: 78 };
  const HINTS = ['', '帶晶片的子彈會累積斷線', '斷線中，傷害 1.5 倍', '電塔在替它供電，先拆電塔', '拉著那條線穿過力場就能切斷', '兩台靠太近，傷害會變少', '找出本體，假影碎掉會噴彈', '被宣判的人，快站進力場', '拆掉倒數器，不然全隊受重傷', '打破護盾，或站進力場擋', '彈幕要倒流了，注意背後', '只有綠圈裡安全', '第一次亮的是假的', '它在穩壓，傷害暫時被壓低',
    '它盯上最遠的人了，引它撞牆', '潛進水裡時打不到它，離開水圈', '它們在繞圈包夾，趁缺口衝出去', '紫線會穿過護盾，站在盾裡也要閃', '零件會追人，打零件本體也會受傷', '鏈身會穿過護盾，宣判時打不到它',
    '它盯上最遠的人了，引它撞牆', '它貼地衝過來了，離開紅圈', '它們在繞圈包夾，趁缺口衝出去', '它連續換位，紅線亮起就閃', '零件會追人，打零件本體也會受傷', '別碰到它拖著的鏈身', '綠線在替她回血：跑遠、站進力場，或用帶晶片的子彈打她', '被綁住的兩個，要一起站進同一個力場', '跳到沒有水的格子', '離開紅圈', '用帶晶片的子彈打破鏡子',
    '它潛進水裡了，踩開兩個水閥把水放掉', '兩個水閥要同時有人站著，水才會退', '水要回來了，離開池子', '雷鎖定你了，帶到發光的接地棒旁邊', '兩道雷，各帶到一根發光的接地棒', '雷要落下來了，快閃開', '站到鏡子旁讓它轉，照出倒影就離開', '兩面鏡子都要照出倒影，照到就離開', '它要開火了，離開光線', '打開保險箱，把血量拿回來', '它拿你們的血當護盾，打破它', '站進圈裡，引兩台衝過來', '被瞄準的兩人一起站進圈裡', '會撞在一起，準備閃開', '它們衝過來了，快閃開', '把砝碼推上一邊，再站到另一邊', '全員上秤，兩邊要一樣重', '兩邊一樣重了，站著別動', '重的那一邊要受罰，快離開']; // 31～33 洩洪的水閥； 14～19 崩潰的移動招，20～25 普通和過載的
  const MOVES = { debt: '強制追繳', tideb: '潛流', gate: '雙軌飄移', mirror: '連續閃現', thunder: '解體追蹤', yama: '蛇行宣判' }, HELL = { solo: 1.25, team: 1.5 }, GLIDE = { normal: { spd: 0.72, dmg: 0.8, gap: 1.5 }, hard: { spd: 0.85, dmg: 0.9, gap: 1.2 } }; // 崩潰難度：主機的高速移動，以及主機招式的傷害倍率（一個人、兩人以上）。GLIDE：普通、過載的移動招，spd 快慢、dmg 傷害、gap 間隔拉長幾倍；沒有無敵也不穿盾

  /* ---------- 晶片全部滿級後，診所開放的加購 ---------- */
  const OVER = { cost: 200, max: 3, hp: { name: '加厚裝甲', per: 0.12, desc: '血量上限 +12%' }, spd: { name: '高速關節', per: 0.05, desc: '移動速度 +5%' } };

  /* ---------- 地圖陷阱：敵我不分，引敵人進去一樣有效。P 週期、idle 停機、warn 預警，剩下的時間啟動 ---------- */
  const TRAPS = {
    gas:  { name: '毒氣閥',   r: 120, P: 9,   idle: 4.5, warn: 1,   c: '#a6e34d' },
    fire: { name: '噴火口',   r: 80,  P: 5.6, idle: 3,   warn: 0.9, c: '#ff8a3c' },
    ice:  { name: '冷媒閥',   r: 120, P: 8,   idle: 4,   warn: 1,   c: '#8fd8ff' },
    bomb: { name: '炸藥桶',   r: 155, c: '#ffd65c' },
  };
  const HAZ = ['gas', 'fire', 'ice', 'mine', 'safe', 'bad', 'anchor', 'valve', 'valveOn', 'valveOk', 'pool', 'dry', 'fill', 'rod', 'rodOn', 'rodOk', 'zap', 'zapOn', 'lure', 'glass', 'glassOn', 'glassOk', 'dark', 'belt', 'beltOn', 'meet', 'meetOk', 'sight', 'sightOk', 'pan', 'panLo', 'panHi', 'panOk', 'weight', 'weightOk'], TK = Object.keys(TRAPS);
  const TRAPMAP = { alley: { bomb: [2, 3] }, temple: { gas: [1, 2], ice: [0, 1] }, dock: { bomb: [2, 3], fire: [2, 3] }, power: { ice: [1, 2], gas: [1, 2] }, tower: { fire: [2, 3], gas: [1, 2], bomb: [1, 2], ice: [0, 1] } };

  /* ---------- 路線：五張推進地圖，中間穿插三台主機 ---------- */
  const ROUTE = [
    { map: 'alley',  name: '貨櫃屋巷',   budget: 17, foes: { crawler: 6, gunner: 3, drone: 3 },                                                            end: 'skill' },
    { map: 'temple', name: '水上黑市',   budget: 21, foes: { crawler: 4, gunner: 3, shield: 2, lobber: 1, drone: 3, hive: 1, spitter: 1 },                                       end: 'shop' },
    { boss: 1,       name: '第一間機房', end: 'relic' },
    { map: 'dock',   name: '乾船塢',     budget: 26, foes: { crawler: 3, gunner: 2, shield: 2, bomber: 3, thief: 1, torch: 2, miner: 2 },                              end: 'refine' },
    { map: 'power',  name: '變電層',     budget: 30, foes: { crawler: 3, gunner: 2, shield: 2, sniper: 2, chanter: 1, thief: 1, frost: 2, aegis: 1, hive: 1 },       end: 'shop' },
    { boss: 2,       name: '第二間機房', end: 'relic' },
    { map: 'tower',  name: '企業塔底層', budget: 35, foes: { crawler: 2, gunner: 2, shield: 1, bomber: 1, sniper: 2, chanter: 1, lobber: 1, thief: 1, phase: 2, aegis: 1, frost: 1, torch: 1, spitter: 1, miner: 1 }, end: 'shop' },
    { boss: 3,       name: '頂樓機房', end: 'win' },
    // 隱藏關：六台主機都關過，打完第 8 站可以往下走。勝負不影響這一輪已經通關
    { map: 'deep',   name: '沒有編號的樓層', budget: 32, foes: { crawler: 2, gunner: 1, drone: 2, shield: 1, phase: 1, shade: 3, frost: 1 }, end: 'deep', deep: 1 },
    { boss: 4,       name: '第零機房', end: 'zero', deep: 1 },
  ];
  const LEN = 8, SIX = ['debt', 'tideb', 'gate', 'mirror', 'thunder', 'yama']; // 一輪的站數、本來的六台主機
  const SCALE = { n: [0.7, 1.2, 2.0, 2.55], hp: [1, 1.5, 2.7, 3.75], boss: [0.23, 0.6, 2.15, 2.5], stage: [1, 1.6, 1.8, 2.9, 4.6, 4.8, 7.6, 8, 8.2, 8.4],
    dmg: [0.8, 1, 1.15, 1.15], early: [0.62, 0.78, 0.9, 0.9], man: 0.06, heat: [70, 34], heatR: [60, 40], wait: 60, life: [1, 0.6, 0.55], first: 0.8, twin: 0.55, minT: [26, 36, 30], minZ: [36, 46, 36] }; // minT：最終主機兩條命各自至少撐幾秒，打得比這快時傷害會被壓低
 // 受到的傷害：依人數、前幾站放輕、每多一位真人再少一點（AI 隊友比真人會閃）。heat：主機（heatR：一般房間）打超過幾秒開始過熱，之後每幾秒多受一倍傷害。wait：一半的真人選好後，其他人還有幾秒
  const AI_DMG = 0.5;
  // down：主機斷線（受傷 ×1.5）的秒數
  const DIFF = {
    easy:   { name: '輕鬆', down: 5, hp: 0.72, dmg: 0.7,  gain: 0.8, tip: '先熟悉力場怎麼用' },
    normal: { name: '普通', down: 3, hp: 1,    dmg: 1,    gain: 1,   tip: '要會躲，也要會借力場' },
    hard:   { name: '過載', down: 3, hp: 1.5,  dmg: 1.35, gain: 1.5, tip: '沒有流派就撐不過去', lock: 1 },
    abyss:  { name: '崩潰', down: 3, hp: 2.3,  dmg: 1.75, gain: 2.2, tip: '主機會變身，還會高速移動，有些招穿得過護盾', lock: 1 },
  };

  /* ---------- 黑市工坊：永久強化（用資料碎片購買，可以全部退回） ---------- */
  const ALTAR = {
    dmg:   { name: '火力',   max: 5, cost: [40, 70, 110, 160, 220], per: '傷害 +4%' },
    hp:    { name: '強化骨架',   max: 5, cost: [35, 60, 95, 140, 200],  per: '最大血量 +6%' },
    arm:   { name: '加厚護甲',   max: 5, cost: [35, 60, 95, 140, 200],  per: '護甲上限 +20%' },
    spd:   { name: '推進器',   max: 3, cost: [50, 100, 170],          per: '跑速 +4%' },
    cd:    { name: '散熱',   max: 5, cost: [45, 80, 120, 170, 230], per: '技能冷卻 -3%' },
    field: { name: '大電容',   max: 4, cost: [45, 85, 135, 200],      per: '力場時間 +7%' },
    ult:   { name: '預充能',   max: 3, cost: [60, 110, 180],          per: '招牌技充能 +10%' },
    calm:  { name: '穩定劑',   max: 3, cost: [60, 110, 180],          per: '基礎失真 -4' },
    cred:  { name: '回扣', max: 3, cost: [40, 80, 140],           per: '信用點 +12%' },
    roll:  { name: '重抽',   max: 3, cost: [50, 100, 170],          per: '每輪多一次重抽' },
    head:  { name: '開局晶片', max: 2, cost: [90, 200],               per: '開場多選一次晶片' },
    life:  { name: '備援電源',   max: 1, cost: [260],                   per: '第一次倒地會自己起身' },
    aimer: { name: '自瞄義眼',   max: 1, cost: [150],                   per: '開場就裝好這個義體', need: 'i:aimer' },
  };

  /* ---------- 解鎖簿 ---------- */
  const n = (o, k) => (o && o[k]) || 0;
  const UNLOCKS = [
    { id: 'c:pierce',  how: '關掉任何一台主機',                 need: 1,    get: (s) => s.bossKills },
    { id: 'c:grav',    how: '讓一發子彈穿過 5 座力場',         need: 5,    get: (s) => s.maxPass },
    { id: 'c:rot',     how: '累計觸發 150 次晶片反應',         need: 150,  get: (s) => s.react },
    { id: 's:disc',    how: '走完 4 張地圖',                  need: 4,    get: (s) => s.maps },
    { id: 's:arc',     how: '累計擊倒 250 個敵人',             need: 250,  get: (s) => s.kill },
    { id: 's:lane',    how: '累計借用隊友力場 2,500 次',       need: 2500, get: (s) => s.mate },
    { id: 's:totem',   how: '駭入 5 座砲塔',                  need: 5,    get: (s) => s.hack },
    { id: 'i:aimer',   how: '累計擊倒 500 個敵人',             need: 500, get: (s) => s.kill },
    { id: 'r:tide',    how: '累計扶起或拉回隊友 8 次',         need: 8,    get: (s) => s.save + s.revive },
    { id: 'r:mask',    how: '累計失控 6 次',                  need: 6,    get: (s) => s.ramp },
    { id: 'r:claw',    how: '通關一次（任何難度）',            need: 1,    get: (s) => s.wins },
    { id: 'b:yama',    how: '關掉「電網」',                       need: 1,    get: (s) => n(s.boss, 'thunder') },
    { id: 'd:hard',    how: '通關一次',                       need: 1,    get: (s) => s.wins },
    { id: 'd:abyss',   how: '通關過載難度',                   need: 1,    get: (s) => n(s.diffWin, 'hard') },
  ];
  for (const k in RELICS) if (RELICS[k].boss) UNLOCKS.push({ id: 't:' + k, how: `關掉「${BOSSES[RELICS[k].boss].name}」`, need: 1, get: (s) => n(s.boss, RELICS[k].boss) });
  for (const r of RO) UNLOCKS.push({ id: 'c:' + ROLES[r].own[1], how: `用${ROLES[r].name}累計關掉 2 台主機`, need: 2, get: (s) => n(s.roleBoss, r) });
  const LOCKED = new Set(UNLOCKS.map((u) => u.id)); // 沒列在這裡的，一開始就能用
  /* ---------- 隊員檔案：每人三段，依序解鎖。how 條件、gain 碎片。文字在 lines.js ---------- */
  const TIES = { guard: 'gate', paper: 'mirror', seal: 'thunder', tide: 'tideb', mask: 'yama', claw: 'debt' }; // 中繼手沒有特定的主機，要關三台不同的
  const FILES = [
    { gain: 40,  how: () => '用這個角色關掉一台主機', ok: (s, r) => n(s.roleBoss, r) >= 1 },
    { gain: 60,  how: (r) => (TIES[r] ? `用這個角色關掉「${BOSSES[TIES[r]].name}」` : '用這個角色關掉三台不同的主機'), ok: (s, r) => (TIES[r] ? n(s.rk, r + ':' + TIES[r]) >= 1 : Object.keys(BOSSES).filter((g) => n(s.rk, r + ':' + g) > 0).length >= 3) },
    { gain: 100, how: () => '用這個角色通關一次', ok: (s, r) => n(s.roleWin, r) >= 1 },
  ];
  const unlockName = (id) => { const [t, k] = id.split(':'); return { c: () => `晶片「${CHIPS[k].name}」`, s: () => `技能「${SKILLS[k].name}」`, r: () => `拆線人「${ROLES[k].name}」`, b: () => `新主機「${BOSSES[k].name}」`, d: () => `難度「${DIFF[k].name}」`, t: () => `零件「${RELICS[k].name}」`, f: () => `${ROLES[k].name}的隊員檔案`, i: () => `義體「${IMPLANTS[k].name}」` }[t](); };

  // 紅、橘紅、洋紅只留給敵人和危險區；自己人用青、藍、紫、黃綠，晶片用金、藍、綠、紫
  const COLORS = ['#3fe0cf', '#5b9dff', '#c48bff', '#b9e35a'], HOSTILE = '#ff4b36';
  // 力場疊太多的上限：back 每座最多退幾秒冷卻、part 每次施放最多退掉幾成、heal 重疊的回血打幾折、max 同一個技能最多同時幾座
  const ARMOR = { base: 0.5, per: 0.1 }; // 護甲上限：沒升級是各招原本的一半，黑市工坊「加厚護甲」每級加原本的一成，滿級回到原本
  const STACK = { back: 2, part: 0.35, heal: 0.25, max: 3 };
  const LEARN = 60; // 診所學技能的價錢
  // 主選單右下角的更新日誌，最新的放最前面。v 版本、d 日期、t 標題、l 內容
  const NEWS = [
    { v: '2.5.5', d: '2027.01.02', t: '雙哨靠在一起沒那麼硬', l: ['兩台哨兵靠近時的減傷，從六成降到四成五', '引開它們再打，還是比較快'] },
    { v: '2.5.4', d: '2027.01.02', t: '主機第一條命血量減少', l: ['有第二條命的主機，第一條命的血量減少兩成', '電網、終審和零號每個難度都適用，雙哨和鏡像只有崩潰難度適用', '後面幾條命的血量沒有變'] },
    { v: '2.5.3', d: '2027.01.02', t: '漲潮改名海水倒灌', l: ['突發狀況「漲潮」改叫「海水倒灌」，效果沒有變'] },
    { v: '2.5.2', d: '2027.01.02', t: '修正停電地圖沒有畫面', l: ['選到「全區停電」的地點後，畫面會整個變黑，已經修好', '卡在黑畫面的人，重新整理後按「繼續」就能接著打，進度都還在'] },
    { v: '2.5.1', d: '2027.01.01', t: '海浪改標紅色', l: ['海浪來之前，會經過的地方顯示紅條，站到沒有紅條的缺口就安全', '不再顯示綠色的安全區。零號和終審的海浪也一樣'] },
    { v: '2.5.0', d: '2027.01.01', t: '終審搬出了天平', l: ['全員站上秤，讓兩邊一樣重，它就會停機', '每個人算一份，砝碼也算一份。用身體就能推動砝碼', '時間到還不平，重的那一邊會被重擊，記得離開'] },
    { v: '2.4.9', d: '2027.01.01', t: '雙哨可以引來對撞', l: ['兩台會退到兩邊，同時瞄準你', '站進中間的圈，等它們衝過來再閃開，兩台就會撞在一起停機', '兩人以上時，兩台各瞄一個人，被瞄準的兩個人要站在一起'] },
    { v: '2.4.8', d: '2027.01.01', t: '清算會扣押你的血量', l: ['它會把全隊一部分血量鎖進保險箱，用輸送帶送走', '趕在送走前打開，血量會還給你們，還會炸傷它', '來不及打開，就會變成它的護盾。一個人只會有一座，時間也比較長'] },
    { v: '2.4.7', d: '2027.01.01', t: '鏡像會關燈混進假影裡', l: ['關燈後會出現四個一模一樣的它，只有一個是本體', '站到亮起的鏡子旁，鏡子會自己轉。照出倒影就離開，雷射會反射回去，讓它停機', '一個人只要轉一面鏡子。兩人以上有兩面，都照對會停更久'] },
    { v: '2.4.6', d: '2026.12.31', t: '把雷引回去，電網會短路', l: ['電網蓄雷時，兩格地板會通電，雷會鎖定你們', '把雷帶到發光的接地棒旁邊再閃開，電網就會短路，趁機全力打', '一個人只有一道雷。兩人以上有兩道，要打到不同的接地棒'] },
    { v: '2.4.5', d: '2026.12.31', t: '可以看隊伍每秒傷害', l: ['設定裡多了「隊伍傷害量表」，預設是關的', '打開後，戰鬥時右上方會顯示每個人的每秒傷害', '後面的百分比，是這一站裡每個人打出的傷害佔多少'] },
    { v: '2.4.4', d: '2026.12.31', t: '洩洪的機房多了蓄洪池', l: ['洩洪會潛進池子裡，這時候很難打傷它', '踩開兩個水閥把水放掉，它就會卡在池底，趁機全力打', '一個人玩可以一個一個踩，兩人以上要同時有人站著'] },
    { v: '2.4.3', d: '2026.12.31', t: '排行榜每次都能上榜', l: ['每次通關都會上傳，不再只留最快的一筆', '每人每天可以上榜 5 次，換不同的隊友一起通關會多給次數，最多加 6 次', '破自己的最快紀錄不扣次數'] },
    { v: '2.4.2', d: '2026.12.31', t: '四人主機戰縮短、護甲調整', l: ['四個人一起打時，主機的血量減少約四分之一', '護甲上限減半。黑市工坊新增「加厚護甲」，升到滿級就和以前一樣'] },
    { v: '2.4.1', d: '2026.12.30', t: '電網不再拖時間', l: ['主機「電網」的電塔更快拆掉，血量也少一點，招式和傷害不變', 'AI 隊友的重裝員和超頻者會走近再開火，不會站在遠處打不到人'] },
    { v: '2.4.0', d: '2026.12.30', t: '零號的新招', l: ['零號會把兩台主機的招合成一招，共五種融合技：潮汐帳單、高壓水牢、鏡面哨站、連帶判決、雷擊證人', '零號會吸血了：綠線連上時跑遠、站進力場，或用帶晶片的子彈打她，都能斷線', '最後一條命剩三成血時，零號會借走你們其中一個人的大招', '每一種晶片，零號都有對應的招式', '「汲取」改成每 3 秒回一次血', '自瞄義眼改成擊倒 500 個敵人就解鎖'] },
    { v: '2.3.0', d: '2026.12.30', t: '手機更順', l: ['手機的戰鬥畫面順很多，「省電」畫質也重做過', '覺得卡的時候會自動調低畫質，還是卡就改成穩定的每秒 30 格', '補血道具加上會閃的綠色光圈，更容易看到', '新增匿名對局統計，用來調整難度。不含名字，可以在設定關閉'] },
    { v: '2.2.0', d: '2026.12.30', t: '全像素化', l: ['戰場、角色、主機、敵人和地圖全部改成像素風格', '射擊、技能、大招和爆炸照像素畫的方式重新設計', '介面和字型也一起換了，角色立繪、劇情圖和主選單維持原樣', '規則和數值不變，存檔照舊'] },
    { v: '2.0.0', d: '2026.12.30', t: '沒有編號的樓層', l: ['六台主機都關過一次之後，打完最後一站可以繼續往下走', '第七台主機：它記得你們打倒過誰，也會用你們帶的晶片', '兩個結局，由全隊投票決定', '新增序章：第一次玩可以先跟阿零練兩分鐘，隨時能跳過，之後在劇情檔案重玩'] },
    { v: '1.6.1', d: '2026.12.30', t: '路線自己選', l: ['每站之後三選一：地圖、委託條件、突發狀況和岔路內容都先看得到', '新的岔路房間：限時清場、護送貨車、懸賞目標、黑市賭局，還有三個會求救的人', '老周和小滿會在下一場主機戰來幫忙，情報商人阿標會花錢跟你們買情報', '四種突發狀況：全區停電、漲潮、機器內鬨、空投轟炸', '路線會影響通關時間，排行榜換成第 2 季'] },
    { v: '1.5.0', d: '2026.12.30', t: '主機認得你了', l: ['主機的開場白會看你的角色、流派，還有上次誰贏。血量剩一半和關機時也會說話', '新增隊員檔案：七位拆線人各有三段故事，達成條件就解鎖，並送資料碎片', '主機會越打越破：外殼裂開、冒煙、露出核心，看得出快贏了'] },
    { v: '1.4.2', d: '2026.12.30', t: '主機登場畫面、主機移動招', l: ['主機登場和變身的畫面播完才開打，播放時整場暫停，不計時也不會受傷', '多人連線會等所有人看完再一起開始', '普通、過載難度的主機也會用移動招，速度比崩潰慢，沒有無敵，護盾擋得住'] },
    { v: '1.4.1', d: '2026.12.29', t: '移除晶片「抽成」', l: ['移除會掉信用點的晶片「抽成」，它讓全隊的錢多到用不完，診所失去取捨', '進行中的存檔如果裝著這片晶片，續玩時那個插槽會空出來'] },
    { v: '1.4.0', d: '2026.12.29', t: '崩潰難度：主機動起來', l: ['崩潰難度的六台主機各有一種高速移動：追擊、潛行、飄移、閃現、解體追蹤、蛇行', '新的紫色攻擊會穿過護盾，站在盾裡只能擋掉一半傷害；雙哨會直接撞碎稜鏡牆', '洩洪潛水、終審宣判時短暫打不到，畫面會有提示', '崩潰難度主機的傷害提高到 1.5 倍，SOLO 是 1.25 倍'] },
    { v: '1.3.0', d: '2026.12.29', t: '練習場、手把、破拆手融合', l: ['新增練習場：自由搭配技能、晶片、融合、義體，對著靶機看每秒傷害，還沒解鎖的也能試', '破拆手新增 13 種融合大招：「躍空」系列不需要力場技能，關掉第一台主機就能拿到「躍空縛網」', '支援手把，選單也能操作；設定裡可以改鍵盤、滑鼠和手把的按鍵', '新義體「自瞄義眼」：沒按開火時自動攻擊最近的敵人。累計擊倒 1,500 個敵人解鎖，黑市工坊可以買成開場自帶'] },
    { v: '1.2.0', d: '2026.12.29', t: '自動存檔、SOLO、排行榜', l: ['每過一站自動存檔，關掉網頁也能從那一站的開頭繼續', '房主離線時會等他回來，也可以由任何一位隊友接手開房，房號不變', '新增 SOLO 模式：不帶 AI，一個人打完八站', '新增通關排行榜：單人榜看 SOLO，多人榜看兩位以上真人的隊伍，四種難度分開排', '主選單重新安排'] },
    { v: '1.1.2', d: '2026.12.28', t: '力場修正、診所學技能', l: ['修正力場冷卻會一直退回，疊出幾十座力場和無限回血的問題', '同一個技能最多同時三座力場；重疊的回血只有最強的一座算全額', '診所可以花 60 點學一項技能，技能欄滿了也能換', '跳過技能前會再問一次', '修正文字設成「大」時超出畫面'] },
    { v: '1.1.1', d: '2026.12.28', t: '主機斷線時間調整', l: ['普通、過載、崩潰難度：主機斷線從 5 秒改成 3 秒', '輕鬆難度維持 5 秒'] },
    { v: '1.1.0', d: '2026.12.27', t: '主選單換新裝', l: ['主選單重新設計，名字和雲端存檔移到右上角', '新增更新日誌，就是你現在看的這個'] },
    { v: '1.0.1', d: '2026.12.27', t: '連線更穩、更安全', l: ['斷線後重新加入，會回到自己原本的角色', '加強連線安全，加入陌生人的房間更放心'] },
    { v: '1.0.0', d: '2026.12.27', t: '正式版上線', l: ['新角色「破拆手」：近戰刀客，通關一次就能解鎖', '新晶片「反刃」「獵殺」，新增六種融合大招', '修正最終主機一直被冰凍時打不死的問題'] },
    { v: '0.9.0', d: '2026.12.27', t: '主機會變身', l: ['崩潰難度的主機會變身，最後一台有三條命', '主機戰會叫來小怪', '分裂晶片：多穿一座分裂力場一定更強'] },
  ];
  return { DAM, ROD, GLASS, SAFE, DUEL, LAW, ARMOR, DUO, DRAIN, VERSION, SEASON, STACK, LEARN, NEWS, MAXLV, SKILLS, SK, CHIPS, CH, split, REACT, ROLES, RO, BUILD, TUNE, lives, bigger, SQUAD, IMPLANTS, RELICS, FUSE, CONTRACTS, FORKS, PAIR, JOB, EVENT, LAND, LOAD, FOES, FO, BOSSES, HINTS, MOVES, HELL, GLIDE, OVER, TRAPS, TK, HAZ, TRAPMAP, LEN, SIX, ROUTE, SCALE, AI_DMG, DIFF, ALTAR, UNLOCKS, LOCKED, FILES, TIES, unlockName, COLORS, HOSTILE };
});
