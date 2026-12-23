import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createChatServer } from './chat-live.mjs';

test('chat tickets expire, cannot be replayed and events stay within the account', {timeout: 5000}, async t => {
  let now = 0;
  const server = createChatServer((_req, res) => res.end(), () => now);
  const live = server.live;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const clients = [];
  t.after(() => {
    for (const client of clients) client.terminate();
    server.close();
  });
  const connect = token => {
    const client = new WebSocket('ws://127.0.0.1:' + server.address().port + '/api/chat/live',
      { headers: { 'X-Groove-Ticket': token } });
    clients.push(client);
    return client;
  };
  const expired = live.issue('a');
  now += 16000;
  const denied = async token => {
    const client = connect(token);
    await assert.rejects(once(client, 'open'), /403/);
  };
  await denied(expired);
  await denied('fake');
  const ticket = live.issue('a');
  const first = connect(ticket);
  assert.equal(String((await once(first, 'message'))[0]), 'ready');
  await denied(ticket);
  const second = connect(live.issue('b'));
  await once(second, 'message');
  const a = once(first, 'message');
  const b = once(second, 'message');
  live.publish('a', 'one', 'message');
  live.publish('b', 'two', 'read');
  assert.equal(String((await a)[0]), 'message:one');
  assert.equal(String((await b)[0]), 'read:two');
  first.send('forged');
  await once(first, 'close');
});
