import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import {
  WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT,
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  parseWorkshopManagedEntryMarkerV1,
  tavernRegexCardContent,
  tavernRegexSource,
  workshopTavernEnvironmentSchemaV2,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernRegexEnabledFromDisabled,
  workshopTavernUnusableRegexSchemaV1,
  workshopTavernUnusableWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernEnvironmentV2,
  type WorkshopTavernExternalRegexLocatorV1,
  workshopTavernExternalRegexLocatorV1,
  workshopTavernLocatorName,
  type WorkshopTavernFailureDiagnostic,
  boundWorkshopTavernFailureEvidenceV3,
  workshopTavernConflictCheckpointSchemaV1,
  workshopTavernConflictOriginSchemaV1,
  workshopTavernFailureDiagnosticSchemaV6,
  type WorkshopTavernConflictCheckpoint,
  type WorkshopTavernConflictOrigin,
  workshopTavernGlobalResetSummarySchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernCacheConflictEvidenceV1,
  type WorkshopTavernSnapshotCoverageV2,
  type WorkshopTavernSnapshotUnusableItemV1,
  type WorkshopTavernUnusableRegexV1,
  type WorkshopTavernUnusableWorldbookEntryV1,
} from '@daoyuan/domain/tavern';
import { boundedIdentifierSchema } from '@daoyuan/domain/tavern/host-primitives';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import {
  inspectTavernHelperScriptTreesV1,
  type TavernHelperScriptTreeObservationV1,
  type WorkshopTavernObservedScriptV1,
  type TavernHelperScriptObservationReportV1,
} from '@daoyuan/domain/tavern/helper-script';
import { assertStrictJson, canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { z } from 'zod';

import {
  WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS,
  worldbookImplicitFields,
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  controlEntryKindOf,
  decodeWorkshopTavernBindingEntry,
  workshopTavernCharacterIdSchema,
  workshopTavernWorldbookNameSchema,
  type WorkshopTavernHostWorldbookEntry,
} from '../domain';
import {
  characterRegexCaptureSchema,
  characterRegexSwitchSchema,
  characterScriptCaptureSchema,
  type CharacterRegexCapture,
  type CharacterRegexMutation,
  type CharacterScriptMutation,
} from '../shared/character-bridge';
import { distinctBindings, worldbookSwitchSchema } from '../shared/worldbook-bridge';

import { withHostReadDeadline } from '../host-operations/deadline';
import {
  isMutationConflict,
  readMutationConflict,
  readMutationConflictAttribution,
  readMutationConflictCacheEvidence,
  WorkshopTavernHostError,
  type MutationConflict,
} from '../host-operations/errors';
import { createHostOperationScope, type HostOperationScope } from '../host-operations/scope';
import { isHostRecord as isRecord } from '../host-operations/values';
import {
  diagnoseTavernHostFailure,
  workshopTavernMutationNotSubmittedSchema,
} from '../shared/diagnostics';
import { hostCall, thrownAsFailure } from '../shared/host-effect';

const OWNERSHIP_READ_CONCURRENCY = 4;

export const workshopTavernCharacterBindingsSchema = z.strictObject({
  primary: workshopTavernWorldbookNameSchema.nullable(),
  additional: z.array(workshopTavernWorldbookNameSchema)
    .max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks)
    .refine((names) => new Set(names).size === names.length),
});

/**
 * Bounded owner-bridge request timing attached to a read timeout. Times are
 * offsets from the request's start. A streamed body is `downloading-body`
 * until its last byte arrives, with the bytes and times that separate a
 * stalled download from a slow parse; `reading-body` is a response whose body
 * cannot be split. A bridge from an earlier release reports `reading-body`
 * and none of the body fields.
 */
const readEvidenceSchema = z.strictObject({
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

const worldbookSnapshotSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('absent') }),
  z.strictObject({
    status: z.literal('present'),
    raw: z.unknown(),
    entries: z.array(z.unknown())
      .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  }),
]);
export type WorkshopTavernCharacterBindings = z.infer<
  typeof workshopTavernCharacterBindingsSchema
>;
type ControlEntryScan =
  | Readonly<{
    kind: 'binding' | 'ledger';
    status: 'valid';
    entry: WorkshopTavernHostWorldbookEntry;
  }>
  | Readonly<{
    kind: 'binding' | 'ledger';
    status: 'invalid';
  }>;
type OwnershipWorldbookScan = Readonly<{
  name: string;
  controls: readonly ControlEntryScan[];
}>;
export type WorkshopTavernOwnershipScan = Readonly<{
  characterId: string;
  cardName: string;
  bindings: WorkshopTavernCharacterBindings;
  worldbookNames: readonly string[];
  ownershipWorldbooks: readonly OwnershipWorldbookScan[];
}>;
/** One Workshop book of a maintenance scan: its controls, or why they could not be read. */
export type WorkshopTavernInstallationScanBook =
  | OwnershipWorldbookScan & Readonly<{ status: 'read' }>
  | Readonly<{ name: string; status: 'unreadable'; diagnostic: WorkshopTavernFailureDiagnostic }>;
/**
 * A durable, error-tolerant read of every Workshop book's controls. Unlike
 * the ownership scan it never fails for one book: an unreadable book is a
 * row, a link to a missing book is left to the caller, and books past the
 * read budgets are counted instead of read. Books the current card links are
 * read first.
 */
export type WorkshopTavernInstallationScan = Readonly<{
  characterId: string;
  cardName: string;
  bindings: WorkshopTavernCharacterBindings;
  /** Every Workshop-prefixed name the host lists, once each. */
  workshopWorldbookNames: readonly string[];
  books: readonly WorkshopTavernInstallationScanBook[];
  omittedBookCount: number;
}>;
/**
 * Saved Workshop links of other cards, from SillyTavern's persisted
 * `charLore`, which keys a card by its avatar without the extension. Every
 * record with a Workshop link is listed, plus each requested character ID.
 * `characterId` and `displayName` are null when no loaded card has the key.
 */
export type WorkshopTavernCharacterLinks = ReadonlyData<Omit<z.output<typeof characterLinksSchema>, 'diagnostic'>> & {
  /** A bridge read or the controller's own failure to reach it. */
  readonly diagnostic?: WorkshopTavernFailureDiagnostic;
};
export type WorkshopTavernWorldbookProjection = Readonly<{
  name: string;
  entries: readonly WorkshopTavernHostWorldbookEntry[];
  /** Present only when a write may need the complete raw book, including unmodelled fields. */
  rawFingerprint?: string;
  /** Stored entries `skipUnusableEntries` left out of `entries`; the book itself is untouched. */
  unusableItems: readonly WorkshopTavernUnusableWorldbookEntryV1[];
}>;
/** The character's stored Regex collection as the read model sees it. */
type WorkshopTavernRegexCollection = Readonly<{
  regexes: readonly WorkshopTavernObservedRegexV1[];
  /** Stored items left out of `regexes`; they stay on the host. */
  unusableItems: readonly WorkshopTavernUnusableRegexV1[];
}>;
type StoredCharacterRegex = Readonly<{
  regex: WorkshopTavernObservedRegexV1;
  raw: Readonly<Record<string, unknown>>;
}>;
/**
 * A stored global or preset Regex collection as the snapshot names it: a
 * locator for each item the read model represents, never its body.
 */
export type WorkshopTavernExternalRegexCollection = Readonly<{
  locators: readonly WorkshopTavernExternalRegexLocatorV1[];
  /** Stored items the read model cannot represent; they stay on the host. */
  unusableItems: readonly WorkshopTavernUnusableRegexV1[];
}>;
export type WorkshopTavernCharacterRegexCapture = WorkshopTavernRegexCollection & CharacterRegexCapture & Readonly<{
  /** Null means an ambiguous ID. Skipped raw entries never shift a readable locator. */
  byId: ReadonlyMap<string, StoredCharacterRegex | null>;
}>;
/**
 * The current character's Tavern Helper script collection: the raw items a
 * write compares and preserves, the same items as Helper loads them, and the
 * IDs Helper's global and preset collections occupy.
 */
export type WorkshopTavernCharacterScriptCapture = TavernHelperScriptObservationReportV1
  & ReadonlyData<z.output<typeof characterScriptCaptureSchema>>;
export type CapturedWorkshopTavernState =
  WorkshopTavernOwnershipScan & Readonly<{
    worldbooks: readonly WorkshopTavernWorldbookProjection[];
    regexes: readonly WorkshopTavernObservedRegexV1[];
    externalRegexes: readonly WorkshopTavernExternalRegexLocatorV1[];
    /** Every stored item of a covered collection that the read model cannot represent. */
    unusableItems: readonly WorkshopTavernSnapshotUnusableItemV1[];
    /** Top-level and folder items; empty when `coverage.characterScripts` is false. */
    scriptTrees: readonly TavernHelperScriptTreeObservationV1[];
    /** All raw IDs, including IDs on unusable items. */
    scriptIds: readonly string[];
    environment: WorkshopTavernEnvironmentV2;
    coverage: WorkshopTavernSnapshotCoverageV2;
  }>;

type EnvironmentCapture = Readonly<{
  environment: WorkshopTavernEnvironmentV2;
  coverage: Readonly<{
    runtime: boolean;
    extensions: boolean;
    regexExecution: boolean;
    scriptExecution: boolean;
  }>;
}>;

export type WorkshopTavernCharacterRegexMutation = Readonly<{
  capture: WorkshopTavernCharacterRegexCapture;
  removals: readonly Readonly<{
    expected: WorkshopTavernObservedRegexV1;
  }>[];
  updates: readonly (
    | Readonly<{
      kind: 'enabled';
      expected: WorkshopTavernObservedRegexV1;
      enabled: boolean;
    }>
    | Readonly<{
      kind: 'content';
      expected: WorkshopTavernObservedRegexV1 | null;
      regex: WorkshopTavernObservedRegexV1;
      preserveUnknownFields: boolean;
    }>
  )[];
  managedOrderIds: readonly string[];
}>;

/**
 * Script writes name collection items by host ID. `enabled` merges the new
 * switch into the stored script, keeping the state it currently holds;
 * `content` writes the complete native script, in place or appended.
 */
export type WorkshopTavernCharacterScriptMutation = Omit<CharacterScriptMutation, 'updates'> & Readonly<{
  updates: readonly (
    | Readonly<{ kind: 'enabled'; id: string; enabled: boolean }>
    | Readonly<{ kind: 'content'; existing: boolean; script: WorkshopTavernObservedScriptV1 }>
  )[];
}>;

