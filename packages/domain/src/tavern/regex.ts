import * as z from 'zod';
import { regexPlacementSchemaV1, type RegexPlacementV1 } from '@daoyuan/domain/entry-content/kind-content';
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

export type WorkshopTavernRegexV1 = z.infer<typeof workshopTavernRegexSchemaV1>;

/** Current Regex write contract; the shipped V1 shape remains unchanged. */
export const workshopTavernRegexSchemaV2 =
  workshopTavernRegexSchemaV1.extend({
    substituteRegex: z.number().int().min(0).max(2),
  });

export type WorkshopTavernRegexV2 = z.infer<typeof workshopTavernRegexSchemaV2>;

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
    substituteRegex: workshopTavernRegexSchemaV2.shape.substituteRegex.default(0),
    minDepth: finiteSafeNumberSchema.nullable(),
    maxDepth: finiteSafeNumberSchema.nullable(),
  });

export type WorkshopTavernObservedRegexV1 = z.infer<typeof workshopTavernObservedRegexSchemaV1>;

type RegexContent = Omit<WorkshopTavernObservedRegexV1, 'id' | 'scriptName' | 'enabled'>;

const sourceByPlacement = {
  1: 'userInput',
  2: 'aiOutput',
  3: 'slashCommand',
  5: 'worldInfo',
  6: 'reasoning',
} as const satisfies Record<RegexPlacementV1, keyof RegexContent['source']>;

const placements = regexPlacementSchemaV1.options.map(option => option.value);

function isTavernRegexPlacement(value: unknown): value is RegexPlacementV1 {
  return typeof value === 'number' && Object.hasOwn(sourceByPlacement, value);
}

/** Host lists may be unordered or repeat a placement. Unknown positions are unreadable. */
export function tavernRegexSource(input: unknown): RegexContent['source'] | null {
  if (!Array.isArray(input)) return null;
  const source = { userInput: false, aiOutput: false, slashCommand: false, worldInfo: false, reasoning: false };
  for (const placement of input) {
    if (!isTavernRegexPlacement(placement)) return null;
    source[sourceByPlacement[placement]] = true;
  }
  return source;
}

/** Native content shared by host writes and card restore. Identity and switches belong to the caller. */
export function tavernRegexCardContent(content: RegexContent) {
  return {
    runOnEdit: content.runOnEdit,
    findRegex: content.findRegex,
    trimStrings: [...content.trimStrings],
    replaceString: content.replaceString,
    placement: placements.filter(placement => content.source[sourceByPlacement[placement]]),
    substituteRegex: content.substituteRegex,
    minDepth: content.minDepth,
    maxDepth: content.maxDepth,
    markdownOnly: content.destination.display,
    promptOnly: content.destination.prompt,
  };
}
