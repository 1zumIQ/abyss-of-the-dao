import type { WorkshopControlledBody } from '@daoyuan/domain/entry-content';
import type { WorkshopInstallableEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { isRecord } from '@daoyuan/previewer/domain/bounded-json';

/** One controlled field of the bounded entry detail. */
export type PreviewerContentField = Readonly<{
  key: string;
  fieldId: {
    [K in WorkshopInstallableEntryKind]: `${K extends 'character' ? 'character.worldbook' : K}.${keyof WorkshopControlledBody<K> & string}`
  }[WorkshopInstallableEntryKind];
}>;

export function pickFields<Value extends Readonly<Record<string, unknown>>, Key extends keyof Value & string>(
  value: Value,
  keys: Readonly<Record<Key, true>>,
): Pick<Value, Key> {
  return Object.fromEntries(Object.keys(keys).map(key => [key, value[key]])) as Pick<Value, Key>;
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
export function contentFields<Kind extends WorkshopInstallableEntryKind>(
  kind: Kind,
  keys: Readonly<Record<keyof WorkshopControlledBody<Kind>, true>>,
): readonly PreviewerContentField[] {
  const prefix = kind === 'character' ? 'character.worldbook' : kind;
  return Object.freeze(Object.keys(keys).map(key => Object.freeze({
    key,
    fieldId: `${prefix}.${key}` as PreviewerContentField['fieldId'],
  })));
}
