import { isWellFormedUnicode } from '@daoyuan/schema/text';

type JsonPrimitive = null | boolean | number | string;

const NON_JSON_INPUT_MESSAGE = 'Value cannot be represented as canonical JSON';
const functionToString = Function.prototype.toString;
const intrinsicConstructorSources = Object.freeze({
  Array: functionToString.call(Array),
  Object: functionToString.call(Object),
});

function rejectNonJsonInput(reason: string): never {
  throw new TypeError(`${NON_JSON_INPUT_MESSAGE}: ${reason}`);
}

function hasConstructorBackReference(
  prototype: object,
  constructorName: 'Array' | 'Object',
): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'constructor');
  if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'function') {
    return false;
  }
  const constructor = descriptor.value as Readonly<{
    name: string;
    prototype: unknown;
  }>;
  return constructor.name === constructorName
    && constructor.prototype === prototype
    && functionToString.call(constructor) === intrinsicConstructorSources[constructorName];
}

function isPlainObjectPrototype(prototype: unknown): prototype is object {
  return typeof prototype === 'object'
    && prototype !== null
    && Object.getPrototypeOf(prototype) === null
    && Object.getOwnPropertyDescriptor(prototype, 'toJSON') === undefined
    && hasConstructorBackReference(prototype, 'Object');
}

function localPrototypes() {
  const object = Object.getOwnPropertyDescriptor(Object.prototype, 'toJSON') === undefined
    && Object.getOwnPropertyDescriptor(Object.prototype, 'constructor')?.value === Object;
  const array = object && Object.getOwnPropertyDescriptor(Array.prototype, 'toJSON') === undefined
    && Object.getOwnPropertyDescriptor(Array.prototype, 'constructor')?.value === Array
    && Object.getPrototypeOf(Array.prototype) === Object.prototype;
  return { object, array };
}

type Prototypes = ReturnType<typeof localPrototypes>;

function hasPlainPrototype(prototype: unknown, local: Prototypes): boolean {
  return prototype === null || (prototype === Object.prototype ? local.object : isPlainObjectPrototype(prototype));
}

function hasArrayPrototype(prototype: unknown, local: Prototypes): boolean {
  if (prototype === Array.prototype) return local.array;
  return Array.isArray(prototype)
    && Object.getOwnPropertyDescriptor(prototype, 'toJSON') === undefined
    && hasConstructorBackReference(prototype, 'Array')
    && isPlainObjectPrototype(Object.getPrototypeOf(prototype));
}

/** Accept null and intrinsic Object prototypes, including those from another realm. */
export function isPlainJsonObject(input: object): boolean {
  return hasPlainPrototype(Object.getPrototypeOf(input), localPrototypes());
}

function rejectSurrogate(key: boolean): never {
  throw new TypeError(key ? 'JCS input contains an unpaired Unicode surrogate in a key'
    : 'JCS input contains an unpaired Unicode surrogate');
}

function checkKey(key: string): void {
  if (!isWellFormedUnicode(key)) rejectSurrogate(true);
}

function assertPrimitive(input: unknown): asserts input is JsonPrimitive {
  if (typeof input === 'string') {
    if (!isWellFormedUnicode(input)) rejectSurrogate(false);
  } else if (typeof input === 'number') {
    if (!Number.isFinite(input)) rejectNonJsonInput('non-finite numbers are not JSON values');
  } else if (input !== null && typeof input !== 'boolean') {
    rejectNonJsonInput(`${typeof input} is not a JSON value`);
  }
}

type Traversal = {
  readonly active: Set<object>;
  readonly known?: CanonicalJsonTexts;
  /** Cleared when the walk meets an object or array that is not frozen. */
  deeplyFrozen: boolean;
  readonly local: Prototypes;
  scratch?: Uint8Array;
  readonly unescaped?: Map<number, string>;
  readonly lengths?: CanonicalJsonStringLengths;
};

function traversal(
  unescaped?: Map<number, string>,
  lengths?: CanonicalJsonStringLengths,
  known?: CanonicalJsonTexts,
): Traversal {
  return { active: new Set(), local: localPrototypes(), unescaped, lengths, known, deeplyFrozen: true };
}

