// OpenAPI and Swagger files as collections: what comes out, that it runs, and that a hostile file does no harm.
import './pretend-browser.mjs';
import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readProject } from '@pingpong-js/core';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite, openapi, project, runner;
before(async () => {
  vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  openapi = await vite.ssrLoadModule('/utils/openapi.ts');
  project = await vite.ssrLoadModule('/utils/project.ts');
  runner = await vite.ssrLoadModule('/utils/collectionRunner.ts');
});
after(() => vite.close());

const find = (collection, name) => project.allRequests(collection).find((request) => request.name === name);
const variablesOf = (collection) => Object.fromEntries(collection.variables.map(({ key, value, isSecret }) => [key, isSecret ? [value] : value]));

const petstore = (base) => `
openapi: 3.0.3
info: { title: Petstore, description: Pets }
servers:
  - url: "{root}/v1"
    variables: { root: { default: "${base}" } }
  - url: https://other.example.com
security:
  - key: []
tags: [{ name: pets }]
paths:
  /pets:
    get:
      tags: [pets]
      summary: List pets
      parameters:
        - { name: limit, in: query, required: true, schema: { type: integer, default: 10 } }
        - { name: tags, in: query, schema: { type: array, items: { type: string } }, example: [a b, c] }
        - { name: X-Trace, in: header, required: true, example: t1 }
        - { name: X-Extra, in: header, schema: { type: string } }
        - { name: session, in: cookie, schema: { type: string } }
      responses: { 200: { description: ok }, default: { description: no } }
    post:
      tags: [pets]
      operationId: createPet
      security: [{ login: [write] }]
      requestBody:
        content:
          application/json: { schema: { $ref: "#/components/schemas/Pet" } }
      responses: { 201: { description: made }, 200: { description: same } }
  /pets/{petId}:
    parameters:
      - $ref: "#/components/parameters/PetId"
    get:
      tags: [pets]
      security: []
      responses: { 2XX: { description: ok } }
  /upload/{pet id}:
    put:
      security: [{ bearer: [] }]
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              properties:
                note: { type: string, example: hi }
                photo: { type: string, format: binary }
      responses: { 204: { description: ok } }
  /form:
    post:
      security: [{ digest: [] }]
      requestBody:
        content:
          application/x-www-form-urlencoded:
            schema: { type: object, properties: { a b: { type: string, example: "x&y" } } }
      responses: {}
  /text:
    post:
      requestBody: { content: { text/plain: { example: hello } } }
      responses: { 200: { description: ok } }
  /external:
    post:
      requestBody: { content: { application/json: { schema: { $ref: "other.yml#/Pet" } } } }
components:
  parameters:
    PetId: { name: petId, in: path, required: true, schema: { type: string }, example: p1 }
  schemas:
    Named:
      type: object
      properties: { name: { type: string, example: Rex }, id: { type: integer, readOnly: true } }
    Pet:
      allOf:
        - $ref: "#/components/schemas/Named"
        - type: object
          properties:
            born: { type: string, format: date }
            kind: { enum: [dog, cat] }
            friend: { $ref: "#/components/schemas/Pet" }
            size: { oneOf: [{ type: number, minimum: 3 }, { type: string }] }
            tags: { type: array, items: { type: [string, "null"] } }
  securitySchemes:
    key: { type: apiKey, in: header, name: X-Key }
    bearer: { type: http, scheme: bearer }
    digest: { type: http, scheme: digest }
    login:
      type: oauth2
      flows:
        clientCredentials: { tokenUrl: /token, scopes: { write: w } }
`;

