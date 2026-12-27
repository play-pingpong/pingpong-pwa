// Cookies and JSONPath.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CookieJar, JSONPath } from '../dist/index.js';

/** What a request to `to` gets after `from` sent these headers */
const cookies = (headers, to, from = 'https://example.com/') => {
  const jar = new CookieJar();
  for (const header of [headers].flat()) jar.setCookieFromHeader(header, from);
  return jar.getCookieHeader(to);
};

test('a cookie only goes to the servers it is for', () => {
  const domain = 'a=1; Domain=.example.com';
  assert.equal(cookies(domain, 'https://example.com/'), 'a=1');
  assert.equal(cookies(domain, 'https://api.example.com/'), 'a=1');
  assert.equal(cookies('a=1; Domain=Example.com', 'https://api.example.com/'), 'a=1');
  assert.equal(cookies(domain, 'https://evilexample.com/'), '');
  assert.equal(cookies(domain, 'https://example.com.evil.test/'), '');
  assert.equal(cookies('a=1', 'https://api.example.com/'), '', 'without a domain it is only for that host');
  assert.equal(cookies('a=1; Domain=0.0.1', 'http://10.0.0.1/', 'http://10.0.0.1/'), '', 'addresses have no subdomains');
});

test('a server can only set cookies for itself', () => {
  assert.equal(cookies('a=1; Domain=bank.test', 'https://bank.test/', 'https://evil.test/'), '');
  assert.equal(cookies('a=1; Domain=api.example.com', 'https://api.example.com/'), '');
  assert.equal(cookies('a=1; Domain=com', 'https://other.com/'), '');
  assert.equal(cookies('a=1; Domain=example.com', 'https://example.com/', 'https://api.example.com/'), 'a=1');
  assert.equal(cookies('a=1; Domain=localhost', 'http://localhost/', 'http://localhost:3000/'), 'a=1');
});

test('a cookie keeps its value, path and end', () => {
  assert.equal(cookies('token=YWJjZA==; Path=/', 'https://example.com/'), 'token=YWJjZA==');
  assert.equal(cookies('a=1; Path=/admin', 'https://example.com/admin/x'), 'a=1');
  assert.equal(cookies('a=1; Path=/admin', 'https://example.com/administrator'), '');
  assert.equal(cookies('a=1', 'https://example.com/other', 'https://example.com/app/login'), '');
  assert.equal(cookies(['a=1', 'a=; Max-Age=0'], 'https://example.com/'), '');
  assert.equal(cookies(['a=1', 'a=; Expires=Thu, 01 Jan 1970 00:00:00 GMT'], 'https://example.com/'), '');
  assert.equal(cookies('a=1; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:00 GMT', 'https://example.com/'), 'a=1');
  assert.equal(cookies(['a=1; Path=/', 'a=2; Path=/admin'], 'https://example.com/admin'), 'a=2; a=1', 'the longest path comes first');
  assert.equal(cookies('a=1; Secure', 'http://example.com/'), '');
  assert.equal(cookies(['nonsense', '=1', 'a=1; Expires=soon'], 'https://example.com/'), 'a=1');
});

test('cookies can be saved, also those of older versions', () => {
  const jar = new CookieJar();
  jar.setCookieFromHeader('a=1; Max-Age=60', 'https://example.com/');
  jar.setCookieFromHeader('b=2; Domain=example.com', 'https://example.com/');
  const copy = new CookieJar();
  copy.fromJSON(JSON.parse(JSON.stringify(jar.toJSON())));
  assert.deepEqual([copy.getCookieHeader('https://example.com/'), copy.getCookieHeader('https://api.example.com/')], ['a=1; b=2', 'b=2']);
  copy.fromJSON({ '.old.test': [{ name: 'c', value: '3', domain: '.old.test' }], 'host.test': [{ name: 'd', value: '4' }] });
  assert.deepEqual([copy.getCookieHeader('https://api.old.test/'), copy.getCookieHeader('https://host.test/'), copy.getCookieHeader('https://a.host.test/')], ['c=3', 'd=4', '']);
  copy.clearDomain('.old.test');
  assert.deepEqual(Object.keys(copy.toJSON()), ['host.test']);
});

test('JSONPath reads lists, the last item and keys with other characters', () => {
  const data = { users: [{ id: 1, tags: ['a'] }, { id: 2, tags: ['b', 'c'] }, {}], 'first-name': 'J', text: 'abc' };
  const read = (path) => JSONPath.extract(data, path);
  assert.deepEqual([read('$.users[*].id'), read('$.users[*].tags[*]'), read('$.users[-3].id'), read('$.users[9].id')], [[1, 2], ['a', 'b', 'c'], 1, undefined]);
  assert.deepEqual([read('$.first-name'), read("$['first-name']"), read('$.users.length'), read('$.text.length'), read('$.constructor')], ['J', 'J', 3, 3, undefined]);
  assert.deepEqual(JSONPath.extract({ a: [[1, 2], [3]] }, '$.a[*]'), [[1, 2], [3]]);
  assert.throws(() => JSONPath.set(data, '$.users[*].id', 1), /\[\*\]/);
});

test('JSONPath changes a copy, and never what all objects share', () => {
  const data = { users: [{ name: 'Ann' }] };
  assert.deepEqual(JSONPath.set(data, '$.users[0].name', 'Eve'), { users: [{ name: 'Eve' }] });
  assert.equal(data.users[0].name, 'Ann');
  for (const path of ['$.__proto__.x', "$['constructor'].prototype.x", '$.users[0].__proto__.x']) assert.throws(() => JSONPath.set(data, path, 1), /Cannot set/, path);
  assert.equal({}.x, undefined);
});
