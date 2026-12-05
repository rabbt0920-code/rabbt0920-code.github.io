(function (global) {
  "use strict";

  function randomInt(min, max) {
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      const range = max - min + 1;
      const limit = Math.floor(0x100000000 / range) * range;
      const buffer = new Uint32Array(1);
      let value;
      do {
        global.crypto.getRandomValues(buffer);
        value = buffer[0];
      } while (value >= limit);
      return min + (value % range);
    }
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function rollDie(sides) {
    const count = Number(sides);
    if (!Number.isInteger(count) || count < 2 || count > 1000) {
      throw new RangeError("骰子面數必須介於 2 至 1000。 ");
    }
    return randomInt(1, count);
  }

  function parseDiceFormula(formula) {
    const match = String(formula || "1d4").trim().match(/^(\d{1,2})d(\d{1,3})([+-]\d{1,4})?$/i);
    if (!match) throw new Error("骰式格式錯誤，範例：1d6、2d4+1。");
    const count = Number(match[1]);
    const sides = Number(match[2]);
    const modifier = Number(match[3] || 0);
    if (count < 1 || count > 20 || sides < 2 || sides > 1000) throw new RangeError("骰式超出允許範圍。");
    return { count, sides, modifier };
  }

  function rollDamage(formula) {
    const parsed = parseDiceFormula(formula);
    const rolls = Array.from({ length: parsed.count }, () => rollDie(parsed.sides));
    const total = Math.max(0, rolls.reduce((sum, value) => sum + value, 0) + parsed.modifier);
    return { formula, rolls, modifier: parsed.modifier, total };
  }

  function rollCheck(options) {
    const config = options || {};
    const first = rollDie(20);
    let dice = [first];
    if (config.mode === "advantage" || config.mode === "disadvantage") dice.push(rollDie(20));
    const kept = config.mode === "advantage" ? Math.max(...dice)
      : config.mode === "disadvantage" ? Math.min(...dice) : first;
    const abilityModifier = Number(config.abilityModifier || 0);
    const skillBonus = Number(config.skillBonus || 0);
    const situationalModifier = Number(config.situationalModifier || 0);
    const total = kept + abilityModifier + skillBonus + situationalModifier;
    const critical = kept === 20;
    const fumble = kept === 1;
    const dc = Math.max(1, Math.min(40, Number(config.dc || 10)));
    const success = critical || (!fumble && total >= dc);
    return {
      dice, kept, abilityModifier, skillBonus, situationalModifier,
      total, dc, success, critical, fumble,
      mode: config.mode || "normal",
      label: config.label || "技能檢定"
    };
  }

  global.TRPGDice = Object.freeze({ randomInt, rollDie, rollDamage, rollCheck, parseDiceFormula });
})(window);
