# Pictures, views, files and waiting

What an agent can ask for besides text and clicks. All of it is in arguments of `screenshot`, `open`, `tab`, `read` and `type`; there are no tools of its own for it.
The code is loaded when it is used for the first time.

## Pictures

`screenshot` without arguments gives the visible part of the page as JPEG, one pixel for each point of the page and at most 1,568 pixels on its longest side.
An agent pays for a picture by its size, and models make larger ones smaller themselves.

| Argument | Picture |
| --- | --- |
| `full` | The whole page, in parts when it is long. `part` gives the next ones |
| `item: 7` | One numbered item with a little around it. The page is scrolled to it if needed, and back |
| `area: "0,100,400,300"` | x, y, width and height in the visible part |
| `large` | Two to four times as sharp, up to 4,096 pixels |
| `png` | PNG in place of JPEG |
| `marks` | With the numbers of links, buttons and fields drawn on it |
| `changes` | Only what is different from the last picture |
| `save: "tea.png"` | Written to a file, see [Files](#files). Then no picture is sent |

`marks`, `large` and `changes` go with the others. When a picture is not in the scale of the page, the answer says how to get from it to the places that `mouse` and `area` take.

### The full page

A page of up to about 2,090 points becomes one picture. A longer one is not squeezed: each part has 1,568 points, and 32 of them are also in the next, so that a cut line is whole in one of them. The answer says

    Part 2 of 13: the page from 1536 to 3104 of 20000 points. Next: part 3.

- The page is scrolled along the part first, so that pictures that load late are there. It waits for them, at most three seconds, and for movements that end, at most one.
- The picture is then taken from the top, so a header that follows the window is there once, in its own place. What is fixed to the lower edge of the window is in the first part, where the window ends.
- Afterwards the page is put back to where it was. The page can notice that it was scrolled, and Chrome tells it that its size changed, though it did not.
- Some pages look right only where one looks: a large drawing that stays in the window while the page scrolls, a box that scrolls inside the page, a list that is built while one scrolls.
  Then the parts are the window at one place after the other, and the answer says that.
- The memory for a picture does not grow with the length of the page.

### Numbers on the picture

- They are the numbers of the text that was read last. An item that has come since gets a new number after the old ones, and that is told. All of them work with `click` and `type` at once.
- If the page was not read since it was loaded, the numbers are new, and that is told too.
- Only what can be seen gets one: not what is covered, scrolled away in a box or outside the picture. In parts of a full page Chrome cannot say what is covered.
- No number covers another. When there is no room beside an item, a line leads to it. If there is no room at all, the answer says how many are missing.
- They are drawn on the picture, not on the page. That happens in the browser, apart from the page's scripts, which cannot see it.
- What is inside frames has no numbers in the text, so it has none on the picture.

### What changed

`changes` compares with the last picture of the same tab, view and arguments, and gives

- one line, when nothing changed;
- up to three small pictures with their places, when little did;
- the whole picture, when more than 60 % did or there was none before.

Usual pictures count as the last one too, so the first `changes` after a click works. A blinking caret is no change. In a scene that moves everything changes all the time.
A JPEG is stored in blocks of 16 by 16 pixels, and the same block gives the same numbers. So the blocks are compared without turning the pictures into pixels ([`change.mjs`](../change.mjs)).

### 3D

WebGL and WebGPU are in all pictures and on paper, also when the page draws only once. (Chrome for Testing 145 leaves WebGPU out on paper; 161 does not.) The drawing keeps its size, so nothing is built again.

## Files

    node server.mjs --files FOLDER

Without `--files` no file is written or read, and the answer tells the agent how the person can allow it. With it, everything stays in this one folder:

- A file has a name and nothing else: no folder, no `..`, no link, nothing hidden, no signs that cannot be seen.
- A file that is there is left as it is, unless the call says `replace`.
- A file gets its name when it is complete. At most 100 MB each.
- If something else is put in the place of the folder, nothing is done.
- The page never learns the folder.

`save` with a name that ends in `.jpg` or `.png` writes a picture. With `.pdf` it prints the page: on A4, or on what `paper` says, such as `letter` or `a3 landscape` (a3, a4, a5, letter, legal, tabloid).
The answer gives the path, the size and the number of pages.

    Saved the page as PDF, 7 pages, 9 KB: /Users/ada/shared/tea.pdf

### Giving files to a page

`type` on a field for files, with names from the folder as `text`, one on each line. Fields that the page hides are in the text as well.
On a button it clicks, and gives the files to the field that opens. If none opens and the page takes what is dropped there, they are dropped.
The answer says what went where:

    Gave tea.txt (9 bytes) to https://example.com.

- The page gets a copy as the file was at that moment. It lies in the temporary profile, which is deleted at the end. A link, a pipe, or a file that has a second name on the disk is not given.
- An empty `text` takes the files out of the field.
- A page can send away what it is given at once. Put only into the folder what may leave the computer.
- A place for dropping that has no button, link or field in it has no number, so it cannot be used. The same goes for fields in frames, whole folders and the newer file dialog of scripts (`showOpenFilePicker`).

## Views

`open` and `tab` take `view`: `phone` (390x844), `tablet` (820x1180), `desktop` (the size of the server), or a size such as `1024x600`; and `dark`, true or false.

- They stay with the tab, also after a pause or a crash, and go on to windows that its page opens. Other tabs are not touched. `tabs` lists them.
- Phone and tablet have two pixels for each point, and a touchscreen: clicks are touches.
- They stay honest about the browser: the user agent keeps its name, version and system, and gets the word `Mobile`, which websites look for. A website that asks for Android or iPhone by name shows its usual page.
- `tab` changes the view without loading the page anew, so typed text stays. Some websites choose their layout only when they load; the answer says so.
- `dark: false` asks for light. If nothing is said, it is as the system has it.

## Waiting

`read` takes `until`, a text that must be there, and `gone`, one that must not, and gives the page then. Capitals and spaces do not count. `wait` is the longest time in seconds, 20 if not given and 60 at most.
If it was in vain, the page as it is comes with a line that says so.

The page is watched from inside, so nothing goes back and forth meanwhile. Once a second it is looked at in any case, for what changes without a sign: values set by scripts, style sheets, shadow roots.
The wait goes on when the page leads to another one.

## Without Chrome

Pictures and views need Chrome. A page that the [light engine](LIGHT.md) has read is loaded anew for them, and its old numbers are not used any more.
`until` and `gone` answer at once there, as nothing in such a page can change.

## Measured

A page of text with 200 links, 20,000 points long, in a window of 1280x800, on 27 December 2026. M4 Mac, Brave 159, other work running, so the times are rough. The middle of seven calls;
of 13 for the parts and of three for the PDF. Memory is that of everything together, server and browser, and grows while a browser runs, so later rows start higher.
Tokens are width times height divided by 750, a rough rule for what a model counts.

| | Time, ms | Answer, KB | Pixels | Tokens, about | Highest memory, MB |
| --- | --- | --- | --- | --- | --- |
| Usual picture, before all this was added | 49 | 257 | 1280x800 | 1,370 | 309 |
| Usual picture | 49 | 257 | 1280x800 | 1,370 | 308 |
| With numbers | 73 | 260 | 1280x800 | 1,370 | 364 |
| `large` | 52 | 626 | 2560x1600 | 5,460 | 498 |
| `changes`, nothing changed | 49 | 0.0 | none | 10 | 483 |
| `changes`, one paragraph | 66 | 65 | 1280x144 | 250 | 514 |
| Full page, one part of 13 | 153 | 450 to 520 | 1280x1568 | 2,680 | 544 |
| Full page, all 13 parts | 2,060 together | | | 34,800 | 544 |
| PDF, 29 pages, 310 KB | 54 | 0.1 | none | 40 | 564 |

- The list of tools that every agent gets grew from 3,803 to 4,740 bytes.
- The idle server takes 18 MB before it is used, as before. After many pictures 45 to 53 MB stay with it, about 25 MB more. No picture is in there: Chrome is sent away after the pause, and the last pictures with it.
  It is memory that the server has given back, but the memory management of macOS (`malloc`) and V8 keep it for the next picture. Of 53 MB, about 10 were garbage that V8 had not collected yet, 22 were free places in `malloc`, and 17 were in use.
- A running 3D scene had no pause longer than 17 ms, one picture of the screen, while any of these pictures was taken. That was a simple scene.
