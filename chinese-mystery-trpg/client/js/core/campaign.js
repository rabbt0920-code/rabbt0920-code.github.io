(function (global) {
  "use strict";
  const SAVE_VERSION = 3;
  function createCampaign(options) {
    const config = options || {};
    return {
      schemaVersion: SAVE_VERSION,
      id: config.id || `campaign_${Date.now().toString(36)}`,
      campaignId: config.campaignId || "rainy-night-yizhuang",
      mode: config.mode || "solo",
      started: Boolean(config.started),
      story: { sceneId: config.startingScene || "gate", flags: {}, visited: [config.startingScene || "gate"], actedChoices: [] },
      character: global.TRPGCharacter.createCharacter(config.character || {}),
      clues: [],
      rollEvents: [],
      log: [],
      encounter: { active: false, round: 0, turnIndex: 0, participants: [] },
      room: null,
      exploration: { x:1, y:4 },
      updatedAt: new Date().toISOString()
    };
  }
  function migrateSave(input) {
    if (!input || typeof input !== "object") throw new Error("存檔格式不正確。");
    const oldCharacter = input.character || {};
    const migrated = createCampaign({
      id: input.id, campaignId: input.campaignId, mode: input.mode,
      started: input.started, startingScene: (input.story && input.story.sceneId) || input.scene || "gate",
      character: oldCharacter
    });
    migrated.schemaVersion = SAVE_VERSION;
    migrated.story = { ...migrated.story, ...(input.story || {}) };
    migrated.story.flags = migrated.story.flags || {};
    migrated.story.visited = Array.isArray(migrated.story.visited) ? migrated.story.visited : [migrated.story.sceneId];
    migrated.story.actedChoices = Array.isArray(migrated.story.actedChoices) ? migrated.story.actedChoices : [];
    migrated.character = global.TRPGCharacter.normalizeCharacter(oldCharacter);
    migrated.clues = Array.isArray(input.clues) ? input.clues.map((clue, index) => {
      if (typeof clue === "string") return { id:`legacy-clue-${index}`, text:clue, visibility:"party", discoveredAt:new Date().toISOString() };
      return clue;
    }).filter(clue => clue && clue.text) : [];
    migrated.rollEvents = Array.isArray(input.rollEvents) ? input.rollEvents : [];
    migrated.log = Array.isArray(input.log) ? input.log.map(entry => typeof entry === "string" ? { msg:entry, type:"", time:"" } : entry).filter(Boolean) : [];
    migrated.encounter = input.encounter || migrated.encounter;
    migrated.room = input.room || null;
    migrated.exploration = input.exploration || { x:1, y:4 };
    migrated.updatedAt = new Date().toISOString();
    return migrated;
  }
  function addClue(campaign, clue) {
    if (!clue || !clue.id || !clue.text) throw new Error("線索資料缺少 id 或 text。");
    if (campaign.clues.some(entry => entry.id === clue.id)) return false;
    campaign.clues.push({ id: clue.id, text: clue.text, discoveredAt: new Date().toISOString(), visibility: clue.visibility || "party" });
    return true;
  }
  function applyEffects(campaign, effects) {
    const output = [];
    (effects || []).forEach(effect => {
      if (effect.type === "resource") {
        const result = global.TRPGRules.applyResource(campaign.character, effect.resource, effect.amount);
        output.push({ type: "resource", ...result, text: effect.text || `${effect.resource === "hp" ? "生命" : "理智"} ${result.delta >= 0 ? "+" : ""}${result.delta}` });
      } else if (effect.type === "clue") {
        const added = addClue(campaign, effect.clue);
        if (added) output.push({ type: "clue", text: `取得線索：${effect.clue.text}` });
      } else if (effect.type === "flag") {
        campaign.story.flags[effect.key] = effect.value;
        output.push({ type: "flag", text: effect.text || "劇情狀態已更新。" });
      } else if (effect.type === "log") {
        output.push({ type: "log", text: effect.text || "" });
      } else if (effect.type === "item") {
        global.TRPGCharacter.addItem(campaign.character, effect.itemId, effect.quantity || 1);
        output.push({ type: "item", text: effect.text || "獲得物品。" });
      }
    });
    campaign.updatedAt = new Date().toISOString();
    return output;
  }
  function recordRoll(campaign, result, actor) {
    const event = { id: `roll_${Date.now().toString(36)}_${campaign.rollEvents.length}`, actor: actor || "player", ...result, createdAt: new Date().toISOString() };
    campaign.rollEvents.push(event);
    if (campaign.rollEvents.length > 200) campaign.rollEvents.shift();
    return event;
  }
  function serialize(campaign) {
    campaign.updatedAt = new Date().toISOString();
    return JSON.stringify(campaign, null, 2);
  }
  global.TRPGCampaign = Object.freeze({ SAVE_VERSION, createCampaign, migrateSave, addClue, applyEffects, recordRoll, serialize });
})(window);
