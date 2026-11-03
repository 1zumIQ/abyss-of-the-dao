import type { LocalJsonObject } from '@daoyuan/previewer/domain/bounded-json';
import type { PreviewerContentField } from './behavior';

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isLocalJsonObject(value: unknown): value is LocalJsonObject {
  return isRecord(value);
}

export function pickFields<
  Value extends Readonly<Record<string, unknown>>,
  const Keys extends readonly (keyof Value)[],
>(value: Value, keys: Keys): Pick<Value, Keys[number]> {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<
    Value,
    Keys[number]
  >;
}

/** Selects only release-controlled fields, recursively dropping local extras. */
export function projectControlledFields(raw: unknown, blueprint: unknown): unknown {
  if (!isRecord(blueprint)) return raw;
  if (!isRecord(raw)) return raw;
  return Object.fromEntries(Object.keys(blueprint).map((key) => [
    key,
    projectControlledFields(raw[key], blueprint[key]),
  ]));
}

/** Detail field descriptors of controlled keys, in key order. */
export function contentFields<const Key extends string>(
  prefix: string,
  keys: readonly Key[],
  labels: Readonly<Record<Key, string>>,
): readonly PreviewerContentField[] {
  return Object.freeze(keys.map((key) => Object.freeze({
    key,
    fieldId: `${prefix}.${key}`,
    label: labels[key],
  })));
}
