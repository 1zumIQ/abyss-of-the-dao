import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { characterScriptSynchronizationSchema } from '@daoyuan/domain/tavern/apply-status';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import * as z from 'zod';

import { workshopTavernCharacterIdSchema } from '../domain';
import { isHostRecord } from '../host-operations/values';

const characterTarget = z.object({
  sessionIndex: z.union([z.string(), z.number().finite()]),
  avatar: z.string().min(1),
});
const captureTarget = characterTarget.extend({ avatar: workshopTavernCharacterIdSchema });
const capturedItems = z.array(z.unknown()).max(WORKSHOP_TAVERN_READ_LIMITS.entries);
export const characterRegexCaptureSchema = z.object({
  target: captureTarget,
  // Every stored item, including the unusable ones.
  rawRegexes: capturedItems,
});
export type CharacterRegexCapture = ReadonlyData<z.output<typeof characterRegexCaptureSchema>>;

const scriptCapture = z.object({
  target: captureTarget,
  rawTrees: capturedItems,
  // IDs Helper's global and preset collections already use.
  hostScriptIds: z.array(z.string()).max(WORKSHOP_TAVERN_READ_LIMITS.entries * 2),
  hostScriptIdsComplete: z.boolean(),
  synchronized: z.boolean().optional(),
  synchronization: characterScriptSynchronizationSchema.optional(),
  // False if Helper keys scripts by display name and another card shares it.
  helperIdentifiesCharacter: z.boolean().optional(),
  // A merge into entry-list settings would lose the character's variables.
  containerWritable: z.boolean(),
  // Only requested during recovery, when Helper may not yet run the stored collection.
  activeMatchesStored: z.boolean().optional(),
});
export type CharacterScriptCapture = ReadonlyData<z.output<typeof scriptCapture>>;

/** A card's Regex switch as the owner bridge reads it from the stored card. */
export const characterRegexSwitchSchema = z.strictObject({
  id: z.string().max(WORKSHOP_CONTENT_LIMITS.name),
  scriptName: z.string().max(WORKSHOP_CONTENT_LIMITS.name),
  enabled: z.boolean(),
});
export type CharacterRegexSwitch = ReadonlyData<z.output<typeof characterRegexSwitchSchema>>;

// An older bridge omits some flags. Unrecognized diagnostic evidence can be dropped.
export const characterScriptCaptureSchema = scriptCapture.extend({
  hostScriptIdsComplete: scriptCapture.shape.hostScriptIdsComplete.default(true),
  synchronized: scriptCapture.shape.synchronized.default(true),
  synchronization: scriptCapture.shape.synchronization.catch(undefined),
  containerWritable: scriptCapture.shape.containerWritable.optional(),
});

// Keep host fields and the expected collection opaque for the owner's exact persistence checks.
const hostFields = z.custom<Readonly<Record<string, unknown>>>(isHostRecord);
const expectedCollection = z.custom<readonly unknown[]>(Array.isArray);
const regexTarget = z.object({ id: z.string(), scriptName: z.string(), expected: hostFields });
const regexUpdate = regexTarget.extend({
  expected: hostFields.nullable(),
  expectedScriptName: z.string().nullable(),
  mode: z.enum(['merge', 'replace']),
  fields: hostFields,
}).refine(({ id, scriptName, expected, expectedScriptName, fields }) => (
  (expected === null) === (expectedScriptName === null)
  && (!('id' in fields) || fields.id === id)
  && (!('scriptName' in fields) || fields.scriptName === scriptName)
));

function distinctIds(ids: readonly string[]): boolean {
  return new Set(ids).size === ids.length;
}

export const characterRegexMutationSchema = z.object({
  target: characterTarget,
  expectedRawRegexes: expectedCollection,
  removals: z.array(regexTarget),
  updates: z.array(regexUpdate),
  managedOrderIds: z.array(z.string()).refine(distinctIds),
}).refine(({ removals, updates }) => distinctIds([...removals, ...updates].map(({ id }) => id)));
export type CharacterRegexMutation = ReadonlyData<z.output<typeof characterRegexMutationSchema>>;

const scriptId = z.string().min(1);
export const characterScriptMutationSchema = z.object({
  target: characterTarget,
  expectedRawTrees: expectedCollection,
  removals: z.array(scriptId),
  updates: z.array(z.discriminatedUnion('mode', [
    z.object({ id: scriptId, mode: z.literal('enabled'), enabled: z.boolean() }),
    z.object({ id: scriptId, mode: z.literal('replace'), existing: z.boolean(), fields: hostFields })
      .refine(({ id, fields }) => fields.type === 'script' && fields.id === id),
  ])),
}).refine(({ removals, updates }) => distinctIds([...removals, ...updates.map(({ id }) => id)]));
export type CharacterScriptMutation = ReadonlyData<z.output<typeof characterScriptMutationSchema>>;