export type WorkshopTavernWorldbookEnabledChange = Readonly<z.output<typeof worldbookEnabledChangesSchema>[number]>;

/**
 * One adapter step, run by its caller. It fails with the adapter's errors, or
 * with what a test double raises; interrupting it ends its pending host reads.
 */
export type WorkshopTavernAdapterEffect<A> = Effect.Effect<A, unknown>;

type ReadAdapter = Readonly<{
  getCurrentCharacterId(): WorkshopTavernAdapterEffect<string>;
  scanOwnership(): WorkshopTavernAdapterEffect<WorkshopTavernOwnershipScan>;
  /**
   * `skipUnusableEntries` leaves out entries the read model cannot represent,
   * unless they claim Workshop identity. Only a book Workshop does not manage
   * may ask for it: every managed entry is part of the installation.
   * `fingerprintOnly` skips the content projection (no entries) and keeps the
   * canonical raw fingerprint, which is all maintenance writes compare.
   * `observationOnly` projects entries without retaining write evidence.
   */
  readWorldbook(
    name: string,
    options?: Readonly<{ skipUnusableEntries?: boolean; fingerprintOnly?: boolean; observationOnly?: boolean }>,
  ): WorkshopTavernAdapterEffect<WorkshopTavernWorldbookProjection>;
  captureCharacterRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernCharacterRegexCapture>;
  readCharacterRegexes(): WorkshopTavernAdapterEffect<readonly WorkshopTavernObservedRegexV1[]>;
  /**
   * Null when the host cannot read and install Tavern Helper scripts.
   * `compareActive` also compares Helper's collection with the stored one.
   */
  captureCharacterScripts(
    options?: Readonly<{ compareActive?: boolean }>,
  ): WorkshopTavernAdapterEffect<WorkshopTavernCharacterScriptCapture | null>;
  readGlobalRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernExternalRegexCollection>;
  readPresetRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernExternalRegexCollection>;
  readEnvironment(): WorkshopTavernAdapterEffect<EnvironmentCapture>;
  scanInstallations(): WorkshopTavernAdapterEffect<WorkshopTavernInstallationScan>;
  /** Other cards' saved Workshop links, with the names of `characterIds`. */
  describeCharacterLinks(characterIds: readonly string[], migration?: boolean): WorkshopTavernAdapterEffect<WorkshopTavernCharacterLinks>;
  /** Ends a capture: aborts its owned reads that are still pending. */
  close(): void;
}>;

/**
 * `session` may answer from state the Tavern page already loaded; it serves
 * previews and runtime refreshes. `durable` reads persistence and is required
 * wherever a write is admitted or confirmed.
 */
export type WorkshopTavernReadFreshness = 'session' | 'durable';

/** A save acknowledgement still needs the apply's durable final readback. */
export type WorkshopTavernWriteResult = void | 'submitted';

export type WorkshopTavernAdapter = ReadAdapter & Readonly<{
  /** An apply can identify its last binding write to the first final read only. */
  createReadScope(options?: Readonly<{ freshness?: WorkshopTavernReadFreshness; bindingReadback?: object }>): ReadAdapter;
  /** Character Regex writes resolve after the owning host confirms persistence. */
  mutateCharacterRegexes(
    mutation: WorkshopTavernCharacterRegexMutation,
    assertCanSubmit?: () => void,
  ): WorkshopTavernAdapterEffect<void>;
  /**
   * Re-renders the current chat with the stored scoped Regexes, once, after an
   * apply that changed them is verified and recorded. Does nothing when
   * `characterId` is no longer the current character; the owner lets a native
   * chat save in flight land first. Optional for test doubles.
   */
  reloadChat?(characterId: string): WorkshopTavernAdapterEffect<void>;
  /** Resolves after durable readback, before which Helper never runs the change. */
  mutateCharacterScripts(
    mutation: WorkshopTavernCharacterScriptMutation,
    assertCanSubmit?: () => void,
  ): WorkshopTavernAdapterEffect<void>;
  /**
   * Read-only preflight check of the host's active World Info cache against
   * the captured book. Optional so older owner bridges and test doubles keep
   * working; the submission guard still checks the cache at write time.
   */
  checkWorldbookCache?(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    options?: Readonly<{ signal?: AbortSignal; ifAvailable?: boolean }>,
  ): WorkshopTavernAdapterEffect<void>;
  /**
   * Whether `setWorldbookEntriesEnabled` can also rewrite an entry's content
   * in place: bridges released before in-place replacement cannot.
   */
  readonly rewritesWorldbookEntries?: boolean;
  /** Current Worldbook saves return `submitted`; final readback confirms them. */
  setWorldbookEntriesEnabled(
    name: string,
    changes: readonly WorkshopTavernWorldbookEnabledChange[],
    expected?: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): WorkshopTavernAdapterEffect<WorkshopTavernWriteResult>;
  replaceWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    entries: readonly WorkshopTavernHostWorldbookEntry[],
    assertCanSubmit?: () => void,
  ): WorkshopTavernAdapterEffect<WorkshopTavernWriteResult>;
  rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
    assertCanSubmit?: () => void,
    /** Opaque per-apply identity. No settings data crosses the bridge. */
    bindingReadback?: object,
  ): WorkshopTavernAdapterEffect<void>;
  /**
   * Installation maintenance, or null when this adapter cannot inspect.
   * Older owner bridges lack the optional character-link read, detach and deletion.
   */
  readonly installationMaintenance: Readonly<{
    characterLinks: boolean;
    detachWorldbookBinding: boolean;
    deleteWorldbook: boolean;
  }> | null;
  readonly installationGlobalReset: boolean;
  /**
   * Removes only the Binding entries from a Workshop book the owner finds
   * still `expected`. Always `submitted`: the final inspection verifies it.
   */
  detachWorldbookBinding(
    name: string,
    expected: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): WorkshopTavernAdapterEffect<WorkshopTavernWriteResult>;
  /** Deletes a whole Workshop book whose raw content the owner finds still `expected`. */
  deleteWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): WorkshopTavernAdapterEffect<void>;
  prepareGlobalReset(): WorkshopTavernAdapterEffect<Readonly<{
    planHash: string;
    summary: import('@daoyuan/domain/tavern').WorkshopTavernGlobalResetSummaryV1;
  }>>;
  applyGlobalReset(planHash: string, assertCanSubmit?: () => void): WorkshopTavernAdapterEffect<void>;
}>;

// Cards with saved Workshop links, and requested cards, are each bounded by
// the maintenance linking-card count.
const characterLinksSchema = z.strictObject({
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
    displayName: z.string().max(WORKSHOP_TAVERN_READ_LIMITS.name).nullable(),
    worldbookNames: z.array(workshopTavernWorldbookNameSchema).max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks),
  })).max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards * 2),
  complete: z.boolean(),
  diagnostic: workshopTavernFailureDiagnosticSchemaV6.optional(),
});

function adapterFailureMessage(reason: WorkshopTavernFailureDiagnostic['reason']): string {
  switch (reason) {
    case 'host-operation-timeout':
      return 'Workshop Tavern host operation timed out';
    case 'host-request-failed':
      return 'Workshop Tavern host request failed';
    case 'host-http-error':
      return 'Workshop Tavern host request was rejected';
    case 'unexpected-error':
      return 'Workshop Tavern host operation failed';
    default:
      return 'Workshop Tavern host data is incompatible';
  }
}

export class WorkshopTavernAdapterError extends Error {
  readonly code = 'WORKSHOP_TAVERN_ADAPTER_INCOMPATIBLE' as const;
  readonly diagnostic: WorkshopTavernFailureDiagnostic;

  constructor(
    diagnostic: WorkshopTavernFailureDiagnostic,
    options?: ErrorOptions,
    readonly submission: 'not-submitted' | 'unknown' = 'unknown',
    readonly input?: unknown,
  ) {
    const failureDiagnostic = { ...diagnoseTavernHostFailure(options?.cause), ...diagnostic };
    super(adapterFailureMessage(failureDiagnostic.reason), options);
    this.name = 'WorkshopTavernAdapterError';
    this.diagnostic = failureDiagnostic;
  }
}

export type WorkshopTavernMutationConflict = MutationConflict;

/** What the refusing guard found and where; null from an owner that named neither. */
export type WorkshopTavernMutationConflictAttribution = Readonly<{
  origin: WorkshopTavernConflictOrigin;
  checkpoint: WorkshopTavernConflictCheckpoint;
}>;

/**
 * The origin and checkpoint a refusal names. Both must be in the protocol
 * vocabulary: a bridge or native save observer released before refusals
 * named them, or one naming a value this release does not know, gives null.
 */
function readConflictAttribution(cause: unknown): WorkshopTavernMutationConflictAttribution | null {
  const { origin, checkpoint } = readMutationConflictAttribution(cause);
  const parsedOrigin = workshopTavernConflictOriginSchemaV1.safeParse(origin);
  const parsedCheckpoint = workshopTavernConflictCheckpointSchemaV1.safeParse(checkpoint);
  return parsedOrigin.success && parsedCheckpoint.success
    ? Object.freeze({ origin: parsedOrigin.data, checkpoint: parsedCheckpoint.data })
    : null;
}

/** A write refused before submission because its admitted target no longer holds. */
export class WorkshopTavernMutationConflictError extends Error {
  /** The comparison that refused it; null when an owner from an older bundle did not name one. */
  readonly conflict: WorkshopTavernMutationConflict | null;
  /** The refusing guard's origin and checkpoint; null when its owner did not name them. */
  readonly attribution: WorkshopTavernMutationConflictAttribution | null;
  /** Bounded Worldbook cache-conflict differences, when the owner reported them. */
  readonly cacheConflict: WorkshopTavernCacheConflictEvidenceV1 | undefined;

  constructor(options?: ErrorOptions & Readonly<{
    conflict?: WorkshopTavernMutationConflict;
    attribution?: WorkshopTavernMutationConflictAttribution;
  }>) {
    super('Workshop Tavern mutation target changed', options);
    this.name = 'WorkshopTavernMutationConflictError';
    this.conflict = options?.conflict ?? readMutationConflict(options?.cause);
    this.attribution = options?.attribution ?? readConflictAttribution(options?.cause);
    const raw = readMutationConflictCacheEvidence(options?.cause);
    this.cacheConflict = raw === undefined ? undefined : boundWorkshopTavernFailureEvidenceV3({ cacheConflict: raw }).cacheConflict;
  }
}

