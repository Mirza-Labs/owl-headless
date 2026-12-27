# Tests from web-platform-tests

[web-platform-tests](https://web-platform-tests.org/) (WPT) are the tests that the makers of browsers share.
Here a chosen part of them runs against the code that Owl Headless has itself: the light engine in `engine/`, and roles and names in `library/`.
Pages that Chrome shows are not tested; that would only test Chrome.

**This is no score for a browser.** Most of WPT needs scripts, style sheets or pictures, which the engine does not have.
Only the folders in the table were looked at. What was left out there is counted and has a reason.

All numbers are for commit `4ad746aa56904f76f7ae069c404c66de1e30564d` of WPT (27 December 2026), on a Mac with Apple silicon.

| Part | What of WPT | How | Tests | Passed | Failed | Left out |
| --- | --- | --- | --- | --- | --- | --- |
| `url` | `url/resources/`: `urltestdata`, `toascii`, `IdnaTestV2`, `percent-encoding` | one function | 3374 | 3123 | 251 | 414 |
| `cookies` | `cookies/` | HTTP and TLS; what a script writes in `document.cookie` goes to one function | 1040 | 970 | 70 | 237 |
| `parsing` | `html/syntax/parsing/resources/*.dat` (html5lib) | one function of the package marrow | 1967 | 1967 | 0 | 95 |
| `encoding` | `encoding/`, `html/syntax/charset/` | functions of marrow, whole pages | 1113 | 1098 | 15 | 211 |
| `mime` | `mimesniff/`, `encoding/json-document-utf8` | HTTP and one function | 49 | 43 | 6 | 918 |
| `forms` | `html/semantics/forms/` | a page in memory, one click | 460 | 329 | 131 | 263 |
| `moves` | `fetch/api/redirect`, `fetch/redirect-navigate`, `fetch/origin`, `fetch/content-encoding`, `referrer-policy/`, `meta` refresh, `base` | HTTP and TLS | 504 | 488 | 16 | 367 |
| `text` | `innerText`: `getter-tests.js` | a page in memory; words and lines, without the marks of the engine | 22 | 22 | 0 | 79 |
| `names-engine` | `accname/`, `html-aam/`, `wai-aria/role/` | the names that the engine shows for links, buttons and fields | 285 | 201 | 84 | 384 |
| `names-library` | the same | the real pages in Chrome for Testing 145, asked with `getByRole` | 1264 | 1008 | 256 | 25 |

"One function" means that the test asks the function of the engine directly, through `checks/wpt/probe.blood`, which is not in the released program.
A left out line can stand for a whole file. One test of WPT can be several here, when its page asks several things.

## What fails

`checks/wpt/known.json` has every failed test with its reason. In short:

**On purpose.** These stay, because passing would make the engine less safe:

- addresses with a name or password in them, ports of other programs, port 0
- a form that is sent on to another website
- more than 10 redirects (browsers: 20)
- a page that wants its whole address told to other websites (`unsafe-url`). The standard lets a browser tell less
- a secure cookie from a page without TLS
- a cookie without a name whose value has a `=` in it (2): it would look like another cookie. Chrome does not keep it either

**Gaps of the engine:**

- **Forms are not checked before they are sent** (122): `required`, `pattern`, `min`, `max`, `step` and the types `email` and `url` are not looked at.
- **An answer with a control character in a header is refused as a whole** (65). A browser leaves out the cookie and shows the page.
- **Old encodings are read but not written** (17). Forms and the question of a link go as UTF-8 also from a page in, say, windows-1251.
- **Names of websites in other scripts** (207): `std.url` of Blood is a little less strict with some and more strict with others than browsers are. They are rare names, made to test the rules.
- **Names of things**: text from style sheets, content of shadow roots, `aria-owns`, and fields inside of labels are not part of a name (84 with some smaller ones).
- **Strict cookies** (4) go along when another website sends back at once. The tests say no, but Chrome 145 does the same.
- **marrow** (15): a page without a named encoding that is good UTF-8 is read as UTF-8, not as windows-1252; and a `meta` that names an encoding also counts inside of a script or a style.

**In the library** all failures are the same with Playwright 1.64.1. Where WPT and Playwright disagree, the library does what Playwright does, because scripts are moved from there.
With `--playwright` the results of both are set side by side. All 1289 are the same.

## What was left out

- What a script does in the page: windows, frames, workers, `fetch` with other methods, `document.cookie`, `FormData`, events, changed addresses. The engine runs no scripts.
- Pictures, frames, fonts and style sheets as requests. The engine fetches only pages.
- Addresses of other kinds (`file:`, `ftp:`, `data:`), after a look that the engine really refuses them, and tests whose page before is of such a kind.
- Files in forms. The engine has none to send.
- Most of `mimesniff/mime-types`: kinds that WPT itself does not open as a page.
- Texts that depend on style sheets.
- Elements without a role, which `getByRole` never finds, and those that get no number in the engine.
- Proposals that no browser has by default, such as cookies bound to a port.

## How the tests run

`checks/wpt/wpt.mjs` fetches the files named in `checks/wpt/files.txt` with `curl` from that commit into a cache outside of the project, and compares their checksums.
`left.txt` names the files that are only counted. No file of WPT is part of this project.

The scripts of the tests for cookies and redirects run as they are, in Node. Their `fetch` is the engine opening the address over HTTP or TLS at a small server on this computer (`server.mjs`),
which sends exactly the headers that a test names. Where a test opens a window or sends a form with a script, a link or form in a page does it, and the engine clicks it.
Tables in the other files are read by running the file and noting what it asks for.

The engine for these tests is the build of `engine/build.sh test`: it trusts a root certificate of the tests and finds `web-platform.test` on this computer. The released program has neither.

A test that fails and is not in `known.json` ends the run with an error. So does one that is in there and passes: then its line has to go.

## Repeat it

Needs what [building the engine](../engine/README.md#build-and-test) needs, `openssl` and Node 22.12 or later.

```
node checks/wpt/wpt.mjs --build DIR
node checks/wpt/wpt.mjs --in DIR
node checks/wpt/wpt.mjs --in DIR --part names-library --browser /path/to/chrome [--playwright /path/to/node_modules/playwright-core]
```

`--part url,cookies` runs only these, `--show` prints every test, `--cache DIR` takes another folder for the files. All parts together take one to two minutes.

## Licence

web-platform-tests are under the [3-Clause BSD License](https://github.com/web-platform-tests/wpt/blob/master/LICENSE.md), Copyright © web-platform-tests contributors.
Most tests in `html/syntax/parsing/resources` come from [html5lib-tests](https://github.com/html5lib/html5lib-tests) (MIT). They are fetched, not copied; only the names of tests stand in `known.json`.
