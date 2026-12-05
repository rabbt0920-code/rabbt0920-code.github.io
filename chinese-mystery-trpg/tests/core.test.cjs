const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const randomValues = [];
const browser = {
  crypto: {
    getRandomValues(buffer) {
      buffer[0] = randomValues.length ? randomValues.shift() : 7;
      return buffer;
    }
  }
};
const context = vm.createContext({
  window: browser,
  console,
  Date,
  Math,
  Uint32Array,
  JSON,
  Set,
  Map
});
for (const file of [
  'client/js/core/dice.js',
  'client/js/core/rules.js',
  'client/js/core/character.js',
  'client/js/core/character-creation.js',
  'client/js/core/campaign.js',
  'client/js/core/story-engine.js'
]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename:file });
}
const { TRPGDice, TRPGRules, TRPGCharacter, TRPGCharacterCreation, TRPGCampaign, TRPGStory } = browser;
const itemCatalog = JSON.parse(fs.readFileSync(path.join(root, 'data/catalogs/items.json'), 'utf8'));
const skillCatalog = JSON.parse(fs.readFileSync(path.join(root, 'data/catalogs/skills.json'), 'utf8'));
const occupationCatalog = JSON.parse(fs.readFileSync(path.join(root, 'data/catalogs/occupations.json'), 'utf8'));
const creationRules = JSON.parse(fs.readFileSync(path.join(root, 'data/catalogs/character-creation.json'), 'utf8'));
const storyData = JSON.parse(fs.readFileSync(path.join(root, 'data/campaigns/rainy-night-yizhuang.json'), 'utf8'));

TRPGCharacter.setOccupationCatalog(occupationCatalog);
TRPGCharacterCreation.configure(creationRules);

function pushRoll(value) { randomValues.push(value); }

test('attribute modifiers use floor((score - 10) / 2)', () => {
  assert.equal(TRPGRules.modifier(16), 3);
  assert.equal(TRPGRules.modifier(14), 2);
  assert.equal(TRPGRules.modifier(9), -1);
  assert.equal(TRPGRules.modifier(7), -2);
});

test('skill ranks convert to proficiency bonuses', () => {
  assert.equal(TRPGRules.proficiency(0), 0);
  assert.equal(TRPGRules.proficiency(1), 2);
  assert.equal(TRPGRules.proficiency(2), 4);
  assert.equal(TRPGRules.proficiency(3), 6);
});

test('occupation template creates skills, inventory and matching equipment', () => {
  const character = TRPGCharacter.createCharacter({ occupation:'constable' });
  assert.equal(character.role, '巡夜捕快');
  assert.equal(character.skills.melee, 1);
  assert.equal(character.equipment.weapon, 'iron_saber');
  assert.equal(character.equipment.armor, 'leather_vest');
  assert.ok(character.inventory.some(item => item.itemId === 'healing_powder'));
});

test('legacy saves migrate WIS to INS and normalize old inventory labels', () => {
  const migrated = TRPGCampaign.migrateSave({
    mode:'solo', started:true, story:{sceneId:'gate'}, clues:[], log:[],
    character:{name:'舊角色', role:'遊方術士', stats:{str:10,dex:10,con:10,int:10,wis:14,cha:10}, hp:8,maxHp:12,sanity:7,maxSanity:10,inventory:['舊式羅盤','止血散 ×2']}
  });
  assert.equal(migrated.character.stats.ins, 14);
  assert.equal(Object.hasOwn(migrated.character.stats, 'wis'), false);
  assert.ok(migrated.character.inventory.some(item => item.itemId === 'old_compass'));
  assert.equal(migrated.character.inventory.find(item => item.itemId === 'healing_powder').quantity, 2);
  assert.equal(migrated.schemaVersion, TRPGCampaign.SAVE_VERSION);
  const legacyClues = TRPGCampaign.migrateSave({character:{}, clues:['舊線索']});
  assert.equal(legacyClues.clues[0].text, '舊線索');
});

test('resource changes clamp HP and SAN; SAN zero adds the broken condition', () => {
  const character = TRPGCharacter.createCharacter({});
  TRPGRules.applyResource(character, 'hp', -999);
  assert.equal(character.hp, 0);
  TRPGRules.applyResource(character, 'sanity', -999);
  assert.equal(character.sanity, 0);
  assert.ok(character.conditions.includes('理智崩潰'));
  TRPGRules.applyResource(character, 'sanity', 2);
  assert.equal(character.sanity, 2);
  assert.ok(!character.conditions.includes('理智崩潰'));
});

test('sanity checks use INS plus occult proficiency and apply configured loss', () => {
  const character = TRPGCharacter.createCharacter({});
  pushRoll(0); // natural 1, automatic failure
  const result = TRPGRules.sanityCheck(character, 25, { success:0, failure:2 });
  assert.equal(result.success, false);
  assert.equal(result.sanityLoss, 2);
  assert.equal(character.sanity, 8);
});

test('damage dice parse common formulas and return totals', () => {
  pushRoll(0); pushRoll(1);
  const result = TRPGDice.rollDamage('2d4+1');
  assert.deepEqual(Array.from(result.rolls), [1,2]);
  assert.equal(result.total, 4);
  assert.throws(() => TRPGDice.rollDamage('oops'), /格式錯誤/);
});

