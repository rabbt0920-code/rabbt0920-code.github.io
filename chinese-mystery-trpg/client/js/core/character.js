(function (global) {
  "use strict";
  const defaults = {
    str: 10, dex: 14, con: 12, int: 13, ins: 16, cha: 10
  };
  const defaultSkills = {
    athletics: 0, acrobatics: 0, stealth: 0, investigation: 1,
    folklore: 1, medicine: 0, perception: 1, insight: 1,
    occult: 1, persuasion: 0, deception: 0, survival: 0, melee: 0
  };
  let occupations = {
    wanderer: {
      name: "遊方術士", description: "熟悉民俗、符籙與地方傳聞。",
      skills: { folklore: 1, occult: 1, investigation: 1 },
      equipment: ["wooden_sword", "padded_coat", "old_compass", "oil_lamp"]
    },
    constable: {
      name: "巡夜捕快", description: "擅長追查、盤問與近身制敵。",
      skills: { investigation: 1, perception: 1, melee: 1, athletics: 1 },
      equipment: ["iron_saber", "leather_vest", "healing_powder"]
    },
    physician: {
      name: "行腳郎中", description: "精通醫術，能辨識藥物與傷勢。",
      skills: { medicine: 2, insight: 1, investigation: 1 },
      equipment: ["wooden_sword", "padded_coat", "healing_powder", "calming_incense"]
    },
    scholar: {
      name: "落魄書生", description: "熟悉典籍、古文字與地方掌故。",
      skills: { folklore: 2, investigation: 1, insight: 1 },
      equipment: ["wooden_sword", "padded_coat", "old_compass", "calming_incense"]
    }
  };
  function setOccupationCatalog(catalog) {
    if (!catalog || typeof catalog !== "object") return;
    occupations = { ...occupations, ...catalog };
  }
  function createCharacter(options) {
    const config = options || {};
    const occupationId = occupations[config.occupation] ? config.occupation : "wanderer";
    const occupation = occupations[occupationId];
    const skills = { ...defaultSkills, ...occupation.skills, ...(config.skills || {}) };
    const inventory = Array.isArray(config.inventory) ? config.inventory : occupation.equipment.map(itemId => ({ itemId, quantity: itemId === "healing_powder" ? 2 : 1 }));
    const defaultWeapon = occupationId === "constable" ? "iron_saber" : "wooden_sword";
    const defaultArmor = occupationId === "constable" ? "leather_vest" : "padded_coat";
    return {
      id: config.id || `char_${Date.now().toString(36)}`,
      name: config.name || "沈硯",
      role: config.role || occupation.name,
      occupation: occupationId,
      background: config.background || "因一封無名書信來到青石村。",
      level: Number(config.level || 1),
      experience: Number(config.experience || 0),
      stats: { ...defaults, ...(config.stats || {}) },
      hp: Number(config.hp ?? 12), maxHp: Number(config.maxHp ?? 12),
      sanity: Number(config.sanity ?? 10), maxSanity: Number(config.maxSanity ?? 10),
      skills,
      defense: Number(config.defense || 10), speed: Number(config.speed || 4),
      inventory,
      equipment: { weapon: defaultWeapon, armor: defaultArmor, accessory: null, ...(config.equipment || {}) },
      conditions: Array.isArray(config.conditions) ? config.conditions : [],
      notes: config.notes || ""
    };
  }
  function normalizeCharacter(input) {
    const source = input && typeof input === "object" ? { ...input } : {};
    const stats = { ...(source.stats || {}) };
    if (stats.ins === undefined && stats.wis !== undefined) stats.ins = stats.wis;
    delete stats.wis;
    const result = createCharacter({ ...source, stats });
    result.hp = Math.max(0, Math.min(result.maxHp, Number(source.hp ?? result.hp)));
    result.sanity = Math.max(0, Math.min(result.maxSanity, Number(source.sanity ?? result.sanity)));
    result.skills = { ...result.skills, ...(source.skills || {}) };
    if (source.creation && typeof source.creation === "object") result.creation = { ...source.creation };
    const legacyItems = { "舊式羅盤":"old_compass", "火摺子":"oil_lamp", "止血散":"healing_powder", "止血散 ×2":"healing_powder", "泛黃符紙":"old_talisman" };
    result.inventory = Array.isArray(source.inventory)
      ? source.inventory.map(entry => {
          if (typeof entry !== "string") return entry;
          const itemId = legacyItems[entry] || entry;
          return { itemId, quantity: entry.includes("×2") ? 2 : 1 };
        })
      : result.inventory;
    return result;
  }
  function setOccupation(character, occupationId) {
    const occupation = occupations[occupationId];
    if (!occupation) throw new Error("找不到指定職業。");
    character.occupation = occupationId;
    character.role = occupation.name;
    character.skills = { ...defaultSkills, ...occupation.skills };
    const startingGear = Array.isArray(occupation.equipment) ? occupation.equipment : [];
    const weaponId = startingGear.find(id => ["wooden_sword", "iron_saber"].includes(id));
    const armorId = startingGear.find(id => ["padded_coat", "leather_vest"].includes(id));
    if (weaponId) { character.equipment.weapon = weaponId; if (!character.inventory.some(entry => entry.itemId === weaponId)) addItem(character, weaponId, 1); }
    if (armorId) { character.equipment.armor = armorId; if (!character.inventory.some(entry => entry.itemId === armorId)) addItem(character, armorId, 1); }
    startingGear.filter(id => ![weaponId, armorId].includes(id)).forEach(id => {
      if (!character.inventory.some(entry => entry.itemId === id)) addItem(character, id, id === "healing_powder" ? 2 : 1);
    });
    return character;
  }
  function addItem(character, itemId, quantity) {
    const amount = Math.max(1, Number(quantity || 1));
    const entry = character.inventory.find(item => item.itemId === itemId);
    if (entry) entry.quantity += amount;
    else character.inventory.push({ itemId, quantity: amount });
  }
  function removeItem(character, itemId, quantity) {
    const amount = Math.max(1, Number(quantity || 1));
    const entry = character.inventory.find(item => item.itemId === itemId);
    if (!entry || entry.quantity < amount) return false;
    entry.quantity -= amount;
    if (entry.quantity <= 0) character.inventory = character.inventory.filter(item => item.itemId !== itemId);
    return true;
  }
  function equip(character, itemId, catalog) {
    const item = catalog[itemId];
    if (!item || !["weapon", "armor", "accessory"].includes(item.slot)) throw new Error("這件物品不能裝備。");
    if (!character.inventory.some(entry => entry.itemId === itemId && entry.quantity > 0)) throw new Error("行囊中沒有這件物品。");
    character.equipment[item.slot] = itemId;
    return item;
  }
  function useItem(character, itemId, catalog) {
    const item = catalog[itemId];
    if (!item || item.type !== "consumable") throw new Error("這件物品無法直接使用。");
    if (!removeItem(character, itemId, 1)) throw new Error("物品數量不足。");
    return item.effect || {};
  }
  global.TRPGCharacter = Object.freeze({
    defaults, defaultSkills, occupations,
    createCharacter, normalizeCharacter, setOccupation, setOccupationCatalog,
    addItem, removeItem, equip, useItem
  });
})(window);
