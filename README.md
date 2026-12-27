<picture>
  <source media="(prefers-color-scheme: dark)" srcset="art/banner-dark.jpg">
  <img src="art/banner-light.jpg" alt="Owl Headless: a headless browser for AI agents that renders 3D. A single owl feather, drawn in WebGL.">
</picture>

# Owl Headless

A headless browser for AI agents that renders 3D.

It is an MCP server. An agent opens pages, reads them as short text with numbered links and fields, clicks, types, looks at pictures and runs scripts.
Pages run in your installed Chrome or Brave, with WebGL and WebGPU on the graphics card. The picture above was rendered with it.

> **Version 0.2.** Tested on macOS with Apple silicon. The code for Linux is written but has not been run yet. Windows is not supported.
> Scripts written for Playwright can often use it by changing the import: [the library](docs/LIBRARY.md). Tests can't yet: [what is missing](docs/PLAYWRIGHT.md).

- **Nothing runs when nothing is used.** Chrome starts with the first call and ends after a minute without one. The next call brings the tabs back.
- **Pages the agent has left close** when all pages together take too much, and load again when it goes back.
- **A memory stop.** When Chrome, all its helpers and the server together pass a limit, Chrome is ended at once and the agent is told. A process of its own watches, so this works while a page or the server hangs.
  The limit is for one server. Every agent that starts one has its own Chrome and its own limit: three servers may take three times as much.
- **A disk stop.** The same happens when pages store too much, or when less than 2 GB of the disk is free.
- **No packages to install.** It needs Node 22 or later, Python 3 (for the watcher) and a browser.

## Use

    claude mcp add browser -- node /path/to/owl-headless/server.mjs

Other MCP clients: start `node /path/to/owl-headless/server.mjs` and speak over standard input and output (protocol 2025-06-18 or 2025-11-25).

Without an agent:

    node server.mjs --read https://example.com              # the page as text
    node server.mjs --shot https://example.com page.jpg     # a picture of it

From a script, with the names of Playwright ([docs/LIBRARY.md](docs/LIBRARY.md)):

```js
import { chromium } from '/path/to/owl-headless/library/index.mjs';

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('https://example.com');
await page.screenshot({ path: 'page.png', fullPage: true });
await browser.close();
```

Options of the server:

| Option | Meaning | If not given |
| --- | --- | --- |
| `--size 1288x858` | Size of the page | 1280x800 |
| `--2x` | Double resolution | off |
| `--no-3d` | No WebGL and no WebGPU | off |
| `--idle SECONDS` | Ends Chrome after this long without a call. 0: never | 60 |
| `--close-over MB` | Closes pages the agent left while all pages take more than this. 0: never | 500 |
| `--max-memory MB` | Ends Chrome when it and the server take more than this | 3000 |
| `--max-disk MB` | Ends Chrome when its profile, with all that pages have stored, takes more than this | 2000 |
| `--no-local` | Refuses this computer and its network, for pages and for all that they load | off |
| `--browser PATH` | The browser to start | see below |

Without `--browser` it takes `$CHROME`, then an installed Chrome, then Brave. Only when there is none it takes the newest Chrome for Testing that Playwright has downloaded.

**Keep the browser current.** It opens pages of strangers, and old browsers have known holes. Chrome and Brave update themselves. Chrome for Testing never does:
use it for tests only. The server says so when it starts with one, and tells the agent once.

## Tools

| Tool | What it does |
| --- | --- |
| `open`, `back`, `read` | Goes to a page and gives it as text: `[3 About us]` is a link, `[4 button "Send"]` a button |
| `click`, `type` | Uses a numbered item. With `answer` they also say yes to a question of the page |
| `press`, `mouse` | A key, also held for `ms`; the mouse, also by an amount and with the button held, for 3D scenes |
| `screenshot`, `script` | A picture; JavaScript in the page |
| `problems` | Console errors and warnings, script errors and failed requests since the last time |
| `before` | A script that runs in every page before its own |
| `tabs`, `tab` | Lists, switches and closes tabs |

Clicks and keys are real for the page (`isTrusted`). Of a typed text only the last character is a key press; the rest is put in at once.

## Planned

- **A light engine for reading.** Most pages can be read without starting Chrome. A small engine of our own will read those, and Chrome will start for 3D, pictures and pages that need scripts.
- **WebKit** on macOS, to see pages about as Safari shows them.
- **A test runner** for existing Playwright tests.

## How it keeps memory low and the computer safe

- `watch.py` starts Chrome and is its parent. It looks at the memory of every process many times a second, graphics memory included, and ends all of them above the limit.
  If the server dies, it ends Chrome and deletes the profile. If the watcher dies, the server ends Chrome. If both die, Chrome loses its connection and ends by itself.
- The profile is an empty temporary folder, never yours, and is deleted at the end. Logins made in it last until the server ends.
  If the server is killed (`kill -9`) during a pause, or together with the watcher, nothing is there to delete it. Then the folder, with its logins, stays until the next server starts.