test('imports a YAML file and runs it end to end', async (context) => {
  const received = [];
  const api = createHttpServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    received.push({ method: request.method, url: request.url, headers: request.headers, body });
    if (request.url === '/token') return response.writeHead(200, { 'content-type': 'application/json' }).end('{"access_token":"at"}');
    response.writeHead(request.method === 'PUT' ? 204 : request.url.startsWith('/v1/pets/') ? 404 : 200).end();
  });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  context.after(() => { api.closeAllConnections(); api.close(); });
  const base = `http://127.0.0.1:${api.address().port}`;

  const data = openapi.parseOpenApi(petstore(base));
  assert.equal(openapi.isOpenApi(data), true);
  const { collection, leftOut } = openapi.importOpenApi(data);

  assert.equal(collection.name, 'Petstore');
  assert.deepEqual(collection.folders.map(({ name, requests }) => [name, requests.map((request) => request.name)]), [['pets', ['List pets', 'createPet', 'GET /pets/{petId}']]]);
  assert.deepEqual(collection.requests.map(({ name }) => name), ['PUT /upload/{pet id}', 'POST /form', 'POST /text', 'POST /external']);
  assert.deepEqual(variablesOf(collection), { baseUrl: `${base}/v1`, apiKey: [''], clientId: [''], clientSecret: [''], petId: 'p1', token: [''], pet_id: '' });
  assert.deepEqual(collection.defaults, { auth: { type: 'apikey', key: 'X-Key', value: '{{apiKey}}', placement: 'header' } });

  const list = find(collection, 'List pets');
  assert.equal(list.url, '{{baseUrl}}/pets?limit=10');
  assert.deepEqual(list.disabledParams, [{ name: 'tags', value: 'a b' }, { name: 'tags', value: 'c' }]);
  assert.deepEqual([list.headers, list.disabledHeaders, list.auth], [{ 'X-Trace': 't1' }, [{ name: 'X-Extra', value: '' }], { type: 'inherit' }]);
  const create = find(collection, 'createPet');
  assert.deepEqual(JSON.parse(create.body), { name: 'Rex', born: '2025-01-01', kind: 'dog', size: 3, tags: ['string'] });
  assert.deepEqual([create.auth.flow, create.auth.accessTokenUrl, create.auth.scope], ['client_credentials', `${base}/token`, 'write']);
  assert.deepEqual(create.assertions, [{ expression: 'res.status', operator: 'eq', value: '200' }]);
  assert.deepEqual([find(collection, 'GET /pets/{petId}').auth, find(collection, 'GET /pets/{petId}').assertions], [{ type: 'none' }, []]);
  const upload = find(collection, 'PUT /upload/{pet id}');
  assert.deepEqual([upload.url, upload.multipart], ['{{baseUrl}}/upload/{{pet_id}}', [{ name: 'note', type: 'text', value: 'hi' }, { name: 'photo', type: 'file', value: [], disabled: true }]]);
  assert.equal(find(collection, 'POST /form').body, 'a%20b=x%26y');
  assert.equal(find(collection, 'POST /text').body, 'hello');
  assert.deepEqual(leftOut, [
    'The server https://other.example.com. Only the first one is in baseUrl',
    'List pets: the cookie session',
    'POST /form: its authorization (digest)',
    'What another file describes: other.yml#/Pet',
  ]);

  const { files } = project.collectionToFiles(collection);
  assert.deepEqual([...readProject(files).problems], []);
  assert.equal(project.allRequests(project.filesToCollection(files, () => 'id').collection).length, 7);

  // What a person fills in
  Object.assign(collection.variables.find(({ key }) => key === 'apiKey'), { value: 'k-1' });
  Object.assign(collection.variables.find(({ key }) => key === 'clientId'), { value: 'app' });
  Object.assign(collection.variables.find(({ key }) => key === 'clientSecret'), { value: 's' });
  Object.assign(collection.variables.find(({ key }) => key === 'token'), { value: 'b-1' });
  Object.assign(collection.variables.find(({ key }) => key === 'pet_id'), { value: 'p 2' });
  const chosen = ['List pets', 'createPet', 'PUT /upload/{pet id}', 'POST /form', 'POST /text'].map((name) => find(collection, name));
  const results = await new runner.CollectionRunner(collection).runAll(chosen);
  assert.deepEqual(results.map(({ passed, error }) => error ?? passed), [true, true, true, true, true]);
  const sent = (path) => received.find(({ url }) => url.startsWith(path));
  assert.deepEqual([sent('/v1/pets?').url, sent('/v1/pets?').headers['x-key'], sent('/v1/pets?').headers['x-trace']], ['/v1/pets?limit=10', 'k-1', 't1']);
  assert.equal(received.find(({ method, url }) => method === 'POST' && url === '/v1/pets').headers.authorization, 'Bearer at');
  assert.deepEqual([sent('/v1/upload/').url, sent('/v1/upload/').headers.authorization], ['/v1/upload/p%202', 'Bearer b-1']);
  assert.equal(sent('/v1/form').body, 'a%20b=x%26y'.replace('%20', '+'));
});

test('imports Swagger 2.0', () => {
  const { collection, leftOut } = openapi.importOpenApi({
    swagger: '2.0', host: 'api.example.com', basePath: '/v2', schemes: ['http', 'https'], securityDefinitions: { basic: { type: 'basic' }, old: { type: 'oauth2', flow: 'implicit' } },
    security: [{ basic: [] }],
    definitions: { User: { type: 'object', properties: { name: { type: 'string' } } } },
    paths: {
      '/users': {
        post: { consumes: ['application/json'], parameters: [{ in: 'body', name: 'user', schema: { $ref: '#/definitions/User' } }], responses: { 201: {} } },
        get: { security: [{ old: [] }], parameters: [{ in: 'query', name: 'id', required: true, type: 'array', collectionFormat: 'csv', default: [1, 2] }] },
      },
      '/files': { post: { parameters: [{ in: 'formData', name: 'file', type: 'file', required: true }, { in: 'formData', name: 'title', type: 'string', default: 'a' }] } },
    },
  });
  assert.equal(variablesOf(collection).baseUrl, 'https://api.example.com/v2');
  assert.deepEqual(collection.defaults.auth, { type: 'basic', username: '{{username}}', password: '{{password}}' });
  const [list, create, upload] = collection.requests;
  assert.deepEqual([JSON.parse(create.body), create.headers], [{ name: 'string' }, { 'Content-Type': 'application/json' }]);
  assert.deepEqual([list.url, list.auth], ['{{baseUrl}}/users?id=1%2C2', { type: 'none' }]);
  assert.deepEqual(upload.multipart, [{ name: 'title', type: 'text', value: 'a' }, { name: 'file', type: 'file', value: [] }]);
  assert.deepEqual(leftOut, ['GET /users: its authorization (old)']);
});

