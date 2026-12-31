import * as z from 'zod';

type JsonValue = z.infer<ReturnType<typeof z.json>>;
type JsonPath = (string | number)[];
const MAX_JSON_DEPTH = 64;
const MAX_MEMORY_JSON_ISSUES = 5;
const MEMORY_JSON_DIAGNOSTIC = Symbol('memory-json-diagnostic');
const INVALID = Symbol('invalid');
const OMITTED = Symbol('omitted');
type Normalized = JsonValue | typeof INVALID | typeof OMITTED;

// Date#toJSON uses numeric coercion and the instance's toISOString. Native
// methods from another window have the same source but different identities.
const dateJsonMethods = (['toJSON', Symbol.toPrimitive, 'valueOf', 'toISOString'] as const)
  .map((key) => [key, Function.prototype.toString.call(Date.prototype[key])] as const);

function dateTime(value: object): number | undefined {
  // The intrinsic checks the Date slot across realms. Invalid Date.toJSON() would return null.
  try { return Date.prototype.getTime.call(value); }
  catch {
    // The method throws for anything that is not a Date, which is the answer.
    return undefined;
  }
}

function usesNativeDateSerialization(value: object): boolean {
  return dateJsonMethods.every(([method, source]) => {
    if (Object.hasOwn(value, method)) return false;
    const implementation: unknown = Reflect.get(value, method);
    return typeof implementation === 'function' && Function.prototype.toString.call(implementation) === source;
  });
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === null || (Object.getPrototypeOf(proto) === null && Object.hasOwn(proto, 'isPrototypeOf')
    && Object.prototype.toString.call(value) === '[object Object]');
}

const diagnosticTypes = new Set([
  'string', 'number', 'int', 'boolean', 'bigint', 'symbol', 'undefined', 'null', 'never', 'void', 'date',
  'array', 'object', 'tuple', 'record', 'map', 'set', 'file', 'nonoptional', 'nan', 'function',
  'NaN', 'Infinity', '-Infinity', 'Invalid Date', 'Date', 'Map', 'Set', 'RegExp', 'Error', 'Promise',
  'String', 'Number', 'Boolean', 'BigInt', 'Symbol', 'QuickReplyConfig', 'QuickReplySetLink', 'HTMLElement', 'HTMLDivElement',
]);
export function diagnosticTypeName(value: unknown, fallback = 'unknown'): string {
  if (value === 'Object') return 'object';
  if (value === 'Array') return 'array';
  return typeof value === 'string' && diagnosticTypes.has(value) ? value : fallback;
}

/** Describe a live host input without retaining it or invoking its constructor getter. */
export function hostValueType(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  if (typeof value !== 'object') return typeof value;
  try {
    if (Array.isArray(value)) return 'array';
    const proto = Object.getPrototypeOf(value) as object | null;
    const ctor: unknown = proto && Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
    const name: unknown = typeof ctor === 'function' && Object.getOwnPropertyDescriptor(ctor, 'name')?.value;
    return diagnosticTypeName(name, 'object');
  } catch {
    // A host proxy that hides its type is still an object.
    return 'object';
  }
}

export function readOpeningMemoryJsonDiagnostic(issue: z.core.$ZodIssueCustom): string | null {
  const params: unknown = issue.params;
  if (typeof params !== 'object' || params === null || !(MEMORY_JSON_DIAGNOSTIC in params)) return null;
  const summary = params[MEMORY_JSON_DIAGNOSTIC];
  return typeof summary === 'string' ? summary : null;
}

