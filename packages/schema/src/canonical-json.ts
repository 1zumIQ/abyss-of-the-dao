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
  assertJsonValue(descriptor.value, traversal);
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

function assertJsonValue(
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

const canonicalize = resolveCanonicalize(canonicalizePackage);

/** Validates the strict JCS input model without allocating its serialization. */
export function assertStrictJsonValue(input: unknown): void {
  assertJsonValue(input);
}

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

/**
 * Compares two values by their RFC 8785 serialization. A value that is not
 * strict JSON throws, as in `canonicalizeJson`, instead of reading as a
 * mismatch: a caller that skips a write on equality would otherwise treat
 * malformed state as a change to apply.
 */
export function canonicalJsonEquals(left: unknown, right: unknown): boolean {
  // Validate both entire trees even when an early member differs. Equality
  // must not hide a malformed value, invoke a hook, or allocate two complete
  // serializations of a multi-megabyte publication.
  assertStrictJsonValue(left);
  assertStrictJsonValue(right);
  return equalJsonValues(left, right);
}

function equalJsonValues(left: unknown, right: unknown): boolean {
  // JCS spells both negative and positive zero as 0.
  if (left === right) return true;
  if (typeof left !== 'object' || left === null
    || typeof right !== 'object' || right === null) return false;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length
      && left.every((value, index) => equalJsonValues(value, right[index]));
  }
  if (Array.isArray(right)) return false;
  const keys = Object.keys(left);
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  return keys.length === Object.keys(right).length
    && keys.every((key) => Object.hasOwn(right, key)
      && equalJsonValues(leftRecord[key], rightRecord[key]));
}
