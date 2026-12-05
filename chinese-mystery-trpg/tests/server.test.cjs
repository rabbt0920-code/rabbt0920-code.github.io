const test = require('node:test');
const assert = require('node:assert/strict');
const { server } = require('../server/index');

function onceOpen(socket) {
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once:true });
    socket.addEventListener('error', reject, { once:true });
  });
}

function waitFor(socket, predicate, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', onMessage);
      reject(new Error('等待伺服器事件逾時。'));
    }, timeoutMs);
    function onMessage(event) {
      let data;
      try { data = JSON.parse(event.data); } catch (_) { return; }
      if (!predicate(data)) return;
      clearTimeout(timeout);
      socket.removeEventListener('message', onMessage);
      resolve(data);
    }
    socket.addEventListener('message', onMessage);
  });
}

function send(socket, data) { socket.send(JSON.stringify(data)); }

 test('WebSocket 多人房間：建立、加入、開始、聊天與同步劇情', async t => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => { try { socket.close(); } catch (_) {} });
    await new Promise(resolve => server.close(resolve));
  });

  async function connect() {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(socket);
    await onceOpen(socket);
    return socket;
  }

  const gm = await connect();
  const p1 = await connect();
  const p2 = await connect();

  const createdPromise = waitFor(gm, message => message.type === 'room:created');
  send(gm, { type:'room:create', name:'主持人', capacity:2 });
  const created = await createdPromise;
  const code = created.room.code;
  assert.equal(created.room.capacity, 2);

  const joined1Promise = waitFor(p1, message => message.type === 'room:joined');
  send(p1, { type:'room:join', code, name:'玩家甲' });
  const joined1 = await joined1Promise;
  assert.equal(joined1.room.players.length, 1);

  const joined2Promise = waitFor(p2, message => message.type === 'room:joined');
  send(p2, { type:'room:join', code, name:'玩家乙' });
  const joined2 = await joined2Promise;
  assert.equal(joined2.room.players.length, 2);

  const startedPromise = waitFor(p1, message => message.type === 'room:state' && message.reason === 'started');
  send(gm, { type:'room:start' });
  const started = await startedPromise;
  assert.equal(started.room.status, 'active');

  const chatPromise = waitFor(gm, message => message.type === 'room:chat');
  send(p1, { type:'room:chat', text:'我來調查後院。' });
  const chat = await chatPromise;
  assert.equal(chat.entry.sender, '玩家甲');
  assert.equal(chat.entry.text, '我來調查後院。');

  const scenePromise = waitFor(p2, message => message.type === 'room:state' && message.reason === 'scene-changed');
  send(gm, { type:'room:scene', sceneId:'hall', clues:[{id:'coin-lin',text:'銅錢刻著林字'}], visited:['gate','hall'] });
  const scene = await scenePromise;
  assert.equal(scene.room.campaign.sceneId, 'hall');
  assert.equal(scene.room.campaign.clues[0].id, 'coin-lin');

  const closedPromise = waitFor(p2, message => message.type === 'room:closed');
  send(gm, { type:'room:close' });
  const closed = await closedPromise;
  assert.equal(closed.reason, '主持人已關閉房間。');
 });
