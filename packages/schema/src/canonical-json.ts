import canonicalizePackage from 'canonicalize';
import { isWellFormedUnicode } from '@daoyuan/schema/text';

type Canonicalize = (input: unknown) => string | undefined;

const NON_JSON_INPUT_MESSAGE = 'Value cannot be represented as canonical JSON';
const functionToString = Function.prototype.toString;
const intrinsicConstructorSources = Object.freeze({
  Array: functionToString.call(Array),
  Object: functionToString.call(Object),
});

function resolveCanonicalize(candidate: unknown): Canonicalize {
  let current = candidate;
  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current === 'function') return current as Canonicalize;
    if (typeof current !== 'object' || current === null || !('default' in current)) break;
    current = current.default;
  }
  throw new TypeError('canonicalize package does not expose its RFC 8785 serializer');
}

function rejectNonJsonInput(reason: string): never {
  throw new TypeError(`${NON_JSON_INPUT_MESSAGE}: ${reason}`);
}

type JsonTraversal = Readonly<{
  active: WeakSet<object>;
  complete: WeakSet<object>;
}>;

function assertJsonDataProperty(
  descriptor: PropertyDescriptor | undefined,
  traversal: JsonTraversal,
): void {
  if (!descriptor || !('value' in descriptor)) {
    rejectNonJsonInput('accessor properties are not JSON values');
  }
  assertStrictJsonValue(descriptor.value, traversal);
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

function hasIntrinsicPrototype(
  input: object,
  constructorName: 'Array' | 'Object',
): boolean {
  const prototype: unknown = Object.getPrototypeOf(input);
  if (prototype === null) return constructorName === 'Object';
  if (constructorName === 'Object') return isPlainObjectPrototype(prototype);
  if (
    typeof prototype !== 'object'
    || !Array.isArray(prototype)
    || Object.getOwnPropertyDescriptor(prototype, 'toJSON') !== undefined
    || !hasConstructorBackReference(prototype, 'Array')
  ) {
    return false;
  }
  return isPlainObjectPrototype(Object.getPrototypeOf(prototype));
}

/**
 * Whether an object is a plain JSON object: a null or intrinsic `Object`
 * prototype from any realm, so values cloned across a frame boundary qualify
 * while class instances and custom serialization hooks do not.
 */
export function isPlainJsonObject(input: object): boolean {
  return hasIntrinsicPrototype(input, 'Object');
}

function assertStrictJsonArray(input: readonly unknown[], traversal: JsonTraversal): void {
  if (!hasIntrinsicPrototype(input, 'Array')) {
    rejectNonJsonInput('array subclasses are not JSON values');
  }

  const keys = Reflect.ownKeys(input);
  if (keys.some((key) => typeof key === 'symbol')) {
    rejectNonJsonInput('symbol-keyed properties are not JSON values');
  }
  if (keys.length !== input.length + 1) {
    rejectNonJsonInput('sparse arrays and custom array properties are not JSON values');
  }

  for (let index = 0; index < input.length; index += 1) {
    assertJsonDataProperty(
      Object.getOwnPropertyDescriptor(input, String(index)),
      traversal,
    );
  }
}

function assertStrictJsonObject(
  input: Readonly<Record<string, unknown>>,
  traversal: JsonTraversal,
): void {
  if (!hasIntrinsicPrototype(input, 'Object')) {
    rejectNonJsonInput('class instances and exotic objects are not JSON values');
  }

  for (const key of Reflect.ownKeys(input)) {
    if (typeof key === 'symbol') {
      rejectNonJsonInput('symbol-keyed properties are not JSON values');
    }
    if (!isWellFormedUnicode(key)) {
      throw new TypeError('JCS input contains an unpaired Unicode surrogate in a key');
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor?.enumerable) {
      rejectNonJsonInput('non-enumerable properties are not JSON values');
    }
    assertJsonDataProperty(descriptor, traversal);
  }
}

function assertStrictJsonValue(
  input: unknown,
  traversal: JsonTraversal = {
    active: new WeakSet<object>(),
    complete: new WeakSet<object>(),
  },
): void {
  if (input === null || typeof input === 'boolean') return;
  if (typeof input === 'string') {
    if (!isWellFormedUnicode(input)) {
      throw new TypeError('JCS input contains an unpaired Unicode surrogate');
    }
    return;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      rejectNonJsonInput('non-finite numbers are not JSON values');
    }
    return;
  }
  if (typeof input !== 'object') {
    rejectNonJsonInput(`${typeof input} is not a JSON value`);
  }
  if (traversal.active.has(input)) {
    rejectNonJsonInput('circular references are not JSON values');
  }
  if (traversal.complete.has(input)) return;

  traversal.active.add(input);
  try {
    if (Array.isArray(input)) {
      assertStrictJsonArray(input, traversal);
    } else {
      assertStrictJsonObject(input as Readonly<Record<string, unknown>>, traversal);
    }
  } finally {
    traversal.active.delete(input);
  }
  traversal.complete.add(input);
}

