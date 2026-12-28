<a href="https://www.playpingpong.app/"><img src="https://www.playpingpong.app/logo.png" alt="PingPong" width="96" height="96"></a>

# PingPong web app

**Build, test and understand your API in a browser tab.** Send requests while you write an endpoint, keep the good ones as a collection, turn them into test suites, and see exactly what broke when something fails. There is nothing to install and no account to create.

[**Open the app**](https://www.playpingpong.app/table/) · [Website](https://www.playpingpong.app/) · [Support](https://www.playpingpong.app/support) · [Privacy](https://www.playpingpong.app/privacy)

<a href="https://www.playpingpong.app/table"><img src="https://raw.githubusercontent.com/play-pingpong/.github/trunk/profile/app-run.png" alt="A test run in the PingPong web app: 10 requests passed, 2 failed and 2 were not sent. For the failed request Create order it says that the status is 422 and 201 was expected." width="100%"></a>

## Why PingPong

PingPong is part of building an API, from day one. It isn't one more testing tool that comes in when the work is done.

Usually, the same knowledge about an API is written down again and again: as a request someone tries out, as a shared collection, as a test, as a script for CI and as documentation. The copies drift apart, and nobody knows which one is right. With PingPong, the first request you try while writing an endpoint **becomes** the test that protects it, the collection your team shares and the check that runs before every release. It is all kept as plain text in your project, so it grows with your API.

[Read the whole story](https://github.com/play-pingpong) and see how a project develops from the first request to CI.

## What the web app adds

The web app is where most projects begin, and where you return when a test fails. It is the place to

- **try things out** while you write an endpoint, also on `localhost`
- **shape a project** out of these requests: folders, environments, checks and suites
- **find the cause** when a run fails, instead of reading a log

Its result is a normal [PingPong project](https://github.com/play-pingpong/pingpong-format): a folder of text files for your repository, which the [command line](https://github.com/play-pingpong/pingpong-cli) runs in CI.

## What you can do with it

### Send requests
- Use all common methods, with parameters, headers and form fields that you can switch off without deleting them
- Send JSON, GraphQL, XML, text and forms, including file uploads
- Authenticate with basic auth, bearer tokens, API keys and OAuth 2.0, for one request, a folder or the whole collection
- Paste a cURL command to import it, or copy any request as cURL
- Follow a stream of events, or exchange messages over a WebSocket

### Build a project
- Organize requests in folders that share headers, authentication, variables and checks
- Switch between development, staging and production with environments, and compare their values side by side
- Take a value from one response and use it in the next request, by clicking on it
- Import collections from Postman and OpenCollection, and descriptions of an API in OpenAPI
- Work directly in the project folder on your computer, in Chrome, Edge and other browsers built on Chromium
- Give each API or app its own project, with its collections, environments and history. Everything starts in the default project.

### Test
- Check the status, headers, body and response time
- Combine requests into test suites, such as "sign up, order, pay"
- Run them in order, in parallel, repeatedly, or once for each row of a CSV or JSON file
- See for each failure what was expected and what came back. Requests that couldn't run because an earlier one failed are marked as not sent.
- Compare a run with earlier ones, to see what is new

### Look back
- Find every request in the history, exactly as it was sent, with its response
- Compare two responses and see what changed
- Filter large JSON responses with JSONPath

The app also works offline after the first visit, has a light and a dark theme, and offers keyboard shortcuts for everything you do often.

## Get started

1. **Open [the app](https://www.playpingpong.app/table/)** and enter the address of your endpoint. To try it without an API of your own, use `https://api.lemock.dev/users/1` from [LeMock](https://www.lemock.dev), a free API for practicing.
2. **Press Send** and look at the response.
3. **Add a check.** Open **After response** and require the status 200, for example.
4. **Save it** with `Ctrl+S` (`Cmd+S` on a Mac) in a new collection. You have just written your first test.
5. **Run the collection** from its menu whenever you change something in your API.
6. **Bring it into your repository.** Choose **Export** in the menu of the collection and unpack the file next to your code. Commit it like any other change. Your team can import it from there.

If you would rather look at a finished example first, choose **Look at an example** on the start screen.

## Requests to other servers

Browsers only let a web page read the response of a server that allows it. This rule is called CORS, and many APIs don't allow it. The app tells you when a request fails for this reason.

The [PingPong browser extension](https://github.com/play-pingpong/pingpong-extension) solves this: it sends the request for the app, once you have allowed it. The app works without the extension too, for all servers that allow web pages.

## Your data stays with you

- **There is no server of ours in between.** Requests go from your browser straight to the address you enter.
- **Everything is stored in your browser:** collections, environments, settings and history. A passphrase can encrypt the history, open tabs, secret values, tokens and passwords.
- **Secret values are never exported.** An exported project contains only their names, and backups leave out the history, too.
- **You are in control.** In **Settings**, you can back everything up to a file, or delete it.

Clearing the browser's data for this site also deletes your projects, so export or back up what matters to you.

## The PingPong family

Every product can be used on its own. The web app, the command line and Core all work with the same projects.

| Product | Use it to | Status |
|---|---|---|
| [**Browser extension**](https://github.com/play-pingpong/pingpong-extension) | Let the web app reach servers that don't allow requests from web pages | Available for [Chrome](https://chromewebstore.google.com/detail/pingpong-api-testing-tool/gbabdmkdmcdoiniobiijnlkamaplleaa) and [Firefox](https://addons.mozilla.org/firefox/addon/pingpong-api-testing-tool/), in review for Safari |
| [**Command line**](https://github.com/play-pingpong/pingpong-cli) | Run projects in a terminal and in CI/CD | Available |
| [**Core**](https://www.npmjs.com/package/@pingpong-js/core) | Run projects from your own JavaScript code | Available |
| [**Fetch**](https://www.npmjs.com/package/@pingpong-js/fetch) | Call APIs from your application | Available |
| [**Project format**](https://github.com/play-pingpong/pingpong-format) | Understand the files of a project, or build a tool of your own | Available |

## Help and development

- **Questions and problems:** the [support page](https://www.playpingpong.app/support) helps with common ones and says how to reach us.
- **Bugs and ideas:** open an [issue](https://github.com/play-pingpong/pingpong-pwa/issues).
- **Working on the code:** [DEVELOPMENT.md](DEVELOPMENT.md) explains the setup, the structure and the tests. The [contributing guide](https://github.com/play-pingpong/.github/blob/trunk/CONTRIBUTING.md) applies to all PingPong projects.
- **Security problems:** please report them [privately](https://github.com/play-pingpong/.github/blob/trunk/SECURITY.md).

## License

[MIT](LICENSE). PingPong is a product of [0xlabs.space](https://www.0xlabs.space), developed by [0xdps](https://www.dps.codes/).
