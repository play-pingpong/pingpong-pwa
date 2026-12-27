// Project folders on this computer, streams of events and WebSockets.
import './pretend-browser.mjs';
import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let vite, folder, importing, project, send, sockets, api, base;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  [folder, importing, project, send, sockets] = await Promise.all(['projectFolder', 'importing', 'project', 'send', 'sockets'].map((name) => vite.ssrLoadModule(`/utils/${name}.ts`)));
  api = createHttpServer((request, response) => {
    if (request.url === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      let count = 0;
      const timer = setInterval(() => response.write(`data: ${++count}\n\n`), 20);
      return request.on('close', () => clearInterval(timer));
    }
    if (request.url === '/slow') return;
    response.end('{}');
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => api.once('listening', resolve));
  base = `http://127.0.0.1:${api.address().port}`;
});
after(() => { api.closeAllConnections(); api.close(); return vite.close(); });

/** A folder like the browser gives one, with its files in an object */
function pretend(name, content, permission = 'granted') {
  const handle = {
    kind: 'directory', name, content,
    queryPermission: async () => permission, requestPermission: async () => permission,
    async* values() { for (const [key, item] of Object.entries(content)) yield typeof item === 'string' ? { kind: 'file', name: key, getFile: async () => new Blob([item]) } : pretend(key, item); },
    getDirectoryHandle: async (key, { create } = {}) => {
      if (!/^[^/\\]+$/.test(key) || ['.', '..'].includes(key)) throw new TypeError('Name is not allowed');
      if (create) content[key] ??= {};
      if (!content[key]) throw new Error('not found');
      return pretend(key, content[key]);
    },
    getFileHandle: async (key) => ({ createWritable: async () => ({ write: async (text) => { content[key] = text; }, close: async () => {} }) }),
    removeEntry: async (key) => { delete content[key]; },
  };
  return handle;
}
// The real one can be stored, a pretend one with functions can't. So the link is made anew where it is needed.
const request = (name, path = name) => ({ id: name, name, method: 'GET', url: `https://a.test/${path}`, headers: {}, auth: { type: 'none' } });

test('saving in a folder says what it does, and never touches what it doesn\'t know', () => {
  const plan = folder.planSave({ 'same.yml': 'a', 'mine.yml': 'old', 'theirs.yml': 'new', 'gone.yml': 'x', 'own.yml': 'q' }, { 'same.yml': 'a', 'mine.yml': 'old', 'theirs.yml': 'old', 'gone.yml': 'x', 'lost.yml': 'z' }, { 'same.yml': 'a', 'mine.yml': 'next', 'theirs.yml': 'next', 'fresh.yml': 'f', 'lost.yml': 'z' });
  assert.deepEqual(plan, { added: ['fresh.yml', 'lost.yml'], changed: ['mine.yml', 'theirs.yml'], removed: ['gone.yml'], conflicts: ['theirs.yml', 'lost.yml'] });
});

test('a project goes into a folder and comes back the same', async () => {
  const content = { src: { 'main.js': 'x' }, 'README.md': 'About' };
  const root = pretend('repo', content);
  globalThis.showDirectoryPicker = async () => root;
  const collection = { id: 'c', name: 'Shop API', requests: [request('Orders'), { id: 'f', type: 'folder', name: 'Users', requests: [{ ...request('Login'), auth: { type: 'bearer', token: 'typed-secret' } }] }], folders: [], variables: [{ key: 'password', value: 'secret-value', isSecret: true, enabled: true }] };
  const { handle, plan, save } = await folder.saveInFolder(collection, []);
  assert.deepEqual([handle.name, plan.added.toSorted(), plan.conflicts], ['shop-api', ['opencollection.yml', 'orders.yml', 'users/folder.yml', 'users/login.yml'], []]);
  assert.equal(content['shop-api']['orders.yml'], undefined, 'nothing is written before it is confirmed');
  await save().catch((error) => assert.match(error.message, /could not be cloned/));
  assert.doesNotMatch(JSON.stringify(content), /typed-secret|secret-value/);
  assert.deepEqual(Object.keys(content), ['src', 'README.md', 'shop-api']);

  const incoming = await importing.readIncomingFolder(pretend('shop-api', content['shop-api']));
  assert.deepEqual(project.allRequests(incoming.collection).map(({ name }) => name), ['Orders', 'Login']);
  assert.deepEqual(importing.updateFrom(collection, incoming, []).changed, []);
  assert.equal(incoming.folder.files['orders.yml'], content['shop-api']['orders.yml']);
});

