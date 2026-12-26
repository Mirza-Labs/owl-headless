// The keys of a US keyboard as Chrome wants them.
const NAMED = {
  Enter: [13, '\r'], Tab: [9], Escape: [27], Backspace: [8], Delete: [46],
  ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40], End: [35], Home: [36], PageUp: [33], PageDown: [34],
};
// Name, number, character and character with shift.
const SIGNS = [
  ['Semicolon', 186, ';:'], ['Equal', 187, '=+'], ['Comma', 188, ',<'], ['Minus', 189, '-_'], ['Period', 190, '.>'], ['Slash', 191, '/?'],
  ['Backquote', 192, '`~'], ['BracketLeft', 219, '[{'], ['Backslash', 220, '\\|'], ['BracketRight', 221, ']}'], ['Quote', 222, '\'"'],
  ...[...')!@#$%^&*('].map((s, i) => ['Digit' + i, 48 + i, i + s]),
];

/** A key given by name or as one character, or nothing. */
export function keyOf(name) {
  const make = (key, code, number, text, shift = false) => ({ key, code, windowsVirtualKeyCode: number, text, modifiers: shift ? 8 : 0 });
  if (Object.hasOwn(NAMED, name)) return make(name, name, ...NAMED[name]);
  if (name === 'Space' || name === ' ') return make(' ', 'Space', 32, ' ');
  if ([...name].length !== 1) return;
  if (/[a-z]/i.test(name)) return make(name, 'Key' + name.toUpperCase(), name.toUpperCase().charCodeAt(0), name, name < 'a');
  for (const [code, number, signs] of SIGNS) if (signs.includes(name)) return make(name, code, number, name, signs[1] === name);
  return make(name, '', 0, name);
}