type HostFunction = (...args: unknown[]) => unknown;

// Host replies and the independent Worldbook write contract.
const unknownArraySchema = z.array(z.unknown());
const boundedRawEntriesSchema = z.array(z.unknown())
  .max(WORKSHOP_TAVERN_READ_LIMITS.entries);
const characterNameSchema = z.string().max(WORKSHOP_TAVERN_READ_LIMITS.name);
const worldbookNamesSchema = z.array(z.string())
  .max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames);
const workshopWorldbookNamesSchema = z.array(workshopTavernWorldbookNameSchema);
const linkingCharacterIdsSchema = z.array(workshopTavernCharacterIdSchema)
  .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards);
const worldbookEnabledChangesSchema = z.array(worldbookSwitchSchema.strict().extend({
  uid: worldbookSwitchSchema.shape.uid.nonnegative(),
  // Present only for a content rewrite. UID, name and unmodeled fields stay in place.
  entry: z.custom<WorkshopTavernHostWorldbookEntry>(isRecord).optional(),
})).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries);
const hostFunctionSchema = z.custom<HostFunction>((entry) => typeof entry === 'function');
const applyWorldbookWritesSchema = z.object({
  checkWorldbookCache: hostFunctionSchema.optional(),
  createOrReplaceWorldbook: hostFunctionSchema,
  setWorkshopWorldbookEntriesEnabled: hostFunctionSchema,
  /** Absent from bridges released before in-place replacement. */
  rewriteWorkshopWorldbookEntries: hostFunctionSchema.optional(),
  rebindWorkshopCharacterWorldbooks: hostFunctionSchema,
});

type ApplyWorldbookWrites = Readonly<z.output<typeof applyWorldbookWritesSchema>>;

type SillyTavernHost = Readonly<{
  /** Current owners can defer Worldbook verification to the apply's readback. */
  applyWorldbookWrites?: ApplyWorldbookWrites;
  createWorkshopReadScope?: HostFunction;
  describeWorkshopReads?: HostFunction;
  /** A read scope's; absent from scopes released before discovery released unrelated books. */
  releaseWorkshopWorldbook?: HostFunction;
  /** Absent from bridges released before script support and without Helper's script API. */
  captureWorkshopCharacterScripts?: HostFunction;
  /** Absent from bridges released before installation maintenance. */
  describeWorkshopCharacterLinks?: HostFunction;
  detachWorkshopWorldbookBinding?: HostFunction;
  deleteWorldbook?: HostFunction;
  prepareWorkshopGlobalReset?: HostFunction;
  applyWorkshopGlobalReset?: HostFunction;
  /** Absent from bridges whose Regex writer still reloads the chat itself. */
  reloadWorkshopChat?: HostFunction;
  captureWorkshopScriptExecution?: HostFunction;
  mutateWorkshopCharacterScripts?: HostFunction;
  getCurrentCharacterId: HostFunction;
  getCurrentCharacterName: HostFunction;
  getWorldbookNames: HostFunction;
  getCharWorldbookNames: HostFunction;
  getWorldbook: HostFunction;
  readWorkshopWorldbookSnapshot: HostFunction;
  captureWorkshopCharacterRegexes: HostFunction;
  captureWorkshopRegexExecution: HostFunction;
  getWorkshopGlobalRegexes: HostFunction;
  getWorkshopPresetRegexes: HostFunction;
  mutateWorkshopCharacterRegexes: HostFunction;
  setWorkshopWorldbookEntriesEnabled: HostFunction;
  createOrReplaceWorldbook: HostFunction;
  rebindWorkshopCharacterWorldbooks: HostFunction;
}>;

function requireHost(value: unknown): SillyTavernHost {
  if (!isRecord(value)) throw new TypeError('SillyTavern host is unavailable');
  const functionNames = [
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getWorldbookNames',
    'getCharWorldbookNames',
    'getWorldbook',
    'readWorkshopWorldbookSnapshot',
    'captureWorkshopCharacterRegexes',
    'captureWorkshopRegexExecution',
    'getWorkshopGlobalRegexes',
    'getWorkshopPresetRegexes',
    'mutateWorkshopCharacterRegexes',
    'setWorkshopWorldbookEntriesEnabled',
    'createOrReplaceWorldbook',
    'rebindWorkshopCharacterWorldbooks',
  ] as const;
  if (functionNames.some((name) => typeof value[name] !== 'function')) {
    throw new TypeError('SillyTavern host is incompatible');
  }
  const optionalFunctionNames = [
    'createWorkshopReadScope',
    'captureWorkshopCharacterScripts',
    'captureWorkshopScriptExecution',
    'mutateWorkshopCharacterScripts',
    'describeWorkshopCharacterLinks',
    'detachWorkshopWorldbookBinding',
    'deleteWorldbook',
    'prepareWorkshopGlobalReset',
    'applyWorkshopGlobalReset',
    'reloadWorkshopChat',
  ] as const;
  const applyWorldbookWrites = value.applyWorldbookWrites === undefined
    ? undefined
    : applyWorldbookWritesSchema.parse(value.applyWorldbookWrites);
  return Object.freeze({
    ...(applyWorldbookWrites === undefined ? {} : { applyWorldbookWrites }),
    ...Object.fromEntries(functionNames.map((name) => [name, value[name]])),
    ...Object.fromEntries(optionalFunctionNames.flatMap((name) => (
      typeof value[name] === 'function' ? [[name, value[name]]] : []
    ))),
  }) as SillyTavernHost;
}

function normalizeKeyword(value: unknown): unknown {
  if (typeof value === 'string') return value;
  if (
    isRecord(value)
    && typeof value.source === 'string'
    && typeof value.flags === 'string'
    && /^[dgimsuvy]*$/u.test(value.flags)
  ) {
    return `/${value.source}/${value.flags}`;
  }
  return value;
}

function normalizeKeywords(value: unknown): unknown {
  return Array.isArray(value) ? value.map(normalizeKeyword) : value;
}

function recordOrEmpty(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

function normalizeFiniteNumber(value: unknown, fallback: number): unknown {
  return typeof value === 'number' && !Number.isFinite(value)
    ? fallback
    : value;
}

function normalizeNullablePositiveNumber(value: unknown): unknown {
  return typeof value === 'number' && !Number.isFinite(value)
    ? null
    : value;
}

function normalizeScanDepth(value: unknown): unknown {
  return typeof value === 'number' && !Number.isFinite(value)
    ? 'same_as_global'
    : value;
}

function projectControlledWorldbookExtra(
  input: unknown,
): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(input)) return undefined;

  const extra: Record<string, unknown> = {};
  for (const key of WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS) {
    if (Object.hasOwn(input, key)) extra[key] = input[key];
  }
  return Object.keys(extra).length === 0
    ? undefined
    : Object.freeze(extra);
}

/** Host text the snapshot cannot carry, such as an unpaired surrogate, is unusable. */
function assertSnapshotValue(
  value: unknown,
  diagnostic: WorkshopTavernFailureDiagnostic,
  input?: unknown,
): void {
  try {
    assertStrictJson(value);
  } catch (error) {
    throw new WorkshopTavernAdapterError(
      { ...diagnostic, reason: 'schema-invalid' },
      { cause: error },
      'unknown',
      input,
    );
  }
}

function normalizeWorldbookEntry(
  input: unknown,
  diagnostic: WorkshopTavernFailureDiagnostic,
): WorkshopTavernHostWorldbookEntry {
  const raw = recordOrEmpty(input);
  const strategy = recordOrEmpty(raw.strategy);
  const secondary = recordOrEmpty(strategy.keys_secondary);
  const position = recordOrEmpty(raw.position);
  const recursion = recordOrEmpty(raw.recursion);
  const effect = recordOrEmpty(raw.effect);
  // Entries written by other tools can omit stored fields. A field gets a
  // default only when that value generates the same prompt in SillyTavern. These
  // stay incompatible because no value can state their runtime result: an absent
  // position or at_depth depth is not injected, and an absent probability under
  // useProbability never activates, though the editor backfills all three.
  const parsed = workshopTavernObservedWorldbookEntrySchemaV2.safeParse({
    uid: raw.uid,
    name: raw.name ?? '',
    enabled: raw.enabled,
    strategy: {
      type: strategy.type,
      keys: normalizeKeywords(strategy.keys ?? []),
      keysSecondary: {
        // SillyTavern treats a missing legacy selectiveLogic as AND_ANY.
        logic: secondary.logic ?? 'and_any',
        keys: normalizeKeywords(secondary.keys ?? []),
      },
      scanDepth: normalizeScanDepth(strategy.scan_depth),
    },
    position: {
      type: position.type,
      role: position.role,
      // Only an at_depth entry reads its depth.
      depth: normalizeFiniteNumber(
        position.type === 'at_depth' ? position.depth : position.depth ?? 4,
        4,
      ),
      // An absent order only leaves the sort unspecified; a stored null sorts as 0.
      order: normalizeFiniteNumber(position.order === undefined ? 100 : position.order, 100),
    },
    content: raw.content ?? '',
    probability: normalizeFiniteNumber(raw.probability, 100),
    recursion: {
      preventIncoming: recursion.prevent_incoming ?? false,
      preventOutgoing: recursion.prevent_outgoing ?? false,
      delayUntil: normalizeNullablePositiveNumber(recursion.delay_until),
    },
    effect: {
      sticky: normalizeNullablePositiveNumber(effect.sticky),
      cooldown: normalizeNullablePositiveNumber(effect.cooldown),
      delay: normalizeNullablePositiveNumber(effect.delay),
    },
    ...worldbookImplicitFields(raw),
    groupWeight: normalizeFiniteNumber(raw.groupWeight ?? 100, 100),
    useGroupScoring: raw.useGroupScoring ?? 'same_as_global',
  });
  if (!parsed.success) {
    const field = parsed.error.issues.some(
      (issue) => issue.path.join('.')
        === 'strategy.keysSecondary.logic',
    )
      ? 'worldbook-entry.strategy.keys-secondary.logic' as const
      : diagnostic.field;
    throw new WorkshopTavernAdapterError(
      field === undefined ? diagnostic : { ...diagnostic, field },
      { cause: parsed.error },
      'unknown',
      { entry: input },
    );
  }
  assertSnapshotValue(parsed.data, diagnostic, { entry: input });
  const extra = projectControlledWorldbookExtra(raw.extra);
  return extra === undefined
    ? parsed.data
    : Object.freeze({ ...parsed.data, extra });
}

