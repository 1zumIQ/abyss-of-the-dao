import { z } from 'zod';
import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';

/**
 * One installation's release and entry closure, shared by the Tavern host and
 * the Workshop browser preview. `packages` bounds the installed set, an apply
 * plan's source/target, the selected components, and the plan evidence alike;
 * `entries` bounds one plan's logical entry closure. The preview derives its
 * client profile from these two values instead of carrying its own numbers, so
 * a previewable closure is always appliable. Raising either only widens what a
 * reader admits. Closure counts and per-field capacities come from the shared
 * content limits, so Tavern installability and writes use exactly the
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
  identifier: 256,
  keywords: WORKSHOP_CONTENT_LIMITS.keywords,
  keyword: WORKSHOP_CONTENT_LIMITS.keyword,
  name: WORKSHOP_CONTENT_LIMITS.name,
  packages: WORKSHOP_CONTENT_LIMITS.packages,
  snapshotBytes: 16 * 1_024 * 1_024,
  text: WORKSHOP_CONTENT_LIMITS.text,
} as const);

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
