import * as z from 'zod';
import { workshopTavernProtocolTokenSchema } from './discovery';
import { WORKSHOP_TAVERN_READ_LIMITS } from './read-limits';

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

/** Presentation only: at most 80 code points, never a control or lone surrogate. */
export const workshopTavernMaintenanceDisplayNameSchemaV1 = z.string()
  .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.displayName)
  .refine(
    (value) => !/[\p{Cc}\p{Cs}]/u.test(value),
    'Expected a bounded display name without control characters',
  );

/**
 * The display form of a host name: control characters and lone surrogates
 * become U+FFFD, then the name is cut by code point so a cut never splits a pair.
 */
export function boundWorkshopTavernMaintenanceDisplayName(value: string): Readonly<{
  name: string;
  truncated: boolean;
}> {
  const codePoints = Array.from(value.replace(/[\p{Cc}\p{Cs}]/gu, '�'));
  return {
    name: codePoints.slice(0, WORKSHOP_TAVERN_MAINTENANCE_LIMITS.displayName).join(''),
    truncated: codePoints.length > WORKSHOP_TAVERN_MAINTENANCE_LIMITS.displayName,
  };
}

/**
 * `bound`: valid controls claim a card that links the book. `orphan`: valid
 * controls claim a card that does not link it. `detached`: a valid Ledger
 * without a Binding. `dangling`: a card links a Workshop name that no longer
 * exists. `ambiguous`: valid controls whose claim conflicts with a link or
 * another claimant. `invalid`: malformed or contradictory controls.
 * `unreadable`: the book could not be read.
 */
export const workshopTavernInstallationStatusSchemaV1 = z.enum([
  'bound',
  'orphan',
  'detached',
  'dangling',
  'ambiguous',
  'invalid',
  'unreadable',
]);

/** Why one captured book is not the exact installation of its card. */
export const workshopTavernOwnershipReasonSchemaV1 = z.enum([
  'unbound',
  'binding-count',
  'ledger-count',
  'invalid-binding',
  'invalid-ledger',
  'character-mismatch',
  'installation-mismatch',
  'name-mismatch',
  'multiple-candidates',
]);

/** The ownership evidence reasons, plus the facts only maintenance observes. */
export const workshopTavernInstallationReasonSchemaV1 = z.enum([
  ...workshopTavernOwnershipReasonSchemaV1.options,
  'worldbook-missing',
  'worldbook-unreadable',
  'claimant-missing',
  'primary-link',
]);

/** Repairs the current card may request; other cards' problems are report-only. */
export const workshopTavernMaintenanceRepairOperationSchemaV1 = z.enum([
  'bind',
  'unbind',
  'detach',
  'delete',
]);

/** Offered repairs; older hosts also sent an advisory copy-migration action. */
export const workshopTavernInstallationRecordActionSchemaV1 = z.enum([
  ...workshopTavernMaintenanceRepairOperationSchemaV1.options,
  // Retained for shipped host messages. Copying now uses the readable list directly.
  'migration-source',
]);

export const workshopTavernInstallationOwnerSchemaV1 = z.strictObject({
  /**
   * The card the valid Binding claims: this card, another existing card, a
   * card that no longer exists, a card that cannot be resolved, or none.
   * A dangling record names the linking card instead.
   */
  relation: z.enum(['current', 'other', 'missing', 'unknown', 'none']),
  displayName: workshopTavernMaintenanceDisplayNameSchemaV1.nullable(),
  linkedByCurrentCard: z.boolean(),
  /** Cards whose saved links name the book, the current card included. */
  linkingCardCount: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
});

/** Whether a record is this card's to repair or reset: the card links it, or its Binding claims the card. */
export function workshopTavernOwnerConcernsCurrentCard(
  owner: Pick<z.infer<typeof workshopTavernInstallationOwnerSchemaV1>, 'relation' | 'linkedByCurrentCard'>,
): boolean {
  return owner.linkedByCurrentCard || owner.relation === 'current';
}

export const workshopTavernMaintenanceRepairSchemaV1 = z.strictObject({
  op: workshopTavernMaintenanceRepairOperationSchemaV1,
  handle: workshopTavernProtocolTokenSchema,
});

