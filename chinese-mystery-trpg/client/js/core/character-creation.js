(function (global) {
  "use strict";

  const KEYS = ["str", "dex", "con", "int", "ins", "cha"];
  const FALLBACK_RULES = {
    attributes: {
      base: 8, min: 8, max: 15, budget: 27,
      costs: { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
    },
    skills: { budget: 4, maxRank: 2, rankNames: { 0: "未受訓", 1: "熟練", 2: "專精", 3: "大師" } },
    resources: { hpBase: 10, hpPerConModifier: 2, sanityBase: 10, sanityPerInsModifier: 1, minimum: 6 }
  };
  let rules = JSON.parse(JSON.stringify(FALLBACK_RULES));

  function configure(nextRules) {
    if (!nextRules || typeof nextRules !== "object") return;
    rules = {
      attributes: { ...rules.attributes, ...(nextRules.attributes || {}) },
      skills: { ...rules.skills, ...(nextRules.skills || {}) },
      resources: { ...rules.resources, ...(nextRules.resources || {}) }
    };
  }

  function pointCost(score) {
    const value = Number(score);
    const cost = rules.attributes.costs[String(value)];
    return Number.isFinite(Number(cost)) ? Number(cost) : Infinity;
  }

  function attributeSpend(stats) {
    return KEYS.reduce((sum, key) => sum + pointCost(stats && stats[key]), 0);
  }

  function baselineSkills(occupation) {
    return { ...(occupation && occupation.skills ? occupation.skills : {}) };
  }

  function skillSpend(targetSkills, occupation) {
    const base = baselineSkills(occupation);
    return Object.entries(targetSkills || {}).reduce((sum, [skillId, rank]) => {
      return sum + Math.max(0, Number(rank || 0) - Number(base[skillId] || 0));
    }, 0);
  }

  function validate(build, catalogs) {
    const config = build || {};
    const data = catalogs || {};
    const errors = [];
    const occupation = data.occupations && data.occupations[config.occupation];
    if (!occupation) errors.push("請選擇有效職業。");
    if (!String(config.name || "").trim()) errors.push("請填寫角色姓名。");
    if (String(config.name || "").trim().length > 16) errors.push("角色姓名最多 16 個字元。");

    const attrRules = rules.attributes;
    const stats = config.stats || {};
    KEYS.forEach(key => {
      const value = Number(stats[key]);
      if (!Number.isInteger(value) || value < attrRules.min || value > attrRules.max || !Number.isFinite(pointCost(value))) {
        errors.push(`${key.toUpperCase()} 必須介於 ${attrRules.min} 至 ${attrRules.max}，且為整數。`);
      }
    });
    const spentAttributes = attributeSpend(stats);
    if (spentAttributes !== attrRules.budget) {
      errors.push(`屬性點數需恰好分配 ${attrRules.budget} 點，目前使用 ${Number.isFinite(spentAttributes) ? spentAttributes : "無效"} 點。`);
    }

    if (occupation) {
      const ranks = config.skills || {};
      const skillCatalog = data.skills || {};
      Object.entries(ranks).forEach(([skillId]) => {
        if (!skillCatalog[skillId]) errors.push(`未知技能：${skillId}。`);
      });
      Object.entries(skillCatalog).forEach(([skillId, skill]) => {
        const rank = Number(ranks[skillId] ?? (occupation.skills && occupation.skills[skillId]) ?? 0);
        const baseRank = Number(occupation.skills && occupation.skills[skillId] || 0);
        if (!Number.isInteger(rank) || rank < baseRank || rank > rules.skills.maxRank) {
          errors.push(`${skill.name || skillId} 的熟練等級不合法。`);
        }
      });
      const spentSkills = skillSpend(ranks, occupation);
      if (spentSkills !== rules.skills.budget) {
        errors.push(`技能點數需恰好分配 ${rules.skills.budget} 點，目前使用 ${spentSkills} 點。`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      attributeSpent: spentAttributes,
      attributeRemaining: attrRules.budget - spentAttributes,
      skillSpent: occupation ? skillSpend(config.skills || {}, occupation) : 0,
      skillRemaining: occupation ? rules.skills.budget - skillSpend(config.skills || {}, occupation) : rules.skills.budget
    };
  }

  function create(build, catalogs) {
    const validation = validate(build, catalogs);
    if (!validation.valid) throw new Error(validation.errors.join("\n"));

    const occupation = catalogs.occupations[build.occupation];
    const stats = Object.fromEntries(KEYS.map(key => [key, Number(build.stats[key])]));
    const skills = Object.fromEntries(Object.keys(catalogs.skills).map(skillId => [skillId, Number((build.skills || {})[skillId] ?? (occupation.skills && occupation.skills[skillId]) ?? 0)]));
    const inventory = [];
    const equipment = { weapon: null, armor: null, accessory: null };

    (occupation.equipment || []).forEach(itemId => {
      const item = catalogs.items[itemId];
      if (!item) return;
      const quantity = itemId === "healing_powder" ? 2 : 1;
      inventory.push({ itemId, quantity });
      if (item.slot && Object.prototype.hasOwnProperty.call(equipment, item.slot)) equipment[item.slot] = itemId;
    });

    const resources = rules.resources;
    const hp = Math.max(resources.minimum, resources.hpBase + global.TRPGRules.modifier(stats.con) * resources.hpPerConModifier);
    const sanity = Math.max(resources.minimum, resources.sanityBase + global.TRPGRules.modifier(stats.ins) * resources.sanityPerInsModifier);
    const character = global.TRPGCharacter.createCharacter({
      name: String(build.name).trim(),
      role: occupation.name,
      occupation: build.occupation,
      background: String(build.background || "").trim(),
      stats,
      skills,
      hp, maxHp: hp,
      sanity, maxSanity: sanity,
      inventory,
      equipment
    });
    character.defense = global.TRPGRules.calculateDefense(character, catalogs.items);
    character.creation = {
      attributePointsSpent: validation.attributeSpent,
      skillPointsSpent: validation.skillSpent,
      createdWithRules: 1
    };
    return character;
  }

  function recommendedStats(occupationId, occupation) {
    if (occupation && occupation.suggestedStats) return { ...occupation.suggestedStats };
    const presets = {
      wanderer: { str:8, dex:10, con:12, int:13, ins:15, cha:14 },
      constable: { str:15, dex:14, con:13, int:12, ins:10, cha:8 },
      physician: { str:8, dex:10, con:12, int:15, ins:14, cha:13 },
      scholar: { str:8, dex:10, con:12, int:15, ins:13, cha:14 }
    };
    return { ...(presets[occupationId] || presets.wanderer) };
  }

  global.TRPGCharacterCreation = Object.freeze({
    FALLBACK_RULES, configure, pointCost, attributeSpend, baselineSkills,
    skillSpend, validate, create, recommendedStats
  });
})(window);
