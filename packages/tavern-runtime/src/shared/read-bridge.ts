/** Owner-bridge replies the adapter decodes and the owner's readers produce. A field added here reaches both. */
import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import {
  WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT,
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  workshopTavernFailureDiagnosticSchemaV6,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';
import { boundedIdentifierSchema } from '@daoyuan/domain/tavern/host-primitives';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import * as z from 'zod';

import {
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  workshopTavernCharacterIdSchema,
  workshopTavernWorldbookNameSchema,
} from '../domain';

import { characterRegexSwitchSchema } from './character-bridge';

/**
 * `session` may answer from state the Tavern page already loaded; it serves
 * previews and runtime refreshes. `durable` reads persistence and is required
 * wherever a write is admitted or confirmed.
 */
export type WorkshopTavernReadFreshness = 'session' | 'durable';

/**
 * Bounded owner-bridge request timing attached to a read timeout. Times are
 * offsets from the request's start. A streamed body is `downloading-body`
 * until its last byte arrives, with the bytes and times that separate a
 * stalled download from a slow parse; `reading-body` is a response whose body
 * cannot be split. A bridge from an earlier release reports `reading-body`
 * and none of the body fields.
 */
export const readEvidenceSchema = z.strictObject({
  requests: z.array(z.strictObject({
    endpoint: z.enum(['settings', 'character', 'worldbook']),
    phase: z.enum([
      'awaiting-response', 'reading-body', 'downloading-body', 'settled', 'failed',
    ]),
    elapsedMs: z.number().int().nonnegative(),
    responseMs: z.number().int().nonnegative().optional(),
    declaredBytes: z.number().int().nonnegative().optional(),
    encoding: z.string().max(32).optional(),
    serverMs: z.number().int().nonnegative().optional(),
    receivedBytes: z.number().int().nonnegative().optional(),
    lastChunkMs: z.number().int().nonnegative().optional(),
    downloadedMs: z.number().int().nonnegative().optional(),
    parsedMs: z.number().int().nonnegative().optional(),
  })).max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
  omittedCount: z.number().int().nonnegative(),
});

export const worldbookSnapshotSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('absent') }),
  z.strictObject({
    status: z.literal('present'),
    raw: z.unknown(),
    entries: z.array(z.unknown())
      .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  }),
]);
export type WorldbookSnapshot = ReadonlyData<z.output<typeof worldbookSnapshotSchema>>;
export type ReadEvidence = ReadonlyData<z.output<typeof readEvidenceSchema>>;

// Cards with saved Workshop links, and requested cards, are each bounded by
// the maintenance linking-card count.
export const characterLinksSchema = z.strictObject({
  migrationCards: z.array(z.strictObject({
    characterId: workshopTavernCharacterIdSchema,
    primary: workshopTavernWorldbookNameSchema,
    // The registered card it is, named as the Ledger and plans name a card.
    coreVersion: boundedIdentifierSchema,
    // The card's own built-in DLC Regex switches, matched later by ID and script name.
    regexes: z.array(characterRegexSwitchSchema).max(WORKSHOP_TAVERN_READ_LIMITS.entries).optional(),
  })).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records).optional(),
  cards: z.array(z.strictObject({
    characterKey: z.string().max(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId),
    characterId: workshopTavernCharacterIdSchema.nullable(),
    displayName: z.string().max(WORKSHOP_CONTENT_LIMITS.name).nullable(),
    worldbookNames: z.array(workshopTavernWorldbookNameSchema).max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks),
  })).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards * 2),
  complete: z.boolean(),
  diagnostic: workshopTavernFailureDiagnosticSchemaV6.optional(),
});
export type WorkshopTavernCharacterLinks = ReadonlyData<Omit<z.output<typeof characterLinksSchema>, 'diagnostic'>> & {
  /** A bridge read or the controller's own failure to reach it. */
  readonly diagnostic?: WorkshopTavernFailureDiagnostic;
};