function normalizeMemoryJson(input: unknown, ctx: z.RefinementCtx, serializers: 'host' | 'native-date'): JsonValue {
  const seen = new Set<object>();
  let issueCount = 0;
  function invalid(path: JsonPath, message: string): typeof INVALID {
    ctx.addIssue({ code: 'custom', path, message, params: { [MEMORY_JSON_DIAGNOSTIC]: message } });
    issueCount += 1;
    return INVALID;
  }
  function normalizeValue(value: unknown, key: string, path: JsonPath, allowToJson = true): Normalized {
    if (path.length > MAX_JSON_DEPTH) return invalid(path, 'Maximum JSON nesting depth exceeded');
    if (value === undefined) return OMITTED;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) return value;
      return invalid(path, `Invalid input: expected finite number, received ${Number.isNaN(value) ? 'NaN' : 'non-finite number'}`);
    }
    if (typeof value !== 'object') return invalid(path, `Invalid input: expected JSON value, received ${typeof value}`);
    if (seen.has(value)) return invalid(path, 'Cyclic structure is not valid JSON');
    seen.add(value);
    try {
      const isArray = Array.isArray(value);
      const plain = !isArray && isPlainObject(value);
      const timestamp = isArray || plain ? undefined : dateTime(value);
      if (timestamp !== undefined && !Number.isFinite(timestamp)) {
        return invalid(path, 'Invalid input: expected valid Date, received Invalid Date');
      }
      if (allowToJson) {
        if (serializers === 'native-date' && timestamp !== undefined) {
          if (usesNativeDateSerialization(value)) return Date.prototype.toISOString.call(value);
          return invalid(path, 'Invalid input: expected native Date, received Date with custom serialization');
        }
        const toJson: unknown = Reflect.get(value, 'toJSON');
        if (typeof toJson === 'function') {
          if (serializers === 'native-date') {
            return invalid(path, `Invalid input: expected JSON value, received ${hostValueType(value)} with custom serialization`);
          }
          let serialized: unknown;
          try { serialized = Reflect.apply(toJson as (key: string) => unknown, value, [key]); }
          catch { return invalid(path, `toJSON() threw on ${hostValueType(value)}`); }
          // JSON calls the hook once per property. Its result's children get their own hooks.
          if (serialized !== value) return normalizeValue(serialized, key, path, false);
        }
      }
      const child = (property: string | number): Normalized => {
        const childPath = [...path, property];
        let item: unknown;
        try { item = Reflect.get(value, property); }
        catch { return invalid(childPath, `Property getter threw on ${hostValueType(value)}`); }
        return normalizeValue(item, String(property), childPath);
      };
      if (isArray) {
        const array: JsonValue[] = [];
        const length = value.length;
        for (let i = 0; i < length && issueCount < MAX_MEMORY_JSON_ISSUES; i += 1) {
          const item = child(i);
          if (item !== INVALID) array.push(item === OMITTED ? null : item);
        }
        return array;
      }
      if (!plain) return invalid(path, `Invalid input: expected JSON value, received ${hostValueType(value)}`);
      const object: Record<string, JsonValue> = {};
      for (const property of Object.keys(value)) {
        if (issueCount >= MAX_MEMORY_JSON_ISSUES) break;
        const item = child(property);
        if (item !== INVALID && item !== OMITTED) {
          Object.defineProperty(object, property, { value: item, enumerable: true, configurable: true, writable: true });
        }
      }
      return object;
    } catch {
      return invalid(path, `Could not read properties of ${hostValueType(value)}`);
    } finally {
      seen.delete(value);
    }
  }

  const result = normalizeValue(input, '', []);
  if (result === OMITTED) {
    invalid([], 'Invalid input: expected JSON value, received undefined');
    return z.NEVER;
  }
  return issueCount > 0 || result === INVALID ? z.NEVER : result;
}

/** Project chat metadata as the host saves it, including native Quick Reply links. */
export const openingMemoryJsonSchema = z.unknown().transform((input, ctx) => normalizeMemoryJson(input, ctx, 'host'));

/** Chat messages use native Date timestamps and plain JSON. */
export const openingMemoryMessageJsonSchema = z.unknown().transform((input, ctx) => normalizeMemoryJson(input, ctx, 'native-date'));
