import { z } from 'zod';
import {
  workshopContentKeywordsSchema,
  workshopContentNameSchema,
  workshopContentTextSchema,
} from '@daoyuan/domain/dymod/content-text';

import {
  boundedIdentifierSchema,
  finiteSafeNumberSchema,
  lowercaseUuidV4Schema,
} from './host-primitives';

// Host-ABI character Regex schemas, composed by the snapshot, observable and
// installation lineages in contracts.ts.

export const workshopTavernRegexSchemaV1 = z.strictObject({
  id: lowercaseUuidV4Schema,
  scriptName: workshopContentNameSchema,
  enabled: z.boolean(),
  findRegex: workshopContentTextSchema,
  replaceString: workshopContentTextSchema,
  trimStrings: workshopContentKeywordsSchema,
  source: z.strictObject({
    userInput: z.boolean(),
    aiOutput: z.boolean(),
    slashCommand: z.boolean(),
    worldInfo: z.boolean(),
    reasoning: z.boolean(),
  }),
  destination: z.strictObject({
    display: z.boolean(),
    prompt: z.boolean(),
  }),
  runOnEdit: z.boolean(),
  minDepth: z.number().int().safe().nullable(),
  maxDepth: z.number().int().safe().nullable(),
});

/** Current Regex write contract; the shipped V1 shape remains unchanged. */
export const workshopTavernRegexSchemaV2 =
  workshopTavernRegexSchemaV1.extend({
    substituteRegex: z.number().int().min(0).max(2),
  });

/**
 * How SillyTavern reads a stored Regex switch: its engine skips a script whose
 * `disabled` is truthy, so any other value, including none, runs it. Every
 * reader of a stored Regex uses this, whatever its source.
 */
export function workshopTavernRegexEnabledFromDisabled(disabled: unknown): boolean {
  return !disabled;
}

/**
 * Character snapshots observe host-compatible identities and numeric behavior.
 * NaN is intentionally rejected here and normalized at the SillyTavern owner.
 */
export const workshopTavernObservedRegexSchemaV1 =
  workshopTavernRegexSchemaV1.extend({
    id: boundedIdentifierSchema,
    findRegex: workshopContentTextSchema,
    replaceString: workshopContentTextSchema,
    trimStrings: workshopContentKeywordsSchema,
    substituteRegex: z.number().int().min(0).max(2).default(0),
    minDepth: finiteSafeNumberSchema.nullable(),
    maxDepth: finiteSafeNumberSchema.nullable(),
  });