/** Read only data descriptors, in input order, so no getter or serialization hook runs. */
function visitMembers(
  input: object,
  state: Traversal,
  visit: (key: string, value: unknown) => void,
  inspectKey: (key: string) => void = checkKey,
): number {
  if (state.active.has(input)) rejectNonJsonInput('circular references are not JSON values');
  state.active.add(input);
  const prototype: unknown = Object.getPrototypeOf(input);
  const array = Array.isArray(input);
  if (array) {
    if (!hasArrayPrototype(prototype, state.local)) rejectNonJsonInput('array subclasses are not JSON values');
  } else if (!hasPlainPrototype(prototype, state.local)) {
    rejectNonJsonInput('class instances and exotic objects are not JSON values');
  }
  const keys = Reflect.ownKeys(input);
  const length = array ? input.length : keys.length;
  if (array) {
    if (keys.some((key) => typeof key === 'symbol')) rejectNonJsonInput('symbol-keyed properties are not JSON values');
    if (keys.length !== length + 1) rejectNonJsonInput('sparse arrays and custom array properties are not JSON values');
  }
  for (let i = 0; i < length; i++) {
    const key = array ? String(i) : keys[i];
    if (typeof key !== 'string') rejectNonJsonInput('symbol-keyed properties are not JSON values');
    if (!array) inspectKey(key);
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!array && !descriptor?.enumerable) rejectNonJsonInput('non-enumerable properties are not JSON values');
    if (!descriptor || !('value' in descriptor)) rejectNonJsonInput('accessor properties are not JSON values');
    visit(key, descriptor.value);
  }
  state.active.delete(input);
  return length;
}

// JSON.stringify owns escape spelling. Ordinary well-formed strings need only their quotes.
const needsEscape = /["\\\u0000-\u001f]/u;
function quoteJsonString(value: string): string {
  return value.length > 256 || needsEscape.test(value) ? JSON.stringify(value) : '"' + value + '"';
}

const quotedKeys = new Map<string, string>();
function keyPrefix(key: string): string {
  let prefix = quotedKeys.get(key);
  if (prefix !== undefined) return prefix;
  checkKey(key);
  prefix = quoteJsonString(key) + ':';
  if (key.length <= 128) {
    if (quotedKeys.size >= 4096) quotedKeys.clear();
    quotedKeys.set(key, prefix);
  }
  return prefix;
}

function primitiveJson(value: unknown): string {
  assertPrimitive(value);
  return typeof value === 'string' ? quoteJsonString(value) : String(value);
}

function joinMembers(members: string[]): string {
  // Flatten long runs once. Small objects often wrap a large body, for which a
  // rope avoids copying the same bytes at every ancestor.
  if (members.length >= 16) return members.join(',');
  let joined = members[0] ?? '';
  for (let i = 1; i < members.length; i++) joined += ',' + members[i];
  return joined;
}

type FieldOrder = { keys: readonly string[]; indexes: number[] };

// Wide records (notably Worldbook extensions) repeat the same field order.
// Compare every key before reusing an order. Each serialization owns its plans.
function wideFieldOrder(keys: string[], orders: Map<number, FieldOrder>): number[] {
  const order = orders.get(keys.length);
  if (order && keys.every((key, i) => key === order.keys[i])) return order.indexes;
  const indexes = keys.map((_, i) => i).sort((a, b) =>
    keys[a]! < keys[b]! ? -1 : keys[a] === keys[b] ? 0 : 1);
  if (keys.length <= 128) orders.set(keys.length, { keys, indexes });
  return indexes;
}

// Small records sort in place, keeping any pre-serialized fields aligned.
// Wide records share an index order across equal shapes in this traversal.
function orderFields(keys: string[], orders: Map<number, FieldOrder>, fields?: string[]): number[] | undefined {
  let first = 1;
  while (first < keys.length && keys[first - 1]! <= keys[first]!) first++;
  if (first >= keys.length) return undefined;
  if (keys.length > 16) return wideFieldOrder(keys, orders);
  for (let i = first; i < keys.length; i++) {
    const key = keys[i]!;
    const field = fields?.[i];
    let j = i;
    while (j > 0 && keys[j - 1]! > key) {
      keys[j] = keys[j - 1]!;
      if (fields) fields[j] = fields[j - 1]!;
      j--;
    }
    keys[j] = key;
    if (fields) fields[j] = field!;
  }
  return undefined;
}

function serializeStrict(input: unknown, state: Traversal, orders: Map<number, FieldOrder>): string {
  if (input === null || typeof input !== 'object') return primitiveJson(input);
  // A recorded subtree was deeply frozen when serialized, so its text still holds.
  const known = state.known === undefined ? undefined : recordedText(state.known, input);
  if (known !== undefined) return known;
  if (!Object.isFrozen(input)) state.deeplyFrozen = false;
  if (state.active.has(input)) rejectNonJsonInput('circular references are not JSON values');
  state.active.add(input);
  const prototype: unknown = Object.getPrototypeOf(input);
  let json: string;
  if (Array.isArray(input)) {
    if (!hasArrayPrototype(prototype, state.local)) rejectNonJsonInput('array subclasses are not JSON values');
    const keys = Reflect.ownKeys(input);
    const length = input.length;
    if (keys.some(key => typeof key === 'symbol')) rejectNonJsonInput('symbol-keyed properties are not JSON values');
    if (keys.length !== length + 1) rejectNonJsonInput('sparse arrays and custom array properties are not JSON values');
    const items = new Array<string>(length);
    for (let i = 0; i < length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(input, i);
      if (!descriptor || !('value' in descriptor)) rejectNonJsonInput('accessor properties are not JSON values');
      items[i] = serializeStrict(descriptor.value, state, orders);
    }
    json = '[' + joinMembers(items) + ']';
  } else {
    if (!hasPlainPrototype(prototype, state.local)) rejectNonJsonInput('class instances and exotic objects are not JSON values');
    const keys = Reflect.ownKeys(input);
    const fields = new Array<string>(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') rejectNonJsonInput('symbol-keyed properties are not JSON values');
      const prefix = keyPrefix(key);
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor?.enumerable) rejectNonJsonInput('non-enumerable properties are not JSON values');
      if (!('value' in descriptor)) rejectNonJsonInput('accessor properties are not JSON values');
      fields[i] = prefix + serializeStrict(descriptor.value, state, orders);
    }
    const order = orderFields(keys as string[], orders, fields);
    json = '{' + (order ? order.map(i => fields[i]).join(',') : joinMembers(fields)) + '}';
  }
  state.active.delete(input);
  return json;
}

