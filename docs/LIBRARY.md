# Owl Headless as a library

A script can use Owl Headless with the same names as Playwright. For most scripts only the import changes.
It drives Chrome, Chromium and Brave. A function that is not there throws an error that names it; nothing does nothing in silence.

This page is about the library `playwright`. The test runner (`test`, `expect`, `playwright.config`) is not there yet.

## Changing over

```js
// before
import { chromium } from 'playwright';
// after
import { chromium } from '/path/to/owl-headless/library/index.mjs';
```

With the folder installed as a package (`npm install /path/to/owl-headless`) it is `import { chromium } from 'owl-headless'`.
`const { chromium } = require('owl-headless')` works, too, from Node 22.12 on.

It needs Node 22, Python 3 (it watches the memory) and a browser. No packages.

**Try a script with both before you remove Playwright.** The first run shows whether something is missing: the error says what.

### Which browser it starts

1. `executablePath`, if given
2. `$CHROME`
3. the newest Chrome for Testing that Playwright has downloaded, so that a script sees the same as before
4. Google Chrome, Chromium, Brave

A Chrome for Testing gets no security updates. For pages of strangers give `channel: 'chrome'` or a path.

`channel: 'chromium-headless-shell'` starts the small browser that Playwright uses when nothing is said. It takes less memory and time, and draws without the graphics card.

### Pictures that must stay the same

Owl draws with the graphics card of a Mac, Playwright without it. A few points at round edges and in gradients then differ slightly in colour (56 of 200000 in our page).
For the same pictures as before, point by point:

```js
await chromium.launch({ args: ['--use-angle=swiftshader'] });
```

## What is there

Every function was compared with Playwright 1.64.1 on macOS with Chrome 145: 143 cases with the same steps and the same browser program. The results are the same. Of 41 pictures and PDFs one differed, by one step of colour in a gradient, and only with the graphics card.
With Chrome 161 and the graphics card two of the 143 cases (a click or a script that leads to another page) and four pictures (three of them of a phone) differ; that is not solved yet.
On Linux only `library-alone.mjs` has been run, not the comparison with Playwright.

