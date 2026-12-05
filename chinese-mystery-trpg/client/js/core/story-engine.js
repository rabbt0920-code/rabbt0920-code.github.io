(function (global) {
  "use strict";
  let activeCampaign = null;
  function validateCampaign(data) {
    if (!data || typeof data !== "object" || !data.id || !data.scenes || !data.scenes[data.starting_scene]) {
      throw new Error("劇本資料缺少 id、scenes 或有效的 starting_scene。");
    }
    Object.values(data.scenes).forEach(scene => {
      if (!scene.id || !Array.isArray(scene.choices)) throw new Error(`場景資料格式錯誤：${scene.id || "unknown"}`);
      scene.choices.forEach(choice => {
        if (!choice.id || !choice.label) throw new Error(`場景 ${scene.id} 有選項缺少 id 或 label。`);
      });
    });
    return data;
  }
  async function load(url) {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(`無法載入劇本：${response.status} ${response.statusText}`);
    activeCampaign = validateCampaign(await response.json());
    return activeCampaign;
  }
  function setCampaign(data) { activeCampaign = validateCampaign(data); return activeCampaign; }
  function getCampaign() { return activeCampaign; }
  function getScene(sceneId) {
    if (!activeCampaign) throw new Error("尚未載入劇本。");
    const scene = activeCampaign.scenes[sceneId];
    if (!scene) throw new Error(`找不到場景：${sceneId}`);
    return scene;
  }
  function isChoiceAvailable(choice, campaignState) {
    if (!choice.requires) return true;
    const condition = choice.requires;
    if (condition.clue) return campaignState.clues.some(clue => clue.id === condition.clue);
    if (condition.flag) return campaignState.story.flags[condition.flag.key] === condition.flag.equals;
    return true;
  }
  function resolveChoice(campaignState, choiceId) {
    const scene = getScene(campaignState.story.sceneId);
    const choice = scene.choices.find(entry => entry.id === choiceId);
    if (!choice) throw new Error("找不到這個劇情選項。");
    if (!isChoiceAvailable(choice, campaignState)) throw new Error("目前尚未滿足此選項的條件。");
    if (campaignState.story.actedChoices.includes(`${scene.id}:${choiceId}`) && !choice.repeatable) {
      throw new Error("這個選項已經執行過。");
    }

    let checkResult = null;
    let branch = choice;
    if (choice.check) {
      checkResult = global.TRPGRules.check(campaignState.character, {
        stat: choice.check.stat,
        skill: choice.check.skill,
        dc: choice.check.dc,
        mode: choice.check.mode,
        modifier: choice.check.modifier,
        label: choice.check.label || choice.label
      });
      branch = checkResult.success ? choice.onSuccess : choice.onFailure;
      if (!branch) branch = { next: choice.next, effects: [] };
    }
    const effects = global.TRPGCampaign.applyEffects(campaignState, branch.effects || []);
    if (branch.next) {
      campaignState.story.sceneId = branch.next;
      if (!campaignState.story.visited.includes(branch.next)) campaignState.story.visited.push(branch.next);
    }
    campaignState.story.actedChoices.push(`${scene.id}:${choiceId}`);
    campaignState.updatedAt = new Date().toISOString();
    return { choice, checkResult, effects, nextScene: branch.next ? getScene(branch.next) : null, nextSceneId: branch.next || scene.id };
  }
  function availableChoices(campaignState) {
    const scene = getScene(campaignState.story.sceneId);
    return scene.choices.filter(choice => isChoiceAvailable(choice, campaignState) && (choice.repeatable || !campaignState.story.actedChoices.includes(`${scene.id}:${choice.id}`)));
  }
  global.TRPGStory = Object.freeze({ validateCampaign, load, setCampaign, getCampaign, getScene, resolveChoice, availableChoices });
})(window);