let recordedText: (texts: CanonicalJsonTexts, value: object) => string | undefined;

/**
 * Canonical texts of deeply frozen values serialized before. A caller that
 * keeps unchanged parts of a large value, such as a catalog's packages,
 * records each part once and later serializations copy its text instead of
 * walking it. Only `record` adds a text, and only the one it serialized
 * itself, so a recorded text is always its value's own canonical JSON.
 */
export class CanonicalJsonTexts {
  readonly #texts = new WeakMap<object, string>();

  static {
    recordedText = (texts, value) => texts.#texts.get(value);
  }

  /**
   * The canonical JSON of `value`, recorded for later serializations when
   * every object and array it reaches is frozen; a mutable value is not.
   */
  record(value: object): string {
    const recorded = this.#texts.get(value);
    if (recorded !== undefined) return recorded;
    const state = traversal(undefined, undefined, this);
    const text = serializeStrict(value, state, new Map());
    if (state.deeplyFrozen) this.#texts.set(value, text);
    return text;
  }
}

/**
 * RFC 8785 with strict JSON and I-JSON Unicode validation at the input boundary.
 * `known` supplies the texts it recorded for deeply frozen subtrees.
 */
export function canonicalizeJson(input: unknown, known?: CanonicalJsonTexts): string {
  return serializeStrict(input, traversal(undefined, undefined, known), new Map());
}

export function requireCanonicalJson(input: unknown, known?: CanonicalJsonTexts): string {
  return canonicalizeJson(input, known);
}

/** For JSON.parse results and detached schema outputs with the same dense-array/plain-data guarantees. */
export function canonicalizeParsedJson(input: unknown): string {
  let result = '';
  writeParsedChunks(input, chunk => {
    result += chunk;
    return true;
  });
  return result;
}