| Part | Functions |
| --- | --- |
| `chromium` | `launch`, `executablePath`, `name` |
| Options of `launch` | `args`, `channel` (`chrome`, `chromium`, `chromium-headless-shell`), `chromiumSandbox`, `executablePath`, `headless: true`, `timeout`; only here: `maxMemory`, `maxDisk` |
| `Browser` | `newContext`, `newPage`, `contexts`, `close`, `isConnected`, `version`, `browserType`, `newBrowserCDPSession`; events `disconnected`, `context` |
| Options of a context | `acceptDownloads`, `baseURL`, `bypassCSP`, `colorScheme`, `contrast`, `deviceScaleFactor`, `extraHTTPHeaders`, `forcedColors`, `geolocation`, `hasTouch`, `httpCredentials`, `isMobile`, `javaScriptEnabled`, `locale`, `offline`, `permissions`, `reducedMotion`, `screen`, `serviceWorkers`, `storageState`, `timezoneId`, `userAgent`, `viewport` |
| `BrowserContext` | `newPage`, `pages`, `browser`, `close`, `isClosed`, `cookies`, `addCookies`, `clearCookies`, `storageState`, `grantPermissions`, `clearPermissions`, `setGeolocation`, `setOffline`, `setExtraHTTPHeaders`, `addInitScript`, `exposeFunction`, `exposeBinding`, `route`, `unroute`, `unrouteAll`, `setDefaultTimeout`, `setDefaultNavigationTimeout`, `waitForEvent`, `newCDPSession`, `request` |
| Going to pages | `goto`, `reload`, `goBack`, `goForward`, `setContent`, `waitForURL`, `waitForLoadState`, `waitForNavigation`; waiting for `commit`, `domcontentloaded`, `load`, `networkidle` |
| Waiting | `waitForSelector`, `waitForFunction`, `waitForTimeout`, `waitForEvent`, `waitForRequest`, `waitForResponse`, `locator.waitFor` |
| Scripts in the page | `evaluate`, `evaluateHandle`, `$eval`, `$$eval`, `addInitScript`, `addScriptTag`, `addStyleTag`, `exposeFunction`, `exposeBinding`; handles with `evaluate`, `jsonValue`, `getProperty`, `getProperties`, `asElement`, `dispose` |
| Finding | `locator`, `getByRole`, `getByText`, `getByLabel`, `getByPlaceholder`, `getByAltText`, `getByTitle`, `getByTestId`, `frameLocator`, `contentFrame`, `$`, `$$`, `selectors.setTestIdAttribute` |
| Selectors | CSS, also through open shadow roots; `text=`, `role=`, `xpath=`, `id=`, `data-testid=`, `nth=`, `visible=`, `>>`, `*`; `:has-text()`, `:text()`, `:text-is()`, `:text-matches()`, `:visible`, `:has()`, `:is()`, `:not()`, `:nth-match()`, `:scope` |
| Locators | `first`, `last`, `nth`, `filter`, `and`, `or`, `all`, `count`, `allInnerTexts`, `allTextContents`, `elementHandle`, `elementHandles`, `evaluate`, `evaluateHandle`, `evaluateAll` |
| Acting | `click`, `dblclick`, `tap`, `hover`, `fill`, `clear`, `press`, `pressSequentially`, `type`, `check`, `uncheck`, `setChecked`, `selectOption`, `selectText`, `setInputFiles`, `dragTo`, `dragAndDrop`, `dispatchEvent`, `focus`, `blur`, `scrollIntoViewIfNeeded`; with `force`, `trial`, `position`, `modifiers`, `button`, `delay`, `noWaitAfter` |
| Reading | `textContent`, `innerText`, `innerHTML`, `inputValue`, `getAttribute`, `boundingBox`, `isVisible`, `isHidden`, `isEnabled`, `isDisabled`, `isEditable`, `isChecked`, `title`, `content`, `url` |
| Devices | `keyboard`, `mouse`, `touchscreen` |
| Pictures and PDF | `screenshot` of a page or an element: PNG and JPEG, `fullPage`, `clip`, `omitBackground`, `animations`, `caret`, `scale`, `mask`, `maskColor`, `style`, `quality`, `path`; `pdf` with all its options |
| Frames | `frames`, `frame`, `mainFrame`, `parentFrame`, `childFrames`, `frameElement` and everything above; also frames of other sites |
| Requests | `route` with `abort`, `fulfill`, `continue`, `fallback`, `fetch`; `Request` and `Response`; `page.request` and `context.request` with `get`, `post`, `put`, `patch`, `delete`, `head`, `fetch` |
| Events of a page | `close`, `console`, `crash`, `dialog`, `domcontentloaded`, `download`, `filechooser`, `frameattached`, `framedetached`, `framenavigated`, `load`, `pageerror`, `popup`, `request`, `requestfailed`, `requestfinished`, `response` |
| Other | `emulateMedia`, `setViewportSize`, `bringToFront`, downloads, file choosers, CDP sessions, `errors.TimeoutError`, `devices['Desktop Chrome']`, `devices['Pixel 7']` |

`library/index.d.ts` has the types of exactly these. With them TypeScript also shows what is missing.

## What is missing

Each of these throws an error with its name.

| Part | Missing |
| --- | --- |
| Test runner | `test`, `expect`, `playwright.config` |
| Browsers | Firefox and WebKit, other channels |
| Starting | `headless: false` (a window), `launchPersistentContext`, `connect`, `connectOverCDP`, `launchServer`; the options `proxy`, `slowMo`, `env`, `ignoreDefaultArgs`, `devtools`, `downloadsPath`, `tracesDir` |
| Contexts | `tracing`, `clock`, `recordVideo`, `recordHar`, `proxy`, `ignoreHTTPSErrors`, `clientCertificates`, `strictSelectors`, IndexedDB in `storageState` |
| Pages | `video`, `pause`, `clock`, `coverage`, `workers`, `routeFromHAR`, `routeWebSocket`, `addLocatorHandler`, `ariaSnapshot`, `consoleMessages`, `pageErrors`, `requests` |
| Events | `worker`, `websocket`, `serviceworker`, `backgroundpage`, `dialogclosed` |
| Finding | `:right-of()`, `:left-of()`, `:above()`, `:below()`, `:near()`, `_react=`, `_vue=`, own selector engines, the option `description` of `getByRole` |
| Pictures | WebP |
| Requests | `timing`, `sizes`, `securityDetails`, `serverAddr`; `multipart` |
| Everywhere | The options `signal`, `scroll: 'none'` and `exposeFunctions` |
| Devices | All other names in `devices` |
| Extensions | Browser extensions |