function normalizeOptionalDepth(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  return value;
}

function characterRegexFailureDiagnostic(
  error: z.ZodError,
  fallback: WorkshopTavernFailureDiagnostic,
): WorkshopTavernFailureDiagnostic {
  const issue = error.issues[0];
  const root = issue?.path[0];
  const field = root === 'id' || root === 'scriptName'
    ? 'character-regex.identity' as const
    : root === 'source' || root === 'destination'
      ? 'character-regex.placement' as const
      : root === 'findRegex'
        ? 'character-regex.find-regex' as const
        : root === 'replaceString'
          ? 'character-regex.replace-string' as const
          : root === 'substituteRegex'
            ? 'character-regex.substitute-mode' as const
            : root === 'minDepth' || root === 'maxDepth'
              ? 'character-regex.depth' as const
              : fallback.field;
  const reason = issue?.code === 'too_big'
    && (root === 'findRegex' || root === 'replaceString')
    ? 'size-limit-exceeded' as const
    : undefined;

  return {
    stage: fallback.stage,
    ...(field === undefined ? {} : { field }),
    ...(reason === undefined ? {} : { reason }),
  };
}

function normalizeCharacterRegex(
  input: unknown,
  diagnostic: WorkshopTavernFailureDiagnostic,
): WorkshopTavernObservedRegexV1 {
  const raw = recordOrEmpty(input);
  const source = tavernRegexSource(raw.placement ?? []);
  if (!source) {
    throw new WorkshopTavernAdapterError({
      ...diagnostic,
      field: 'character-regex.placement',
      reason: 'schema-invalid',
    }, undefined, 'unknown', { regex: raw });
  }
  const parsed = workshopTavernObservedRegexSchemaV1.safeParse({
    id: raw.id,
    scriptName: raw.scriptName ?? '',
    enabled: workshopTavernRegexEnabledFromDisabled(raw.disabled),
    findRegex: raw.findRegex ?? '',
    replaceString: raw.replaceString ?? '',
    trimStrings: raw.trimStrings ?? [],
    source,
    destination: {
      display: raw.markdownOnly ?? false,
      prompt: raw.promptOnly ?? false,
    },
    runOnEdit: raw.runOnEdit ?? false,
    substituteRegex: raw.substituteRegex ?? 0,
    minDepth: normalizeOptionalDepth(raw.minDepth),
    maxDepth: normalizeOptionalDepth(raw.maxDepth),
  });
  if (!parsed.success) {
    throw new WorkshopTavernAdapterError(
      characterRegexFailureDiagnostic(parsed.error, diagnostic),
      { cause: parsed.error },
      'unknown',
      { regex: input },
    );
  }
  assertSnapshotValue(parsed.data, diagnostic, { regex: input });
  return parsed.data;
}

function claimsWorkshopIdentity(input: unknown): boolean {
  return controlEntryKind(input) !== null
    || (isRecord(input) && (
      parseWorkshopManagedEntryMarkerV1(input.name) !== null
      || projectControlledWorldbookExtra(input.extra) !== undefined
    ));
}

/** Names a stored Worldbook entry the read model cannot represent, never its body. */
function unusableWorldbookEntry(
  input: unknown,
  position: number,
): WorkshopTavernUnusableWorldbookEntryV1 {
  const raw = recordOrEmpty(input);
  const id = workshopTavernUnusableWorldbookEntrySchemaV1.shape.id.safeParse(raw.uid);
  return Object.freeze({
    position,
    id: id.success ? id.data : null,
    name: workshopTavernLocatorName(raw.name),
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : null,
  });
}

/** Names a stored Regex the read model cannot represent, never its body. */
function unusableRegex(input: unknown, position: number): WorkshopTavernUnusableRegexV1 {
  const raw = recordOrEmpty(input);
  const id = workshopTavernUnusableRegexSchemaV1.shape.id.safeParse(raw.id);
  return Object.freeze({
    position,
    id: id.success ? id.data : null,
    name: workshopTavernLocatorName(raw.scriptName),
    // An item that is not a record has no switch.
    enabled: isRecord(input) ? workshopTavernRegexEnabledFromDisabled(raw.disabled) : null,
  });
}

function parseHostShape<Value>(
  schema: z.ZodType<Value>,
  input: unknown,
  reason: 'character-response-invalid' | 'worldbook-response-invalid',
): Value {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  // Capacity keeps its own classification.
  if (parsed.error.issues.some(({ code }) => code === 'too_big')) throw parsed.error;
  throw new WorkshopTavernHostError(reason, 'SillyTavern response shape is incompatible');
}

type WorkshopOwnedFailureReason = 'source-regex-ledger-mismatch' | 'source-worldbook-ledger-mismatch';

/** Workshop owns this content, so its failure must never read as a third party's. */
function workshopOwnedFailure(
  error: WorkshopTavernAdapterError,
  reason: WorkshopOwnedFailureReason,
): WorkshopTavernAdapterError {
  return error.diagnostic.reason === 'schema-invalid'
    ? new WorkshopTavernAdapterError(
        { ...error.diagnostic, reason },
        { cause: error.cause },
        error.submission,
        error.input,
      )
    : error;
}

/**
 * The one rule for stored items the read model cannot represent: each costs
 * only itself and goes to `skip` with its 1-based host position, so every
 * reader accounts for what it left out. `ownedFailure` names the items that
 * must fail the whole read instead.
 */
function projectHostItems<Item>(
  rawItems: readonly unknown[],
  rule: Readonly<{
    project: (raw: unknown) => Item;
    ownedFailure: (raw: unknown) => WorkshopOwnedFailureReason | null;
    accept: (item: Item, raw: unknown, position: number) => void;
    skip: (raw: unknown, position: number) => void;
  }>,
): void {
  rawItems.forEach((raw, index) => {
    let item: Item;
    try {
      item = rule.project(raw);
    } catch (error) {
      if (!(error instanceof WorkshopTavernAdapterError)) throw error;
      const reason = rule.ownedFailure(raw);
      if (reason !== null) throw workshopOwnedFailure(error, reason);
      rule.skip(raw, index + 1);
      return;
    }
    rule.accept(item, raw, index + 1);
  });
}

function normalizeWorldbookSnapshot(
  name: string,
  input: unknown,
  skipUnusableEntries: boolean,
  options: Parameters<ReadAdapter['readWorldbook']>[1],
): Readonly<{
  projection: WorkshopTavernWorldbookProjection | null;
}> {
  const snapshot = parseHostShape(worldbookSnapshotSchema, input, 'worldbook-response-invalid');
  if (snapshot.status === 'absent') {
    return Object.freeze({ projection: null });
  }
  if (options?.fingerprintOnly) {
    return Object.freeze({
      projection: Object.freeze({ name, entries: [], rawFingerprint: requireCanonicalJson(snapshot.raw), unusableItems: [] }),
    });
  }
  // Managed replacement compares canonical fingerprints. A primary patch only
  // needs the complete serialized raw, including unusable/unmodelled fields.
  const observationOnly = options?.observationOnly === true;
  if (observationOnly && !skipUnusableEntries) assertStrictJson(snapshot.raw);
  const entries: WorkshopTavernHostWorldbookEntry[] = [];
  const unusableItems: WorkshopTavernUnusableWorldbookEntryV1[] = [];
  projectHostItems(snapshot.entries, {
    project: (entry) => normalizeWorldbookEntry(entry, {
      stage: 'content-projection',
      field: 'worldbook-entry',
    }),
    ownedFailure: (entry) => (
      !skipUnusableEntries || claimsWorkshopIdentity(entry)
        ? 'source-worldbook-ledger-mismatch'
        : null
    ),
    accept: (entry) => { entries.push(entry); },
    skip: (entry, position) => { unusableItems.push(unusableWorldbookEntry(entry, position)); },
  });
  return Object.freeze({
    projection: Object.freeze({
      name,
      entries: Object.freeze(entries),
      ...(observationOnly ? {} : {
        rawFingerprint: skipUnusableEntries ? JSON.stringify(snapshot.raw) : requireCanonicalJson(snapshot.raw),
      }),
      unusableItems: Object.freeze(unusableItems),
    }),
  });
}

function normalizeCharacterRegexCapture(
  input: unknown,
): WorkshopTavernCharacterRegexCapture {
  const capture = parseHostShape(characterRegexCaptureSchema, input, 'character-response-invalid');
  const regexes: WorkshopTavernObservedRegexV1[] = [];
  const byId = new Map<string, StoredCharacterRegex | null>();
  const unusableItems: WorkshopTavernUnusableRegexV1[] = [];
  projectHostItems(capture.rawRegexes, {
    project: (raw) => normalizeCharacterRegex(raw, {
      stage: 'content-projection',
      field: 'character-regex',
    }),
    // Workshop installs only character Regex, so only here does its marker claim an item.
    ownedFailure: (raw) => (
      parseWorkshopManagedEntryMarkerV1(recordOrEmpty(raw).scriptName) !== null
        ? 'source-regex-ledger-mismatch'
        : null
    ),
    accept: (regex, raw) => {
      regexes.push(regex);
      byId.set(regex.id, byId.has(regex.id) ? null : { regex, raw: recordOrEmpty(raw) });
    },
    skip: (raw, position) => { unusableItems.push(unusableRegex(raw, position)); },
  });
  return Object.freeze({
    target: Object.freeze(capture.target),
    rawRegexes: Object.freeze(capture.rawRegexes),
    regexes: Object.freeze(regexes),
    byId,
    unusableItems: Object.freeze(unusableItems),
  });
}

function captureRawCharacterRegexes(
  host: SillyTavernHost,
  timers: HostTimers,
): Effect.Effect<WorkshopTavernCharacterRegexCapture, unknown> {
  return withDeadline(
    timers,
    'captureWorkshopCharacterRegexes',
    (signal) => host.captureWorkshopCharacterRegexes({ signal }),
    undefined,
    host.describeWorkshopReads,
  ).pipe(Effect.map(normalizeCharacterRegexCapture));
}