/** Count quotes, escapes and UTF-8 bytes while checking surrogate pairs. */
function quotedByteLength(text: string, key: boolean, state: Traversal): number {
  if (text.length >= 8 && /^[ !#-\[\]-~]*$/u.test(text)) return text.length + 2;
  if (text.length > chunkSize) {
    if (!isWellFormedUnicode(text)) rejectSurrogate(key);
    // At most six ASCII bytes per UTF-16 unit (a JSON control escape).
    // Reuse one scratch area for the measurement, not one per entry.
    const scratch = state.scratch ??= new Uint8Array(chunkSize * 6);
    let bytes = 2;
    for (let start = 0; start < text.length;) {
      const end = scalarChunkEnd(text, start);
      const part = text.slice(start, end);
      bytes += encoder.encodeInto(escapedBody(part), scratch).written;
      start = end;
    }
    return bytes;
  }
  let bytes = 2;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x20) {
      bytes += (unit >= 8 && unit <= 10) || unit === 12 || unit === 13 ? 2 : 6;
    } else if (unit === 34 || unit === 92) bytes += 2;
    else if (unit < 0x80) bytes++;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdfff) {
      const low = text.charCodeAt(++i);
      if (unit > 0xdbff || !(low >= 0xdc00 && low <= 0xdfff)) rejectSurrogate(key);
      bytes += 4;
    } else bytes += 3;
  }
  return bytes;
}

// Both modes validate every value. Equality needs just the number of members per container.
function measure(
  input: unknown, state: Traversal, complete: WeakMap<object, number>, countBytes: boolean,
): number {
  if (input === null || typeof input !== 'object') {
    if (countBytes && typeof input === 'string') {
      const bytes = input.length > chunkSize && state.lengths
        ? state.lengths.quotedByteLength(input)
        : quotedByteLength(input, false, state);
      // Only unescaped ASCII has one UTF-8 byte per UTF-16 unit plus the two quotes.
      if (input.length > chunkSize && bytes === input.length + 2) state.unescaped?.set(input.length, input);
      return bytes;
    }
    assertPrimitive(input);
    return countBytes ? String(input).length : 0;
  }
  const cached = complete.get(input);
  if (cached !== undefined) return cached;
  let bytes = 2;
  const members = visitMembers(input, state, (_key, value) => {
    bytes += measure(value, state, complete, countBytes);
  }, countBytes ? (key) => { bytes += quotedByteLength(key, true, state) + 1; } : checkKey);
  const result = countBytes ? bytes + Math.max(0, members - 1) : members;
  complete.set(input, result);
  return result;
}

/** Throws, as canonicalizeJson does, unless the value is strict JSON. */
export function assertStrictJson(input: unknown): void {
  measure(input, traversal(), new WeakMap(), false);
}

/** The UTF-8 length of the RFC 8785 serialization without building it. */
export function canonicalJsonByteLength(input: unknown, lengths?: CanonicalJsonStringLengths): number {
  return measure(input, traversal(undefined, lengths), new WeakMap(), true);
}

/** Same-length strings one pass compares before measuring a new one. */
const lengthCandidates = 8;

type LengthCandidate = Readonly<{ text: string; bytes: number }>;

function knownQuotedByteLength(candidates: readonly LengthCandidate[] | undefined, text: string): number | undefined {
  return candidates?.find(candidate => candidate.text === text)?.bytes;
}

/**
 * Quoted UTF-8 lengths of strings, shared by the measurement passes of one
 * operation. Only an exactly equal string reuses a length; an equal length
 * or source never does. A pass keeps the strings it met and drops those only
 * the pass before met, so it holds no more than two passes' strings: share it
 * only while those passes' inputs are still alive. Measurement reuses only
 * strings longer than one chunk.
 *
 * Strings are indexed by length and found by `===`, never used as Map keys:
 * in Chromium, keying by the text raised the Apply peak of a large install
 * (#1331). Each pass keeps at most `lengthCandidates` per length; any other
 * string of that length is measured again.
 */
export class CanonicalJsonStringLengths {
  #previous = new Map<number, LengthCandidate[]>();
  #current = new Map<number, LengthCandidate[]>();
  #state?: Traversal;

  /** Start a pass, such as the next snapshot's admission. */
  nextPass(): void {
    this.#previous = this.#current;
    this.#current = new Map();
  }

