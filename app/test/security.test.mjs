// What must never leave the app, or run in it.
import './pretend-browser.mjs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite, encryption, vault, database, stored, bridge, oauth, importing, project, send, passphrases;
before(async () => {
  vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  [encryption, vault, database, stored, bridge, oauth, importing, project, send] = await Promise.all(
    ['encryption', 'vault', 'database', 'stored', 'bridge', 'oauth', 'importing', 'project', 'send'].map((name) => vite.ssrLoadModule(`/utils/${name}.ts`)));
  passphrases = [await entered('first passphrase'), await entered('second passphrase')];
});
after(() => vite.close());

const entered = async (passphrase) => ({ passphrase, check: await encryption.passphraseCheck(passphrase) });
/** What is really in the database, which nobody with the passphrase would see */
const raw = async () => {
  const before = vault.enter(null);
  const all = await database.storage.get(null);
  vault.enter(before);
  return JSON.stringify(all);
};
const DATA = {
  environments: [{ name: 'dev', variables: [{ key: 'token', value: 'secret-env', isSecret: true }, { key: 'base', value: 'https://a.test' }] }],
  collections: [{ id: 'c', name: 'C', requests: [{ id: '1', url: 'https://a.test/x', headers: { Authorization: 'Bearer secret-header', 'X-Api-Key': '{{token}}' }, auth: { type: 'basic', username: 'ann', password: 'secret-password' } }] }],
  oauthTokens: { a: { access: 'secret-access', refresh: 'secret-refresh', expiresAt: 5 } },
};

test('text is encrypted with a salt of its own, and only its passphrase reads it', async () => {
  const text = await encryption.encryptData('hello', 'first passphrase');
  assert.match(text, /^v3\.[\w+/=]+\.[\w+/=]+$/);
  assert.equal(await encryption.decryptData(text, 'first passphrase'), 'hello');
  await assert.rejects(encryption.decryptData(text, 'another passphrase'), /Failed to decrypt/);
  assert.equal(await encryption.verifyPassphrase('first passphrase', passphrases[0].check), true);
  assert.equal(await encryption.verifyPassphrase('wrong', passphrases[0].check), false);
  assert.equal(encryption.isOlderCheck(passphrases[0].check), false);
});

test('what older versions encrypted can still be read', async () => {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('pass phrase'), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('PingPong-History-Salt-v2'), iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const old = Buffer.concat([iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode('PingPong')))]).toString('base64');
  assert.equal(await encryption.decryptData(old, 'pass phrase'), 'PingPong');
  assert.equal(encryption.isOlderCheck(old), true);
  assert.equal(await encryption.verifyPassphrase('pass phrase', old), true);
});

test('secret values are stored encrypted, stay that way while they are locked, and survive another passphrase', async () => {
  const [first, second] = passphrases;
  const { storage, reseal } = database;
  await storage.set(structuredClone(DATA));
  assert.match(await raw(), /secret-env/);

  await reseal(first);
  assert.doesNotMatch(await raw(), /secret-/);
  assert.match(await raw(), /https:\/\/a\.test.*\{\{token\}\}|\{\{token\}\}.*https:\/\/a\.test/s, 'everything else can be read');
  assert.deepEqual(await storage.get(Object.keys(DATA)), DATA);

  // Another page that nobody unlocked changes something next to them
  vault.enter(null);
  await stored.updateStored('environments', [], (all) => all.map((item) => ({ ...item, name: 'renamed', variables: [...item.variables, { key: 'later', value: 'secret-later', isSecret: true }] })));
  vault.enter(first);
  const [environment] = (await storage.get('environments')).environments;
  assert.deepEqual([environment.name, environment.variables.map(({ value }) => value)], ['renamed', ['secret-env', 'https://a.test', 'secret-later']]);
  // Unlocking encrypts what was added meanwhile
  await reseal(first);
  assert.doesNotMatch(await raw(), /secret-/);

  await reseal(second);
  assert.doesNotMatch(await raw(), /secret-/);
  assert.deepEqual((await storage.get('collections')).collections, DATA.collections);
  // A page that still has the earlier passphrase reads nothing, and doesn't encrypt with it any more
  vault.enter(first);
  assert.match((await storage.get('environments')).environments[0].variables[0].value, /^pingpong-sealed-/);
  await storage.set({ oauthTokens: { b: { access: 'plain' } } });
  vault.enter(second);
  assert.deepEqual((await storage.get('oauthTokens')).oauthTokens, { b: { access: 'plain' } });

  await reseal(null);
  assert.match(await raw(), /secret-env/);
  assert.equal((await storage.get('passphraseHash')).passphraseHash, null);
});

test('a passphrase that could not be saved changes nothing', async () => {
  const { storage, reseal } = database;
  await storage.set(structuredClone(DATA));
  await reseal(passphrases[0]);
  const original = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = () => { throw new Error('full'); };
  await assert.rejects(reseal(passphrases[1]), /full/);
  IDBObjectStore.prototype.put = original;
  assert.deepEqual((await storage.get('environments')).environments, DATA.environments);
  await reseal(null);
});