function normalizeCharacterScriptCapture(
  input: unknown,
): WorkshopTavernCharacterScriptCapture {
  const capture = parseHostShape(characterScriptCaptureSchema, input, 'character-response-invalid');
  const report = inspectTavernHelperScriptTreesV1(capture.rawTrees)!;
  return Object.freeze({
    target: Object.freeze(capture.target),
    rawTrees: Object.freeze(capture.rawTrees),
    ...report,
    hostScriptIds: Object.freeze(capture.hostScriptIds),
    hostScriptIdsComplete: capture.hostScriptIdsComplete,
    synchronized: capture.synchronized,
    ...(capture.synchronization === undefined
      ? {}
      : { synchronization: Object.freeze({ ...capture.synchronization }) }),
    ...(capture.helperIdentifiesCharacter === undefined
      ? {}
      : { helperIdentifiesCharacter: capture.helperIdentifiesCharacter }),
    ...(capture.containerWritable === undefined
      ? {}
      : { containerWritable: capture.containerWritable }),
    ...(capture.activeMatchesStored === undefined
      ? {}
      : { activeMatchesStored: capture.activeMatchesStored }),
  });
}

/**
 * Validates each stored external Regex as the read model would, then keeps
 * only its locator. The bodies, which can be the size of the user's whole
 * collection, end with this read.
 */
function readRegexCollection(
  timers: HostTimers,
  hostOperation: 'getWorkshopGlobalRegexes' | 'getWorkshopPresetRegexes',
  scope: WorkshopTavernExternalRegexLocatorV1['scope'],
  operation: () => unknown,
): Effect.Effect<WorkshopTavernExternalRegexCollection, AdapterFailure> {
  return withDiagnostic(
    { stage: 'content-projection', field: 'regexes' },
    withDeadline(timers, hostOperation, operation).pipe(Effect.map((rawResponse) => {
      const rawRegexes = boundedRawEntriesSchema.parse(rawResponse);
      const locators: WorkshopTavernExternalRegexLocatorV1[] = [];
      const unusableItems: WorkshopTavernUnusableRegexV1[] = [];
      projectHostItems(rawRegexes, {
        project: (raw) => normalizeCharacterRegex(raw, {
          stage: 'content-projection',
          field: 'regexes',
        }),
        ownedFailure: () => null,
        accept: (regex, _raw, position) => {
          locators.push(Object.freeze(workshopTavernExternalRegexLocatorV1(scope, position, regex)));
        },
        skip: (raw, position) => { unusableItems.push(unusableRegex(raw, position)); },
      });
      return Object.freeze({
        locators: Object.freeze(locators),
        unusableItems: Object.freeze(unusableItems),
      });
    })),
  );
}

/** Unknown, never off, when the bridge or Helper cannot state the switch. */
function readExecutionSwitch<Value>(
  timers: HostTimers,
  hostOperation: 'captureWorkshopRegexExecution' | 'captureWorkshopScriptExecution',
  capture: (() => unknown) | undefined,
  schema: z.ZodType<Value>,
): Effect.Effect<Value | null> {
  if (capture === undefined) return Effect.succeed(null);
  return withDeadline(timers, hostOperation, () => capture()).pipe(
    Effect.flatMap((value) => Effect.try({ try: () => schema.parse(value), catch: (cause) => cause })),
    // A refused, late or malformed answer leaves the switch unknown.
    Effect.orElseSucceed(() => null),
  );
}

function readRegexExecution(
  host: SillyTavernHost,
  timers: HostTimers,
): Effect.Effect<WorkshopTavernEnvironmentV2['regexExecution']> {
  return readExecutionSwitch(
    timers,
    'captureWorkshopRegexExecution',
    () => host.captureWorkshopRegexExecution(),
    workshopTavernEnvironmentSchemaV2.shape.regexExecution.unwrap(),
  );
}

function readScriptExecution(
  host: SillyTavernHost,
  timers: HostTimers,
): Effect.Effect<WorkshopTavernEnvironmentV2['scriptExecution']> {
  const capture = host.captureWorkshopScriptExecution;
  return readExecutionSwitch(
    timers,
    'captureWorkshopScriptExecution',
    capture === undefined ? undefined : () => capture(),
    workshopTavernEnvironmentSchemaV2.shape.scriptExecution.unwrap(),
  );
}

function toHostWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntry,
): Readonly<Record<string, unknown>> {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  const parsed = workshopTavernWorldbookEntrySchemaV2.parse(projection);
  const extra = projectControlledWorldbookExtra(entry.extra);
  return {
    uid: parsed.uid,
    name: parsed.name,
    enabled: parsed.enabled,
    strategy: {
      type: parsed.strategy.type,
      keys: [...parsed.strategy.keys],
      keys_secondary: {
        logic: parsed.strategy.keysSecondary.logic,
        keys: [...parsed.strategy.keysSecondary.keys],
      },
      scan_depth: parsed.strategy.scanDepth,
    },
    position: { ...parsed.position },
    content: parsed.content,
    probability: parsed.probability,
    recursion: {
      prevent_incoming: parsed.recursion.preventIncoming,
      prevent_outgoing: parsed.recursion.preventOutgoing,
      delay_until: parsed.recursion.delayUntil,
    },
    effect: { ...parsed.effect },
    group: parsed.group,
    groupOverride: parsed.groupOverride,
    groupWeight: parsed.groupWeight,
    useGroupScoring: parsed.useGroupScoring === 'same_as_global'
      ? null
      : parsed.useGroupScoring,
    outletName: parsed.outletName,
    matchWholeWords: parsed.matchWholeWords,
    caseSensitive: parsed.caseSensitive,
    automationId: parsed.automationId,
    matchPersonaDescription: parsed.matchPersonaDescription,
    matchCharacterDescription: parsed.matchCharacterDescription,
    matchCharacterPersonality: parsed.matchCharacterPersonality,
    matchCharacterDepthPrompt: parsed.matchCharacterDepthPrompt,
    matchScenario: parsed.matchScenario,
    matchCreatorNotes: parsed.matchCreatorNotes,
    triggers: [...parsed.triggers],
    ignoreBudget: parsed.ignoreBudget,
    ...(extra === undefined ? {} : { extra }),
  };
}

function toRawCharacterRegex(
  parsed: WorkshopTavernObservedRegexV1,
): Readonly<Record<string, unknown>> {
  return {
    id: parsed.id,
    scriptName: parsed.scriptName,
    disabled: !parsed.enabled,
    ...tavernRegexCardContent(parsed),
  };
}

/**
 * Effect Kit's `TimerPort`, named through the host-operations kernel that this
 * area depends on. `undefined` keeps the kernel's default, the system clock.
 */
type HostTimers = HostOperationScope['timers'] | undefined;

/**
 * Bounds the caller's wait on `timers`. A read operation may forward the
 * signal so the owner can release this caller's interest when the deadline
 * expires; mutation wrappers ignore it, so an expired wait never cancels a write.
 */
function withDeadline<Value>(
  timers: HostTimers,
  hostOperation: keyof SillyTavernHost | keyof ApplyWorldbookWrites,
  operation: (signal: AbortSignal) => PromiseLike<Value> | Value,
  worldbookName?: string,
  describeReads?: HostFunction,
  externalSignal?: AbortSignal,
): Effect.Effect<Value, unknown> {
  // Ending the wait, also on interruption, aborts the read it still owns.
  return Effect.acquireUseRelease(
    Effect.sync(() => createHostOperationScope({
      operation: hostOperation,
      ...(timers === undefined ? {} : { timers }),
      ...(externalSignal === undefined ? {} : { signal: externalSignal }),
    })),
    (wait) => hostCall(() => withHostReadDeadline(wait, {
      hostOperation,
      ...(worldbookName === undefined ? {} : { worldbookName }),
      describeRequests: () => describeOwnedReads(describeReads).reads,
    }, operation)),
    (wait) => Effect.sync(() => wait.end()),
  );
}

/** Names the owned requests a timed-out read was still waiting for. */
function describeOwnedReads(describeReads: HostFunction | undefined): Readonly<{
  reads?: z.infer<typeof readEvidenceSchema>;
}> {
  if (describeReads === undefined) return {};
  try {
    const reads = readEvidenceSchema.safeParse(describeReads());
    return reads.success ? { reads: reads.data } : {};
  } catch {
    // Diagnostics cannot replace the timeout itself.
    return {};
  }
}

type AdapterFailure = WorkshopTavernAdapterError | WorkshopTavernMutationConflictError;

function adapterFailure(diagnostic: WorkshopTavernFailureDiagnostic, error: unknown): AdapterFailure {
  if (error instanceof WorkshopTavernAdapterError || error instanceof WorkshopTavernMutationConflictError) {
    return error;
  }
  if (
    (diagnostic.stage === 'apply-write' || diagnostic.stage === 'apply-preflight')
    && isMutationConflict(error)
  ) {
    return new WorkshopTavernMutationConflictError({ cause: error });
  }
  const submission = workshopTavernMutationNotSubmittedSchema.safeParse(error).success ? 'not-submitted' : 'unknown';
  return new WorkshopTavernAdapterError(diagnostic, { cause: error }, submission);
}

/** Names every failure of `operation`, thrown ones included, with `diagnostic`. */
function withDiagnostic<Value>(
  diagnostic: WorkshopTavernFailureDiagnostic,
  operation: Effect.Effect<Value, unknown>,
): Effect.Effect<Value, AdapterFailure> {
  return thrownAsFailure(operation).pipe(
    Effect.mapError((error) => adapterFailure(diagnostic, error)),
  );
}

/** A step that parses or checks its input; what it throws fails the step. */
function attempt<Value>(evaluate: () => Value): Effect.Effect<Value, unknown> {
  return Effect.try({ try: evaluate, catch: (error) => error });
}

function controlEntryKind(
  input: unknown,
): 'binding' | 'ledger' | null {
  return isRecord(input) ? controlEntryKindOf(input.name) : null;
}

function normalizeOwnershipControls(rawControls: readonly unknown[]): ControlEntryScan[] {
  const controls: ControlEntryScan[] = [];
  for (const rawEntry of rawControls) {
    const kind = controlEntryKind(rawEntry);
    if (kind === null) continue;
    try {
      const entry = normalizeWorldbookEntry(rawEntry, {
        stage: 'ownership-scan',
        field: 'worldbook-control-entry',
      });
      const strictEntry: Record<string, unknown> = { ...entry };
      delete strictEntry.extra;
      if (!workshopTavernWorldbookEntrySchemaV2.safeParse(strictEntry).success) {
        controls.push({ kind, status: 'invalid' });
        continue;
      }
      controls.push({
        kind,
        status: 'valid',
        entry,
      });
    } catch {
      controls.push({ kind, status: 'invalid' });
    }
  }
  return controls;
}