  /** Validates the string, as measurement does, unless this or the last pass met it. */
  quotedByteLength(text: string): number {
    const current = this.#current.get(text.length);
    const known = knownQuotedByteLength(current, text);
    if (known !== undefined) return known;
    const bytes = knownQuotedByteLength(this.#previous.get(text.length), text)
      ?? quotedByteLength(text, false, this.#state ??= traversal());
    if (current === undefined) this.#current.set(text.length, [{ text, bytes }]);
    else if (current.length < lengthCandidates) current.push({ text, bytes });
    return bytes;
  }
}

// Bound both the escaped text of a single large field and the accumulation
// of small tokens. JSON string escaping is independent across scalar boundaries.
const chunkSize = 16 * 1024;

function escapedBody(part: string): string {
  return needsEscape.test(part) ? JSON.stringify(part).slice(1, -1) : part;
}

function scalarChunkEnd(value: string, start: number): number {
  const end = Math.min(start + chunkSize, value.length);
  const last = value.charCodeAt(end - 1);
  return end < value.length && last >= 0xd800 && last <= 0xdbff ? end - 1 : end;
}

// Only for JSON.parse results, or plain schema data admitted by a strict measurement.
function writeParsedChunks(
  input: unknown,
  write: (chunk: string) => boolean,
  compareStringBody?: (value: string) => boolean,
  unescaped?: ReadonlyMap<number, string>,
): boolean {
  const orders = new Map<number, FieldOrder>();
  let buffer = '';
  function append(token: string): boolean {
    buffer += token;
    if (buffer.length < chunkSize) return true;
    const accepted = write(buffer);
    buffer = '';
    return accepted;
  }
  function visit(value: unknown): boolean {
    if (typeof value === 'string' && value.length > chunkSize) {
      if (!append('"')) return false;
      if (compareStringBody) {
        if (buffer && !write(buffer)) return false;
        buffer = '';
        assertPrimitive(value);
        return compareStringBody(value) && append('"');
      }
      // Length selects one candidate. A different string of the same length
      // still goes through normal escaping.
      const raw = unescaped?.get(value.length) === value;
      for (let start = 0; start < value.length;) {
        const end = scalarChunkEnd(value, start);
        const part = value.slice(start, end);
        assertPrimitive(part);
        if (!append(raw ? part : escapedBody(part))) return false;
        start = end;
      }
      return append('"');
    }
    if (value === null || typeof value !== 'object') return append(primitiveJson(value));
    if (Array.isArray(value)) {
      if (!append('[')) return false;
      for (let i = 0; i < value.length; i++) {
        if ((i && !append(',')) || !visit(value[i])) return false;
      }
      return append(']');
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    const order = orderFields(keys, orders);
    if (!append('{')) return false;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[order ? order[i]! : i]!;
      if ((i && !append(',')) || !append(keyPrefix(key)) || !visit(record[key])) return false;
    }
    return append('}');
  }
  return visit(input) && (!buffer || write(buffer));
}

const encoder = new TextEncoder();

/** Strict RFC 8785 bytes without constructing a second, full-size UTF-16 document. */
export function encodeCanonicalJsonBytes(input: unknown): Uint8Array {
  const unescaped = new Map<number, string>();
  const bytes = new Uint8Array(measure(input, traversal(unescaped), new WeakMap(), true));
  writeMeasuredBytes(input, bytes, unescaped);
  return bytes;
}

/** Compare encoded wire bytes to validated JSON without retaining a second decoded tree. */
export function matchesParsedCanonicalJsonBytes(input: unknown, bytes: Uint8Array): boolean {
  const scratch = new Uint8Array(Math.min(bytes.length, chunkSize * 4));
  let offset = 0;
  const matches = writeParsedChunks(input, chunk => {
    for (let start = 0; start < chunk.length;) {
      const { read, written } = encoder.encodeInto(chunk.slice(start), scratch);
      if (!read || offset + written > bytes.length) return false;
      for (let i = 0; i < written; i++) {
        if (bytes[offset++] !== scratch[i]) return false;
      }
      start += read;
    }
    return true;
  });
  return matches && offset === bytes.byteLength;
}

/** Fill the exact destination for already measured plain JSON data. */
export function writeParsedCanonicalJsonBytes(input: unknown, bytes: Uint8Array): void {
  writeMeasuredBytes(input, bytes);
}

function writeMeasuredBytes(input: unknown, bytes: Uint8Array, unescaped?: ReadonlyMap<number, string>): void {
  let offset = 0;
  const complete = writeParsedChunks(input, chunk => {
    const { read, written } = encoder.encodeInto(chunk, bytes.subarray(offset));
    offset += written;
    return read === chunk.length;
  }, undefined, unescaped);
  if (!complete || offset !== bytes.length) throw new RangeError('Canonical JSON length changed');
}

// Index mandatory JSON escapes by ASCII code without allocating a character
// for every match. JSON.stringify owns the canonical escape spelling.
const stringEscapes = Array.from({ length: 128 }, (_, code) => {
  const character = String.fromCharCode(code);
  return needsEscape.test(character) ? JSON.stringify(character).slice(1, -1) : undefined;
});

// Only selects a comparison: both verify every code unit and escape spelling.
const denseRunLength = 16;
const denseAfterShortRuns = 8;
const sparseRunLength = 64;

type PreviousBody = Readonly<{ value: string; length: number }>;

/**
 * One verified document's large string values in wire order. Keep no wire
 * text or buffers. An index belongs to the projection that can reuse it.
 */
export class CanonicalJsonTextIndex {
  readonly #byPrefix = new Map<string, PreviousBody[]>();
  #indexedLength = 0;

  static parse(text: string, previous?: CanonicalJsonTextIndex) {
    const verified = new Map<number, PreviousBody>();
    const raw: unknown = previous ? previous.#parse(text, verified) : JSON.parse(text);
    return {
      raw,
      matches(value: unknown, current?: CanonicalJsonTextIndex) {
        if (current) {
          current.#byPrefix.clear();
          current.#indexedLength = 0;
        }
        return matchParsedText(value, text, verified, current && ((body, start, end) => {
          // Only string-valued object members are candidates. Derive the
          // key from a small copy, never a slice retaining the source text.
          if (text[start - 2] !== ':') return;
          const prefix = JSON.stringify(body.slice(0, 32)).slice(1, 25);
          const bucket = current.#byPrefix.get(prefix) ?? [];
          current.#indexedLength += end - start;
          bucket.push({ value: body, length: end - start });
          current.#byPrefix.set(prefix, bucket);
        }));
      },
    };
  }

  #parse(text: string, verified: Map<number, PreviousBody>): unknown {
    // A reviver walks every metadata field. On a large collection of small
    // entries that costs more than it saves. Keep the native path there.
    if (this.#indexedLength * 2 < text.length) return JSON.parse(text);
    const positions = new Map<string, number>();
    const pieces: string[] = [];
    const reused: string[] = [];
    let cursor = 0;
    for (let start = text.indexOf('":"'); start >= 0; start = text.indexOf('":"', start)) {
      start += 3;
      const prefix = text.slice(start, start + 24);
      const bucket = this.#byPrefix.get(prefix);
      if (!bucket) continue;
      const index = positions.get(prefix) ?? 0;
      const body = bucket[index];
      if (!body) continue;
      positions.set(prefix, index + 1);
      const end = start + body.length;
      if (text[end] !== '"') continue;
      // With the same canonical length an escape cannot be replaced by a
      // literal control character. A changed token stays in the native parse.
      const matches = body.length === body.value.length
        ? text.slice(start, end) === body.value
        : matchesCanonicalJsonText(body.value, text.slice(start - 1, end + 1));
      if (!matches) continue;
      // A lone surrogate cannot occur in admitted canonical JSON. Use an
      // index because JSON.parse visits integer keys in numeric order.
      pieces.push(text.slice(cursor, start), '\ud800', String(reused.length));
      verified.set(start, body);
      reused.push(body.value);
      cursor = end;
      start = end + 1;
    }
    if (!reused.length) return JSON.parse(text);
    pieces.push(text.slice(cursor));
    const compact = pieces.join('');
    // Never interpret an input escape as one of our private markers. A
    // literal lone surrogate cannot come from fatal UTF-8 decoding.
    if (compact.includes('\\ud800') || compact.includes('\\uD800')) {
      verified.clear();
      return JSON.parse(text);
    }
    return JSON.parse(compact, (_key, value: unknown) => (
      typeof value === 'string' && value.charCodeAt(0) === 0xd800 && value.charCodeAt(1) >= 48 && value.charCodeAt(1) <= 57
        ? reused[Number(value.slice(1))]
        : value
    ));
  }
}

/** Compare schema output with the text already accepted by JSON.parse. */
export function matchesCanonicalJsonText(input: unknown, text: string): boolean {
  return matchParsedText(input, text);
}

function matchParsedText(
  input: unknown,
  text: string,
  verified?: ReadonlyMap<number, PreviousBody>,
  onLongString?: (value: string, start: number, end: number) => void,
): boolean {
  let offset = 0;
  let nextEscape = -1;

  function match(chunk: string): boolean {
    const end = offset + chunk.length;
    if (text.slice(offset, end) !== chunk) return false;
    offset = end;
    return true;
  }

  function matchStringBody(value: string): boolean {
    // JSON.parse ruled out literal control characters. A raw span may not cross
    // a closing quote. Cache the next backslash across adjacent long strings.
    const start = offset;
    const matched = verified?.get(start);
    if (matched && matched.value === value) {
      offset += matched.length;
      onLongString?.(value, start, offset);
      return true;
    }
    let shortRuns = 0;
    for (let pos = 0; pos < value.length;) {
      if (shortRuns === denseAfterShortRuns) {
        pos = matchDenseRun(value, pos);
        if (pos < 0) return false;
        shortRuns = 0;
        continue;
      }
      if (nextEscape < offset) {
        nextEscape = text.indexOf('\\', offset);
        if (nextEscape < 0) nextEscape = text.length;
      }
      const length = Math.min(nextEscape - offset, value.length - pos);
      if (length < 64) {
        // Avoid two temporary slices per short run in escape-heavy text.
        for (let i = 0; i < length; i++) {
          const code = value.charCodeAt(pos + i);
          if (code === 34 || code !== text.charCodeAt(offset++)) return false;
        }
      } else {
        const part = value.slice(pos, pos + length);
        if (part.includes('"') || !match(part)) return false;
      }
      pos += length;
      shortRuns = length < denseRunLength ? shortRuns + 1 : 0;
      if (pos === value.length) break;
      const escape = stringEscapes[value.charCodeAt(pos++)];
      if (!escape) return false;
      // The backslash was located above. Most escapes have one remaining character.
      if (escape.length === 2) {
        if (text.charCodeAt(offset + 1) !== escape.charCodeAt(1)) return false;
      } else if (!text.startsWith(escape, offset)) return false;
      offset += escape.length;
    }
    onLongString?.(value, start, offset);
    return true;
  }

  // Where escapes are frequent, such as alternating line breaks and CJK text,
  // walk both strings unit by unit instead of searching for every backslash.
  // Return to the search after a long literal run. Returns the next position
  // in the value, or -1 on a mismatch.
  function matchDenseRun(value: string, pos: number): number {
    for (let literal = 0; pos < value.length; pos++) {
      const code = value.charCodeAt(pos);
      if (code >= 0x20 && code !== 34 && code !== 92) {
        if (text.charCodeAt(offset++) !== code) return -1;
        if (++literal === sparseRunLength) return pos + 1;
        continue;
      }
      literal = 0;
      const escape = stringEscapes[code]!;
      if (escape.length === 2
        ? text.charCodeAt(offset) !== 92 || text.charCodeAt(offset + 1) !== escape.charCodeAt(1)
        : !text.startsWith(escape, offset)) return -1;
      offset += escape.length;
    }
    return pos;
  }

  return writeParsedChunks(input, match, matchStringBody) && offset === text.length;
}

/** Only for already admitted JSON. Avoid repeating descriptor and Unicode checks for every subtree. */
export function sameParsedJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.hasOwn(right, key) && sameParsedJson(Reflect.get(left, key), Reflect.get(right, key)));
}

