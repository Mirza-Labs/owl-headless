# Owl Headless and Playwright

The goal is that Owl Headless can take the place of [Playwright](https://playwright.dev) for work in Chrome: for AI agents, for scripts and for tests. **It can't do that yet.** This page says what is there, what is missing, and when we will call it finished.

## Today

Owl Headless is an MCP server. An AI agent can use it; a script can't import it.

The last column says how many of 59 real scripts and tests use a function. They were counted by searching their text, so the numbers are approximate.

| Function | Owl Headless | Used by |
| --- | --- | ---: |
| Open pages, run scripts, click, type, keys, mouse | yes | 39 |
| Console errors and warnings, page errors, failed requests | yes, but not `console.log` | 10 |
| Answer the questions of a page (`alert`, `confirm`, `prompt`) | yes | 3 |
| A script that runs before the page's own | yes | 1 |
| WebGL and WebGPU on the graphics card | yes, tested on macOS | |
| Ends when idle, and above a memory limit | yes | |
| Use from a script (`import`) | no | 59 |
| Screen size, scale and phone view for each page | only at the start | 21 |
| Find elements by CSS | no, by number | 20 |
| Find elements by role, text or label | no, by number | 7 |
| Pictures as PNG, of the full page or of one element | no, JPEG of the visible part | 17 |
| Test runner (`test`, `expect`) | no | 16 |
| Dark mode and reduced motion | no | 14 |
| PDF | no | 14 |
| Wait for a condition or an element | only with a script | 13 |
| Several users side by side | no | 8 |
| Block or change requests | no | 6 |
| Hover, and tick or choose by selector | no, by number | 5 |
| Saved sign-ins | no | 2 |
| Frames as objects of their own | no | 2 |
| Traces | no | 2 |
| Uploads | no | 1 |
| Video | no | 1 |

## Order of work

1. **A safe first version.** The findings of the security review are fixed and checked.
2. **Everything an agent needs:** PNG, full-page and element pictures, PDF, phone view, dark mode, waiting, uploads, blocked requests, several users, saved sign-ins.
3. **A library for scripts** with the same names as Playwright: `chromium.launch`, `page.goto`, `page.locator`, `page.getByRole`, `page.screenshot` and so on. Ideally only the import changes. A function that is missing says so by name; it never does nothing in silence.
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
- You need Windows. Owl Headless is tested on macOS; the code for Linux is written, but has not been run yet.