/**
 * An unbound book affects ownership only through a Binding that claims this
 * character. Treat a Binding the cache cannot decode as a possible claim.
 */
function mayClaimCharacter(controls: readonly ControlEntryScan[], characterId: string): boolean {
  return controls.some((control) => {
    if (control.kind !== 'binding') return false;
    if (control.status === 'invalid') return true;
    const binding = decodeWorkshopTavernBindingEntry(control.entry);
    return binding === null || binding.characterId === characterId;
  });
}

/**
 * Reads one book's control entries through the ownership scope. `hostCache`
 * lets a session preview answer from the host cache.
 */
function readOwnershipControls(
  host: SillyTavernHost,
  timers: HostTimers,
  name: string,
  hostCache: boolean,
): Effect.Effect<Readonly<{ rawControls: unknown[]; controls: ControlEntryScan[] }>, AdapterFailure> {
  return withDiagnostic(
    { stage: 'ownership-scan', field: 'worldbook-control-entry' },
    withDeadline(
      timers,
      'getWorldbook',
      (signal) => host.getWorldbook(name, {
        scope: 'ownership',
        ...(hostCache ? { cache: 'host' } : {}),
        signal,
      }),
      name,
      host.describeWorkshopReads,
    ).pipe(Effect.map((rawEntries) => unknownArraySchema.parse(rawEntries))),
  ).pipe(Effect.map((rawEntries) => {
    // Older bridges ignore the scope and still return ordinary entries.
    const rawControls = rawEntries.filter((entry) => controlEntryKind(entry) !== null);
    return { rawControls, controls: normalizeOwnershipControls(rawControls) };
  }));
}

/** The current card, its bindings and every Worldbook name, read together. */
function readCharacterWorldbooks(
  host: SillyTavernHost,
  timers: HostTimers,
  getCurrentCharacterId: () => Effect.Effect<string, AdapterFailure>,
): Effect.Effect<Readonly<{
  characterId: string;
  cardName: string;
  bindings: WorkshopTavernCharacterBindings;
  names: string[];
}>, AdapterFailure> {
  return Effect.all([
    getCurrentCharacterId(),
    withDiagnostic(
      { stage: 'character-session', field: 'card-name' },
      withDeadline(timers, 'getCurrentCharacterName', () => host.getCurrentCharacterName())
        .pipe(Effect.map((cardName) => characterNameSchema.parse(cardName))),
    ),
    withDiagnostic(
      { stage: 'ownership-scan', field: 'worldbook-bindings' },
      withDeadline(
        timers,
        'getCharWorldbookNames',
        (signal) => host.getCharWorldbookNames('current', { signal }),
        undefined,
        host.describeWorkshopReads,
      ).pipe(Effect.map((bindings) => workshopTavernCharacterBindingsSchema.parse(
        distinctBindings(bindings),
      ))),
    ),
    withDiagnostic(
      { stage: 'ownership-scan', field: 'worldbook-names' },
      withDeadline(
        timers,
        'getWorldbookNames',
        (signal) => host.getWorldbookNames({ signal }),
        undefined,
        host.describeWorkshopReads,
      ).pipe(Effect.map((names) => worldbookNamesSchema.parse(names))),
    ),
  ], { concurrency: 'unbounded' }).pipe(
    Effect.map(([characterId, cardName, bindings, names]) => ({ characterId, cardName, bindings, names })),
  );
}

function createReadAdapter(
  host: SillyTavernHost,
  timers: HostTimers,
  close: () => void = () => undefined,
  freshness: WorkshopTavernReadFreshness = 'durable',
): ReadAdapter {
  const getCurrentCharacterId = (): Effect.Effect<string, AdapterFailure> => withDiagnostic(
    { stage: 'character-session', field: 'character-id' },
    withDeadline(timers, 'getCurrentCharacterId', () => host.getCurrentCharacterId())
      .pipe(Effect.map((characterId) => workshopTavernCharacterIdSchema.parse(characterId))),
  );

  const captureCharacterRegexes = (): Effect.Effect<WorkshopTavernCharacterRegexCapture, AdapterFailure> => (
    withDiagnostic(
      { stage: 'content-projection', field: 'character-regex' },
      captureRawCharacterRegexes(host, timers),
    )
  );

  const scanOwnership = Effect.fn('tavern.adapter.scan-ownership')(function* () {
    const {
      characterId,
      cardName,
      bindings,
      names,
    } = yield* readCharacterWorldbooks(host, timers, getCurrentCharacterId);
    const uniqueNames = [...new Set(names)];
    if (bindings.additional.some((name) => (
      name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
      && !uniqueNames.includes(name)
    ))) {
      return yield* Effect.fail(new WorkshopTavernAdapterError({
        stage: 'ownership-scan',
        field: 'worldbook-bindings',
        reason: 'worldbook-binding-missing',
      }));
    }
    const candidateNames = yield* withDiagnostic(
      { stage: 'ownership-scan', field: 'worldbook-names' },
      attempt(() => workshopWorldbookNamesSchema.parse(uniqueNames.filter((name) => (
        name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
      )))),
    );
    const candidateNameSet = new Set(candidateNames);
    if (names.some((name, index) => (
      (name === bindings.primary || candidateNameSet.has(name))
      && names.indexOf(name) !== index
    ))) {
      return yield* Effect.fail(new WorkshopTavernAdapterError({
        stage: 'ownership-scan',
        field: 'worldbook-names',
        reason: 'worldbook-name-duplicate',
      }));
    }

    const readBook = Effect.fnUntraced(function* (name: string) {
      const readControls = (hostCache: boolean) => readOwnershipControls(host, timers, name, hostCache);
      // A session preview may take an unbound book from the host cache.
      // Bound books are content targets, and any possible claim on this
      // character is read from persistence before it can count.
      const bound = name === bindings.primary || bindings.additional.includes(name);
      let book: Effect.Success<ReturnType<typeof readControls>>;
      if (freshness !== 'session' || bound) {
        book = yield* readControls(false);
      } else {
        const cached = yield* readControls(true);
        book = mayClaimCharacter(cached.controls, characterId) ? yield* readControls(false) : cached;
      }
      // An unbound book that cannot claim this card has no reader after
      // discovery, so the scope can stop retaining its body. Bound books and
      // possible claimants stay for the content reads that follow.
      if (!bound && !mayClaimCharacter(book.controls, characterId)) {
        yield* Effect.sync(() => host.releaseWorkshopWorldbook?.(name));
      }
      return { name, ...book };
    });

    let entryCount = 0;
    let controlWorldbookCount = 0;
    const ownershipWorldbooks: OwnershipWorldbookScan[] = [];
    for (let offset = 0; offset < candidateNames.length; offset += OWNERSHIP_READ_CONCURRENCY) {
      // Settle a bounded batch before consuming results in discovery order.
      // A later fast failure must not hide earlier ownership evidence/errors.
      const batch = yield* Effect.forEach(
        candidateNames.slice(offset, offset + OWNERSHIP_READ_CONCURRENCY),
        (name) => Effect.result(readBook(name)),
        { concurrency: 'unbounded' },
      );
      for (const result of batch) {
        if (Result.isFailure(result)) return yield* Effect.fail(result.failure);
        const { name, rawControls, controls } = result.success;
        entryCount += rawControls.length;
        if (entryCount > WORKSHOP_TAVERN_READ_LIMITS.entries) {
          return yield* Effect.fail(new WorkshopTavernAdapterError({
            stage: 'ownership-scan',
            field: 'worldbook-control-entry',
            reason: 'size-limit-exceeded',
          }));
        }
        if (rawControls.length > 0) {
          controlWorldbookCount += 1;
          if (controlWorldbookCount > WORKSHOP_TAVERN_READ_LIMITS.worldbooks) {
            return yield* Effect.fail(new WorkshopTavernAdapterError({
              stage: 'ownership-scan',
              field: 'worldbook-names',
              reason: 'size-limit-exceeded',
            }));
          }
        }
        ownershipWorldbooks.push(Object.freeze({
          name,
          controls: Object.freeze(controls),
        }));
      }
    }

    return Object.freeze({
      characterId,
      cardName,
      bindings,
      worldbookNames: Object.freeze(uniqueNames),
      ownershipWorldbooks: Object.freeze(ownershipWorldbooks),
    });
  });

  const scanInstallations = Effect.fn('tavern.adapter.scan-installations')(function* () {
    const { characterId, cardName, bindings, names } = yield* readCharacterWorldbooks(
      host,
      timers,
      getCurrentCharacterId,
    );
    const linked = new Set([bindings.primary, ...bindings.additional]);
    const workshopNames = [...new Set(names)].filter((name) => (
      name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
    ));
    // Books the current card links come first, so a budget never hides them.
    const candidates = [
      ...workshopNames.filter((name) => linked.has(name)),
      ...workshopNames.filter((name) => !linked.has(name)),
    ].filter((name) => workshopTavernWorldbookNameSchema.safeParse(name).success);
    let omittedBookCount = workshopNames.length - candidates.length;
    let entryCount = 0;
    const books: WorkshopTavernInstallationScanBook[] = [];
    let offset = 0;
    while (offset < candidates.length && books.length < WORKSHOP_TAVERN_READ_LIMITS.worldbooks) {
      const batchNames = candidates.slice(
        offset,
        offset + Math.min(OWNERSHIP_READ_CONCURRENCY, WORKSHOP_TAVERN_READ_LIMITS.worldbooks - books.length),
      );
      offset += batchNames.length;
      // Every book in a batch settles; one failure is that book's row.
      const batch = yield* Effect.forEach(
        batchNames,
        (name) => Effect.result(readOwnershipControls(host, timers, name, false)),
        { concurrency: 'unbounded' },
      );
      batch.forEach((result, index) => {
        const name = batchNames[index]!;
        if (Result.isFailure(result)) {
          const reason = result.failure;
          books.push(Object.freeze({
            name,
            status: 'unreadable',
            diagnostic: reason instanceof WorkshopTavernAdapterError
              ? reason.diagnostic
              : {
                  stage: 'ownership-scan' as const,
                  field: 'worldbook-control-entry' as const,
                  ...diagnoseTavernHostFailure(reason),
                },
          }));
          return;
        }
        // A book past the entry budget is counted, never partly listed.
        if (entryCount + result.success.rawControls.length > WORKSHOP_TAVERN_READ_LIMITS.entries) {
          omittedBookCount += 1;
          return;
        }
        entryCount += result.success.rawControls.length;
        books.push(Object.freeze({
          name,
          status: 'read',
          controls: Object.freeze(result.success.controls),
        }));
      });
    }
    omittedBookCount += candidates.length - offset;
    return Object.freeze({
      characterId,
      cardName,
      bindings,
      workshopWorldbookNames: Object.freeze(workshopNames),
      books: Object.freeze(books),
      omittedBookCount,
    });
  });

  return Object.freeze({
    close,

    getCurrentCharacterId,

    scanOwnership,

    scanInstallations,

    describeCharacterLinks(characterIds: readonly string[], migration?: boolean): Effect.Effect<WorkshopTavernCharacterLinks, AdapterFailure> {
      const describe = host.describeWorkshopCharacterLinks;
      return withDiagnostic(
        { stage: 'ownership-scan', field: 'worldbook-bindings' },
        Effect.suspend(() => {
          if (describe === undefined) {
            return Effect.fail(new WorkshopTavernHostError(
              'host-capability-unavailable',
              'SillyTavern character links are unavailable',
            ));
          }
          const requested = linkingCharacterIdsSchema
            .parse([...new Set(characterIds)]);
          return withDeadline(
            timers,
            'describeWorkshopCharacterLinks',
            (signal) => describe({ characterIds: requested, signal, ...(migration && { migration }) }),
          ).pipe(Effect.map((links) => characterLinksSchema.parse(links)));
        }),
      );
    },

    readWorldbook(name, options): Effect.Effect<WorkshopTavernWorldbookProjection, AdapterFailure> {
      return withDiagnostic(
        { stage: 'content-projection', field: 'worldbook' },
        attempt(() => workshopTavernWorldbookNameSchema.parse(name)),
      ).pipe(Effect.flatMap((parsedName) => withDiagnostic(
        { stage: 'content-projection', field: 'worldbook-entry' },
        withDeadline(
          timers,
          'readWorkshopWorldbookSnapshot',
          // Only the raw's serialization or validation is kept, never the
          // raw; older bridges ignore the shape and detach a full snapshot.
          (signal) => host.readWorkshopWorldbookSnapshot(parsedName, {
            signal,
            shape: options?.fingerprintOnly ? 'fingerprint' : 'entries',
          }),
          parsedName,
          host.describeWorkshopReads,
        ).pipe(Effect.flatMap((rawSnapshot) => {
          const snapshot = normalizeWorldbookSnapshot(
            parsedName,
            rawSnapshot,
            options?.skipUnusableEntries === true,
            options,
          );
          return snapshot.projection === null
            ? Effect.fail(new WorkshopTavernHostError('worldbook-missing', 'SillyTavern Worldbook is unavailable'))
            : Effect.succeed(snapshot.projection);
        })),
      )));
    },

    captureCharacterRegexes,

    readCharacterRegexes(): Effect.Effect<readonly WorkshopTavernObservedRegexV1[], AdapterFailure> {
      return captureCharacterRegexes().pipe(Effect.map((capture) => capture.regexes));
    },

    captureCharacterScripts(options): Effect.Effect<WorkshopTavernCharacterScriptCapture | null, AdapterFailure> {
      const capture = host.captureWorkshopCharacterScripts;
      if (capture === undefined) return Effect.succeed(null);
      return withDiagnostic(
        { stage: 'content-projection', field: 'character-scripts' },
        withDeadline(
          timers,
          'captureWorkshopCharacterScripts',
          (signal) => capture(options?.compareActive === true ? { signal, compareActive: true } : { signal }),
          undefined,
          host.describeWorkshopReads,
        ).pipe(Effect.map(normalizeCharacterScriptCapture)),
      );
    },

    readGlobalRegexes(): Effect.Effect<WorkshopTavernExternalRegexCollection, AdapterFailure> {
      return readRegexCollection(
        timers,
        'getWorkshopGlobalRegexes',
        'global',
        () => host.getWorkshopGlobalRegexes(),
      );
    },

    readPresetRegexes(): Effect.Effect<WorkshopTavernExternalRegexCollection, AdapterFailure> {
      return readRegexCollection(
        timers,
        'getWorkshopPresetRegexes',
        'preset',
        () => host.getWorkshopPresetRegexes(),
      );
    },

    readEnvironment(): Effect.Effect<EnvironmentCapture> {
      return Effect.all([
        readRegexExecution(host, timers),
        readScriptExecution(host, timers),
      ], { concurrency: 'unbounded' }).pipe(Effect.map(([regexExecution, scriptExecution]) => Object.freeze({
        environment: workshopTavernEnvironmentSchemaV2.parse({
          runtime: null,
          extensions: [],
          regexExecution,
          scriptExecution,
        }),
        coverage: Object.freeze({
          runtime: false,
          extensions: false,
          regexExecution: regexExecution !== null,
          scriptExecution: scriptExecution !== null,
        }),
      })));
    },
  });
}