function compareValidatedLeft(
  left: unknown, right: unknown, state: Traversal, leftSizes: WeakMap<object, number>,
): boolean {
  if (typeof right !== 'object' || right === null) {
    assertPrimitive(right);
    return left === right;
  }
  if (left === right && leftSizes.has(right)) return true;
  if (typeof left !== 'object' || left === null || Array.isArray(left) !== Array.isArray(right)) {
    measure(right, state, leftSizes, false);
    return false;
  }
  let equal = true;
  const count = visitMembers(right, state, (key, value) => {
    // Even after a mismatch every remaining value on the right has to pass validation.
    if (equal) {
      const expected: unknown = Object.getOwnPropertyDescriptor(left, key)?.value;
      equal = compareValidatedLeft(expected, value, state, leftSizes);
    } else {
      measure(value, state, leftSizes, false);
    }
  });
  leftSizes.set(right, count);
  return equal && count === leftSizes.get(left);
}

/** Compare by canonical bytes, throwing on either malformed input without building either serialization. */
export function canonicalJsonEquals(left: unknown, right: unknown): boolean {
  const state = traversal();
  const sizes = new WeakMap<object, number>();
  measure(left, state, sizes, false);
  return left === right || compareValidatedLeft(left, right, state, sizes);
}

/** Like `canonicalJsonEquals`, returning `false` instead of throwing when either input is not strict JSON. */
export function safeCanonicalJsonEquals(left: unknown, right: unknown): boolean {
  try {
    return canonicalJsonEquals(left, right);
  } catch {
    return false;
  }
}