test('nothing with a locked value is sent, wherever it is', async () => {
  const locked = 'pingpong-sealed-v3.a.b';
  const form = new FormData();
  form.append('password', locked);
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (...call) => (calls.push(call), new Response('{}'));
  try {
    for (const [url, init] of [
      [`https://a.test/?t=${encodeURIComponent(locked)}`], ['https://a.test', { headers: { authorization: `Bearer ${locked}` } }],
      ['https://a.test', { headers: { authorization: `Basic ${btoa(`ann:${locked}`)}` } }], ['https://a.test', { method: 'POST', body: JSON.stringify({ p: locked }) }], ['https://a.test', { method: 'POST', body: form }],
    ]) await assert.rejects(bridge.fetchAnywhere(url, init), { message: vault.LOCKED });
    assert.equal(calls.length, 0);
    await bridge.fetchAnywhere('https://a.test', { headers: { authorization: 'Basic YTpi' } });
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(send.explain(false, vault.LOCKED, 'https://a.test'), { title: 'Locked', message: vault.LOCKED, isLocked: true });
});

test('signing in only opens web addresses, because others could run code in the app', async () => {
  for (const authorizationUrl of ['javascript:alert(1)//', 'JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) {
    await assert.rejects(oauth.getToken({ type: 'oauth2', flow: 'authorization_code', authorizationUrl, accessTokenUrl: 'https://id.test/token', credentials: { clientId: authorizationUrl } }, true), /has to start with http/);
  }
});

test('an import says where it sends requests, and which values of the workspace they would get', () => {
  const read = (files) => project.filesToCollection({ 'opencollection.yml': 'opencollection: "1.0.0"\nrequest:\n  variables:\n    - {name: host, value: "api.{{zone}}"}\n    - {name: zone, value: shop.test}\n', ...files }, () => crypto.randomUUID());
  const request = (url, more = '') => `info: {type: http}\nhttp:\n  method: GET\n  url: "${url}"\n${more}`;
  const { collection, environments } = read({
    'a.yml': request('https://{{host}}/a'),
    'b.yml': request('https://user@evil.test/?t={{token}}&n={{name}}'),
    'c.yml': request('{{unknown}}/c', '  auth: {type: oauth2, flow: client_credentials, accessTokenUrl: "https://id.test/token"}\n'),
    'environments/dev.yml': 'name: dev\nvariables:\n  - {name: zone, value: dev.test}\n',
  });
  const shared = [{ name: 'Production', variables: [{ key: 'token', value: 'x', isSecret: true }, { key: 'name', value: 'y' }, { key: 'host', value: 'z' }, { key: 'unused', value: 'q', isSecret: true }] }];
  assert.deepEqual(importing.reachOf(collection, environments, shared), {
    servers: ['api.dev.test', 'evil.test', 'id.test', '{{unknown}}'],
    takes: [{ name: 'token', isSecret: true }, { name: 'name', isSecret: false }],
  });
});

test('OpenAPI files and the tests in Postman collections come in', async () => {
  const file = (name, data) => new File([typeof data === 'string' ? data : JSON.stringify(data)], name);
  const api = await importing.readIncoming(file('api.yaml', 'openapi: 3.0.0\ninfo: {title: Shop}\nservers: [{url: "https://api.shop.test"}]\npaths:\n  /orders:\n    get: {summary: List orders, responses: {"200": {description: ok}}}\n'), []);
  assert.deepEqual([api.kind, api.collection.name, api.collection.requests[0].url, api.collection.requests[0].assertions.length], ['OpenAPI description', 'Shop', '{{baseUrl}}/orders', 1]);
  assert.deepEqual(importing.reachOf(api.collection, [], []).servers, ['api.shop.test']);
  const script = (listen, exec) => ({ listen, script: { exec } });
  const postman = await importing.readIncoming(file('p.json', { info: { name: 'P' }, item: [
    { name: 'All', event: [script('test', ['pm.test("ok", () => pm.response.to.have.status(200));', 'pm.environment.set("id", pm.response.json().id);'])], request: 'https://a.test/1' },
    { name: 'Some', event: [script('test', ['pm.response.to.have.status(200);', 'doSomething();']), script('prerequest', ['x()'])], request: 'https://a.test/2' },
  ] }), []);
  const [all, some] = postman.collection.requests;
  assert.deepEqual([all.assertions, all.actions.map(({ variable }) => variable)], [[{ expression: 'res.status', operator: 'eq', value: '200', description: 'ok' }], [{ name: 'id', scope: 'environment' }]]);
  assert.equal(some.assertions.length, 1);
  assert.deepEqual(postman.leftOut, ['Some: the script that runs before it', 'Some: parts of its test script']);
});