Options that Playwright does not know either are ignored, as there.

## What differs

| | Playwright | Owl Headless |
| --- | --- | --- |
| Memory | no limit | Chrome is ended when it and the script pass `maxMemory` (3000 MB, or `$OWL_MAX_MEMORY`). The error says so |
| Disk | no limit | The same with `maxDisk` (2000 MB), or when the disk is nearly full |
| Answers | no limit | One answer of the browser may have 64 MB. Above that Chrome is ended |
| Drawing on a Mac | without the graphics card | with it, see above |
| Chrome's sandbox | off, unless `chromiumSandbox: true` | on, unless `chromiumSandbox: false` |
| Browser when nothing is said | the small one (headless shell) | the full one |
| Debugging port, `--user-data-dir` in `args` | the port is possible | both are refused: only the script reaches the browser, and it never uses the folder of a person |
| Text of errors | "locator resolved to 2 elements" with a better locator for each (`aka getByText('one')`) | without these proposals |
| Log in errors | with codes for grey text | plain text. The steps are the same; how often each was repeated may differ |
| `String(handle)` of an element | `JSHandle@node`, later `JSHandle@<div>…</div>` | always `JSHandle@node` |
| `String(handle)` of a BigInt | `undefined` | `10n` |
| `boundingBox` in a frame of another site | leaves out the border of the frame | counts it |
| Refused service workers | the console says "blocked by Playwright" | "blocked by Owl Headless" |
| `devices` | the version of its own browser in the user agent | version 156 |
| Ctrl+C | ends the browser, then the script | ends the script; the browser and its folder go with it. A script with its own handler for the signal keeps its browser until it closes it or ends |

There is no "stealth" mode. `navigator.webdriver` is true, as with Playwright, and options that hide this are refused.

## Pages of strangers

The library does what Playwright does, so that scripts work as before. The guards of the server for agents are not in it:

- **Keys and clicks go to the page that is open at that moment.** `keyboard`, `mouse` and `evaluate` do not ask which one it is. A locator is looked for again on a page that has come meanwhile. A click checks that the element is what lies there, but the page can still leave between that and the button.
  If it matters, look at `page.url()` before, or stop the page from leaving with `page.route`. No check of a script closes this fully.
- A page can open other programs, such as your mail program with `mailto:`.
- After a click a page can open the colour sampler and small windows of the system on your screen, ask for passkeys, and keep the display awake.

For websites that you do not trust use the server.

## No leftovers

`browser.close()` ends all processes and deletes the folder of the profile. The same happens after an error that nobody catches, `process.exit()`, Ctrl+C and a kill: `watch.py` is a process of its own and notices that the script is gone.

## Time and memory

The same script on an M4 Mac with other work running: six pages, each with 10 fields filled, 10 clicks, 80 small reads, two pictures and a PDF. Three runs each. Memory is the most of the script, the watcher and the browser together, looked at twice a second.

| Browser | | Work, s | Most memory, MB |
| --- | --- | --- | --- |
| Chrome for Testing 145 | Playwright 1.64.1 | 6.1, 5.9, 6.1 | 1180, 1190, 1210 |
| | Owl Headless | 4.6, 4.6, 4.7 | 1090, 1140, 1060 |
| headless shell 145 | Playwright 1.64.1 | 3.7, 3.8, 3.8 | 630, 630, 630 |
| | Owl Headless | 3.7, 3.7, 3.8 | 540, 570, 550 |

Playwright starts the headless shell when nothing is said, Owl the full Chrome. So a script that is only moved over may get slower and take more memory. With `channel: 'chromium-headless-shell'` it does not.

## Checks

```
node checks/library.mjs --playwright /path/to/node_modules/playwright-core --browser /path/to/chrome
node checks/library-alone.mjs --playwright /path/to/node_modules/playwright-core
```

The first runs every case once with Playwright and once with Owl Headless, in the same browser program, on pages of a small server on this computer, and compares results, errors, the order of events, and pictures point by point.
`--software` does the same without the graphics card. The second looks at what has no counterpart: missing functions, the limits, and that nothing is left over however a script ends.

The official web-platform-tests for roles and names run through `getByRole`, too: see [WPT.md](WPT.md). Where they and Playwright disagree, the library does what Playwright does. So `role="BUTTON"` in capitals is no button here, though it is one for a browser.