/** One repair per record: detaching and deleting the same book is one choice. */
export const workshopTavernMaintenanceRepairsSchemaV1 = z.array(workshopTavernMaintenanceRepairSchemaV1)
  .min(1)
  .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.repairs)
  .superRefine((repairs, context) => {
    const handles = new Set<string>();
    repairs.forEach(({ handle }, index) => {
      if (handles.has(handle)) {
        context.addIssue({ code: 'custom', path: [index, 'handle'], message: 'Expected one repair per record' });
      }
      handles.add(handle);
    });
  });

const repairCountSchema = z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.repairs);

export const workshopTavernMaintenanceSummarySchemaV1 = z.strictObject({
  bind: repairCountSchema,
  unbind: repairCountSchema,
  detach: repairCountSchema,
  delete: repairCountSchema,
});

/** Bounded Reset preview counts. These are separate from repair operations. */
export const workshopTavernResetSummarySchemaV1 = z.strictObject({
  worldbooks: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  worldbookNames: z.array(workshopTavernMaintenanceDisplayNameSchemaV1)
    .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records)
    .readonly(),
  coreWorldbookEntries: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  coreRegexes: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  coreScripts: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  exclusiveRegexes: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  exclusiveScripts: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records),
  coreRestoreAvailable: z.boolean(),
});

/**
 * What a prepared current-card reset cannot include, so an incomplete plan
 * never reads as a complete one. The first group leaves built-in entries
 * unrestored and is what makes `coreRestoreAvailable` false.
 */
export const WORKSHOP_TAVERN_RESET_CORE_GAPS = [
  /** No registered card has this card's name. */
  'card-unrecognized',
  /** The page sent no card manifest, or it did not verify. */
  'card-source-unavailable',
  /** The published originals could not be downloaded or verified. */
  'originals-unavailable',
  /** This Tavern cannot rewrite the primary Worldbook in place, or the reset releases it. */
  'primary-worldbook-unavailable',
] as const;

export const workshopTavernResetGapSchemaV1 = z.enum([
  ...WORKSHOP_TAVERN_RESET_CORE_GAPS,
  /** A Workshop book, the Regexes or the scripts could not be read, so nothing in them is removed. */
  'worldbook-unreadable',
  'regexes-unreadable',
  'scripts-unreadable',
  /** A kept book's record is unreadable, so a marked Regex it may own stays. */
  'regex-owner-unknown',
]);

/** Host v14 names what the reset leaves out. Absent when it leaves out nothing, or for an earlier host. */
export const workshopTavernResetSummarySchemaV2 = workshopTavernResetSummarySchemaV1.extend({
  gaps: z.array(workshopTavernResetGapSchemaV1).min(1).max(workshopTavernResetGapSchemaV1.options.length).readonly().optional(),
});

/** Bounded preview counts for the recovery-level all-character reset. */
export const workshopTavernGlobalResetSummarySchemaV1 = z.strictObject({
  characters: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
  worldbooks: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames),
  regexes: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  scripts: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  unrecognized: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  retained: z.number().int().min(0).max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  failures: z.number().int().min(0).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
});

export type WorkshopTavernInstallationStatusV1 = z.infer<typeof workshopTavernInstallationStatusSchemaV1>;
export type WorkshopTavernInstallationReasonV1 = z.infer<typeof workshopTavernInstallationReasonSchemaV1>;
export type WorkshopTavernInstallationRecordActionV1 = z.infer<
  typeof workshopTavernInstallationRecordActionSchemaV1
>;
export type WorkshopTavernInstallationOwnerV1 = z.infer<typeof workshopTavernInstallationOwnerSchemaV1>;
export type WorkshopTavernMaintenanceRepairOperationV1 = z.infer<
  typeof workshopTavernMaintenanceRepairOperationSchemaV1
>;
export type WorkshopTavernMaintenanceRepairV1 = z.infer<typeof workshopTavernMaintenanceRepairSchemaV1>;
export type WorkshopTavernMaintenanceSummaryV1 = z.infer<typeof workshopTavernMaintenanceSummarySchemaV1>;
export type WorkshopTavernResetGap = z.infer<typeof workshopTavernResetGapSchemaV1>;
/** The current reset summary. */
export type WorkshopTavernResetSummary = z.infer<typeof workshopTavernResetSummarySchemaV2>;
export type WorkshopTavernGlobalResetSummaryV1 = z.infer<typeof workshopTavernGlobalResetSummarySchemaV1>;
