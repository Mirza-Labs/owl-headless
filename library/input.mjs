// The keyboard, the mouse and the finger.
// The editing commands of macOS for keys and the texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { run } from './job.mjs';

// ---- Keys of a US keyboard: code -> [number, key, key with shift, place]. A number pad without number lock gives the moving keys.
const TABLE = {
  Escape: [27, 'Escape'], Tab: [9, 'Tab'], CapsLock: [20, 'CapsLock'], Backspace: [8, 'Backspace'], Enter: [13, 'Enter'], Space: [32, ' '],
  ShiftLeft: [16, 'Shift', , 1], ShiftRight: [16, 'Shift', , 2], ControlLeft: [17, 'Control', , 1], ControlRight: [17, 'Control', , 2], AltLeft: [18, 'Alt', , 1], AltRight: [18, 'Alt', , 2], MetaLeft: [91, 'Meta', , 1], MetaRight: [92, 'Meta', , 2], ContextMenu: [93, 'ContextMenu'], AltGraph: [225, 'AltGraph'],
  PrintScreen: [44, 'PrintScreen'], ScrollLock: [145, 'ScrollLock'], Pause: [19, 'Pause'], Insert: [45, 'Insert'], Delete: [46, 'Delete'], Home: [36, 'Home'], End: [35, 'End'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'],
  ArrowLeft: [37, 'ArrowLeft'], ArrowUp: [38, 'ArrowUp'], ArrowRight: [39, 'ArrowRight'], ArrowDown: [40, 'ArrowDown'], NumLock: [144, 'NumLock'],
  NumpadDivide: [111, '/', , 3], NumpadMultiply: [106, '*', , 3], NumpadSubtract: [109, '-', , 3], NumpadAdd: [107, '+', , 3], NumpadEnter: [13, 'Enter', , 3],
};
for (let i = 1; i <= 24; i++) TABLE[`F${i}`] = [111 + i, `F${i}`];
for (let i = 0; i < 26; i++) { const c = String.fromCharCode(97 + i), C = c.toUpperCase(); TABLE[`Key${C}`] = [65 + i, c, C] }
for (const [i, s] of [...')!@#$%^&*('].entries()) TABLE[`Digit${i}`] = [48 + i, String(i), s];
for (const [code, n, a, b] of [['Backquote', 192, '`', '~'], ['Minus', 189, '-', '_'], ['Equal', 187, '=', '+'], ['BracketLeft', 219, '[', '{'], ['BracketRight', 221, ']', '}'], ['Backslash', 220, '\\', '|'], ['Semicolon', 186, ';', ':'], ['Quote', 222, "'", '"'], ['Comma', 188, ',', '<'], ['Period', 190, '.', '>'], ['Slash', 191, '/', '?']]) TABLE[code] = [n, a, b];
for (const [i, n, k] of [[0, 45, 'Insert'], [1, 35, 'End'], [2, 40, 'ArrowDown'], [3, 34, 'PageDown'], [4, 37, 'ArrowLeft'], [5, 12, 'Clear'], [6, 39, 'ArrowRight'], [7, 36, 'Home'], [8, 38, 'ArrowUp'], [9, 33, 'PageUp']]) TABLE[`Numpad${i}`] = [n, k, String(i), 3, 96 + i];
TABLE.NumpadDecimal = [46, '\0', '.', 3, 110];

const KEYS = new Map();
{
  const text = k => k === 'Enter' ? '\r' : [...k].length === 1 && k !== '\0' ? k : '';
  for (const [code, [n, key, big, place = 0, shiftNumber]] of Object.entries(TABLE)) {
    const one = { code, n, key, text: text(key), place };
    if (big) one.shifted = { code, n: shiftNumber ?? n, key: big, text: text(big), place };
    KEYS.set(code, one);
  }
  // By its character a key is always that character, whatever shift says.
  for (const [code, [n, key, big, place]] of Object.entries(TABLE)) {
    if (place === 3) continue;
    for (const k of [key, big]) if (k && !KEYS.has(k)) KEYS.set(k, { code, n, key: k, text: text(k), place: place ?? 0 });
  }
  KEYS.set('\n', KEYS.get('Enter'));
  KEYS.set('\r', KEYS.get('Enter'));
}

/** What a Mac does with a key in a text field. Chrome leaves this to the system, which does not see keys that we send. */
const MAC = {
  Backspace: 'deleteBackward', 'Shift+Backspace': 'deleteBackward', Delete: 'deleteForward', 'Alt+Backspace': 'deleteWordBackward', 'Alt+Delete': 'deleteWordForward', 'Meta+Backspace': 'deleteToBeginningOfLine', 'Control+Backspace': 'deleteBackwardByDecomposingPreviousCharacter',
  ArrowLeft: 'moveLeft', ArrowRight: 'moveRight', ArrowUp: 'moveUp', ArrowDown: 'moveDown',
  'Shift+ArrowLeft': 'moveLeftAndModifySelection', 'Shift+ArrowRight': 'moveRightAndModifySelection', 'Shift+ArrowUp': 'moveUpAndModifySelection', 'Shift+ArrowDown': 'moveDownAndModifySelection',
  'Alt+ArrowLeft': 'moveWordLeft', 'Alt+ArrowRight': 'moveWordRight', 'Alt+ArrowUp': ['moveBackward', 'moveToBeginningOfParagraph'], 'Alt+ArrowDown': ['moveForward', 'moveToEndOfParagraph'],
  'Shift+Alt+ArrowLeft': 'moveWordLeftAndModifySelection', 'Shift+Alt+ArrowRight': 'moveWordRightAndModifySelection', 'Shift+Alt+ArrowUp': 'moveParagraphBackwardAndModifySelection', 'Shift+Alt+ArrowDown': 'moveParagraphForwardAndModifySelection',
  'Meta+ArrowLeft': 'moveToLeftEndOfLine', 'Meta+ArrowRight': 'moveToRightEndOfLine', 'Meta+ArrowUp': 'moveToBeginningOfDocument', 'Meta+ArrowDown': 'moveToEndOfDocument',
  'Shift+Meta+ArrowLeft': 'moveToLeftEndOfLineAndModifySelection', 'Shift+Meta+ArrowRight': 'moveToRightEndOfLineAndModifySelection', 'Shift+Meta+ArrowUp': 'moveToBeginningOfDocumentAndModifySelection', 'Shift+Meta+ArrowDown': 'moveToEndOfDocumentAndModifySelection',
  Home: 'scrollToBeginningOfDocument', End: 'scrollToEndOfDocument', PageUp: 'scrollPageUp', PageDown: 'scrollPageDown', 'Shift+Home': 'moveToBeginningOfDocumentAndModifySelection', 'Shift+End': 'moveToEndOfDocumentAndModifySelection', 'Shift+PageUp': 'pageUpAndModifySelection', 'Shift+PageDown': 'pageDownAndModifySelection', 'Alt+PageUp': 'pageUp', 'Alt+PageDown': 'pageDown',
  Escape: 'cancelOperation',
  'Control+KeyA': 'moveToBeginningOfParagraph', 'Control+KeyB': 'moveBackward', 'Control+KeyD': 'deleteForward', 'Control+KeyE': 'moveToEndOfParagraph', 'Control+KeyF': 'moveForward', 'Control+KeyH': 'deleteBackward', 'Control+KeyK': 'deleteToEndOfParagraph', 'Control+KeyL': 'centerSelectionInVisibleArea', 'Control+KeyN': 'moveDown', 'Control+KeyO': 'moveBackward', 'Control+KeyP': 'moveUp', 'Control+KeyT': 'transpose', 'Control+KeyV': 'pageDown', 'Control+KeyY': 'yank',
  'Shift+Control+KeyA': 'moveToBeginningOfParagraphAndModifySelection', 'Shift+Control+KeyB': 'moveBackwardAndModifySelection', 'Shift+Control+KeyE': 'moveToEndOfParagraphAndModifySelection', 'Shift+Control+KeyF': 'moveForwardAndModifySelection', 'Shift+Control+KeyN': 'moveDownAndModifySelection', 'Shift+Control+KeyP': 'moveUpAndModifySelection',
  'Meta+KeyA': 'selectAll', 'Meta+KeyC': 'copy', 'Meta+KeyX': 'cut', 'Meta+KeyV': 'paste', 'Meta+KeyZ': 'undo', 'Shift+Meta+KeyZ': 'redo',
};

const BITS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
const bits = set => [...set].reduce((a, m) => a | BITS[m], 0);
const real = k => k === 'ControlOrMeta' ? process.platform === 'darwin' ? 'Meta' : 'Control' : k;

class Device {
  constructor(page, name) { this._page = page; this._name = name }
  _run(name, f) { return run(`${this._name}.${name}`, 0, [this._page.end], f, { log: 'none' }) }
  _send(method, params) { return this._page._session.send(method, params) }
}

export class Keyboard extends Device {
  #held = new Set();
  #modifiers = new Set();
  constructor(page) { super(page, 'keyboard') }
  get _bits() { return bits(this.#modifiers) }

  #find(name) {
    const k = KEYS.get(real(name));
    if (!k) throw new Error(`Unknown key: "${name}"`);
    return this.#modifiers.has('Shift') && k.shifted ? k.shifted : k;
  }
  async _down(name) {
    const k = this.#find(name), again = this.#held.has(k.code);
    this.#held.add(k.code);
    if (BITS[k.key]) this.#modifiers.add(k.key);
    // With a modifier other than shift a key gives no text.
    const text = [...this.#modifiers].some(m => m !== 'Shift') ? '' : k.text, commands = process.platform === 'darwin' ? [...['Shift', 'Control', 'Alt', 'Meta'].filter(m => this.#modifiers.has(m)), k.code].join('+') : '';
    await this._send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', modifiers: this._bits, windowsVirtualKeyCode: k.n, code: k.code, key: k.key, text, unmodifiedText: text, autoRepeat: again, location: k.place, isKeypad: k.place === 3, commands: commandsOf(commands) });
  }
  async _up(name) {
    const k = this.#find(name);
    if (BITS[k.key]) this.#modifiers.delete(k.key);
    this.#held.delete(k.code);
    await this._send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: this._bits, key: k.key, windowsVirtualKeyCode: k.n, code: k.code, location: k.place, isKeypad: k.place === 3 });
  }
  async _press(name, o = {}) {
    // A plus at the end is the key itself.
    const all = String(name).split(/(?<=[^+])\+|(?<=\+)\+(?=.)/).filter(Boolean), key = all.pop();
    for (const k of [...all, key]) if (!KEYS.has(real(k))) throw new Error(`Unknown key: "${k}"`);
    for (const k of all) await this._down(k);
    await this._down(key);
    if (o.delay) await new Promise(r => setTimeout(r, o.delay));
    await this._up(key);
    for (const k of all.reverse()) await this._up(k);
  }
  async _insert(text) { await this._send('Input.insertText', { text }) }
  async _type(text, o = {}) {
    for (const c of String(text)) {
      if (KEYS.has(c)) await this._press(c, o);
      else { if (o.delay) await new Promise(r => setTimeout(r, o.delay)); await this._insert(c) }
    }
  }
  /** Holds exactly these modifiers. Gives the ones before, and a promise for when it is done. */
  _only(list) {
    const want = new Set(list.map(real)), before = [...this.#modifiers];
    return { before, set: (async () => { for (const m of Object.keys(BITS)) { if (want.has(m) && !this.#modifiers.has(m)) await this._down(m); if (!want.has(m) && this.#modifiers.has(m)) await this._up(m) } })() };
  }
  down(k) { return this._run('down', () => this._down(k)) }
  up(k) { return this._run('up', () => this._up(k)) }
  press(k, o) { return this._run('press', () => this._press(k, o)) }
  type(t, o) { return this._run('type', () => this._type(t, o)) }
  insertText(t) { return this._run('insertText', () => this._insert(t)) }
}

const commandsOf = shortcut => { const c = MAC[shortcut]; return c ? [c].flat() : [] };

const HELD = { left: 1, right: 2, middle: 4 };

export class Mouse extends Device {
  #x = 0; #y = 0; #held = new Set(); #last = 'none'; #cargo; #caught;
  constructor(page) { super(page, 'mouse') }
  #event(type, o = {}) {
    let buttons = 0;
    for (const b of this.#held) buttons |= HELD[b];
    return this._send('Input.dispatchMouseEvent', { type, x: this.#x, y: this.#y, modifiers: this._page.keyboard._bits, buttons, button: this.#last, ...o });
  }
  async _move(x, y, steps = 1) {
    const { x: a, y: b } = { x: this.#x, y: this.#y };
    for (let i = 1; i <= steps; i++) { this.#x = a + (x - a) * (i / steps); this.#y = b + (y - b) * (i / steps); await this.#step() }
  }
  async #step() {
    if (this.#cargo) return this.#drag('dragOver');
    if (!this.#held.has('left')) return this.#event('mouseMoved', { force: 0 });
    // Chrome would hand a drag to the system, which would move the real pointer. So it is stopped there and carried on by us.
    const frames = this._page.frames(), all = f => Promise.all(frames.map(async x => (await x._in('own')).use(f).catch(() => false)));
    const caught = new Promise(r => { this.#caught = r });
    if (!this.#listening) { this.#listening = true; this._page._session.on('Input.dragIntercepted', e => this.#caught?.(e.data)) }
    await Promise.all([all('dragStart'), this._send('Input.setInterceptDrags', { enabled: true })]);
    await this.#event('mouseMoved', { force: 0.5 });
    // Only the frame below the pointer answers.
    const asked = frames.map(async x => (await x._in('own')).use('dragged').catch(() => new Promise(() => {})));
    if (await Promise.race([...asked, new Promise(r => setTimeout(r, 1000, false).unref())])) this.#cargo = await caught;
    await this._send('Input.setInterceptDrags', { enabled: false });
    if (this.#cargo) await this.#drag('dragEnter');
  }
  #listening = false;
  #drag(type) { return this._send('Input.dispatchDragEvent', { type, x: this.#x, y: this.#y, data: this.#cargo, modifiers: this._page.keyboard._bits }) }
  async _down(o = {}) {
    const button = o.button ?? 'left';
    this.#held.add(button);
    this.#last = button;
    await this.#event('mousePressed', { clickCount: o.clickCount ?? 1, force: 0.5 });
  }
  async _up(o = {}) {
    const button = o.button ?? 'left';
    this.#held.delete(button);
    this.#last = 'none';
    if (this.#cargo) { await this.#drag('drop'); this.#cargo = undefined; return }
    await this.#event('mouseReleased', { button, clickCount: o.clickCount ?? 1 });
  }
  async _click(x, y, o = {}) {
    const pause = () => o.delay && new Promise(r => setTimeout(r, o.delay)), move = this._move(x, y, o.steps);
    if (!o.delay && !(o.steps > 1)) {
      // Sent together: waiting for each answer would cost a frame.
      const all = [move];
      for (let i = 1; i <= (o.clickCount ?? 1); i++) all.push(this._down({ ...o, clickCount: i }), this._up({ ...o, clickCount: i }));
      return void await Promise.all(all);
    }
    await move;
    for (let i = 1; i <= (o.clickCount ?? 1); i++) {
      await this._down({ ...o, clickCount: i });
      await pause();
      await this._up({ ...o, clickCount: i });
      if (i < (o.clickCount ?? 1)) await pause();
    }
  }
  move(x, y, o) { return this._run('move', () => this._move(x, y, o?.steps)) }
  down(o) { return this._run('down', () => this._down(o)) }
  up(o) { return this._run('up', () => this._up(o)) }
  click(x, y, o) { return this._run('click', () => this._click(x, y, o)) }
  dblclick(x, y, o) { return this._run('dblclick', () => this._click(x, y, { ...o, clickCount: 2 })) }
  wheel(dx, dy) { return this._run('wheel', () => this.#event('mouseWheel', { deltaX: dx, deltaY: dy, button: 'none' })) }
}

export class Touchscreen extends Device {
  constructor(page) { super(page, 'touchscreen') }
  async _tap(x, y) {
    const modifiers = this._page.keyboard._bits;
    await this._send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], modifiers });
    await this._send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], modifiers });
  }
  tap(x, y) {
    return this._run('tap', () => {
      if (!this._page.context()._options.hasTouch) throw new Error('hasTouch must be enabled on the browser context before using the touchscreen.');
      return this._tap(x, y);
    });
  }
}