/** Throws, as `canonicalizeJson` does, unless the value is strict JSON. */
export function assertStrictJson(input: unknown): void {
  assertStrictJsonValue(input);
}

const canonicalize = resolveCanonicalize(canonicalizePackage);

/** RFC 8785 with strict JSON and I-JSON Unicode validation at the input boundary. */
export function canonicalizeJson(input: unknown): string {
  assertStrictJsonValue(input);
  // The input check already covers the JSON data model and rejects hooks or
  // accessors. Serialize that tree directly; reparsing the emitted JSON only
  // repeats validation and allocates complete copies of large documents.
  const serialized = canonicalize(input);
  if (serialized === undefined) rejectNonJsonInput('input is outside the JSON data model');
  return serialized;
}

export function requireCanonicalJson(input: unknown): string {
  return canonicalizeJson(input);
}

function utf8ByteLength(text: string): number {
  let byteLength = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit < 0x80) byteLength += 1;
    else if (unit < 0x800) byteLength += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff) {
      // Strict JSON strings are well formed, so a high surrogate starts a pair.
      byteLength += 4;
      index += 1;
    } else byteLength += 3;
  }
  return byteLength;
}

function serializedByteLength(input: unknown): number {
  // RFC 8785 serializes primitives and member names as JSON.stringify does.
  if (input === null || typeof input !== 'object') {
    return utf8ByteLength(JSON.stringify(input));
  }
  if (Array.isArray(input)) {
    let byteLength = input.length === 0 ? 2 : input.length + 1;
    for (const item of input) byteLength += serializedByteLength(item);
    return byteLength;
  }
  const record = input as Readonly<Record<string, unknown>>;
  const keys = Object.keys(record);
  let byteLength = keys.length === 0 ? 2 : keys.length + 1;
  for (const key of keys) {
    byteLength += utf8ByteLength(JSON.stringify(key)) + 1 + serializedByteLength(record[key]);
  }
  return byteLength;
}

/**
 * The UTF-8 byte length of the value's RFC 8785 serialization, counted without
 * building it. A value that is not strict JSON throws, as in `canonicalizeJson`.
 */
export function canonicalJsonByteLength(input: unknown): number {
  assertStrictJsonValue(input);
  return serializedByteLength(input);
}

function sameStrictJsonValue(left: unknown, right: unknown): boolean {
  // RFC 8785 serializes equal finite numbers, including -0 and 0, identically.
  if (left === right) return true;
  if (
    typeof left !== 'object' || left === null
    || typeof right !== 'object' || right === null
    || Array.isArray(left) !== Array.isArray(right)
  ) {
    return false;
  }
  if (Array.isArray(left)) {
    const items = right as readonly unknown[];
    if (left.length !== items.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!sameStrictJsonValue(left[index], items[index])) return false;
    }
    return true;
  }
  const leftRecord = left as Readonly<Record<string, unknown>>;
  const rightRecord = right as Readonly<Record<string, unknown>>;
  const keys = Object.keys(leftRecord);
  if (keys.length !== Object.keys(rightRecord).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(rightRecord, key)
      || !sameStrictJsonValue(leftRecord[key], rightRecord[key])) return false;
  }
  return true;
}

/**
 * Compares two values by their RFC 8785 serialization, without building it.
 * A value that is not strict JSON throws, as in `canonicalizeJson`, instead of
 * reading as a mismatch: a caller that skips a write on equality would
 * otherwise treat malformed state as a change to apply.
 */
export function canonicalJsonEquals(left: unknown, right: unknown): boolean {
  assertStrictJsonValue(left);
  assertStrictJsonValue(right);
  return sameStrictJsonValue(left, right);
}