/** A write that does not name the target it was built from, refused before the owner sees it. */
function inadmissibleMutation(
  origin: 'mutation-incompatible' | 'target-exists' = 'mutation-incompatible',
): WorkshopTavernMutationConflictError {
  return new WorkshopTavernMutationConflictError({
    conflict: origin === 'target-exists' ? 'target-exists' : 'target-changed',
    attribution: { origin, checkpoint: 'mutation-admission' },
  });
}

/** A book observed without a write precondition must never authorize creation or replacement. */
function writeFingerprint(expected: WorkshopTavernWorldbookProjection): string {
  if (expected.rawFingerprint === undefined) throw inadmissibleMutation();
  return expected.rawFingerprint;
}

export function createSillyTavernWorkshopAdapter(
  source: unknown,
  { timers }: Readonly<{
    /** The clock of every host read deadline; tests pass virtual timers. Defaults to the system's. */
    timers?: HostOperationScope['timers'];
  }> = {},
): WorkshopTavernAdapter {
  const host = requireHost(source);
  const reader = createReadAdapter(host, timers);

  /** One host write, its failures named by `field`. */
  const write = (
    field: WorkshopTavernFailureDiagnostic['field'],
    submit: () => unknown,
  ): Effect.Effect<void, AdapterFailure> => withDiagnostic(
    { stage: 'apply-write', field },
    hostCall(submit),
  ).pipe(Effect.asVoid);

  // Both maintenance operations use the same captured file identity. Their
  // owners reread that file before applying the detach or deletion.
  function mutateStoredWorldbook(
    field: 'worldbook' | 'worldbook-control-entry',
    mutate: HostFunction | undefined,
    name: string,
    expected: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): Effect.Effect<void, AdapterFailure> {
    return write(field, () => {
      if (mutate === undefined) {
        throw new WorkshopTavernAdapterError({
          stage: 'apply-write', field, reason: 'host-capability-unavailable',
        }, undefined, 'not-submitted');
      }
      const parsedName = workshopTavernWorldbookNameSchema.parse(name);
      if (!parsedName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX) || expected.name !== parsedName) {
        throw inadmissibleMutation();
      }
      return mutate(parsedName, writeFingerprint(expected), assertCanSubmit);
    });
  }

  return Object.freeze({
    ...reader,
    createReadScope(options): ReadAdapter {
      // A cached controller can still receive a bridge from an older release.
      if (host.createWorkshopReadScope === undefined) return reader;
      // Older bridges ignore the options, which keeps their scopes durable.
      const scope = host.createWorkshopReadScope(options?.freshness === 'session'
        ? { freshness: 'session' }
        : options?.bindingReadback ? { bindingReadback: options.bindingReadback } : undefined);
      const names = [
        'getCharWorldbookNames',
        'getWorldbookNames',
        'getWorldbook',
        'readWorkshopWorldbookSnapshot',
        'captureWorkshopCharacterRegexes',
      ] as const;
      if (
        !isRecord(scope)
        || names.some((name) => typeof scope[name] !== 'function')
        // Bridges released before read cancellation have no close capability.
        || (scope.close !== undefined && typeof scope.close !== 'function')
        || (scope.describeWorkshopReads !== undefined && typeof scope.describeWorkshopReads !== 'function')
        || (scope.releaseWorkshopWorldbook !== undefined && typeof scope.releaseWorkshopWorldbook !== 'function')
      ) {
        throw new TypeError('SillyTavern read scope is incompatible');
      }
      if (
        scope.captureWorkshopCharacterScripts !== undefined
        && typeof scope.captureWorkshopCharacterScripts !== 'function'
      ) {
        throw new TypeError('SillyTavern read scope is incompatible');
      }
      const reads = {
        ...Object.fromEntries(names.map((name) => [name, scope[name]])),
        // A scope reads scripts only when its bridge can also install them.
        captureWorkshopCharacterScripts: scope.captureWorkshopCharacterScripts,
      } as Pick<SillyTavernHost, typeof names[number] | 'captureWorkshopCharacterScripts'>;
      const close = scope.close as HostFunction | undefined;
      const describeWorkshopReads = scope.describeWorkshopReads as HostFunction | undefined;
      const releaseWorkshopWorldbook = scope.releaseWorkshopWorldbook as HostFunction | undefined;
      return createReadAdapter({
        ...host,
        ...reads,
        releaseWorkshopWorldbook: releaseWorkshopWorldbook === undefined
          ? undefined
          : (name) => releaseWorkshopWorldbook.call(scope, name),
        describeWorkshopReads: describeWorkshopReads === undefined
          ? undefined
          : () => describeWorkshopReads.call(scope),
        // A scope shares its settings read with the scan; older scopes leave
        // links to the bridge's own read.
        ...(host.describeWorkshopCharacterLinks !== undefined
          && typeof scope.describeWorkshopCharacterLinks === 'function'
          ? { describeWorkshopCharacterLinks: scope.describeWorkshopCharacterLinks as HostFunction }
          : {}),
      }, timers, () => {
        try {
          close?.call(scope);
          // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Closing aborts the scope's remaining reads after the capture settled; a bridge that cannot close leaves only reads its own deadlines end.
        } catch {
          // Cleanup cannot replace the capture's own result.
        }
      }, options?.freshness ?? 'durable');
    },

    mutateCharacterRegexes(
      mutation: WorkshopTavernCharacterRegexMutation,
      assertCanSubmit?: () => void,
    ): Effect.Effect<void, AdapterFailure> {
      return write('regexes', () => {
        const { capture } = mutation;
        const exactTarget = (expected: WorkshopTavernObservedRegexV1) => {
          const observed = capture.byId.get(expected.id);
          if (!observed || (observed.regex !== expected && !canonicalJsonEquals(observed.regex, expected))) {
            throw inadmissibleMutation();
          }
          return { expected, raw: observed.raw };
        };
        const removals = mutation.removals.map(({ expected }) => {
          const target = exactTarget(expected);
          return {
            id: target.expected.id,
            scriptName: target.expected.scriptName,
            expected: target.raw,
          };
        });
        const updates = mutation.updates.map((update) => {
          if (update.kind === 'enabled') {
            const target = exactTarget(update.expected);
            return {
              id: target.expected.id,
              scriptName: target.expected.scriptName,
              expectedScriptName: target.expected.scriptName,
              expected: target.raw,
              mode: 'merge' as const,
              fields: { disabled: !update.enabled },
            };
          }
          const { regex } = update;
          const target = update.expected === null
            ? null
            : exactTarget(update.expected);
          if (target === null && capture.byId.has(regex.id)) throw inadmissibleMutation('target-exists');
          return {
            id: regex.id,
            scriptName: regex.scriptName,
            expectedScriptName: target?.expected.scriptName ?? null,
            expected: target?.raw ?? null,
            mode: update.preserveUnknownFields ? 'merge' as const : 'replace' as const,
            fields: toRawCharacterRegex(regex),
          };
        });
        return host.mutateWorkshopCharacterRegexes({
          target: capture.target,
          expectedRawRegexes: capture.rawRegexes,
          removals,
          updates,
          managedOrderIds: mutation.managedOrderIds,
        } satisfies CharacterRegexMutation, assertCanSubmit);
      });
    },

    mutateCharacterScripts(
      mutation: WorkshopTavernCharacterScriptMutation,
      assertCanSubmit?: () => void,
    ): Effect.Effect<void, AdapterFailure> {
      const mutate = host.mutateWorkshopCharacterScripts;
      return write('character-scripts', () => {
        if (mutate === undefined) {
          throw new WorkshopTavernAdapterError({
            stage: 'apply-write',
            field: 'character-scripts',
            reason: 'host-capability-unavailable',
          }, undefined, 'not-submitted');
        }
        // The capture and target projection already admitted these values.
        // The owner checks the raw collection again before touching storage.
        const updates = mutation.updates.map((update) => (
          update.kind === 'enabled'
            ? { id: update.id, mode: 'enabled' as const, enabled: update.enabled }
            : {
                id: update.script.id,
                mode: 'replace' as const,
                existing: update.existing,
                fields: { type: 'script', ...update.script },
              }
        ));
        return mutate({
          target: mutation.target,
          expectedRawTrees: mutation.expectedRawTrees,
          removals: mutation.removals,
          updates,
        } satisfies CharacterScriptMutation, assertCanSubmit);
      });
    },

    checkWorldbookCache(name, expected, options): Effect.Effect<void, unknown> {
      const check = host.applyWorldbookWrites?.checkWorldbookCache;
      if (check === undefined) return Effect.void;
      return attempt(() => {
        const parsedName = workshopTavernWorldbookNameSchema.parse(name);
        if (expected !== null && expected.name !== parsedName) throw inadmissibleMutation();
        return parsedName;
      }).pipe(Effect.flatMap((parsedName) => withDiagnostic(
        { stage: 'apply-preflight', field: 'worldbook' },
        withDeadline(timers, 'checkWorldbookCache', (signal) => check(parsedName, expected === null ? null : writeFingerprint(expected), {
          signal, ...(options?.ifAvailable ? { ifAvailable: true } : {}),
        }), parsedName, undefined, options?.signal),
      )), Effect.asVoid);
    },

    rewritesWorldbookEntries: host.applyWorldbookWrites?.rewriteWorkshopWorldbookEntries !== undefined,

    setWorldbookEntriesEnabled(
      name: string,
      changes: readonly WorkshopTavernWorldbookEnabledChange[],
      expected?: WorkshopTavernWorldbookProjection,
      assertCanSubmit?: () => void,
    ): Effect.Effect<WorkshopTavernWriteResult, unknown> {
      const applyWrites = expected === undefined ? undefined : host.applyWorldbookWrites;
      const rewrites = changes.some(({ entry }) => entry !== undefined);
      return attempt(() => {
        if (expected !== undefined && expected.name !== name) throw inadmissibleMutation();
        return worldbookEnabledChangesSchema.parse(changes);
      }).pipe(
        Effect.flatMap((parsedChanges) => write('worldbook-entry', () => {
          if (!rewrites) {
            return (applyWrites?.setWorkshopWorldbookEntriesEnabled ?? host.setWorkshopWorldbookEntriesEnabled)(
              workshopTavernWorldbookNameSchema.parse(name),
              parsedChanges,
              expected === undefined ? undefined : writeFingerprint(expected),
              assertCanSubmit,
            );
          }
          // Only the apply's in-place writer keeps the host fields of an entry it rewrites.
          const rewrite = applyWrites?.rewriteWorkshopWorldbookEntries;
          if (rewrite === undefined) {
            throw new WorkshopTavernAdapterError({
              stage: 'apply-write', field: 'worldbook-entry', reason: 'host-capability-unavailable',
            }, undefined, 'not-submitted');
          }
          return rewrite(
            workshopTavernWorldbookNameSchema.parse(name),
            parsedChanges.map(({ entry, ...change }) => (entry === undefined
              ? change
              : { ...change, entry: toHostWorldbookEntry({ ...entry, enabled: change.enabled }) })),
            expected === undefined ? undefined : writeFingerprint(expected),
            assertCanSubmit,
          );
        })),
        Effect.as(applyWrites === undefined ? undefined : 'submitted' as const),
      );
    },

    replaceWorldbook(
      name: string,
      expected: WorkshopTavernWorldbookProjection | null,
      entries: readonly WorkshopTavernHostWorldbookEntry[],
      assertCanSubmit?: () => void,
    ): Effect.Effect<WorkshopTavernWriteResult, unknown> {
      return attempt(() => {
        const parsedName = workshopTavernWorldbookNameSchema.parse(name);
        if (expected !== null && expected.name !== parsedName) throw inadmissibleMutation();
        return parsedName;
      }).pipe(
        // Apply preflight already read the target. Older owners retain their
        // independent precondition and durable-confirmation reads.
        Effect.flatMap((parsedName) => write('worldbook-entry', () => (
          host.applyWorldbookWrites?.createOrReplaceWorldbook ?? host.createOrReplaceWorldbook
        )(
          parsedName,
          entries.map(toHostWorldbookEntry),
          { render: 'debounced' },
          expected === null ? null : writeFingerprint(expected),
          assertCanSubmit,
        ))),
        Effect.as(host.applyWorldbookWrites === undefined ? undefined : 'submitted' as const),
      );
    },

    rebindCurrentCharacter(
      expectedCharacterId: string,
      expectedBindings: WorkshopTavernCharacterBindings,
      targetBindings: WorkshopTavernCharacterBindings,
      assertCanSubmit?: () => void,
      bindingReadback?: object,
    ): Effect.Effect<void, AdapterFailure> {
      return write('worldbook-bindings', () => (
        host.applyWorldbookWrites?.rebindWorkshopCharacterWorldbooks ?? host.rebindWorkshopCharacterWorldbooks
      )(
        workshopTavernCharacterIdSchema.parse(expectedCharacterId),
        workshopTavernCharacterBindingsSchema.parse(expectedBindings),
        workshopTavernCharacterBindingsSchema.parse(targetBindings),
        assertCanSubmit,
        ...(bindingReadback ? [bindingReadback] : []),
      ));
    },

    reloadChat(characterId: string): Effect.Effect<void, unknown> {
      // An owner released before this call reloads inside its Regex writer.
      if (host.reloadWorkshopChat === undefined) return Effect.void;
      return hostCall(() => host.reloadWorkshopChat!(workshopTavernCharacterIdSchema.parse(characterId)))
        .pipe(Effect.asVoid);
    },

    installationMaintenance: Object.freeze({
      characterLinks: host.describeWorkshopCharacterLinks !== undefined,
      detachWorldbookBinding: host.detachWorkshopWorldbookBinding !== undefined,
      deleteWorldbook: host.deleteWorldbook !== undefined,
    }),

    installationGlobalReset: host.prepareWorkshopGlobalReset !== undefined
      && host.applyWorkshopGlobalReset !== undefined,

    detachWorldbookBinding(name, expected, assertCanSubmit?: () => void) {
      return mutateStoredWorldbook('worldbook-control-entry', host.detachWorkshopWorldbookBinding, name, expected, assertCanSubmit)
        .pipe(Effect.as('submitted' as const));
    },

    deleteWorldbook(name, expected, assertCanSubmit?: () => void) {
      return mutateStoredWorldbook('worldbook', host.deleteWorldbook, name, expected, assertCanSubmit);
    },

    prepareGlobalReset() {
      if (host.prepareWorkshopGlobalReset === undefined) {
        return Effect.fail(new WorkshopTavernAdapterError({
          stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-capability-unavailable',
        }, undefined, 'not-submitted'));
      }
      return withDiagnostic(
        { stage: 'ownership-scan', field: 'worldbook-bindings' },
        hostCall(() => host.prepareWorkshopGlobalReset!()).pipe(
          Effect.flatMap((value) => Effect.try({ try: () => {
            if (!isRecord(value) || typeof value.planHash !== 'string') throw new TypeError('Global Reset plan is invalid');
            return {
              planHash: value.planHash,
              summary: workshopTavernGlobalResetSummarySchemaV1.parse(value.summary),
            } as Readonly<{ planHash: string; summary: import('@daoyuan/domain/tavern').WorkshopTavernGlobalResetSummaryV1 }>;
          }, catch: (error) => error })),
        ),
      );
    },

    applyGlobalReset(planHash: string, assertCanSubmit?: () => void) {
      if (host.applyWorkshopGlobalReset === undefined) {
        return Effect.fail(new WorkshopTavernAdapterError({
          stage: 'apply-write', field: 'worldbook-bindings', reason: 'host-capability-unavailable',
        }, undefined, 'not-submitted'));
      }
      return withDiagnostic(
        { stage: 'apply-write', field: 'worldbook-bindings' },
        hostCall(() => host.applyWorkshopGlobalReset!(planHash, assertCanSubmit)).pipe(Effect.asVoid),
      );
    },
  });
}