test('a folder that may not be used, or is something else, is refused', async () => {
  await assert.rejects(folder.readFolder(pretend('x', {}, 'denied')), /may not use the folder x/);
  await assert.rejects(importing.readIncomingFolder(pretend('x', { 'a.txt': '' })), /no opencollection\.yml/);
  await assert.rejects(folder.readFolder(pretend('x', Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`${i}.txt`, ''])))), /too much in it/);
  assert.deepEqual(await folder.readFolder(pretend('x', { '.git': { 'a.yml': '1' }, node_modules: { 'b.yml': '1' }, 'c.yml': '1', 'd.png': '' })), { 'c.yml': '1' });
});

test('a stream of events is shown while it comes, and what came is kept when it is stopped', async () => {
  const data = { method: 'GET', url: `${base}/events`, headers: {}, auth: { type: 'none' }, body: '' };
  const controller = new AbortController();
  const heard = [];
  const { response } = await send.sendRequest(data, { environments: [], activeEnvironment: '', signal: controller.signal, onStream: (text) => { heard.push(text); if (heard.length === 2) controller.abort(); } });
  assert.equal(response.status, 200);
  assert.match(response.body, /^data: 1\n\ndata: 2\n\n/);
  assert.match(heard[0], /^data: 1/);
  // The time of the request ends it too, and other requests still end with an error
  const timed = { ...data, requestSettings: { userAgent: 'x', followRedirects: true, httpVersion: '1.1', timeout: 150, autoSaveHistory: true } };
  assert.match((await send.sendRequest(timed, { environments: [], activeEnvironment: '', onStream: () => {} })).response.body, /^data: 1/);
  assert.equal((await send.sendRequest({ ...timed, url: `${base}/slow` }, { environments: [], activeEnvironment: '', onStream: () => {} })).response.error.title, 'No response in time');
  const stopped = new AbortController();
  setTimeout(() => stopped.abort(), 50);
  assert.equal(await send.sendRequest({ ...data, url: `${base}/slow` }, { environments: [], activeEnvironment: '', signal: stopped.signal, onStream: () => {} }), null);
});

test('the address of a WebSocket gets its variables and key like the one of a request', async () => {
  const environments = [{ name: 'dev', variables: [{ key: 'live', value: 'wss://a.test', enabled: true }, { key: 'key', value: 'k 1', isSecret: true, enabled: true }] }];
  const data = (url) => ({ method: 'POST', url, headers: {}, auth: { type: 'apikey', key: 'key', value: '{{key}}', placement: 'query' }, body: '{}' });
  const address = (url) => send.socketAddress(data(url), { environments, activeEnvironment: 'dev' });
  assert.equal(await address('ws://a.test:8080/x?a=1'), 'ws://a.test:8080/x?a=1&key=k%201');
  assert.equal(await address('{{live}}/chat'), 'wss://a.test/chat?key=k%201');
  await assert.rejects(address('ws://{{gone}}/'), /Unknown variable \{\{gone\}\}/);
  const valueOf = (name) => ({ live: 'wss://a.test', web: 'https://a.test' })[name];
  assert.deepEqual(['ws://x', 'WSS://x', '{{live}}/a', '{{web}}/a', 'https://x', '{{gone}}', 'https://x/?u=ws://y'].map((url) => send.isSocket(url, valueOf)), [true, true, true, false, false, false, false]);
});

test('messages of a WebSocket stay with their tab, and only the newest ones', () => {
  const made = [];
  globalThis.WebSocket = class { constructor(url, protocols) { Object.assign(this, { url, protocols, protocol: '', sent: [] }); made.push(this); } send(text) { this.sent.push(text); } close() { this.isClosed = true; } };
  const texts = (id) => sockets.socketOf(id).entries.map(({ kind, text }) => `${kind} ${text}`);
  sockets.openSocket('a', 'ws://x', ['p']);
  made[0].onopen();
  sockets.sendToSocket('a', 'hi');
  made[0].onmessage({ data: 'hello' });
  made[0].onmessage({ data: new ArrayBuffer(3) });
  assert.deepEqual(texts('a'), ['note Connecting', 'note Connected', 'sent hi', 'received hello', 'received 3 bytes that aren\'t text']);
  sockets.openSocket('a', 'ws://y');
  made[0].onmessage({ data: 'from the earlier one' });
  assert.equal(made[0].isClosed, true);
  assert.equal(texts('a').some((text) => text.includes('earlier')), false);
  for (let i = 0; i < 600; i++) made[1].onmessage({ data: `${i}` });
  assert.equal(sockets.socketOf('a').entries.length, 500);
  made[1].onclose({ code: 1006, reason: '' });
  assert.match(texts('a').at(-1), /doesn't say why/);
  sockets.forgetSocket('a');
  assert.deepEqual(sockets.socketOf('a'), { state: 'closed', entries: [] });
});
