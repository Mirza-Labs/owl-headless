# Owl Headless and Playwright

The goal is that Owl Headless can take the place of [Playwright](https://playwright.dev) for work in Chrome: for AI agents, for scripts and for tests.
**For scripts it now can in most cases. For tests it can't yet.** This page says what is there, what is missing, and when we will call it finished.

## Today

There are two ways to use Owl Headless: as an MCP server for an AI agent, and as a library for scripts ([docs/LIBRARY.md](LIBRARY.md)).

The last column says how many of 59 real scripts and tests use a function. They were counted by searching their text, so the numbers are approximate.

| Function | Library for scripts | Server for agents | Used by |
| --- | --- | --- | ---: |
| Open pages, run scripts, click, type, keys, mouse | yes | yes | 39 |
| Screen size, scale and phone view | yes | yes, scale only at the start | 21 |
| Find elements by CSS | yes | by number | 20 |
| Find elements by role, text or label | yes | by number | 7 |
| Pictures as PNG, of the full page or of one element | yes | yes | 17 |
| Test runner (`test`, `expect`) | **no** | | 16 |
| Dark mode and reduced motion | yes | dark mode | 14 |
| PDF | yes | yes, with `--files` | 14 |
| Wait for a condition or an element | yes | for a text | 13 |
| Console, page errors, failed requests | yes | yes, but not `console.log` | 10 |
| Several users side by side | yes | no | 8 |
| Block or change requests | yes | no | 6 |
| Hover, tick, choose | yes | by number | 5 |
| Questions of a page (`alert`, `confirm`, `prompt`) | yes | yes | 3 |
| Saved sign-ins | yes, without IndexedDB | no | 2 |
| Frames as objects of their own | yes | no | 2 |
| Traces | no | no | 2 |
| Uploads | yes | yes, with `--files` | 1 |
| A visible window (`headless: false`) | no | no | |
| Video | no | no | 1 |
| WebGL and WebGPU on the graphics card | yes, tested on macOS | yes, tested on macOS | |
| Ends above a limit of memory or disk | yes | yes | |

24 of the 59 files use the library `playwright`. Read against this list, 21 of them need only what is there. They have not been run with Owl Headless yet.
The others use the test runner (14), Puppeteer (16) or Python (5).

## Order of work

1. A safe first version. **Done.**
2. A library for scripts with the same names as Playwright. **Done for the functions above.** A function that is missing says so by name; it never does nothing in silence.
3. Everything an agent needs: PNG, full-page and element pictures, PDF, phone view, dark mode, waiting, uploads. **Done** ([docs/VIEW.md](VIEW.md)). Several users side by side are still missing there.
4. **A test runner** that understands existing `test` and `expect` files and their configuration.

## When it is finished

Not when a list of functions is complete, but when existing code works. The 59 scripts and tests run with Playwright and with Owl Headless, side by side, and we compare results, pictures, time and memory. What differs is listed on this page.

Until then, keep Playwright installed.

## What stays different

- **Browsers.** Chrome, Chromium and Brave only. Playwright also drives Firefox and its own WebKit. A WebKit engine for macOS is planned for Owl Headless; Firefox is not.
- **Robot checks.** Owl Headless doesn't hide that it is automated. There will be no "stealth" mode.
- **Tools around it.** A recorder and a trace viewer like Playwright's are not planned.

## When to use Playwright instead

- You test in Firefox or need the same tests in all browsers.
- You have a large test suite today.
- You need Windows. Owl Headless is tested on macOS and Linux.
