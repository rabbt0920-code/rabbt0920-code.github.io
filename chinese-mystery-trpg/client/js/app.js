(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const statNames = TRPGRules.ATTRIBUTE_NAMES;
  const statShort = { str:"力量", dex:"敏捷", con:"體質", int:"智力", ins:"靈感", cha:"魅力" };
  const skillNames = {
    athletics:"體能", acrobatics:"身法", stealth:"潛行", investigation:"調查",
    folklore:"民俗學識", medicine:"醫術", perception:"觀察", insight:"洞察",
    occult:"異聞", persuasion:"說服", deception:"欺瞞", survival:"求生", melee:"近戰"
  };
  const SAVE_KEY = "yiwenlu-save-v3";
  const LEGACY_SAVE_KEY = "yiwenlu-save";
  let state = TRPGCampaign.createCampaign({ mode:"solo", started:false });
  let itemCatalog = {};
  let skillCatalog = {};
  let occupationCatalog = {};
  let characterCreationRules = TRPGCharacterCreation.FALLBACK_RULES;
  let creationMode = "solo";
  let creationDraft = null;
  let activeView = "narrative";
  let storyReady = false;
  let explorePosition = { x:1, y:4 };
  let explorationMap = { width:8, height:6, start:{x:1,y:4}, blocked_cells:[], objects:{} };
  let encounterData = { map:{width:8,height:6,blocked_cells:[]}, player_start:{x:1,y:4}, enemies:[], rules:{} };
  function createEncounterState(active) {
    const template = encounterData.enemies[0] || {id:"shade",name:"異影",hp:4,maxHp:4,x:6,y:2,defense:12,attack_bonus:2,damage:"1d4"};
    return {
      active:Boolean(active), round:active ? 1 : 0,
      player:{...encounterData.player_start},
      enemy:{...template, attackBonus:Number(template.attack_bonus ?? template.attackBonus ?? 0)},
      guarding:false, moved:false
    };
  }

  function safeText(value) { return String(value ?? ""); }
  function escapeHTML(value) {
    return safeText(value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  }
  function addLog(message, type) {
    state.log.unshift({ msg:safeText(message), type:type || "", time:new Date().toLocaleTimeString("zh-TW", {hour:"2-digit",minute:"2-digit"}) });
    if (state.log.length > 100) state.log.length = 100;
    renderLog();
  }
  function renderLog() {
    const container = $("log");
    container.replaceChildren();
    if (!state.log.length) {
      const empty = document.createElement("p"); empty.className = "log-muted"; empty.textContent = "你的調查紀錄將顯示於此。"; container.append(empty); return;
    }
    state.log.slice(0, 30).forEach(entry => {
      const line = document.createElement("p"); line.className = entry.type || "";
      const time = document.createElement("span"); time.style.color = "#827568"; time.textContent = `[${entry.time || ""}] `;
      line.append(time, document.createTextNode(entry.msg)); container.append(line);
    });
  }
  function setScenePosition(node) {
    const meta = $("scene-meta");
    if (meta) {
      const spans = meta.querySelectorAll("span");
      if (spans[0]) spans[0].textContent = node.location || "未知地點";
      if (spans[1]) spans[1].textContent = node.time || "";
    }
    const tag = document.querySelector(".scene-tag");
    if (tag) tag.textContent = node.chapter || "調查紀錄";
  }
  function renderScene() {
    if (!storyReady) return;
    const scene = TRPGStory.getScene(state.story.sceneId);
    $("scene-title").textContent = scene.title;
    $("scene-text").textContent = scene.text;
    $("scene-extra").textContent = scene.note || "";
    setScenePosition(scene);
    const container = $("choices"); container.replaceChildren();
    TRPGStory.availableChoices(state).forEach(choice => {
      const button = document.createElement("button");
      button.className = "choice";
      button.dataset.action = choice.id;
      const label = document.createElement("span"); label.className = "choice-label"; label.textContent = choice.label;
      const hint = document.createElement("span"); hint.textContent = choice.hint || (choice.check ? `DC ${choice.check.dc}` : "繼續");
      button.append(label, hint); container.append(button);
    });
  }
  function render() {
    const character = state.character;
    $("char-name").textContent = character.name;
    $("char-role").textContent = `${character.role}・Lv.${character.level}`;
    $("hp-text").textContent = `${character.hp} / ${character.maxHp}`;
    $("san-text").textContent = `${character.sanity} / ${character.maxSanity}`;
    $("hp-bar").style.width = `${character.maxHp ? character.hp / character.maxHp * 100 : 0}%`;
    $("san-bar").style.width = `${character.maxSanity ? character.sanity / character.maxSanity * 100 : 0}%`;
    $("stats-grid").innerHTML = Object.entries(character.stats).map(([key, score]) => {
      const bonus = TRPGRules.modifier(score);
      return `<div class="stat"><b>${score}</b><span>${statShort[key]} ${bonus >= 0 ? "+" : ""}${bonus}</span></div>`;
    }).join("");
    $("clue-count").textContent = `${state.clues.length} 條`;
    const clueList = $("clue-list"); clueList.replaceChildren();
    if (!state.clues.length) {
      const empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "尚未發現線索"; clueList.append(empty);
    } else {
      state.clues.forEach(clue => { const li = document.createElement("li"); li.textContent = `✦ ${clue.text}`; clueList.append(li); });
    }
    $("mode-label").textContent = state.mode === "solo" ? "單人調查" : "多人房間設定（連線待接入）";
    renderLog();
  }
  function renderRoll(result) {
    $("die-result").textContent = result.kept;
    const diceText = result.dice.length > 1 ? `（擲出 ${result.dice.join("、")}，取${result.mode === "advantage" ? "高" : "低"}）` : "";
    const totalText = `D20 ${result.kept} ${result.abilityModifier >= 0 ? "+" : ""}${result.abilityModifier}` +
      `${result.skillBonus ? ` ${result.skillBonus >= 0 ? "+" : ""}${result.skillBonus}` : ""}` +
      `${result.situationalModifier ? ` ${result.situationalModifier >= 0 ? "+" : ""}${result.situationalModifier}` : ""} = ${result.total}`;
    const verdict = result.critical ? "大成功！" : result.fumble ? "大失敗！" : result.success ? "成功" : "失敗";
    const message = `${result.label}：${totalText}，DC ${result.dc}。${verdict}${diceText}`;
    $("roll-result").textContent = message;
    TRPGCampaign.recordRoll(state, { ...result, message }, state.character.name);
    addLog(message, result.success ? "success" : "failure");
  }
  function runCheck(config) {
    const result = TRPGRules.check(state.character, config);
    renderRoll(result);
    return result;
  }
  function addClue(clue) {
    const added = TRPGCampaign.addClue(state, clue);
    if (added) addLog(`取得線索：${clue.text}`, "success");
    render();
  }
  function handleChoice(choiceId) {
    try {
      const result = TRPGStory.resolveChoice(state, choiceId);
      if (result.checkResult) renderRoll(result.checkResult);
      result.effects.forEach(effect => {
        if (effect.type === "clue") addLog(effect.text, "success");
        else addLog(effect.text, effect.type === "resource" && effect.delta < 0 ? "failure" : "");
      });
      if (choiceId === "restart_chapter") {
        state.clues = [];
        state.story.flags = {};
        state.story.actedChoices = [];
        state.encounter = { active:false, round:0, turnIndex:0, participants:[] };
        addLog("本章已重新開始。", "success");
      }
      render(); renderScene();
    } catch (error) {
      addLog(error.message, "failure");
    }
  }
  function makeCharacterDraft(occupationId) {
    const occupation = occupationCatalog[occupationId] || occupationCatalog.wanderer;
    const skillRanks = Object.fromEntries(Object.keys(skillCatalog).map(id => [id, Number(occupation.skills?.[id] || 0)]));
    return {
      name: "",
      occupation: occupationId in occupationCatalog ? occupationId : Object.keys(occupationCatalog)[0],
      background: "因一封無名書信來到青石村。",
      stats: TRPGCharacterCreation.recommendedStats(occupationId, occupation),
      skills: skillRanks
    };
  }
  function currentCreationValidation() {
    return TRPGCharacterCreation.validate(creationDraft, {
      occupations: occupationCatalog, skills: skillCatalog, items: itemCatalog
    });
  }
  function creatorResourcesPreview() {
    const resources = characterCreationRules.resources;
    const hp = Math.max(resources.minimum, resources.hpBase + TRPGRules.modifier(creationDraft.stats.con) * resources.hpPerConModifier);
    const sanity = Math.max(resources.minimum, resources.sanityBase + TRPGRules.modifier(creationDraft.stats.ins) * resources.sanityPerInsModifier);
    return { hp, sanity };
  }
  function syncCreatorTextFields() {
    const name = $("creator-name");
    const background = $("creator-background");
    if (name) creationDraft.name = name.value;
    if (background) creationDraft.background = background.value;
  }
  function refreshCreatorStatus() {
    if (!creationDraft) return;
    const validation = currentCreationValidation();
    const confirm = $("creator-confirm");
    const status = $("creator-validation");
    if (confirm) confirm.disabled = !validation.valid;
    if (status) {
      status.textContent = validation.valid ? "配置完成，可以建立角色。" : (validation.errors[0] || "請完成點數分配。");
      status.classList.toggle("valid", validation.valid);
    }
  }
  function renderCharacterCreator() {
    if (!creationDraft) return;
    const occupation = occupationCatalog[creationDraft.occupation];
    const validation = currentCreationValidation();
    const attrRemaining = validation.attributeRemaining;
    const skillRemaining = validation.skillRemaining;
    const occupationOptions = Object.entries(occupationCatalog).map(([id, item]) =>
      `<option value="${escapeHTML(id)}" ${creationDraft.occupation === id ? "selected" : ""}>${escapeHTML(item.name)}</option>`
    ).join("");
    const attributeCards = TRPGRules.ATTRIBUTE_KEYS.map(key => {
      const value = Number(creationDraft.stats[key]);
      const cost = TRPGCharacterCreation.pointCost(value);
      const nextCost = value < characterCreationRules.attributes.max
        ? TRPGCharacterCreation.pointCost(value + 1) - cost : Infinity;
      const canIncrease = value < characterCreationRules.attributes.max && attrRemaining >= nextCost;
      return `<div class="creation-attribute">
        <div class="creation-attribute-name">${escapeHTML(statNames[key])}</div>
        <div class="creation-adjust"><button type="button" class="stepper" data-stat-change="${key}" data-delta="-1" ${value <= characterCreationRules.attributes.min ? "disabled" : ""} aria-label="降低${statShort[key]}">−</button><b>${value}</b><button type="button" class="stepper" data-stat-change="${key}" data-delta="1" ${canIncrease ? "" : "disabled"} aria-label="提高${statShort[key]}">＋</button></div>
        <div class="creation-modifier">修正 ${TRPGRules.modifier(value) >= 0 ? "+" : ""}${TRPGRules.modifier(value)} · 消耗 ${cost} 點</div>
      </div>`;
    }).join("");
    const skillRows = Object.entries(skillCatalog).map(([id, skill]) => {
      const baseRank = Number(occupation.skills?.[id] || 0);
      const targetRank = Number(creationDraft.skills[id] ?? baseRank);
      const options = Array.from({ length: characterCreationRules.skills.maxRank - baseRank + 1 }, (_, index) => baseRank + index)
        .map(rank => `<option value="${rank}" ${targetRank === rank ? "selected" : ""}>${rank}｜${characterCreationRules.skills.rankNames[rank] || "熟練"}（+${TRPGRules.proficiency(rank)}）</option>`).join("");
      const spent = targetRank - baseRank;
      return `<label class="creation-skill-row"><span><b>${escapeHTML(skill.name)}</b><small>${escapeHTML(statShort[skill.attribute] || "")}${baseRank ? ` · 職業基礎 Rank ${baseRank}` : " · 自由選修"}</small></span><select data-creator-skill="${escapeHTML(id)}">${options}</select><em>${spent ? `+${spent} 點` : "基礎"}</em></label>`;
    }).join("");
    const gear = (occupation.equipment || []).map(id => {
      const item = itemCatalog[id];
      if (!item) return "";
      const slot = item.slot === "weapon" ? "武器" : item.slot === "armor" ? "防具" : item.type === "consumable" ? "消耗品" : "工具";
      const amount = id === "healing_powder" ? " ×2" : "";
      return `<li><span>${escapeHTML(item.name)}${amount}</span><small>${slot}</small></li>`;
    }).join("");
    const resources = creatorResourcesPreview();
    const skillPointsText = `${validation.skillSpent} / ${characterCreationRules.skills.budget}`;
    const attributePointsText = `${validation.attributeSpent} / ${characterCreationRules.attributes.budget}`;
    const statusText = validation.valid ? "配置完成，可以建立角色。" : validation.errors[0] || "請完成點數分配。";
    $("modal-title").textContent = "建立你的調查者";
    $("modal-content").innerHTML = `
      <div class="creator-intro"><p>先選擇出身職業，再分配屬性與技能。職業決定基礎訓練與隨身裝備，但不會限制你的培養方向。</p><span>角色建立規則 v1</span></div>
      <div class="creator-section"><h3>01｜人物身分</h3><div class="creator-identity-grid">
        <label>角色姓名<input id="creator-name" maxlength="16" placeholder="輸入角色姓名" value="${escapeHTML(creationDraft.name)}"></label>
        <label>出身職業<select id="creator-occupation">${occupationOptions}</select></label>
      </div><p class="creator-occupation-desc">${escapeHTML(occupation.description || "")}</p><p class="creator-recommendation">${escapeHTML(occupation.suggestion || "職業提供基礎技能與裝備，屬性仍可自由配置。")}</p></div>
      <div class="creator-section"><div class="creator-section-title"><h3>02｜能力屬性</h3><span class="point-counter ${attrRemaining < 0 ? "over" : ""}">已使用 ${attributePointsText} 點</span></div>
        <p class="creator-help">所有屬性從 8 開始。使用 27 點購點分配，建立時最低 8、最高 15；按「套用職業建議」可快速帶入建議配置。</p>
        <div class="creation-attributes">${attributeCards}</div>
        <button type="button" class="inline-action" id="creator-apply-suggested">套用職業建議配置</button>
      </div>
      <div class="creator-section"><div class="creator-section-title"><h3>03｜技能訓練</h3><span class="point-counter ${skillRemaining < 0 ? "over" : ""}">已使用 ${skillPointsText} 點</span></div>
        <p class="creator-help">職業技能是免費基礎訓練；另外有 4 點自由技能點。每提升一個 Rank 花費 1 點，建立時最高可到 Rank 2（專精）。</p>
        <div class="creation-skills">${skillRows}</div>
      </div>
      <div class="creator-section"><h3>04｜背景與初始裝備</h3><label class="creator-background-label">人物背景<textarea id="creator-background" rows="2" maxlength="180">${escapeHTML(creationDraft.background)}</textarea></label>
        <div class="creator-bottom-grid"><div><b class="subheading">職業初始裝備</b><ul class="creation-gear">${gear}</ul></div><div class="resource-preview"><b class="subheading">角色數值預覽</b><div><span>生命 HP</span><strong>${resources.hp}</strong></div><div><span>理智 SAN</span><strong>${resources.sanity}</strong></div><small>HP 依體質修正計算；SAN 依靈感修正計算。</small></div></div>
      </div>
      <div class="creator-footer"><p id="creator-validation" class="creator-validation ${validation.valid ? "valid" : ""}">${escapeHTML(statusText)}</p><div><button type="button" class="secondary" id="creator-cancel">取消</button><button type="button" class="primary" id="creator-confirm" ${validation.valid ? "" : "disabled"}>建立角色並開始</button></div></div>`;
  }
  function openCharacterCreator(mode) {
    creationMode = mode;
    const firstOccupation = Object.keys(occupationCatalog)[0] || "wanderer";
    creationDraft = makeCharacterDraft(firstOccupation);
    openModal("建立你的調查者", "");
    $("modal").classList.add("creator-mode");
    renderCharacterCreator();
  }
  function confirmCharacterCreation() {
    syncCreatorTextFields();
    const validation = currentCreationValidation();
    if (!validation.valid) {
      $("creator-validation").textContent = validation.errors[0] || "請檢查角色配置。";
      return;
    }
    try {
      const character = TRPGCharacterCreation.create(creationDraft, {
        occupations: occupationCatalog, skills: skillCatalog, items: itemCatalog
      });
      closeModal();
      start(creationMode, character);
      addLog(`角色「${character.name}」建立完成：${character.role}。`, "success");
      creationDraft = null;
    } catch (error) {
      $("creator-validation").textContent = error.message;
    }
  }

  async function start(mode, createdCharacter) {
    state = TRPGCampaign.createCampaign({ mode, started:true });
    if (createdCharacter) state.character = createdCharacter;
    explorePosition = { x:1, y:4 };
    state.exploration = { ...explorationMap.start };
    state.encounter = createEncounterState(false);
    state.room = null;
    $("welcome").classList.add("hidden"); $("game").classList.remove("hidden");
    setActiveView("narrative");
    if (mode === "multi") {
      render();
      $("scene-title").textContent = "多人房間設定";
      $("scene-text").textContent = "每個房間可容納 2–6 位玩家，主持人另計。這個階段先完成角色與規則核心；真正房間建立、邀請碼與跨裝置同步會在 Phase 3 接上伺服器。";
      $("scene-extra").textContent = "目前是本機房間設定示意，尚未建立可供其他裝置加入的線上房間。";
      $("choices").innerHTML = `<button class="choice" data-action="create-room">建立房間設定<span>選擇 2–6 位玩家</span></button><button class="choice" data-action="try-solo">先體驗單人劇本<span>使用同一套規則引擎</span></button>`;
      addLog("進入多人模式設定。房間玩家上限為 2–6 人，GM 另計。");
    } else {
      state.story.sceneId = TRPGStory.getCampaign().starting_scene;
      state.story.visited = [state.story.sceneId];
      addLog("你抵達青石村。雨勢未歇，義莊燈火幽微。");
      render(); renderScene();
    }
  }
  function openModal(title, content) {
    $("modal").classList.remove("creator-mode");
    $("modal-title").textContent = title;
    $("modal-content").innerHTML = content;
    if (!$('modal').open) $("modal").showModal();
  }
  function closeModal() {
    $("modal").classList.remove("creator-mode");
    if ($("modal").open) $("modal").close();
  }
  function save() {
    localStorage.setItem(SAVE_KEY, TRPGCampaign.serialize(state));
    addLog("進度已儲存於此瀏覽器。", "success");
  }
  function load() {
    let raw = localStorage.getItem(SAVE_KEY) || localStorage.getItem(LEGACY_SAVE_KEY);
    if (!raw) { openModal("沒有存檔", "目前瀏覽器尚未找到存檔。"); return; }
    try {
      state = TRPGCampaign.migrateSave(JSON.parse(raw));
      try { TRPGStory.getScene(state.story.sceneId); } catch (_) { state.story.sceneId = TRPGStory.getCampaign().starting_scene; }
      state.exploration = state.exploration || { x:1, y:4 };
      if (!state.encounter || !state.encounter.enemy) state.encounter = { active:false, round:0, player:{x:1,y:4}, enemy:{id:"shade",name:"停靈堂異影",hp:4,maxHp:4,x:6,y:2,defense:12,attackBonus:2,damage:"1d4"}, guarding:false, moved:false };
      explorePosition = state.exploration;
      $("welcome").classList.add("hidden"); $("game").classList.remove("hidden");
      setActiveView("narrative"); render(); renderScene();
      addLog("已讀取存檔；舊版角色屬性已轉換為靈感 INS。", "success");
    } catch (error) { openModal("讀取失敗", escapeHTML(error.message)); }
  }
  function showCharacterSheet() {
    const character = state.character;
    const skills = Object.entries(character.skills).filter(([, rank]) => rank > 0).map(([id, rank]) => `${skillNames[id] || id}（${rank >= 2 ? "專精" : "熟練" } +${TRPGRules.proficiency(rank)}）`);
    const defense = TRPGRules.calculateDefense(character, itemCatalog);
    openModal("完整角色卡", `<div class="character-sheet-modal"><p><b>${escapeHTML(character.name)}</b>｜${escapeHTML(character.role)}｜Lv.${character.level}</p><p>${escapeHTML(character.background)}</p><div class="sheet-vitals">生命 ${character.hp}/${character.maxHp}　理智 ${character.sanity}/${character.maxSanity}　防禦 ${defense}　移動 ${character.speed}</div><h3>能力屬性</h3><div class="sheet-grid">${Object.entries(character.stats).map(([key,value])=>`<span>${statNames[key]}</span><b>${value}（${TRPGRules.modifier(value)>=0?"+":""}${TRPGRules.modifier(value)}）</b>`).join("")}</div><h3>已受訓技能</h3><p>${skills.length ? skills.map(escapeHTML).join("、") : "尚無熟練技能"}</p><h3>裝備</h3><p>武器：${escapeHTML(itemCatalog[character.equipment.weapon]?.name || "無")}；防具：${escapeHTML(itemCatalog[character.equipment.armor]?.name || "無")}</p></div>`);
  }
  function showCharacterEditor() {
    const c = state.character;
    openModal("編輯調查者資料", `<label>角色姓名<input id="edit-name" maxlength="16" value="${escapeHTML(c.name)}"></label><label class="field-block">人物背景<textarea id="edit-background" rows="3" maxlength="180">${escapeHTML(c.background)}</textarea></label><p class="form-note">職業、屬性與技能在建立角色時依點數規則配置；本處僅修改人物稱呼與背景。</p><button class="primary modal-action" id="edit-save">儲存角色</button>`);
  }
  function renderInventory() {
    const c = state.character;
    const entries = c.inventory.map(entry => {
      const item = itemCatalog[entry.itemId];
      if (!item) return "";
      const equipped = Object.values(c.equipment).includes(entry.itemId);
      let action = "";
      if (item.slot) action = `<button class="mini-action" data-item-action="equip" data-item-id="${entry.itemId}">${equipped ? "已裝備" : "裝備"}</button>`;
      else if (item.type === "consumable") action = `<button class="mini-action" data-item-action="use" data-item-id="${entry.itemId}">使用</button>`;
      return `<div class="inventory-row"><div><b>${escapeHTML(item.name)}</b><small>${escapeHTML(item.description || "")}　×${entry.quantity}${equipped ? "　· 已裝備" : ""}</small></div>${action}</div>`;
    }).join("");
    openModal("行囊與裝備", `${entries || "<p>行囊目前是空的。</p>"}<p class="form-note">裝備效果會套用至防禦與攻擊計算；消耗品會調整生命或理智。</p>`);
  }
  function handleInventoryAction(action, itemId) {
    try {
      if (action === "equip") {
        const item = TRPGCharacter.equip(state.character, itemId, itemCatalog);
        addLog(`已裝備：${item.name}。`, "success");
      } else if (action === "use") {
        const item = TRPGCharacter.useItem(state.character, itemId, itemCatalog);
        if (item.effect) {
          const change = TRPGRules.applyResource(state.character, item.effect.resource, item.effect.amount);
          addLog(`使用物品：${item.name}，${change.resource === "hp" ? "生命" : "理智"} ${change.delta >= 0 ? "+" : ""}${change.delta}。`, "success");
        }
      }
      render(); renderInventory();
    } catch (error) { addLog(error.message, "failure"); }
  }
  function showRules() {
    openModal("D20 規則與技能", `<div class="rule-list"><b>一般檢定</b><br>D20 + 屬性修正 + 技能熟練加值 ≥ DC 即成功。<br><b>屬性修正</b><br>⌊（屬性值 − 10）÷ 2⌋<br><b>技能熟練</b><br>未受訓 +0；熟練 +2；專精 +4；大師 +6。<br><b>難度</b><br>DC 5 簡單｜10 普通｜15 困難｜20 極難｜25 傳奇。<br><b>大成功／大失敗</b><br>自然骰 20 為大成功；自然骰 1 為大失敗。<br><b>優勢／劣勢</b><br>擲兩次 D20，分別取高／低值。<br><b>理智檢定</b><br>D20 + 靈感修正 + 異聞技能熟練加值，依事件 DC 判定；失敗後按劇情設定扣除 SAN。SAN 歸零時視為理智崩潰狀態，具體創傷規則仍可調整。</div>`);
  }
  function createRoomPreview() {
    openModal("建立多人房間設定", `<p>每個房間可容納 <b>2–6 位玩家</b>，主持人不占玩家名額。</p><label class="field-block">玩家人數上限<select id="room-capacity">${[2,3,4,5,6].map(n=>`<option value="${n}" ${n===4?"selected":""}>${n} 位玩家</option>`).join("")}</select></label><button class="primary modal-action" id="create-room-confirm">建立本機測試設定</button>`);
  }
  function createRoom() {
    const capacity = Number($("room-capacity").value);
    const code = Math.random().toString(36).slice(2,7).toUpperCase();
    state.room = { code, capacity, players:[], gm:{name:"主持人",connected:true}, status:"local-preview" };
    closeModal();
    openModal("房間設定已建立", `<p>房間代碼：<b class="room-code">${code}</b></p><p>玩家上限：${capacity} 人（主持人另計）</p><p>這是本機流程預覽，尚未建立可供其他玩家連線的伺服器房間。</p>`);
    addLog(`建立 ${capacity} 人房間設定（本機預覽）。`);
  }
  function renderExploreBoard() {
    const board = $("explore-board"); if (!board) return;
    board.replaceChildren();
    for (let y=0;y<explorationMap.height;y++) for (let x=0;x<explorationMap.width;x++) {
      const key = `${x},${y}`; const cell = document.createElement("button");
      cell.className = "tile"; cell.type = "button";
      if (explorationMap.blocked_cells.includes(key)) { cell.classList.add("blocked"); cell.textContent = "▧"; cell.disabled = true; }
      else if (explorePosition.x===x && explorePosition.y===y) { cell.classList.add("player-token"); cell.textContent = "旅"; cell.title = "調查者"; }
      else if (explorationMap.objects[key]) { cell.classList.add("object-tile"); cell.textContent = explorationMap.objects[key].icon; cell.title = explorationMap.objects[key].name || "可調查物件"; }
      cell.addEventListener("click", () => moveExplorer(x,y)); board.append(cell);
    }
  }
  function moveExplorer(x,y) {
    const distance = Math.abs(x-explorePosition.x) + Math.abs(y-explorePosition.y);
    if (distance !== 1 || explorationMap.blocked_cells.includes(`${x},${y}`)) { $("explore-message").textContent = "目前只能移動到相鄰且可通行的格子。"; return; }
    explorePosition = {x,y}; state.exploration = explorePosition;
    const object = explorationMap.objects[`${x},${y}`];
    if (object) { addClue(object.clue); $("explore-message").textContent = `你發現了可疑痕跡：${object.clue.text}`; }
    else $("explore-message").textContent = `你移動到地圖位置（${x+1}, ${y+1}）。雨聲在屋瓦間迴盪。`;
    addLog(`探索移動至（${x+1}, ${y+1}）。`); renderExploreBoard();
  }
  function getBattle() {
    if (!state.encounter || !state.encounter.enemy) {
      state.encounter = createEncounterState(false);
    }
    return state.encounter;
  }
  function renderBattleBoard() {
    const battle = getBattle(), board = $("battle-board"); if (!board) return;
    board.replaceChildren();
    for (let y=0;y<encounterData.map.height;y++) for (let x=0;x<encounterData.map.width;x++) {
      const cell = document.createElement("button"); cell.type="button"; cell.className="tile battle-tile";
      const key = `${x},${y}`;
      if (encounterData.map.blocked_cells.includes(key)) { cell.classList.add("blocked"); cell.textContent="▧"; cell.disabled=true; }
      else if (battle.player.x===x && battle.player.y===y) { cell.classList.add("player-token"); cell.textContent="旅"; }
      else if (battle.enemy.hp>0 && battle.enemy.x===x && battle.enemy.y===y) { cell.classList.add("enemy-token"); cell.textContent="影"; }
      cell.addEventListener("click",()=>moveBattleUnit(x,y)); board.append(cell);
    }
    $("enemy-hp").textContent = `${battle.enemy.name} HP：${battle.enemy.hp} / ${battle.enemy.maxHp}`;
    $("battle-state").textContent = !battle.active ? "尚未進入戰鬥" : battle.enemy.hp<=0 ? "遭遇戰已結束" : `第 ${battle.round} 回合・你的行動`;
    $("battle-start").disabled = battle.active && battle.enemy.hp>0;
    $("battle-attack").disabled = !battle.active || battle.enemy.hp<=0;
    $("battle-defend").disabled = !battle.active || battle.enemy.hp<=0;
  }
  function startBattle() {
    state.encounter = createEncounterState(true);
    $("battle-message").textContent = "異影從棺木後方現身。移動至相鄰格後便可發動近戰攻擊。";
    addLog("進入遭遇戰：停靈堂異影現身。"); renderBattleBoard();
  }
  function enemyTurn() {
    const battle = getBattle(); if (battle.enemy.hp<=0) return;
    const defense = TRPGRules.calculateDefense(state.character, itemCatalog) + (battle.guarding ? 2 : 0);
    const attack = TRPGDice.rollCheck({ abilityModifier:battle.enemy.attackBonus, dc:defense, label:"異影攻擊" });
    if (attack.success) {
      const damage = TRPGDice.rollDamage(battle.enemy.damage).total;
      const change = TRPGRules.applyResource(state.character,"hp",-damage);
      addLog(`異影命中，造成 ${-change.delta} 點傷害。`, "failure");
      $("battle-message").textContent = `異影擊中你，生命 -${-change.delta}。`;
    } else {
      addLog("你避開了異影的攻勢。", "success");
      $("battle-message").textContent = "你及時避開異影的攻勢。";
    }
    battle.guarding = false; battle.moved = false; battle.round += 1;
    render(); renderBattleBoard();
  }
  function moveBattleUnit(x,y) {
    const battle = getBattle();
    if (!battle.active || battle.enemy.hp<=0 || battle.moved) return;
    const distance = Math.abs(x-battle.player.x)+Math.abs(y-battle.player.y);
    if (distance !== 1 || encounterData.map.blocked_cells.includes(`${x},${y}`) || (x===battle.enemy.x && y===battle.enemy.y)) {
      $("battle-message").textContent = "每回合移動一格，不能移入障礙或敵方所在格。"; return;
    }
    battle.player = {x,y}; battle.moved = true;
    addLog(`戰鬥移動至（${x+1}, ${y+1}）。`);
    const range = Math.abs(x-battle.enemy.x)+Math.abs(y-battle.enemy.y);
    $("battle-message").textContent = range===1 ? "你已進入近戰距離，可以攻擊。" : "你調整了站位；本回合已移動，結束行動後異影將反擊。";
    renderBattleBoard();
    if (range>1) enemyTurn();
  }
  function battleAttack() {
    const battle = getBattle(); if (!battle.active || battle.enemy.hp<=0) return;
    const distance = Math.abs(battle.player.x-battle.enemy.x)+Math.abs(battle.player.y-battle.enemy.y);
    if (distance>1) { $("battle-message").textContent = "異影距離太遠，請先移動至相鄰格。"; return; }
    const attackBonus = TRPGRules.calculateAttackBonus(state.character,itemCatalog,"melee");
    const result = TRPGDice.rollCheck({abilityModifier:attackBonus,dc:battle.enemy.defense,label:"近戰攻擊"});
    renderRoll(result);
    if (result.success) {
      const weapon = itemCatalog[state.character.equipment.weapon] || {damage:"1d4",name:"徒手"};
      const damage = TRPGDice.rollDamage(weapon.damage || "1d4").total + (result.critical ? 2 : 0);
      battle.enemy.hp = Math.max(0,battle.enemy.hp-damage);
      addLog(`你使用${weapon.name}命中，造成 ${damage} 點傷害。`, "success");
      $("battle-message").textContent = battle.enemy.hp<=0 ? "異影散去，戰鬥結束。" : `攻擊命中，造成 ${damage} 點傷害。`;
      if (battle.enemy.hp<=0) { battle.active=false; renderBattleBoard(); return; }
    } else {
      addLog("你的攻擊落空。", "failure"); $("battle-message").textContent = "你的攻擊落空，異影趁隙反擊。";
    }
    enemyTurn();
  }
  function battleDefend() {
    const battle = getBattle(); if (!battle.active || battle.enemy.hp<=0) return;
    battle.guarding = true; $("battle-message").textContent = "你架起防禦姿勢，本次反擊的防禦值 +2。";
    addLog("採取防禦架勢。"); enemyTurn();
  }
  function setActiveView(view) {
    activeView = view;
    ["narrative","explore","battle"].forEach(name => $(`view-${name}`).classList.toggle("hidden", name!==view));
    document.querySelectorAll(".mode-tab").forEach(button => button.classList.toggle("active",button.dataset.view===view));
    if (view === "explore") renderExploreBoard();
    if (view === "battle") renderBattleBoard();
  }
  function bindEvents() {
    $("start-solo").addEventListener("click",()=>openCharacterCreator("solo"));
    $("start-multi").addEventListener("click",()=>openCharacterCreator("multi"));
    document.querySelectorAll(".mode-tab").forEach(button=>button.addEventListener("click",()=>setActiveView(button.dataset.view)));
    $("choices").addEventListener("click",event=>{
      const button=event.target.closest("[data-action]"); if(!button)return;
      if(button.dataset.action==="create-room"){createRoomPreview();return;}
      if(button.dataset.action==="try-solo"){start("solo",state.character);return;}
      handleChoice(button.dataset.action);
    });
    $("roll-skill").addEventListener("change",()=>{
      const skill = skillCatalog[$("roll-skill").value];
      if (skill && skill.attribute) $("roll-stat").value = skill.attribute;
    });
    $("roll-btn").addEventListener("click",()=>{
      const die=$("die");die.classList.remove("rolling");void die.offsetWidth;die.classList.add("rolling");
      const stat=$("roll-stat").value,skill=$("roll-skill").value,mode=$("roll-mode").value,dc=Math.max(1,Math.min(40,Number($("roll-dc").value)||10));
      setTimeout(()=>renderRoll(TRPGRules.check(state.character,{stat,skill:skill||null,mode,dc,label:`手動${statNames[stat]}判定`})),220);
    });
    $("save-btn").addEventListener("click",save); $("load-btn").addEventListener("click",load);
    $("clear-log").addEventListener("click",()=>{state.log=[];renderLog();});
    $("modal-close").addEventListener("click",closeModal);
    $("edit-char").addEventListener("click",showCharacterEditor);
    $("show-sheet").addEventListener("click",showCharacterSheet);
    $("show-inventory").addEventListener("click",renderInventory);
    $("show-rules").addEventListener("click",showRules);
    $("restart").addEventListener("click",()=>{if(confirm("確定重新開始本章？未儲存的進度將重置。"))start("solo",state.character);});
    $("battle-start").addEventListener("click",startBattle);
    $("battle-attack").addEventListener("click",battleAttack);
    $("battle-defend").addEventListener("click",battleDefend);
    $("modal-content").addEventListener("input",event=>{
      if(!creationDraft)return;
      if(event.target.id==="creator-name")creationDraft.name=event.target.value;
      if(event.target.id==="creator-background")creationDraft.background=event.target.value;
      if(event.target.id==="creator-name")refreshCreatorStatus();
    });
    $("modal-content").addEventListener("change",event=>{
      if(!creationDraft)return;
      if(event.target.id==="creator-occupation"){
        creationDraft.occupation=event.target.value;
        const occupation=occupationCatalog[creationDraft.occupation];
        creationDraft.stats=TRPGCharacterCreation.recommendedStats(creationDraft.occupation,occupation);
        creationDraft.skills=Object.fromEntries(Object.keys(skillCatalog).map(id=>[id,Number(occupation.skills?.[id]||0)]));
        renderCharacterCreator();
      }
      if(event.target.matches("[data-creator-skill]")){
        creationDraft.skills[event.target.dataset.creatorSkill]=Number(event.target.value);
        renderCharacterCreator();
      }
    });
    $("modal-content").addEventListener("click",event=>{
      if(event.target.id==="edit-save"){
        const c=state.character;c.name=$("edit-name").value.trim()||"無名旅人";
        c.background=$("edit-background").value.trim();
        render();closeModal();addLog("角色資料已更新。","success");
      }
      if(event.target.matches("[data-stat-change]")){
        syncCreatorTextFields();
        const key=event.target.dataset.statChange;
        const delta=Number(event.target.dataset.delta || 0);
        const min=characterCreationRules.attributes.min, max=characterCreationRules.attributes.max;
        const next=Math.max(min,Math.min(max,Number(creationDraft.stats[key])+delta));
        if(next!==creationDraft.stats[key]){
          creationDraft.stats[key]=next;
          renderCharacterCreator();
        }
      }
      if(event.target.id==="creator-apply-suggested"){
        syncCreatorTextFields();
        creationDraft.stats=TRPGCharacterCreation.recommendedStats(creationDraft.occupation,occupationCatalog[creationDraft.occupation]);
        renderCharacterCreator();
      }
      if(event.target.id==="creator-confirm")confirmCharacterCreation();
      if(event.target.id==="creator-cancel"){creationDraft=null;closeModal();}
      const action=event.target.closest("[data-item-action]");
      if(action)handleInventoryAction(action.dataset.itemAction,action.dataset.itemId);
      if(event.target.id==="create-room-confirm")createRoom();
    });
  }
  async function initialize() {
    bindEvents();
    try {
      const [itemsResponse,skillsResponse,occupationsResponse,mapResponse,encounterResponse,creationRulesResponse] = await Promise.all([
        fetch("data/catalogs/items.json"), fetch("data/catalogs/skills.json"), fetch("data/catalogs/occupations.json"),
        fetch("data/maps/yizhuang-exploration.json"), fetch("data/encounters/yizhuang-shade.json"), fetch("data/catalogs/character-creation.json")
      ]);
      if(![itemsResponse,skillsResponse,occupationsResponse,mapResponse,encounterResponse,creationRulesResponse].every(response=>response.ok)) throw new Error("無法讀取遊戲資料目錄。");
      [itemCatalog,skillCatalog,occupationCatalog,explorationMap,encounterData,characterCreationRules] = await Promise.all([itemsResponse.json(),skillsResponse.json(),occupationsResponse.json(),mapResponse.json(),encounterResponse.json(),creationRulesResponse.json()]);
      TRPGCharacterCreation.configure(characterCreationRules);
      TRPGCharacter.setOccupationCatalog(occupationCatalog);
      $("roll-skill").innerHTML = `<option value="">不使用技能</option>` + Object.entries(skillCatalog).map(([id,skill])=>`<option value="${id}">${escapeHTML(skill.name)}（${statNames[skill.attribute] || ""}）</option>`).join("");
      await TRPGStory.load("data/campaigns/rainy-night-yizhuang.json");
      storyReady=true;
      $("start-solo").disabled=false; $("start-multi").disabled=false;
      $("save-btn").disabled=false; $("load-btn").disabled=false;
      render();
    } catch(error) {
      console.error(error);
      openModal("遊戲資料載入失敗", `${escapeHTML(error.message)}<p>請在專案資料夾啟動本機伺服器，例如：<code>python -m http.server 8000</code>，再開啟 <code>http://localhost:8000</code>。</p>`);
    }
  }
  initialize();
})();
