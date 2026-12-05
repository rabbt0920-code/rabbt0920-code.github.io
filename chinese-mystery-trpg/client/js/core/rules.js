(function (global) {
  "use strict";
  const ATTRIBUTE_KEYS = ["str", "dex", "con", "int", "ins", "cha"];
  const ATTRIBUTE_NAMES = {
    str: "力量 STR", dex: "敏捷 DEX", con: "體質 CON",
    int: "智力 INT", ins: "靈感 INS", cha: "魅力 CHA"
  };
  const DIFFICULTIES = [
    { name: "簡單", dc: 5 }, { name: "普通", dc: 10 },
    { name: "困難", dc: 15 }, { name: "極難", dc: 20 }, { name: "傳奇", dc: 25 }
  ];
  const PROFICIENCY_BONUS = { 0: 0, 1: 2, 2: 4, 3: 6 };

  function modifier(score) {
    const value = Number(score);
    if (!Number.isFinite(value)) throw new TypeError("屬性值必須是數字。");
    return Math.floor((value - 10) / 2);
  }
  function proficiency(rank) {
    return PROFICIENCY_BONUS[Math.max(0, Math.min(3, Number(rank) || 0))] || 0;
  }
  function skillBonus(character, skillId) {
    const rank = character && character.skills ? character.skills[skillId] : 0;
    return proficiency(rank);
  }
  function check(character, options) {
    const config = options || {};
    const stat = config.stat || "ins";
    if (!ATTRIBUTE_KEYS.includes(stat)) throw new Error(`未知屬性：${stat}`);
    const abilityModifier = modifier(character.stats[stat]);
    const bonus = config.skill ? skillBonus(character, config.skill) : 0;
    return global.TRPGDice.rollCheck({
      abilityModifier,
      skillBonus: bonus,
      situationalModifier: config.modifier || 0,
      dc: config.dc || 10,
      mode: config.mode || "normal",
      label: config.label || "技能檢定"
    });
  }
  function calculateDefense(character, itemCatalog) {
    const armorId = character.equipment && character.equipment.armor;
    const armor = armorId && itemCatalog ? itemCatalog[armorId] : null;
    return 10 + modifier(character.stats.dex) + Number(armor && armor.defenseBonus || 0);
  }
  function calculateAttackBonus(character, itemCatalog, skillId) {
    const weaponId = character.equipment && character.equipment.weapon;
    const weapon = weaponId && itemCatalog ? itemCatalog[weaponId] : null;
    return modifier(character.stats.str) + skillBonus(character, skillId || "melee") + Number(weapon && weapon.attackBonus || 0);
  }
  function applyResource(character, resource, amount) {
    const pairs = { hp: ["hp", "maxHp"], sanity: ["sanity", "maxSanity"] };
    if (!pairs[resource]) throw new Error(`未知資源：${resource}`);
    const [currentKey, maxKey] = pairs[resource];
    const before = character[currentKey];
    character[currentKey] = Math.max(0, Math.min(character[maxKey], before + Number(amount || 0)));
    if (resource === "sanity") {
      character.conditions = Array.isArray(character.conditions) ? character.conditions : [];
      if (character.sanity === 0 && !character.conditions.includes("理智崩潰")) character.conditions.push("理智崩潰");
      if (character.sanity > 0) character.conditions = character.conditions.filter(condition => condition !== "理智崩潰");
    }
    return { resource, before, after: character[currentKey], delta: character[currentKey] - before };
  }
  function sanityCheck(character, dc, losses) {
    const result = check(character, { stat: "ins", skill: "occult", dc, label: "理智檢定" });
    const loss = result.success ? Number(losses && losses.success !== undefined ? losses.success : 0) : Number(losses && losses.failure !== undefined ? losses.failure : 1);
    const change = applyResource(character, "sanity", -Math.max(0, loss));
    return { ...result, sanityLoss: -change.delta, sanityAfter: change.after, broken: change.after === 0 };
  }

  global.TRPGRules = Object.freeze({
    ATTRIBUTE_KEYS, ATTRIBUTE_NAMES, DIFFICULTIES,
    modifier, proficiency, skillBonus, check,
    calculateDefense, calculateAttackBonus, applyResource, sanityCheck
  });
})(window);
