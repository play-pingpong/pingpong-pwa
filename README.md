<a href="https://www.playpingpong.app/"><img src="https://www.playpingpong.app/logo.png" alt="PingPong" width="96" height="96"></a>

# PingPong web app

**An API client that runs in a browser tab.** Send HTTP requests, organize them in collections, check the responses and run whole test suites, without installing anything or creating an account.

[**Open the app**](https://www.playpingpong.app/table/) · [Website](https://www.playpingpong.app/) · [Support](https://www.playpingpong.app/support) · [Privacy](https://www.playpingpong.app/privacy)

[![Build and Test](https://github.com/play-pingpong/pingpong-pwa/actions/workflows/test.yml/badge.svg)](https://github.com/play-pingpong/pingpong-pwa/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## About PingPong

[PingPong](https://github.com/play-pingpong) is an open-source toolkit for working with HTTP APIs. Its idea is that you describe a request once, in a plain text file, and use it everywhere: in the browser, in the terminal, in CI and in your own code. All PingPong tools read the same [project format](https://github.com/play-pingpong/pingpong-format).

This repository contains two parts of it:

| Part | Folder | What it is |
|---|---|---|
| **Web app** | [`app`](app) | The API client at [www.playpingpong.app/table](https://www.playpingpong.app/table/) |
| **Core** | [`packages/core`](packages/core) | [`@pingpong-js/core`](https://www.npmjs.com/package/@pingpong-js/core), the library that reads and runs PingPong projects. The app is built on it, and you can use it in your own code. |

## Features

**Requests**
- All common methods, with query and path parameters, headers and form fields that can be switched off without deleting them
- JSON, GraphQL, XML, text and form bodies, including file uploads
- Basic, bearer, API key and OAuth 2.0 authentication, set for one request, a folder or a whole collection
- Import from cURL, and copy any request as cURL

**Collections and environments**
- Folders with shared headers, authentication, variables and checks
- Environments with `{{variables}}`, compared side by side. The values of secrets are never exported.
- Separate workspaces, for example one for each product
- Import from Postman and OpenCollection, and export as a [PingPong project](https://github.com/play-pingpong/pingpong-format) for Git

**Checks and runs**
- Checks on status, headers, body and response time
- Values from one response used in the next request, chosen by clicking them
- Runs of a collection or a test suite: in order, in parallel, repeated, or once for each row of a CSV or JSON file
- An explanation for each failure, and a comparison with earlier runs

**Responses and history**
- Formatted JSON, XML and HTML with a JSONPath filter, and previews of images
- A history with every request as it was sent, to look at, repeat or compare

**Everyday use**
- Works offline after the first visit
- Light and dark theme, keyboard shortcuts and a command palette
- Fits into a narrow window next to your work

## Your data

There is no account, and PingPong has no server that sees your requests. They go from your browser straight to the address you enter. Collections, environments and history are stored in your browser (IndexedDB), and a passphrase can encrypt the history and open tabs. In **Settings**, you can back everything up to a file or delete it.

## Requests to other servers

Browsers only let a web page read responses from servers that allow it. This rule is called CORS. Many APIs don't allow it, so the app would never see their responses.

The [PingPong browser extension](https://github.com/play-pingpong/pingpong-extension) solves this. When it is installed and you have allowed it, the app hands such requests to the extension, which sends them. Without the extension, the app still works with every server that allows web pages, and explains when a request fails for this reason.

## Getting started

1. Open [the app](https://www.playpingpong.app/table/).
2. Enter `https://api.lemock.dev/users` and press **Send**. [LeMock](https://www.lemock.dev) is a free API for practicing.
3. Save the request with `Ctrl+S`, or `Cmd+S` on a Mac, and choose a new collection for it.
4. Open **Environments**, create one with a variable `BASE_URL`, and use it as `{{BASE_URL}}/users`.
5. Choose **Run** in the menu of the collection to send all its requests and see which checks pass.

To share a collection, choose **Export** in its menu. You get a zip file with one text file for each request. Unpack it into your Git repository, and teammates can import it again. The menu for workspaces exports a whole workspace the same way.

## Development

### Requirements

- Node.js 20 or newer
- [pnpm](https://pnpm.io/installation) 9

### Setup

```bash
git clone --recurse-submodules https://github.com/play-pingpong/pingpong-pwa.git
cd pingpong-pwa
pnpm install
pnpm build:core      # the app uses the built library
pnpm dev:pwa         # rebuilds the app after each change
pnpm preview:pwa     # in a second terminal: http://localhost:3000
```

### Commands

| Command | What it does |
|---|---|
| `pnpm build:core` | Builds `@pingpong-js/core` |
| `pnpm dev:pwa` | Builds the app into `builds/pwa` and watches for changes |
| `pnpm preview:pwa` | Serves the built app at `http://localhost:3000` |
| `pnpm build:pwa` | Builds the app for production |
| `pnpm test` | Runs the tests of the app and of core. Core also runs the test cases of the project format, which need the Git submodule. |
| `pnpm type-check` | Checks the types |

### Project structure

```
pingpong-pwa/
├── app/                    The web app
│   ├── pages/              Entry point and main layout
│   ├── components/         React components, with the basic controls in components/ui
│   ├── hooks/, contexts/   State: tabs, collections, environments, settings
│   ├── utils/              Logic without a user interface: sending, running, importing, storing
│   ├── manifests/          Web app manifest and HTTP headers
│   ├── test/               Tests
│   └── wrangler.jsonc      Hosting settings for Cloudflare
├── packages/core/          @pingpong-js/core
└── format/                 Git submodule: pingpong-format, with the shared test cases
```

### How it is built

The app uses React 19, TypeScript, Tailwind CSS 4, components based on shadcn/ui and Base UI, CodeMirror 6 and Vite. It has no backend: the build is a set of static files.

- **`app/utils/send.ts`** builds and sends a request.
- **`app/utils/bridge.ts`** talks to the browser extension and decides whether a request goes through it.
- **`app/utils/collectionRunner.ts`** runs collections and suites with the help of core.
- **`app/utils/database.ts`** stores everything in IndexedDB.

## Deployment

Every push to `trunk` deploys the app to Cloudflare Workers, which serves the static files. The connection is set up once in the Cloudflare dashboard:

| Setting | Value |
|---|---|
| Worker name | `pingpong-pwa` |
| Production branch | `trunk` |
| Root directory | `app` |
| Build command | `pnpm -w build:core && pnpm build:pwa` |
| Deploy command | `pnpm run deploy:pwa` |

`app/wrangler.jsonc` contains the address, and `app/manifests/pwa-headers` the security headers. To host the app yourself, serve the folder `builds/pwa` from any web server. It works at any path.

### Releasing core

1. Set the new version in `packages/core/package.json` and describe the changes in its [changelog](packages/core/CHANGELOG.md).
2. Merge that into `trunk`.
3. Start the workflow **Publish Core** on GitHub. It tests the package and publishes it on npm.

## Contributing

Bug reports and pull requests are welcome. Please read the [contributing guide](https://github.com/play-pingpong/.github/blob/trunk/CONTRIBUTING.md) first, and report security problems [privately](https://github.com/play-pingpong/.github/blob/trunk/SECURITY.md). The [changelog](CHANGELOG.md) lists what has changed.

## Related projects

- [pingpong-extension](https://github.com/play-pingpong/pingpong-extension): the browser extension for this app
- [pingpong-cli](https://github.com/play-pingpong/pingpong-cli): runs the same projects in a terminal or CI
- [pingpong-format](https://github.com/play-pingpong/pingpong-format): the specification of the project format
- [pingpong-js](https://github.com/play-pingpong/pingpong-js): the HTTP client that the app uses

## License

[MIT](LICENSE). PingPong is a product of [0xlabs.space](https://www.0xlabs.space), developed by [0xdps](https://www.dps.codes/).
