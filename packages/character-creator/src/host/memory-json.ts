import { z } from 'zod';

type JsonValue = z.infer<ReturnType<typeof z.json>>;
type JsonPath = (string | number)[];
const MAX_JSON_DEPTH = 64;
const MAX_MEMORY_JSON_ISSUES = 5;
const MEMORY_JSON_DIAGNOSTIC = Symbol('memory-json-diagnostic');
const INVALID = Symbol('invalid');
const OMITTED = Symbol('omitted');
type Normalized = JsonValue | typeof INVALID | typeof OMITTED;

function isInvalidDate(value: object): boolean {
  // The intrinsic checks the Date slot across realms. Invalid Date.toJSON() would return null.
  try { return !Number.isFinite(Date.prototype.getTime.call(value)); }
  catch { return false; }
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
  } catch { return 'object'; }
}

export function readOpeningMemoryJsonDiagnostic(issue: z.core.$ZodIssueCustom): string | null {
  const params: unknown = issue.params;
  if (typeof params !== 'object' || params === null || !(MEMORY_JSON_DIAGNOSTIC in params)) return null;
  const summary = params[MEMORY_JSON_DIAGNOSTIC];
  return typeof summary === 'string' ? summary : null;
}

/** Project live Tavern values as the host saves them, while reporting unsupported data at its field. */
export const openingMemoryJsonSchema: z.ZodType<JsonValue> = z.unknown().transform((input, ctx): JsonValue => {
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
    if (isInvalidDate(value)) return invalid(path, 'Invalid input: expected valid Date, received Invalid Date');

    seen.add(value);
    try {
      if (allowToJson) {
        const toJson: unknown = Reflect.get(value, 'toJSON');
        if (typeof toJson === 'function') {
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
      if (Array.isArray(value)) {
        const array: JsonValue[] = [];
        const length = value.length;
        for (let i = 0; i < length && issueCount < MAX_MEMORY_JSON_ISSUES; i += 1) {
          const item = child(i);
          if (item !== INVALID) array.push(item === OMITTED ? null : item);
        }
        return array;
      }
      if (!isPlainObject(value)) return invalid(path, `Invalid input: expected JSON value, received ${hostValueType(value)}`);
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
});
