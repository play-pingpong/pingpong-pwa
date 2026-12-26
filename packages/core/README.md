<a href="https://www.playpingpong.app/"><img src="https://www.playpingpong.app/logo.png" alt="PingPong" width="96" height="96"></a>

# @pingpong-js/core

**Read and run API test projects in JavaScript.** Core loads a folder of request files, fills in variables, runs test suites and tells you which checks passed. It works in Node.js and in browsers.

[![npm version](https://img.shields.io/npm/v/@pingpong-js/core.svg)](https://www.npmjs.com/package/@pingpong-js/core)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Why PingPong

PingPong is part of building an API, from day one. It isn't one more testing tool that comes in when the work is done.

Usually, the same knowledge about an API is written down again and again: as a request someone tries out, as a shared collection, as a test, as a script for CI and as documentation. The copies drift apart, and nobody knows which one is right. With PingPong, the first request you try while writing an endpoint **becomes** the test that protects it, the collection your team shares and the check that runs before every release. It is all kept as plain text in your project, so it grows with your API.

[Read the whole story](https://github.com/play-pingpong) and see how a project develops from the first request to CI.

## What Core adds

Core brings your PingPong projects into your own JavaScript code. It is the engine of the [web app](https://www.playpingpong.app/table/), and you can use it to

- run a project from your existing tests or scripts
- build a tool of your own on the same [format](https://github.com/play-pingpong/pingpong-format)
- use one of its building blocks by itself: variables, JSONPath, cookies, response checks or load tests

Core never touches the network or the file system. You give it the files and a function that sends a request. That is why the same code runs in a browser, in Node.js and in tests. Its only dependency is `yaml`.

If you only want to run a project in a terminal or in CI, the [command line](https://github.com/play-pingpong/pingpong-cli) is the easier way.

## Installation

```bash
npm install @pingpong-js/core
```

It needs Node.js 18 or newer, or a current browser.

## Running a project

```typescript
import { readProject, runSuite } from '@pingpong-js/core';

// Paths inside the project folder, with the text of each file
const project = readProject({
  'opencollection.yml': collectionText,
  'environments/dev.yml': environmentText,
  'users/login.yml': loginText,
  'suites/smoke.suite.yaml': suiteText,
});

const result = await runSuite(project, 'suites/smoke.suite.yaml', {
  secrets: { password: 'from-your-own-storage' },
  send: async ({ method, url, headers, body, timeout }) => {
    const signal = timeout ? AbortSignal.timeout(timeout) : undefined;
    const response = await fetch(url, { method, headers, body, signal });
    return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
  },
});

result.passed; // true or false
result.steps;  // the outcome and the checks of each request
```

`project.problems` lists files that couldn't be read. The `send` function above is the shortest one that works. It doesn't keep cookies or apply redirect settings. The type `SendRequest` describes everything that a complete client handles.

Some requests need more from you:

| Option | When it is needed |
|---|---|
| `readFile(path, request)` | A form uploads a file. Returns the file as a `Blob`. |
| `getToken(auth)` | A request uses OAuth 2.0. Returns the token. |
| `saved` | You send a single request that uses values saved by earlier ones. |

Without `readFile` or `getToken`, a request that needs them is reported as an error.

**One request at a time:** `startRun(project, options)` returns a function that takes the path of a request, which is useful for showing progress.

**Changing a file:** `updateFile(text, [[['http', 'url'], newUrl]])` changes one value and keeps comments and unknown fields.

## Building blocks

### Variables

```typescript
import { VariableResolver } from '@pingpong-js/core';

const variables = new VariableResolver({ BASE_URL: 'https://api.example.com', 'api-key': 'secret' });

variables.resolve('{{BASE_URL}}/users?key=${api-key}'); // https://api.example.com/users?key=secret
variables.resolve('$BASE_URL costs $100');              // https://api.example.com costs $100
variables.resolveObject({ headers: { 'X-Key': '{{api-key}}' } });
VariableResolver.extractVariables('{{a}} and ${b}');    // ['a', 'b']
```

An unknown name in `{{…}}` or `${…}` throws an error. An unknown `$name` stays as it is, because it is often ordinary text. Values are inserted as they are, so a password may contain a `$`. The methods `set`, `get`, `delete`, `clear` and `getAll` manage the variables.

### JSONPath

```typescript
import { JSONPath } from '@pingpong-js/core';

const data = { users: [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }], 'first-name': 'Cy' };

JSONPath.extract(data, '$.users[0].name');   // 'Ann'
JSONPath.extract(data, '$.users[-1].name');  // 'Bob'
JSONPath.extract(data, '$.users[*].id');     // [1, 2]
JSONPath.extract(data, "$['first-name']");   // 'Cy'
JSONPath.extract(data, '$.users.length');    // 2
JSONPath.extract(data, '$.missing.name');    // undefined
JSONPath.set(data, '$.users[0].name', 'Eve'); // a copy with the change
```

Filters such as `[?(@.id > 1)]` and the recursive `..` are not supported.

### Cookies

`CookieJar` decides which cookies belong to a request, by the same rules as a browser: domain, path, `Secure` and expiry.

```typescript
import { CookieJar } from '@pingpong-js/core';

const jar = new CookieJar();
jar.setCookieFromHeader('session=abc; Domain=example.com; Path=/; Max-Age=3600', 'https://api.example.com/login');
jar.getCookieHeader('https://www.example.com/'); // 'session=abc'
jar.getCookieHeader('https://other.test/');      // ''

const saved = JSON.stringify(jar.toJSON());
jar.fromJSON(JSON.parse(saved));
```

| Method | What it does |
|---|---|
| `setCookieFromHeader(header, url)` | Stores the cookie of one `Set-Cookie` header. A cookie that this server may not set is ignored. |
| `setCookie(cookie, url)` | Stores a cookie given as an object |
| `getCookieHeader(url)`, `getCookies(url)` | Returns the cookies for a request, as text or as objects |
| `clear()`, `clearDomain(domain)` | Deletes all cookies, or those of one domain |
| `toJSON()`, `fromJSON(data)` | Saves and restores the jar |

The jar doesn't know the list of public suffixes, so it can't tell that a domain such as `co.uk` belongs to nobody.

### Response checks

`AssertionEngine` checks a response with short, readable conditions.

```typescript
import { AssertionEngine } from '@pingpong-js/core';
import pingpong from '@pingpong-js/fetch';

const response = await pingpong.get('https://api.lemock.dev/users/1');
const results = AssertionEngine.runAssertions(response, [
  'status == 200',
  'time < 1000',
  'header.content-type contains "json"',
  'body.id >= 1',
  'body.name exists',
  'body.email endsWith ".com"',
]);
for (const { condition, passed, message } of results) console.log(passed, condition, message);
```

| What is checked | Operators |
|---|---|
| `status`, `time` | `==`, `!=`, `>`, `>=`, `<`, `<=` with a number |
| `header.name` | `==`, `!=`, `contains`, `startsWith`, `endsWith` with a text in quotes, or `exists` |
| `body`, `body.items[0].id`, `body['first-name']` | All of the above. Numbers, `true`, `false` and `null` are written without quotes. |

PingPong projects use a different, stricter set of checks, which is described in the [project format](https://github.com/play-pingpong/pingpong-format/blob/trunk/SPECIFICATION.md#assertions).

### Load tests

```typescript
import { LoadTester } from '@pingpong-js/core';
import { HttpClient } from '@pingpong-js/fetch';

const client = new HttpClient();
const tester = new LoadTester({
  phases: [
    { duration: 10, arrivalRate: 5 },              // 5 requests per second for 10 seconds
    { duration: 30, arrivalRate: 5, rampTo: 50 },  // then growing to 50 per second
  ],
  timeout: 5000,
  maxVusers: 100, // at most this many requests at once, further ones are skipped
});

const { metrics } = await tester.run((request) => client.send(request), { method: 'GET', url: 'https://api.example.com/users' });
console.log(metrics.requests.completed, metrics.requests.failed, metrics.latency.p95, metrics.statusCodes);
```

An error, or a response with status 0, counts as failed. `getCurrentMetrics()` returns intermediate results, and `stop()` ends the test early. Only test servers that you are allowed to put under load.

## The PingPong family

Every product can be used on its own. The web app, the command line and Core all work with the same projects.

| Product | Use it to | Status |
|---|---|---|
| [**Web app**](https://www.playpingpong.app/table/) | Build requests, collections and test suites, run them, and see why something failed | Available |
| [**Browser extension**](https://github.com/play-pingpong/pingpong-extension) | Let the web app reach servers that don't allow requests from web pages | Available for [Chrome](https://chromewebstore.google.com/detail/pingpong-api-testing-tool/gbabdmkdmcdoiniobiijnlkamaplleaa), in review for Firefox and Safari |
| [**Command line**](https://github.com/play-pingpong/pingpong-cli) | Run projects in a terminal and in CI/CD | In development |
| [**Fetch**](https://www.npmjs.com/package/@pingpong-js/fetch) | Call APIs from your application | Available |
| [**Project format**](https://github.com/play-pingpong/pingpong-format) | Understand the files of a project, or build a tool of your own | Available |

## Help and development

- **Questions and problems:** the [support page](https://www.playpingpong.app/support) helps with common ones and says how to reach us.
- **Bugs and ideas:** open an [issue](https://github.com/play-pingpong/pingpong-pwa/issues).
- **Working on the code:** the [development guide](https://github.com/play-pingpong/pingpong-pwa/blob/trunk/DEVELOPMENT.md) explains the setup, the structure and the tests. The [contributing guide](https://github.com/play-pingpong/.github/blob/trunk/CONTRIBUTING.md) applies to all PingPong projects.
- **Security problems:** please report them [privately](https://github.com/play-pingpong/.github/blob/trunk/SECURITY.md).

## License

MIT. PingPong is a product of [0xlabs.space](https://www.0xlabs.space), developed by [0xdps](https://www.dps.codes/).