test('story graph links resolve and a successful check grants a clue', () => {
  TRPGStory.setCampaign(storyData);
  const campaign = TRPGCampaign.createCampaign({mode:'solo', started:true});
  // Natural 20 guarantees success for the opening INS/perception check.
  pushRoll(19);
  const result = TRPGStory.resolveChoice(campaign, 'inspect_rope');
  assert.equal(result.checkResult.success, true);
  assert.equal(campaign.story.sceneId, 'rope_secret');
  assert.ok(campaign.clues.some(clue => clue.id === 'red-rope-knots'));
});

test('campaign graph has valid destinations and room capacity is 2 to 6 players', () => {
  const ids = new Set(Object.keys(storyData.scenes));
  for (const scene of Object.values(storyData.scenes)) {
    for (const choice of scene.choices) {
      for (const target of [choice.next, choice.onSuccess?.next, choice.onFailure?.next].filter(Boolean)) {
        assert.ok(ids.has(target), `${scene.id}/${choice.id} targets missing scene ${target}`);
      }
    }
  }
  assert.equal(storyData.player_capacity.min, 2);
  assert.equal(storyData.player_capacity.max, 6);
  assert.equal(storyData.player_capacity.gm_counts_as_player, false);
});

test('equipping and using items update character equipment and resources', () => {
  const character = TRPGCharacter.createCharacter({});
  TRPGCharacter.addItem(character, 'healing_powder', 1);
  character.hp = 5;
  const effect = TRPGCharacter.useItem(character, 'healing_powder', itemCatalog);
  const change = TRPGRules.applyResource(character, effect.resource, effect.amount);
  assert.equal(change.after, 8);
  TRPGCharacter.equip(character, 'wooden_sword', itemCatalog);
  assert.equal(character.equipment.weapon, 'wooden_sword');
  TRPGCharacter.setOccupation(character, 'constable');
  assert.equal(character.equipment.weapon, 'iron_saber');
  assert.equal(TRPGRules.calculateDefense(character, itemCatalog), 14);
});


test('character creation attribute point-buy presets each spend exactly 27 points', () => {
  for (const [occupationId, occupation] of Object.entries(occupationCatalog)) {
    const stats = TRPGCharacterCreation.recommendedStats(occupationId, occupation);
    assert.equal(TRPGCharacterCreation.attributeSpend(stats), 27, `${occupationId} suggested attributes must use 27 points`);
    assert.equal(Object.keys(stats).length, 6);
  }
});

test('character creation validates exact attribute and skill budgets', () => {
  const occupation = occupationCatalog.wanderer;
  const skills = Object.fromEntries(Object.keys(skillCatalog).map(id => [id, Number(occupation.skills[id] || 0)]));
  skills.deception = 2;
  skills.medicine = 1;
  skills.survival = 1;
  const build = {
    name: '沈硯', occupation: 'wanderer',
    stats: TRPGCharacterCreation.recommendedStats('wanderer', occupation),
    skills, background: '因一封無名書信來到青石村。'
  };
  const result = TRPGCharacterCreation.validate(build, { occupations:occupationCatalog, skills:skillCatalog, items:itemCatalog });
  assert.equal(result.valid, true, result.errors.join('; '));
  assert.equal(result.attributeSpent, 27);
  assert.equal(result.skillSpent, 4);
});

test('character creation rejects unspent points and invalid ranks', () => {
  const occupation = occupationCatalog.scholar;
  const skills = Object.fromEntries(Object.keys(skillCatalog).map(id => [id, Number(occupation.skills[id] || 0)]));
  const build = {
    name: '顧雲生', occupation: 'scholar',
    stats: { str:8, dex:10, con:12, int:14, ins:13, cha:14 },
    skills, background: ''
  };
  const result = TRPGCharacterCreation.validate(build, { occupations:occupationCatalog, skills:skillCatalog, items:itemCatalog });
  assert.equal(result.valid, false);
  assert.match(result.errors.join(' '), /屬性點數需恰好分配/);
  assert.match(result.errors.join(' '), /技能點數需恰好分配/);
});

test('character creation creates a character with occupation gear and derived HP/SAN', () => {
  const occupation = occupationCatalog.constable;
  const skills = Object.fromEntries(Object.keys(skillCatalog).map(id => [id, Number(occupation.skills[id] || 0)]));
  skills.stealth = 2; // 2 points
  skills.folklore = 2; // 2 points
  const build = {
    name: '陸巡', occupation: 'constable',
    stats: TRPGCharacterCreation.recommendedStats('constable', occupation),
    skills, background: '青石村巡夜人。'
  };
  const character = TRPGCharacterCreation.create(build, { occupations:occupationCatalog, skills:skillCatalog, items:itemCatalog });
  assert.equal(character.name, '陸巡');
  assert.equal(character.occupation, 'constable');
  assert.equal(character.maxHp, 12); // CON 13 => +1 modifier, 10 + 2
  assert.equal(character.maxSanity, 10); // INS 10 => +0 modifier
  assert.equal(character.equipment.weapon, 'iron_saber');
  assert.equal(character.equipment.armor, 'leather_vest');
  assert.ok(character.inventory.some(entry => entry.itemId === 'healing_powder' && entry.quantity === 2));
  assert.equal(character.skills.stealth, 2);
  assert.equal(character.creation.attributePointsSpent, 27);
  assert.equal(character.creation.skillPointsSpent, 4);
});


test('created character allocation record survives save normalization', () => {
  const character = TRPGCharacter.normalizeCharacter({
    name: '沈硯', stats: { str:8, dex:10, con:12, int:13, ins:15, cha:14 },
    creation: { attributePointsSpent:27, skillPointsSpent:4, createdWithRules:1 }
  });
  assert.equal(character.creation.attributePointsSpent, 27);
  assert.equal(character.creation.skillPointsSpent, 4);
});
