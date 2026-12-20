/**
 * One member of a large JSON object, read without building the others. A
 * SillyTavern settings document can hold the user's whole Regex and script
 * collections, while a reader may need only one small member of it.
 */

// Sticky patterns, each matched at an exact position of the text.
const plainRun = /[^"\\\u0000-\u001f]*/y;
const escapeSequence = /\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/y;
const primitive = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
const whitespace = /[\t\n\r ]*/y;

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const COLON = 0x3a;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;

function invalid(): never {
  throw new SyntaxError('Text is not a JSON object');
}

function skipWhitespace(text: string, index: number): number {
  whitespace.lastIndex = index;
  whitespace.test(text);
  return whitespace.lastIndex;
}

/** The index after the string literal at `index`, checked as JSON.parse checks it. */
function skipString(text: string, index: number): number {
  let position = index + 1;
  for (;;) {
    plainRun.lastIndex = position;
    plainRun.test(text);
    position = plainRun.lastIndex;
    const unit = text.charCodeAt(position);
    if (unit === QUOTE) return position + 1;
    // A raw control character, or the end of the text.
    if (unit !== BACKSLASH) invalid();
    escapeSequence.lastIndex = position;
    if (!escapeSequence.test(text)) invalid();
    position = escapeSequence.lastIndex;
  }
}

/** From a member's key to the start of its value. */
function skipKey(text: string, index: number): number {
  if (text.charCodeAt(index) !== QUOTE) invalid();
  const colon = skipWhitespace(text, skipString(text, index));
  if (text.charCodeAt(colon) !== COLON) invalid();
  return skipWhitespace(text, colon + 1);
}

/**
 * The index after the JSON value at `index`. Containers nest on an explicit
 * stack, so depth never reaches the call stack.
 */
function skipValue(text: string, index: number): number {
  const closers: number[] = [];
  let position = index;
  for (;;) {
    const unit = text.charCodeAt(position);
    if (unit === OPEN_OBJECT || unit === OPEN_ARRAY) {
      const close = unit === OPEN_OBJECT ? CLOSE_OBJECT : CLOSE_ARRAY;
      position = skipWhitespace(text, position + 1);
      if (text.charCodeAt(position) !== close) {
        closers.push(close);
        if (close === CLOSE_OBJECT) position = skipKey(text, position);
        continue;
      }
      position += 1;
    } else if (unit === QUOTE) {
      position = skipString(text, position);
    } else {
      primitive.lastIndex = position;
      if (!primitive.test(text)) invalid();
      position = primitive.lastIndex;
    }
    // A value ended: close its containers or move to the next element.
    for (;;) {
      const close = closers.at(-1);
      if (close === undefined) return position;
      position = skipWhitespace(text, position);
      const next = text.charCodeAt(position);
      if (next === close) {
        closers.pop();
        position += 1;
        continue;
      }
      if (next !== COMMA) invalid();
      position = skipWhitespace(text, position + 1);
      if (close === CLOSE_OBJECT) position = skipKey(text, position);
      break;
    }
  }
}

/**
 * `JSON.parse(text)[key]` for a JSON object text, parsing only that member:
 * the last one with the key, as JSON.parse keeps it, or `undefined` when there
 * is none. Every other member is checked against the JSON grammar and skipped.
 * Throws a SyntaxError for any text that is not one JSON object.
 */
export function parseJsonObjectMember(text: string, key: string): unknown {
  let member: Readonly<{ start: number; end: number }> | undefined;
  try {
    member = findMember(text, key);
  } finally {
    // The realm's legacy RegExp state (`RegExp.input`) keeps the last matched
    // text reachable until another match. Never let it hold the document.
    released.exec('');
  }
  return member === undefined ? undefined : JSON.parse(text.slice(member.start, member.end));
}

const released = /(?:)/;

function findMember(text: string, key: string): Readonly<{ start: number; end: number }> | undefined {
  let position = skipWhitespace(text, 0);
  if (text.charCodeAt(position) !== OPEN_OBJECT) invalid();
  let member: Readonly<{ start: number; end: number }> | undefined;
  position = skipWhitespace(text, position + 1);
  if (text.charCodeAt(position) === CLOSE_OBJECT) {
    position += 1;
  } else {
    for (;;) {
      if (text.charCodeAt(position) !== QUOTE) invalid();
      const keyEnd = skipString(text, position);
      const name: unknown = JSON.parse(text.slice(position, keyEnd));
      const colon = skipWhitespace(text, keyEnd);
      if (text.charCodeAt(colon) !== COLON) invalid();
      const start = skipWhitespace(text, colon + 1);
      const end = skipValue(text, start);
      if (name === key) member = { start, end };
      position = skipWhitespace(text, end);
      const next = text.charCodeAt(position);
      if (next === CLOSE_OBJECT) {
        position += 1;
        break;
      }
      if (next !== COMMA) invalid();
      position = skipWhitespace(text, position + 1);
    }
  }
  if (skipWhitespace(text, position) !== text.length) invalid();
  return member;
}
