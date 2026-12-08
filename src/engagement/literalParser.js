// ============================================================
// Reads the DATA out of a content file written in JavaScript, WITHOUT running it.
//
// Why: an admin uploads a ".js" file such as src/engagement/content/jokes.js. Running an uploaded file
// (require / eval / vm) would let it do anything the bot can do, including reading the bot token and API
// keys. So this is a small reader that only understands plain data: text in quotes, numbers, true / false /
// null, [ lists ] and { objects }, plus comments. Anything else (function calls, variables, code) is refused
// with a clear message that names the line.
//
// Accepted file shapes (all of these work):
//   module.exports = [ ... ];            const jokes = [ ... ]; module.exports = jokes;
//   export default [ ... ];              [ ... ]                 (just the list)
//   module.exports = { items: [ ... ] }  (JSON files also work, since JSON is plain data)
// ============================================================

class LiteralError extends Error {}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const NAME = '[A-Za-z_$][\\w$]*';
const PREFIX = new RegExp(`(?:(?:const|let|var)\\s+(${NAME})\\s*=|module\\s*\\.\\s*exports\\s*=|exports\\s*\\.\\s*${NAME}\\s*=|export\\s+default)`, 'y');
const SUFFIX = new RegExp(`(?:module\\s*\\.\\s*exports\\s*=|export\\s+default)\\s*(${NAME})\\s*;?`, 'y');
const NUMBER = /-?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
const WORD = new RegExp(NAME, 'y');

/**
 * @param {string} source  the text of the file
 * @param {{maxDepth?: number}} [opts]
 * @returns {*} the data (arrays, plain objects, strings, numbers, booleans, null)
 * @throws {LiteralError} with a human-readable message when the file holds anything but plain data
 */
function parse(source, { maxDepth = 12 } = {}) {
  const s = String(source).replace(/^\uFEFF/, '');
  let i = 0;
  const fail = msg => { throw new LiteralError(`Line ${s.slice(0, i).split('\n').length}: ${msg}`); };
  const match = re => { re.lastIndex = i; return re.exec(s); };

  const skip = () => {                                   // whitespace and comments
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s.startsWith('//', i)) { while (i < s.length && s[i] !== '\n') i++; }
      else if (s.startsWith('/*', i)) { const end = s.indexOf('*/', i + 2); if (end < 0) fail('A comment is never closed (missing */).'); i = end + 2; }
      else return;
    }
  };

  const hex = n => {
    const h = s.slice(i, i + n);
    if (h.length !== n || !/^[0-9a-fA-F]+$/.test(h)) fail('A text contains a broken \\x or \\u code.');
    i += n; return parseInt(h, 16);
  };

  const readString = () => {
    const quote = s[i++]; let out = '';
    for (;;) {
      if (i >= s.length) fail('A text is never closed (missing closing quote).');
      const c = s[i++];
      if (c === quote) return out;
      if (c === '\n' && quote !== '`') fail('A text runs past the end of the line: a closing quote is missing, or the text contains an unescaped quote.');
      if (quote === '`' && c === '$' && s[i] === '{') fail('Placeholders such as ${…} are not allowed; use plain text.');
      if (c !== '\\') { out += c; continue; }
      const e = s[i++];
      if (e === undefined) fail('A text is never closed.');
      switch (e) {
        case 'n': out += '\n'; break;
        case 't': out += '\t'; break;
        case 'r': out += '\r'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'v': out += '\v'; break;
        case '0': out += '\0'; break;
        case 'x': out += String.fromCharCode(hex(2)); break;
        case 'u':
          if (s[i] === '{') {
            const end = s.indexOf('}', i); const h = end < 0 ? '' : s.slice(i + 1, end);
            if (!/^[0-9a-fA-F]{1,6}$/.test(h) || parseInt(h, 16) > 0x10ffff) fail('A text contains a broken \\u{…} code.');
            out += String.fromCodePoint(parseInt(h, 16)); i = end + 1;
          } else out += String.fromCharCode(hex(4));
          break;
        case '\r': if (s[i] === '\n') i++; break;        // a backslash at the end of a line continues the text
        case '\n': break;
        default: out += e;                               // \' \" \\ \` and any other escaped character
      }
    }
  };

  const readValue = depth => {
    if (depth > maxDepth) fail('The data is nested too deeply.');
    skip();
    const c = s[i];
    if (c === undefined) fail('The file ends too early: something is missing.');
    if (c === '[') {
      i++; const arr = [];
      for (;;) {
        skip();
        if (s[i] === ']') { i++; return arr; }
        if (s[i] === ',') fail('Unexpected comma (an empty slot in a list).');
        arr.push(readValue(depth + 1)); skip();
        if (s[i] === ',') i++;
        else if (s[i] !== ']') fail('Expected a comma or a closing ] here. A comma is probably missing between two entries.');
      }
    }
    if (c === '{') {
      i++; const obj = {};
      for (;;) {
        skip();
        if (s[i] === '}') { i++; return obj; }
        let key;
        if (s[i] === '"' || s[i] === "'") key = readString();
        else { const m = match(WORD) || match(NUMBER); if (!m) fail('Expected a field name here (like  text:  or  "text":).'); key = m[0]; i += key.length; }
        if (FORBIDDEN_KEYS.has(key)) fail(`The field name "${key}" is not allowed.`);
        skip();
        if (s[i] !== ':') fail(`Expected a colon after the field name "${key}".`);
        i++;
        obj[key] = readValue(depth + 1); skip();
        if (s[i] === ',') i++;
        else if (s[i] !== '}') fail('Expected a comma or a closing } here. A comma is probably missing between two fields.');
      }
    }
    if (c === '"' || c === "'" || c === '`') {
      let text = readString();
      for (;;) {                                         // "long text " + "continued" is allowed
        skip();
        if (s[i] !== '+') return text;
        i++; skip();
        if (!['"', "'", '`'].includes(s[i])) fail('Only pieces of text can be joined with +.');
        text += readString();
      }
    }
    const num = match(NUMBER);
    if (num) { i += num[0].length; return Number(num[0]); }
    const word = match(WORD);
    if (word) {
      if (word[0] === 'true') { i += 4; return true; }
      if (word[0] === 'false') { i += 5; return false; }
      if (word[0] === 'null') { i += 4; return null; }
      fail(`"${word[0]}" is not plain data. The file may only contain text in quotes, numbers, true/false, [ lists ] and { objects }, not code or variables.`);
    }
    fail(`Unexpected character "${c}".`);
  };

  // ----- the file as a whole -----
  skip();
  while (/^(['"])use strict\1/.test(s.slice(i, i + 12))) { readString(); skip(); if (s[i] === ';') i++; skip(); }
  const pre = match(PREFIX);
  let declared = null;
  if (pre) { declared = pre[1] || null; i += pre[0].length; }
  const value = readValue(0);
  skip(); if (s[i] === ';') { i++; skip(); }
  if (declared && i < s.length) {                        // const jokes = [ ... ]; module.exports = jokes;
    const suf = match(SUFFIX);
    if (suf && suf[1] === declared) { i += suf[0].length; skip(); }
  }
  if (i < s.length) fail('Unexpected content after the list. The file should hold just the list (and optionally a module.exports line).');
  return value;
}

module.exports = { parse, LiteralError };