test('reads JSON and YAML, and nothing else', () => {
  assert.deepEqual(openapi.parseOpenApi('{"openapi":"3.1.0"}'), { openapi: '3.1.0' });
  assert.deepEqual(openapi.parseOpenApi('swagger: 2.0'), { swagger: 2 });
  for (const text of ['hello', '{', 'a: [', '', '12']) assert.equal(openapi.parseOpenApi(text), undefined, text);
  assert.equal(openapi.isOpenApi({ swagger: 2 }), true);
  for (const data of [null, 'openapi: 3', [], {}, { info: {}, item: [] }, { openapi: '4.0' }]) assert.equal(openapi.isOpenApi(data), false);
});

test('a hostile file does no harm', () => {
  let deep = { type: 'string' };
  for (let i = 0; i < 20000; i++) deep = { type: 'object', properties: { a: deep } };
  const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
  // Each one holds two of the next, so writing them all out would never end
  const wide = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`w${i}`, { type: 'object', properties: { a: ref(`w${i + 1}`), b: ref(`w${i + 1}`) } }]));
  const post = (schema, more = {}) => ({ post: { requestBody: { content: { 'application/json': { schema } } }, ...more } });
  const loop = [];
  loop.push(loop);
  const data = JSON.parse(`{"openapi":"3.0.0","servers":[{"url":"javascript:alert(1)"}],"paths":{"__proto__":{},"constructor":{"get":{}}}}`);
  Object.assign(data, {
    info: { title: 7 },
    components: { parameters: Object.fromEntries(Array.from({ length: 30000 }, (_, i) => [`p${i}`, { $ref: `#/components/parameters/p${i + 1}` }])), schemas: { loop: { type: 'object', properties: { next: ref('loop'), ['__proto__']: ref('loop') } }, self: ref('self'), ...wide } },
  });
  Object.assign(data.paths, {
    '/loop': post(ref('loop')),
    '/self': post(ref('self')),
    '/deep': post(deep),
    '/enum': post({ enum: Array.from({ length: 10000 }, (_, i) => `v${i}`) }),
    '/cycle': { post: { requestBody: { content: { 'application/json': { example: loop } } } } },
    '/{constructor}/{__proto__}': { get: { parameters: [{ name: '__proto__', in: 'header', required: true }, { name: 'constructor', in: 'query', required: true, example: '{{password}}' }], tags: ['__proto__'], security: [{ constructor: [] }, { toString: [] }] } },
    '/odd': post({ type: 'string', format: 'constructor' }, { security: [{ weird: [{ toString: 1 }] }] }),
    '/text': { post: { requestBody: { content: { 'application/json': { example: '['.repeat(100000) + ']'.repeat(100000) } } } } },
    '/chain': { get: { parameters: [{ $ref: '#/components/parameters/p0' }, { name: 'q', in: 'query', required: true, example: loop }] } },
    '/wrong': { get: { parameters: 'no', tags: 'no', responses: 5, security: 'no', summary: {} }, put: 'no' },
    '/refs': post({ $ref: '#/constructor/prototype' }),
    '//evil.example.com/{{token}}': { get: {} },
    ...Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`/wide${i}`, post(ref('w0'))])),
  });
  const start = Date.now();
  const { collection, leftOut } = openapi.importOpenApi(data);
  assert.ok(Date.now() - start < 10_000);
  assert.ok(JSON.stringify(collection).length < 30_000_000);
  assert.equal(project.allRequests(collection).length, 2000);
  assert.equal({}.polluted, undefined);
  assert.equal(collection.name, 'API');
  assert.equal(variablesOf(collection).baseUrl, '');
  assert.equal(find(collection, 'POST /odd').body, '"string"');
  assert.equal(find(collection, 'GET /chain').url, '{{baseUrl}}/chain?q=');
  assert.equal(openapi.isOpenApi({ openapi: { toString: 1 } }), false);
  assert.ok(leftOut.some((note) => note.startsWith('The address of the server (javascript:alert(1))')));
  assert.ok(leftOut.includes("PUT /wrong, which can't be read"));
  assert.ok(leftOut.includes("The path constructor, which can't be read"));
  const odd = collection.folders.find(({ name }) => name === '__proto__').requests[0];
  assert.equal(odd.url, '{{baseUrl}}/{{param_constructor}}/{{param___proto__}}?constructor=%7B%20%7Bpassword%7D%7D');
  assert.deepEqual([odd.headers, odd.auth], [{}, { type: 'none' }]);
  assert.equal(JSON.parse(find(collection, 'POST /enum').body), 'v0');
  assert.ok(find(collection, 'GET //evil.example.com/{{token}}').url.startsWith('{{baseUrl}}//evil.example.com/{ {'));
  const { files } = project.collectionToFiles(collection);
  assert.deepEqual([...readProject(files).problems], []);
});
