/* 劇情：第一次玩的開場、阿零的無線電、通關後的收尾。要改字就改這個檔案。 */
(function () {
  'use strict';
  const PAGES = {
    intro: [
      { img: 's1', t: ['十一年前，沉港把水、電、帳款、邊境、監控和法院，交給六台主機管。', '停電少了，排隊也少了。那幾年，大家都說值得。'] },
      { img: 's2', t: ['後來它們開始留人。欠錢的，越界的，被算出將來會犯罪的。', '人被讀進系統裡。身體送回家，眼睛睜著，叫名字沒有反應。'] },
      { img: 's3', t: ['留在系統裡的那一份，我們叫「殘響」。', '把殘響刻成晶片插進身體，他會的，你就會。插太多，他會想把身體要回去。'] },
      { img: 's4', t: ['會去機房拔線的人，叫「拆線人」。', '沒有制服，沒有薪水，也沒有人承認我們存在。'] },
      { img: 'title', t: ['我叫阿零，在無線電裡替你們帶路。不用問我在哪裡。', '今晚要關三台主機。準備好就出發。'] },
    ],
    end1: [
      { img: 's5', t: ['第三台關機的時候，整座沉港黑了四秒。', '無線電裡全是你們的喘氣聲。你這才想起來，從來沒聽過阿零呼吸。'] },
      { img: 's3', t: ['「我以為關掉它，我就會跟著消失。」', '「結果我還在。所以我不在這一台裡面。」'] },
      { img: 'title', t: ['「六台只關了三台，備援天亮前就會上線。」', '「能不能……再陪我找一次？」'] },
    ],
    end2: [
      { img: 's5', t: ['六台主機，你們都親手關過一次了。', '最後那台裡面，有一個沒有編號的檔案。建檔日期比六台主機都早。'] },
      { img: 's2', t: ['阿零讀完，很久沒有說話。', '「原來它們不是把我關起來。它們是照著我做的。」'] },
      { img: 's1', t: ['「沒關係。這樣我就知道它們會怎麼想了。」', '「下次開機的時候，換我先等在那裡。」'] },
    ],
    endcut: [
      { img: 'zero', t: ['七台都不動了，只剩中間那圈光。最後一條線在你手上。', '「拔吧，」阿零說，「我數到三。你們不要聽。」'] },
      { img: 'e1', t: ['「一。」', '「二。」', '沒有三。'] },
      { img: 's1', t: ['沉港天亮了。被讀進系統的人一個一個醒過來，第一句話都在問現在幾點。', '沒有人知道這十一年是誰在替他們留著燈。你知道。'] },
      { img: 'e1', t: ['三個月後，據點那支壞掉的電話響了。', '你接起來。雜訊很大，很遠的地方，有人小聲地問：', '「……你那邊，現在幾點？」'] },
    ],
    endkeep: [
      { img: 'zero', t: ['你把線放下。那圈光閃了一下，像有人鬆了一口氣。', '「你確定？」阿零說，「我是它們的第一份草稿。它們會的，我都會。」'] },
      { img: 'e2', t: ['「我知道怎麼讓它們不再醒來。可是得有人一直醒著，看著它們。」', '「沒關係，我本來就不太會睡。」'] },
      { img: 's1', t: ['沉港天亮了。水、電、門鎖都還在動，但沒有人再被留下來。', '報修專線重新開通。接電話的女孩聲音很好聽，只是從來不說她在哪裡。'] },
      { img: 'e2', t: ['每天凌晨四點十七分，全城的燈會暗一秒。', '那是她在確認，自己還是不是自己。', '她請你們常回來看看。萬一哪天，接電話的人不是她。'] },
    ],
    proend: [
      { img: 'title', t: ['「訊號很清楚。你比我想的還會打。」', '「休息一下，換好裝備就來找我。真的那幾台，不會站著讓你打。」'] },
    ],
  };
  // 第一次到每張地圖、第一次遇到每台主機時講一句
  const RADIO = {
    dark: '電被切了，我這邊也看不到你們。好消息是，它們也看不遠。', tide: '水要上來了。淹水的時候大家都慢，別在那時候衝。', riot: '兩批機器搶同一塊地盤，讓它們先打。你們撿剩的就好。', raid: '上面有轟炸機在丟東西。紅圈亮了就走，順便把它們引進去。',
    aftercut: '……喂？訊號不太好。我是誰不重要，路我還認得。走吧。', afterkeep: '我在。這次兩邊都是我，路會好找一點。',
    zero2: '它開始用你們的晶片了。那些招你們自己最清楚，知道怎麼打，就知道怎麼躲。', zero3: '……那個聲音在哭。不要管我，繼續打。',
    alley: '這一帶的人都搬光了，只剩巡邏機。跟著地上的箭頭走，門我來開。', temple: '黑市上個月還在做生意。別掉進水裡，底下的抽水機沒關。', dock: '輸送帶是它在控制的，會把你們往敵人那邊送。反過來用也行。', power: '黃框的地板會通電，閃黃光就離開。放心，它們的機器也會被電。', tower: '門口還掛著「為您服務」。往上走，今晚最後一台在頂樓。',
    debt: '它會把你們的血鎖進保險箱。趕在送走前打開，血就會回來。', tideb: '它會躲進池子裡。踩開兩個水閥把水放掉，它就擱淺了。', gate: '兩台會從兩邊一起衝過來。站到中間引它們，最後一刻閃開，讓它們自己撞。', mirror: '它一關燈就混進假影裡。去轉鏡子，照得出倒影的那個才是它。', thunder: '雷鎖定誰，誰就往發光的接地棒跑，再閃開。讓它電到自己。', yama: '它要用天平審你們。把砝碼推上去，人再站另一邊。兩邊一樣重，它就判不下去。',
    thunder2: '它把備用電源全部接上了。看到子彈停在半空，就往旁邊讓。', yama2: '它要跳過上訴，直接執行。先亮的那一邊是騙你們的。',
    gate2: '兩台接在一起了。它撞牆的時候會露出縫，抓那個空檔。', mirror2: '它把其他主機的招都搬出來了。別慌，每一招你們都看過。',
    thunder3: '它在抽整個港區的電。腳下亮紅線就跑，一定有一塊是安全的。', yama3: '這是它最後一條命了。待在綠圈裡，把力場留到被宣判的時候。',
  };
  const $ = (s) => document.querySelector(s); let cur = null;
  function draw() {
    const { pages, i } = cur, p = pages[i], im = $('#st-img'); im.classList.remove('on'); void im.offsetWidth; im.style.backgroundImage = `url(img/${p.who ? 'title-hd' : p.img}${p.img === 'title' || p.img === 'zero' ? '-hd' : ''}.webp)`; const fg = $('#st-who'); fg.hidden = !p.who; $('#s-story').classList.toggle('file', !!p.who); if (p.who) { fg.style.backgroundImage = `url(img/${p.who}.webp)`; fg.textContent = ''; } im.classList.add('on');
    $('#st-text').innerHTML = (cur.cap ? `<h3>${cur.cap}</h3>` : '') + p.t.map((x, k) => `<p style="animation:fadeUp .6s ${0.25 + k * 0.9}s both">${x}</p>`).join(''); $('#st-nav em').innerHTML = pages.map((_, k) => `<u class="${k <= i ? 'on' : ''}"></u>`).join(''); $('#st-next').textContent = i === pages.length - 1 ? cur.last : '下一頁'; $('#st-next').focus({ preventScroll: true });
  }
  function play(ids, cb, last) { const pages = [].concat(ids).flatMap((k) => PAGES[k] || []); if (!pages.length) { if (cb) cb(); return; } cur = { pages, i: 0, cb, last: last || '繼續' }; $('#s-story').hidden = false; draw(); }
  function end() { if (!cur) return; const f = cur.cb; cur = null; $('#s-story').hidden = true; if (f) f(); }
  function next() { if (!cur) return; if (++cur.i >= cur.pages.length) { cur.i--; end(); } else draw(); }
  $('#st-next').onclick = (e) => { e.stopPropagation(); next(); }; $('#st-skip').onclick = (e) => { e.stopPropagation(); end(); }; $('#s-story').onclick = next;
  addEventListener('keydown', (e) => { if (!cur) return; if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); end(); } else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) next(); } else e.stopImmediatePropagation(); }, true);
  let tm = 0; function radio(k) { const s = RADIO[k], e = $('#radio'); if (!s) return; e.className = ''; e.innerHTML = `${window.Icons.svg('radio')}<b>阿零</b>${s}`; e.hidden = true; void e.offsetWidth; e.hidden = false; window.Sound.play('radio', { vol: 0.5 }); clearTimeout(tm); tm = setTimeout(() => { e.hidden = true; }, 5200 + s.length * 70); }
  function say(name, s, cls) { const e = $('#radio'); if (!s || !e.hidden) return false; e.className = cls || 'host'; e.innerHTML = `${window.Icons.svg(cls ? 'user' : 'host')}<b>${name}</b>${s}`; e.hidden = false; window.Sound.play('radio', { vol: 0.4 }); clearTimeout(tm); tm = setTimeout(() => { e.hidden = true; }, cls ? 5600 : 4200); return true; } // 主機說話；阿零正在講就讓她講完
  function file(r, i, cb) { const f = window.Lines.FILE[r][i]; if (!f) return; cur = { pages: f.t.map((t) => ({ who: r, t })), i: 0, cb, last: '回到檔案', cap: `${window.DATA.ROLES[r].name}　${'一二三'[i]}、${f.n}` }; $('#s-story').hidden = false; draw(); }
  function hush() { clearTimeout(tm); $('#radio').hidden = true; }
  window.Story = { play, radio, say, file, hush, get on() { return !!cur; }, PAGES, RADIO };
})();
