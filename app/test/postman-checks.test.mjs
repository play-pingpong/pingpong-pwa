// What is read from Postman test scripts, and that the checks pass and fail like they would in Postman.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseResponse } from '@pingpong-js/core';
import { createServer } from 'vite';
import { checkAssertion, validateAssertion } from '../../packages/core/dist/format/assertions.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite, read;
before(async () => {
  vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  read = (await vite.ssrLoadModule('/utils/postmanChecks.ts')).readPostmanTests;
});
after(() => vite.close());

/** `res.status eq 200` is how one assertion is written here */
const short = ({ expression, operator, value }) => [expression, operator, value].filter((part) => part !== undefined).join(' ');
const json = 'const jsonData = pm.response.json();\n';
const one = (matcher) => `${json}pm.expect(jsonData.a)${matcher};`;
const NONE = [[], false];

const table = [
  ['pm.response.to.have.status(201);', ['res.status eq 201']],
  ['pm.expect(pm.response.code).to.equal(200)\npm.expect(pm.response.code).to.be.oneOf([200, 201,])', ['res.status eq 200', 'res.status in 200, 201']],
  ['pm.expect(pm.response.code).to.eql("200");', ['res.status eq "200"']],
  ['pm.expect(pm.response.responseTime).to.be.below(500);', ['res.responseTime lt 500']],
  ['pm.response.to.have.header("Content-Type");pm.response.to.have.header("X-A", "1");pm.response.to.not.have.header("X-B")', ["res.headers['content-type'] isDefined", `res.headers['x-a'] eq "1"`, "res.headers['x-b'] isUndefined"]],
  ['pm.response.to.be.ok; pm.response.to.be.success', ['res.status eq 200', 'res.status between 200, 299']],
  [one('.to.eql("7")'), ['res.body.a eq "7"']],
  [one('.to.equal(7)'), ['res.body.a eq 7']],
  [one('.to.equal(-1.5)'), ['res.body.a eq -1.5']],
  [one('.to.equal("true")'), ['res.body.a eq "true"']],
  [one('.to.equal(null)'), ['res.body.a eq null']],
  [one('.to.equal("a, \'b\'")'), ["res.body.a eq a, 'b'"]],
  [one('.to.equal("\'q\'")'), ["res.body.a eq \"'q'\""]],
  [one('.to.not.equal("x")'), ['res.body isJson', 'res.body.a neq x']],
  [one('.to.include("x")'), ['res.body.a contains x']],
  [one('.to.not.contain("x")'), ['res.body isJson', 'res.body.a notContains x']],
  [one('.to.exist'), ['res.body.a isDefined', 'res.body.a neq null']],
  [one('.to.be.a("string")'), ['res.body.a isString']],
  [one('.to.be.an("array")'), ['res.body.a isArray']],
  [one('.to.be.above(1)'), ['res.body.a gt 1']],
  [one('.to.be.below(1)'), ['res.body.a lt 1']],
  [one('.to.be.at.least(1)'), ['res.body.a gte 1']],
  [one('.to.be.at.most(1)'), ['res.body.a lte 1']],
  [one('.to.be.true'), ['res.body.a eq true']],
  [one('.to.not.be.false'), ['res.body isJson', 'res.body.a neq false']],
  [one('.to.be.null'), ['res.body.a eq null']],
  [one('.to.be.empty'), ['res.body.a isEmpty']],
  [one('.to.not.be.empty'), ['res.body isJson', 'res.body.a isNotEmpty']],
  [one('.to.have.length(2)'), ['res.body.a length 2']],
  [one('.to.have.lengthOf(2)'), ['res.body.a length 2']],
  [one('.to.have.property("b")'), ['res.body.a.b isDefined']],
  [one('.to.not.have.property("b")'), ['res.body isJson', 'res.body.a.b isUndefined']],
  [one('.to.have.property("b c", "d")'), ["res.body.a['b c'] eq d"]],
  [one('.to.be.oneOf(["x", "2"])'), ['res.body.a in x, "2"']],
  ['var x = JSON.parse(responseBody); pm.expect(x.a.b[0]["c-d"], "why").to.be.equal(1)', ["res.body.a.b[0]['c-d'] eq 1"]],
  ['pm.expect(pm.response.json().length).to.equal(2)', ['res.body.length eq 2']],
  ['tests["is ok"] = responseCode.code === 200;', ['res.status eq 200']],
  ['/* a } */ // if (x) {\n pm.response\n  .to.have // .status(1)\n  .status(200)\n', ['res.status eq 200']],
  ['console.log("x", pm.response.json());\npm.response.to.have.status(200)', ['res.status eq 200']],
  // Left out, because it would not mean the same
  [one('.to.equal("{{id}}")'), ...NONE],
  [one('.to.equal("${x}")'), ...NONE],
  [one('.to.equal(other)'), ...NONE],
  [one('.to.eql({ b: 1 })'), ...NONE],
  [one('.to.include(1)'), ...NONE],
  [one('.to.not.exist'), ...NONE],
  [one('.to.be.a("object")'), ...NONE],
  [one('.to.not.be.above(1)'), ...NONE],
  [one('.to.equal(1).and.to.equal(2)'), ...NONE],
  [one('.to.equal(1) || true'), ...NONE],
  [one('.to.equal(1)\n  .toString()'), ...NONE],
  [one('.to.be.oneOf(["a,b"])'), ...NONE],
  ['pm.response.to.not.have.status(200)', ...NONE],
  ['pm.response.to.have.status("OK")', ...NONE],
  ['pm.expect(jsonData.a).to.equal(1)', ...NONE],
  [`${json}pm.expect(jsonData.constructor).to.exist`, ...NONE],
  [`${json}jsonData = jsonData.data;\npm.expect(jsonData.a).to.equal(1)`, ...NONE],
  [`${json}jsonData.a.push(1); pm.expect(jsonData.a).to.have.length(1)`, ...NONE],
  ['if (x) { pm.response.to.have.status(200) }', ...NONE],
  ['if (x)\n  pm.response.to.have.status(200)\nelse\n  pm.response.to.have.status(201)', ...NONE],
  ['for (const a of b) pm.response.to.have.status(200);', ...NONE],
  ['while (x)\n{ pm.response.to.have.status(200) }', ...NONE],
  ['do\n pm.response.to.have.status(200)\nwhile (x)', ...NONE],
  ['try { pm.response.to.have.status(200) } catch (e) {} finally {}', ...NONE],
  ['function f() { pm.response.to.have.status(200) }', ...NONE],
  ['const f = () =>\n pm.response.to.have.status(200)', ...NONE],
  ['x && pm.response.to.have.status(200)', ...NONE],
  ['x ?\n pm.response.to.have.status(200) : 0', ...NONE],
  ['{ pm.response.to.have.status(200) }', ...NONE],
  ['if (x) return;\npm.response.to.have.status(200)', ...NONE],
  ['return\npm.response.to.have.status(200)', ...NONE],
  ['if (x) {\n pm.response.to.have.status(200)', ...NONE],
  ['x.match(/}/); pm.response.to.have.status(200)', ...NONE],
  ['pm.test("async", function (done) { pm.response.to.have.status(200) })', ...NONE],
  ['pm.test.skip("n", () => { pm.response.to.have.status(200) })', ...NONE],
  // Only the part that is understood
  ['if (x) { y() }\npm.response.to.have.status(200)', ['res.status eq 200'], false],
  ['const schema = {\n a: 1\n}\npm.response.to.have.status(200)', ['res.status eq 200'], false],
  ['pm.response.to.have.status(200); x = /a/; pm.response.to.have.status(201)', ['res.status eq 200'], false],
];