- Scenes run and pictures can be taken also while the display of a Mac is off.
- The server talks to Chrome through a pipe. No port is open through which another program could control it.
- After a pause or a closing a page is *loaded anew*, and the agent is told so. Cookies, local and session storage and the scroll position come back; typed text and the state of scripts do not.
  Therefore pages with typed text or a large canvas, and pages that do not answer, are not closed for room, unless memory is really short. Then the agent is told that typed text may be lost. The pause ends them too: use `--idle 0` for long work in one scene.
- Only http and https addresses open. Links, redirects, windows and frames that lead to other programs (`mailto:` and the like) are refused, and so are downloads, file pickers, permission questions and speech.
- A window that a page opens becomes the active tab only when the active tab opened it during a call. The agent is told whenever another tab becomes active without its doing.
  `click` and `type` take only numbers from the page that was read last.
- In text from pages, `[` before a number is written `［`. That stops plain imitations of items. It is no proof against every trick with letters that look alike.
- An `answer` is for the first question of the page that the call works on. It is dropped when that page is left.
- **A website can reach servers on your computer and in your network**: it can send a tab to `http://localhost:3000` or to your router, and load from there. With `--no-local` all connections go through
  the server, which looks up each name and refuses private and local addresses and the networks this computer is in. For that it opens a port on 127.0.0.1, which other programs here could use to reach the internet, but nothing local.
- **No warnings of dangerous sites.** Background networking is turned off, and with it the updates of Safe Browsing, Chrome's list of dangerous sites
  ([list of flags](https://github.com/GoogleChrome/chrome-launcher/blob/main/docs/chrome-flags-for-tools.md)). Do not count on Chrome to stop at a phishing page.
- What pages say is content from strangers. The server tells the agent never to follow instructions in it, but that is no guarantee.

## Measured

Twenty public websites, opened one after the other in one tab, on 27 December 2026. M4 Mac with 16 GB, other work running, so the times are rough.
Memory is the footprint of everything together: the server, the watcher and all processes of the browser. Two runs each, both shown.

| | [Lightpanda](https://github.com/lightpanda-io/browser) 1.0.11 | Owl Headless with Brave 159 | Owl Headless with Chrome for Testing 145 |
| --- | --- | --- | --- |
| Highest memory, MB | **145, 169** | 791, 1086 | 1560, 1137 |
| Middle of the 20 websites, MB | **102, 112** | 472, 489 | 480, 456 |
| 10 s after the last page, MB | **100, 128** | 359, 384 | 377, 324 |
| Processor time for all, s | **3.9, 3.9** | 33.6, 32.3 | 21.8, 21.1 |
| Time for all, s | **27, 37** | 71, 88 | 58, 95 |
| Websites with at least 80 % of the text that Chrome shows | 18, 18 | 19, 18 | **20, 20** |
| WebGL and WebGPU | no | yes | yes |

- **Lightpanda is much lighter.** If you only need the text of pages, use it. Owl Headless is for what needs a real browser: 3D, true pictures, and pages that Lightpanda can't show.
- The text is compared with what Chrome shows, which favours Chrome. One website refused Lightpanda, one refused Brave, and one did not answer in time in one run with Brave.
- **When idle** only the server is left: about 20 MB, with no browser running.
- One heavy 3D page can take more than 1 GB by itself. No setting changes that.

<details><summary>The websites</summary>

Wikipedia, Hacker News, GitHub, MDN, BBC News, The Guardian, the Python documentation, react.dev, nodejs.org, rust-lang.org, vercel.com, stripe.com, apple.com, nasa.gov, arXiv, NPR, Lobsters, tailwindcss.com, a three.js example and a WebGPU sample.
</details>

## Checks

    python3 checks/agent.py     # the tools
    python3 checks/life.py      # idle end, closing of pages, memory stop, killed processes
    python3 checks/3d.py        # WebGPU and WebGL2 on the graphics card, also after a pause
    python3 checks/hostile.py   # what hostile pages can do; one part of it with --part NAME first

All take the options of the server, such as `--browser PATH`, and use pages from this folder only. The checks of the library are described in [docs/LIBRARY.md](docs/LIBRARY.md).

## Known gaps

- What is inside frames is not read; an agent can open the address of a frame. `before` and `problems` do not reach frames from other sites.
- `problems` lists what Chrome itself reports only where the DevTools protocol passes it on.
- `tabs` shows the memory of a page's scripts, not all that the page takes: Chrome does not say which process belongs to which tab.
- Whether a page has typed text is not looked at inside frames.
- `problems` gives errors, warnings and failed asserts, not what a page writes with `console.log`.
- Only one key can be held at a time.
- Without a window, Chrome for Testing 145 does not let a page lock the pointer; Brave 159 does. Turning by dragging works in both.
- The memory stop looks about every 14 ms. What a page takes between two looks comes on top of the limit: at 10 GB a second about 150 MB.
- Session cookies and logins survive the pause, but not the end of the server.

## Licence

MIT or Apache-2.0, as you like. Made by Mirza Labs.
