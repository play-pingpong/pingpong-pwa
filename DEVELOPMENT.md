# Developing the web app and Core

This guide is for people who work on the code. What the product does is described in the [readme](README.md).

The repository contains two parts that are developed together:

| Part | Folder | Published as |
|---|---|---|
| **Web app** | [`app`](app) | [www.playpingpong.app/table](https://www.playpingpong.app/table/) |
| **Core** | [`packages/core`](packages/core) | [`@pingpong-js/core`](https://www.npmjs.com/package/@pingpong-js/core) on npm |

Core knows how a PingPong project is read and run. The app adds the user interface and sends the requests.

## Requirements

- Node.js 22.12 or newer
- [pnpm](https://pnpm.io/installation) 11

## Setup

```bash
git clone --recurse-submodules https://github.com/play-pingpong/pingpong-pwa.git
cd pingpong-pwa
pnpm install
pnpm build:core      # the app uses the built library
pnpm dev:pwa         # rebuilds the app after each change
pnpm preview:pwa     # in a second terminal: http://localhost:3000
```

## Commands

| Command | What it does |
|---|---|
| `pnpm build:core` | Builds `@pingpong-js/core` |
| `pnpm dev:pwa` | Builds the app into `builds/pwa` and watches for changes |
| `pnpm preview:pwa` | Serves the built app at `http://localhost:3000` |
| `pnpm build:pwa` | Builds the app for production |
| `pnpm test` | Runs the tests of the app and of core. Core also runs the test cases of the project format, which need the Git submodule. |
| `pnpm type-check` | Checks the types |

## Project structure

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

## How it works

The app uses React 19, TypeScript, Tailwind CSS 4, components based on shadcn/ui and Base UI, CodeMirror 6 and Vite. It has no backend: the build is a set of static files.

- **`app/utils/send.ts`** builds and sends a request.
- **`app/utils/bridge.ts`** talks to the browser extension and decides whether a request goes through it.
- **`app/utils/collectionRunner.ts`** runs collections and suites with the help of core.
- **`app/utils/database.ts`** stores everything in IndexedDB. With a passphrase, `vault.ts` encrypts the secret values in it. While they are locked, `bridge.ts` refuses to send a request that has one.
- **`app/utils/importing.ts`** reads other formats. Files come from strangers, so nothing in them is ever run, and each converter has limits.
- **`app/utils/projectFolder.ts`** reads and saves a project in its folder.

A request takes this way: a component calls `send.ts`, which fills in variables and authentication with the help of core. `bridge.ts` then sends it with `fetch`, or hands it to the [browser extension](https://github.com/play-pingpong/pingpong-extension) if the server doesn't allow web pages. The extension is updated much less often than the app, so a change to the messages in `bridge.ts` has to work with older versions of it.

## Tests

`pnpm test` runs two groups of tests with Node's built-in test runner:

- **Core** runs all cases of the [project format](https://github.com/play-pingpong/pingpong-format), which is included as a Git submodule in `format`. If they fail to start, run `git submodule update --init`.
- **App** tests the logic in `app/utils`, such as importing, storing and running.

Please try changes to the user interface in a browser as well, in a wide and in a narrow window, and in both themes.

A feature that changes how projects are written or run starts in [pingpong-format](https://github.com/play-pingpong/pingpong-format), with a new test case.

## Deployment

Every push to `trunk` deploys the app to Cloudflare Workers, which serves the static files. The connection is set up once in the Cloudflare dashboard:

| Setting | Value |
|---|---|
| Worker name | `pingpong-pwa` |
| Production branch | `trunk` |
| Root directory | `app` |
| Build command | `pnpm -w build:core && pnpm build:pwa` |
| Deploy command | `pnpm run deploy:pwa` |
| Preview command | `npx wrangler preview`, for pull requests |

`app/wrangler.jsonc` contains the address, and `app/manifests/pwa-headers` the headers for security and caching. To host the app yourself, serve the folder `builds/pwa` from any web server. It works at any path. Send the headers in `pwa-headers` too, because they keep other code from running in the app.

## Releasing core

1. Set the new version in `packages/core/package.json` and describe the changes in its [changelog](packages/core/CHANGELOG.md).
2. Merge that into `trunk`.
3. Start the workflow **Publish Core** on GitHub. It tests the package and publishes it on npm.

## Contributing

The [contributing guide](https://github.com/play-pingpong/.github/blob/trunk/CONTRIBUTING.md) explains how we work together: branches, pull requests and reviews. Report security problems [privately](https://github.com/play-pingpong/.github/blob/trunk/SECURITY.md).
