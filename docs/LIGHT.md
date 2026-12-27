# Reading without Chrome

Owl Headless can read simple pages with a small engine of its own instead of Chrome. It is optional: [build it](../engine/README.md#build-and-test), and it is used. `--no-light` turns it off.

**It is new.** The engine is written in Blood, a young language, with its network part in Rust. It has been tested on Macs with Apple silicon only.

## What happens

- The engine starts with the first page and ends after `--idle` seconds without a call, unless it holds typed text or the answer to a form. It also ends when it and the server take more than `--max-memory`. Cookies stay in the memory of the server.
- It fetches a page, runs no scripts, and gives the text in the same form as Chrome's: `[3 About us]`, `[4 button "Send"]`.
- Chrome starts when it is needed, opens the same address and goes on in that tab:

| When | What the agent notices |
| --- | --- |
| A page draws, most likely in 3D; a script builds it; the website refuses programs or old TLS is needed | Nothing. The page takes a little longer, as it is loaded twice |
| `screenshot`, `script`, `press`, `mouse`, `problems`, a view with `tab`, or `before` with a script | One line: the page was loaded anew and its numbers may have changed |
| A button, link or field that needs a script | The same line, and that nothing was done yet: it does it again by the new number |
| The engine crashes, hangs or is not there | Nothing when a page is opened. In the middle of a click it is told that nobody knows whether it was done |

- A website that needed Chrome once opens there directly until the server ends. A website is a host with its port: `www.example.com` and `example.com` are two.
- A page should not be able to end the engine: [what is done for that](../engine/README.md#pages-that-mean-harm). If one does, the server starts a new one and gives it the cookies; all tabs stay, and only what was typed in pages is lost.
- After three failures the engine is not used any more until the server ends.
- Chrome ends when no tab had a page in it for `--idle` seconds, also while other pages are read without it.
- Numbers from before a move are refused, never used on the new page.
- An address with a name and password in it (`https://name:password@…`) opens in Chrome.

## 3D

WebGL and WebGPU always run in Chrome, as without the engine. The engine looks for a canvas on a page with little text, three.js, Babylon.js and the like, and for WebGL or WebGPU in the scripts inside the page.
It cannot see what a script in a file of its own does. If a page has much text and draws from such a file, the agent gets the text only, until it takes a screenshot.
If your work is 3D, `--no-light` saves the first look.

## Forms and sign-ins

Cookies go with a page in both directions: name, value, domain, path, end, `Secure`, `HttpOnly`, `SameSite`, partition, and whether they are for one host only. Also those without a name. Chrome is asked before it opens the page whether it has them exactly so.
If not, the page stays where it is, and the agent is told. Cookies for shared endings such as `co.uk` or `github.io` are refused, by the full public list as it was when the engine was made.

- When another website led to a page, by a link, a form or by itself, Chrome opens it as begun by that website: no `SameSite=Strict` cookies go along, and `Sec-Fetch-Site` and `Referer` say where it came from, the latter only as much as that page allows (`Referrer-Policy`, `rel=noreferrer`). This also holds when a page is loaded again after a pause, a crash or `back`. An address that the agent gives itself counts as typed by a person.
- A website that asks for encryption (`Strict-Transport-Security`) gets it until the server ends. A website with a `Secure` cookie is asked with encryption first.
- A cookie for which the engine has no room is not deleted in Chrome. Room is made at the cost of the website that has the most cookies.
- A form that was sent with POST is never sent again by a move. If its answer needs Chrome, it stays as text, and the agent is told. When the website leads on to another page after the form, as most do, that page can move.
- A form that would put a password in the address is not sent by the engine. Chrome opens the page, and the agent fills it in there.
- When the engine refuses one of these, it does not hand it to Chrome instead: a form that a server wants sent on to another website or without encryption, a page from the internet that leads to your network, and ports of other programs. The agent gets the reason.
  **This does not protect your network from a website that means harm:** it can refuse the engine, so that Chrome opens it, and then lead Chrome there. Only `--no-local` prevents that.
- The button of a form with a password shows where it leads when that is another website: `[1 button "Sign in" to other.example]`.
- A form for searching (GET) is an address like any other and is loaded again.

What is not exact:

- **Two programs.** The engine says that it is `owl-engine`, Chrome that it is Chrome. A website that ties a sign-in to one program may end it when the other comes. Then sign in with `--no-light`.
- **No list of websites that always need encryption.** Chrome comes with one. The engine learns it only from the websites themselves, so the first request to an `http://` address goes without. What Chrome has learned it does not know, and the other way round.
- **Cookies of frames without sign-ins** (`<iframe credentialless>`). Chrome keeps them apart, but does not tell which they are. They go to the engine as ordinary cookies of their website.
- When Chrome holds more than 3300 cookies, it forgets those first that came from the engine. That takes about twenty websites with as many cookies as they may have.
- **Only cookies move.** What a website keeps in the storage of Chrome (`localStorage` and the like) is unknown to the engine. Such websites need scripts, so they mostly stay in Chrome.
- Chrome sends `Secure` cookies also to `http://localhost`, the engine does not.
- Which cookie is older is not kept. It decides only the order in which a website gets them.
- `Priority`, and the scheme and port from which a cookie came, are not known for cookies that the engine got.
- A link that works only once, as in some mails for signing in, is used up when the page behind it needs Chrome and does not lead on to another address.

## What it is not good for

- Pages that change by themselves, menus and buttons that need scripts, and seeing what a page looks like.
- Text that only style sheets hide is shown, hidden menus too. Some pages therefore take the agent more parts to read: npr.org took 6 instead of 3.
- A script can also listen to a field in an ordinary form, for example to suggest words. The engine cannot see that, and does nothing then.
- What a page would show after a moment by a script is missing, without a sign, when the page has enough text without it. A screenshot loads the page in Chrome.

## Measured

The twenty websites of the [README](../README.md#measured), one after the other in one tab, on 27 December 2026 with Brave 159 on an M4 Mac. Other work was running, so the times are rough. Two runs each, both shown.

| | With the light engine | With `--no-light` |
| --- | --- | --- |
| Time for all, s | 20, 12 | 52, 59 |
| Processor time for all, s | 3.2, 2.8 | 23.9, 23.7 |
| Highest memory, MB | 746, 759 | 811, 801 |
| Middle of the 20 websites, MB | 24, 25 | 475, 478 |
| 10 s after the last page, MB | 330, 330 | 350, 360 |
| Websites with at least 80 % of the text that Brave shows | 19, 19 | 20, 20 |
| Websites that needed Chrome | 2, 2 | 20, 20 |

- The right side and the two rows about text were measured a little earlier than the left side.
- The two that needed Chrome are the 3D ones, and they came last. **From the first page that needs Chrome on, memory is about that of Chrome.** If they came first, the middle would be higher.
- The one website below 80 % refuses Brave and shows it a short note. The engine got the website itself, so nothing is missing there.
- The text is what the agent gets, compared with what Brave shows. Pages count as read, not as usable: whether their menus work was not tried.
