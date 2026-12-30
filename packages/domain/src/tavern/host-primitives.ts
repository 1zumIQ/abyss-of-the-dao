import * as z from 'zod';
import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';

import { WORKSHOP_TAVERN_IDENTIFIER_MAX_LENGTH } from './read-limits';

/**
 * One installation's release and entry closure, shared by the Tavern host and
 * the Workshop browser preview. `packages` bounds the installed set, an apply
 * plan's source/target, the selected components, and the plan evidence alike;
 * `entries` bounds one plan's logical entry closure. The preview derives its
 * client profile from these two values instead of carrying its own numbers, so
 * a previewable closure is always appliable. Raising either only widens what a
 * reader admits. Closure counts come from the shared content limits, which also
 * own the per-field capacities, so Tavern installability and writes use exactly the
 * constraints authoring validation, observations and the runtime index use.
 * `artifactAggregateBytes` keeps eight maximal artifacts (`WORKSHOP_DYMOD_LIMITS`)
 * and is released to Scripts before a writer can produce them; see the script
 * capacity budgets in `docs/compose/spec/workshop-content-capacities.md`.
 */
export const WORKSHOP_TAVERN_PROTOCOL_LIMITS = Object.freeze({
  artifactAggregateBytes: 160 * 1_024 * 1_024,
  registryDescriptorBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registryIndexBytes: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  diagnostics: 256,
  entries: WORKSHOP_CONTENT_LIMITS.entries,
  identifier: WORKSHOP_TAVERN_IDENTIFIER_MAX_LENGTH,
  packages: WORKSHOP_CONTENT_LIMITS.packages,
} as const);

/**
 * Installation maintenance vocabulary: inspecting every Workshop managed
 * Worldbook and repairing the current card's ownership. `contracts.ts`
 * composes these values into frame v2 and host v9; nothing here is persisted.
 * Raw control Envelopes, installation IDs, character IDs and entry UIDs never
 * cross the iframe: a record is named by an opaque handle that only the
 * inspection which issued it can resolve, and by a bounded display name.
 */
export const WORKSHOP_TAVERN_MAINTENANCE_LIMITS = Object.freeze({
  /** Records one inspection lists; the rest are counted. */
  records: 256,
  /** Repairs one prepared plan may carry. */
  repairs: 64,
  /** Cards counted as linking one book; the character-link read is bounded alike. */
  linkingCards: 1_024,
  /** Code points of a Worldbook or card display name. */
  displayName: 80,
} as const);

const repairCountSchema = z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.repairs);

export const workshopTavernMaintenanceSummarySchemaV1 = z.strictObject({
  bind: repairCountSchema,
  unbind: repairCountSchema,
  detach: repairCountSchema,
  delete: repairCountSchema,
});

// Value schemas shared by the host lineages and their per-kind modules.
export const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  'Expected a lowercase UUIDv4',
);
export const boundedIdentifierSchema = z.string()
  .min(1)
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier)
  .refine(
    (value) => value === value.trim() && !/[\p{Cc}\p{Cs}]/u.test(value),
    'Expected a trimmed identifier without control characters',
  );
export const positiveSafeIntegerSchema = z.number().int().positive().safe();
export const nonNegativeSafeIntegerSchema = z.number().int().nonnegative().safe();
export const nullablePositiveSafeIntegerSchema = positiveSafeIntegerSchema.nullable();
export const finiteSafeNumberSchema = z.number().finite()
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);
const positiveFiniteSafeNumberSchema = finiteSafeNumberSchema.positive();
export const nullablePositiveFiniteSafeNumberSchema =
  positiveFiniteSafeNumberSchema.nullable();

/** Open vocabulary, so a reader keeps the code of a newer writer. */
export const workshopTavernSnapshotNoticeCodeSchema = z.string().max(64).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u);

/** One Registry release coordinate: a package version, not its exact bytes. */
export function workshopTavernReleaseCoordinateKeyV1(
  packageId: string,
  version: string,
): string {
  return `${packageId}\u0000${version}`;
}

export function isNativeRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Native storage accepts values (such as lone surrogates) excluded from snapshot JSON. */
export function sameHostValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameHostValue(value, right[index]));
  }
  if (!isNativeRecord(left) || !isNativeRecord(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key)
    && sameHostValue(left[key], right[key]));
}
