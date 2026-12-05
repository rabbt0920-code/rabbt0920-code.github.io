const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomManager } = require('../server/room-manager');

function fixture() {
  let codeCounter = 0;
  let clock = 1_800_000_000_000;
  const manager = new RoomManager({
    sceneIds: ['gate', 'hall', 'chapter_end'],
    makeCode: () => `ROOM${++codeCounter}`.slice(-5),
    now: () => clock
  });
  return { manager, advance: ms => { clock += ms; } };
}

test('GM 建立房間，玩家數量上限只能設定 2–6 人', () => {
  const { manager } = fixture();
  assert.throws(() => manager.createRoom({ name: 'GM', capacity: 1, peerId: 'gm' }), /2 至 6/);
  assert.throws(() => manager.createRoom({ name: 'GM', capacity: 7, peerId: 'gm' }), /2 至 6/);
  const created = manager.createRoom({ name: '主持人', capacity: 4, peerId: 'gm-peer' });
  assert.equal(created.snapshot.capacity, 4);
  assert.equal(created.snapshot.players.length, 0);
  assert.equal(created.snapshot.gm.name, '主持人');
  assert.equal(created.snapshot.status, 'lobby');
});

test('GM 不占玩家名額，房間最多加入指定數量的玩家', () => {
  const { manager } = fixture();
  const created = manager.createRoom({ name: 'GM', capacity: 2, peerId: 'gm-peer' });
  manager.joinRoom({ code: created.snapshot.code, name: '玩家甲', peerId: 'p1' });
  manager.joinRoom({ code: created.snapshot.code, name: '玩家乙', peerId: 'p2' });
  assert.equal(manager.snapshot(created.snapshot.code).players.length, 2);
  assert.throws(() => manager.joinRoom({ code: created.snapshot.code, name: '玩家丙', peerId: 'p3' }), /席位已滿/);
});

test('至少兩位玩家連線後 GM 才能開始劇本', () => {
  const { manager } = fixture();
  const created = manager.createRoom({ name: 'GM', capacity: 3, peerId: 'gm-peer' });
  assert.throws(() => manager.startRoom({ code: created.snapshot.code, peerId: 'gm-peer' }), /至少需要 2 位玩家/);
  manager.joinRoom({ code: created.snapshot.code, name: '玩家甲', peerId: 'p1' });
  manager.joinRoom({ code: created.snapshot.code, name: '玩家乙', peerId: 'p2' });
  const active = manager.startRoom({ code: created.snapshot.code, peerId: 'gm-peer' });
  assert.equal(active.status, 'active');
  assert.equal(active.campaign.sceneId, 'gate');
});

test('只有房間 GM 能更新共享劇情場景', () => {
  const { manager } = fixture();
  const created = manager.createRoom({ name: 'GM', capacity: 2, peerId: 'gm-peer' });
  manager.joinRoom({ code: created.snapshot.code, name: '玩家甲', peerId: 'p1' });
  assert.throws(() => manager.setScene({ code: created.snapshot.code, peerId: 'p1', sceneId: 'hall' }), /只有目前房間主持人/);
  assert.throws(() => manager.setScene({ code: created.snapshot.code, peerId: 'gm-peer', sceneId: 'unknown' }), /場景不存在/);
  const updated = manager.setScene({ code: created.snapshot.code, peerId: 'gm-peer', sceneId: 'hall', clues:[{id:'clue-1',text:'門後有腳印'}], visited:['gate','hall'], actedChoices:['gate:enter'] });
  assert.equal(updated.campaign.sceneId, 'hall');
  assert.equal(updated.campaign.clues[0].text, '門後有腳印');
  assert.deepEqual(updated.campaign.visited, ['gate','hall']);
});

test('玩家可以準備、更新公開角色名稱及使用聊天室', () => {
  const { manager } = fixture();
  const created = manager.createRoom({ name: 'GM', capacity: 2, peerId: 'gm-peer' });
  const joined = manager.joinRoom({ code: created.snapshot.code, name: '玩家甲', peerId: 'p1' });
  const ready = manager.setReady({ code: created.snapshot.code, peerId: 'p1', ready: true });
  assert.equal(ready.players[0].ready, true);
  const characterState = manager.setCharacter({ code: created.snapshot.code, peerId: 'p1', character:{name:'沈硯',role:'遊方術士'} });
  assert.equal(characterState.players[0].character.name, '沈硯');
  const chat = manager.addChat({ code: created.snapshot.code, peerId: 'p1', text:'大家好！' });
  assert.equal(chat.sender, '玩家甲');
  assert.equal(chat.text, '大家好！');
  assert.ok(joined.token);
});

test('斷線席位保留並可用房間 token 重新加入', () => {
  const { manager } = fixture();
  const created = manager.createRoom({ name: 'GM', capacity: 2, peerId: 'gm-peer' });
  const joined = manager.joinRoom({ code: created.snapshot.code, name: '玩家甲', peerId: 'p1' });
  manager.disconnect('p1');
  assert.equal(manager.snapshot(created.snapshot.code).players[0].connected, false);
  const resumed = manager.joinRoom({ code: created.snapshot.code, name: '玩家甲', peerId: 'p1-new', token: joined.token });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.role, 'player');
  assert.equal(resumed.snapshot.players[0].connected, true);
});

test('房間代碼不區分大小寫，GM 關閉房間會刪除房間', () => {
  const { manager } = fixture();
  const created = manager.createRoom({ name: 'GM', capacity: 2, peerId: 'gm-peer' });
  const joined = manager.joinRoom({ code: created.snapshot.code.toLowerCase(), name: '玩家甲', peerId: 'p1' });
  assert.equal(joined.snapshot.code, created.snapshot.code);
  const closed = manager.closeRoom({ code: created.snapshot.code, peerId: 'gm-peer' });
  assert.equal(closed.closed, true);
  assert.equal(closed.peerIds.length, 2);
  assert.equal(manager.getRoom(created.snapshot.code), null);
});