test('turns each script into the checks with the same meaning, or leaves it out', () => {
  for (const [script, expected, isWhole = true] of table) {
    const result = read(script);
    assert.deepEqual([result.assertions.map(short), result.isWhole], [expected, isWhole], script);
    result.assertions.forEach(validateAssertion);
  }
});

test('reads tests with their names, and saved values', () => {
  const result = read([
    'pm.test("Status is 200", function () {', '  pm.response.to.have.status(200);', '});',
    "pm.test('has a token', () => {", '  var jsonData = pm.response.json();', '  pm.expect(jsonData.token).to.be.a("string");', '  pm.environment.set("token", jsonData.token);', '});',
    'pm.test("short", () => pm.expect(pm.response.responseTime).to.be.below(900))',
    'pm.collectionVariables.set("id", pm.response.json().items[0].id);', 'pm.globals.set("all", pm.response.json())',
  ]);
  assert.equal(result.isWhole, true);
  assert.deepEqual(result.assertions.map((item) => [short(item), item.description]), [
    ['res.status eq 200', 'Status is 200'], ['res.body.token isString', 'has a token'], ['res.responseTime lt 900', 'short'],
  ]);
  assert.deepEqual(result.actions.map(({ selector, variable }) => [variable.name, variable.scope, selector.expression]), [
    ['token', 'environment', 'res.body.token'], ['id', 'runtime', 'res.body.items[0].id'], ['all', 'runtime', 'res.body'],
  ]);
  // A variable of one test isn't there in the next
  assert.deepEqual(read('pm.test("a", () => { const d = pm.response.json() });\npm.expect(d.a).to.equal(1)'), { assertions: [], actions: [], isWhole: false });
});

test('ends with hostile scripts', () => {
  assert.equal(read('if(1)'.repeat(30000) + 'x').isWhole, false);
  assert.equal(read('pm.test("a",()=>{'.repeat(8000) + '})'.repeat(8000)).assertions.length, 0);
  assert.equal(read('('.repeat(100000)).isWhole, false);
  assert.equal(read('x'.repeat(300000)).isWhole, false);
});

test('the checks pass and fail on responses like the script would', () => {
  const script = `${json}
    pm.response.to.have.status(200); pm.response.to.have.header("X-Id", "7");
    pm.expect(jsonData.id).to.eql("7"); pm.expect(jsonData.count).to.equal(2); pm.expect(jsonData.items).to.have.length(2);
    pm.expect(jsonData.items).to.include("a"); pm.expect(jsonData.user).to.have.property("name", "null");
    pm.expect(jsonData.user).to.exist; pm.expect(jsonData.user).to.not.have.property("password");
    pm.expect(jsonData.tags).to.be.empty; pm.expect(jsonData.kind).to.be.oneOf(["a", "b"]);`;
  const { assertions, isWhole } = read(script);
  assert.equal(isWhole, true);
  const run = (status, headers, body) => assertions.map((item) => checkAssertion(item, parseResponse({ status, headers, body: JSON.stringify(body) }, 5), new Map()));
  const good = run(200, { 'X-Id': '7' }, { id: '7', count: 2, items: ['a', 'b'], user: { name: 'null' }, tags: [], kind: 'b' });
  assert.deepEqual(good, assertions.map(() => true));
  const bad = run(500, { 'x-id': '8' }, { id: 7, count: '2', items: ['x'], user: null, tags: [1], kind: 'c' });
  // `exist` is two checks, and null fails only one of them. The body still is JSON.
  assert.deepEqual(bad, assertions.map(({ expression, operator }) => (expression === 'res.body.user' && operator === 'isDefined') || operator === 'isJson'));
  const page = assertions.map((item) => checkAssertion(item, parseResponse({ status: 200, headers: {}, body: '<html>' }, 5), new Map()));
  assert.equal(page.every(Boolean), false);
});
