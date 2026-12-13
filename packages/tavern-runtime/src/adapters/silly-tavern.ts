import {
  WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT,
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  parseWorkshopManagedEntryMarkerV1,
  workshopTavernEnvironmentSchemaV2,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernRegexEnabledFromDisabled,
  workshopTavernUnusableRegexSchemaV1,
  workshopTavernUnusableWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernEnvironmentV2,
  type WorkshopTavernExternalRegexV1,
  type WorkshopTavernFailureDiagnostic,
  boundWorkshopTavernFailureEvidenceV3,
  workshopTavernFailureDiagnosticSchemaV6,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernCacheConflictEvidenceV1,
  type WorkshopTavernSnapshotCoverageV2,
  type WorkshopTavernSnapshotUnusableItemV1,
  type WorkshopTavernUnusableRegexV1,
  type WorkshopTavernUnusableWorldbookEntryV1,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import {
  inspectTavernHelperScriptTreesV1,
  workshopTavernObservedScriptSchemaV1,
  type TavernHelperScriptTreeObservationV1,
  type WorkshopTavernObservedScriptV1,
  type TavernHelperScriptObservationReportV1,
} from '@daoyuan/domain/tavern/helper-script';
import { canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS,
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  controlEntryKindOf,
  decodeWorkshopTavernBindingEntry,
  workshopTavernCharacterIdSchema,
  workshopTavernWorldbookNameSchema,
  type WorkshopTavernHostWorldbookEntry,
  characterScriptSynchronizationSchema,
  type CharacterScriptSynchronization,
} from '../domain';

import { withHostReadDeadline } from '../host-operations/deadline';
import {
  isMutationConflict,
  readMutationConflict,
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

const OWNERSHIP_READ_CONCURRENCY = 4;
const CHARACTER_REGEX_PLACEMENTS = new Set([1, 2, 3, 5, 6]);

export const workshopTavernCharacterBindingsSchema = z.strictObject({
  primary: workshopTavernWorldbookNameSchema.nullable(),
  additional: z.array(workshopTavernWorldbookNameSchema)
    .max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks)
    .refine((names) => new Set(names).size === names.length),
});
const characterSessionIndexSchema = z.union([
  z.string(),
  z.number().finite(),
]);
const characterRegexTargetSchema = z.object({
  sessionIndex: characterSessionIndexSchema,
  avatar: workshopTavernCharacterIdSchema,
});
const characterRegexCaptureSchema = z.object({
  target: characterRegexTargetSchema,
  rawRegexes: z.array(z.unknown())
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
});
const characterScriptCaptureSchema = z.object({
  target: characterRegexTargetSchema,
  rawTrees: z.array(z.unknown())
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries),
  hostScriptIds: z.array(z.string())
    .max(WORKSHOP_TAVERN_READ_LIMITS.entries * 2),
  hostScriptIdsComplete: z.boolean().default(true),
  synchronized: z.boolean().default(true),
  // Evidence only: an older bridge omits it, and a shape this reader cannot
  // decode is dropped rather than failing the capture.
  synchronization: characterScriptSynchronizationSchema.optional().catch(undefined),
  // An older bridge, or one that cannot read Helper's version, omits it.
  helperIdentifiesCharacter: z.boolean().optional(),
  // An older bridge omits it; its writer still refuses an unwritable field.
  containerWritable: z.boolean().optional(),
  // Only when asked; an older bridge omits it.
  activeMatchesStored: z.boolean().optional(),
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
export type WorkshopTavernCharacterLinks = Readonly<{
  cards: readonly Readonly<{
    characterKey: string;
    characterId: string | null;
    displayName: string | null;
    worldbookNames: readonly string[];
  }>[];
  /** False when the record or name budget left links unlisted. */
  complete: boolean;
  /** First failed read, without character identity or raw host error text. */
  diagnostic?: WorkshopTavernFailureDiagnostic;
}>;
export type WorkshopTavernWorldbookProjection = Readonly<{
  name: string;
  entries: readonly WorkshopTavernHostWorldbookEntry[];
  /** Serialized whole raw book, including unmodelled fields; managed books use canonical JSON. */
  rawFingerprint: string;
  /** Stored entries `skipUnusableEntries` left out of `entries`; the book itself is untouched. */
  unusableItems: readonly WorkshopTavernUnusableWorldbookEntryV1[];
}>;
type CharacterRegexTarget = Readonly<{
  sessionIndex: string | number;
  avatar: string;
}>;
/** A stored Regex collection, in any scope, as the read model sees it. */
export type WorkshopTavernRegexCollection = Readonly<{
  regexes: readonly WorkshopTavernObservedRegexV1[];
  /** Stored items left out of `regexes`; they stay on the host. */
  unusableItems: readonly WorkshopTavernUnusableRegexV1[];
}>;
export type WorkshopTavernCharacterRegexCapture = WorkshopTavernRegexCollection & Readonly<{
  target: CharacterRegexTarget;
  /** Every stored item, the unusable ones included. */
  rawRegexes: readonly unknown[];
}>;
/**
 * The current character's Tavern Helper script collection: the raw items a
 * write compares and preserves, the same items as Helper loads them, and the
 * IDs Helper's global and preset collections occupy.
 */
export type WorkshopTavernCharacterScriptCapture = TavernHelperScriptObservationReportV1 & Readonly<{
  target: CharacterRegexTarget;
  rawTrees: readonly unknown[];
  hostScriptIds: readonly string[];
  hostScriptIdsComplete: boolean;
  synchronized: boolean;
  /** How the loaded scripts compared with storage; absent from an older owner bridge. */
  synchronization?: CharacterScriptSynchronization;
  /**
   * False when the installed Tavern Helper keys character scripts by display
   * name (before 4.11.0) and another card shares this one's name, so its
   * save could reach the namesake. Absent when unknown: an older owner
   * bridge or an unstated Helper version, where the owner's write decides.
   */
  helperIdentifiesCharacter?: boolean;
  /**
   * False when Helper's character settings field is stored as an entry list,
   * which a script write would replace together with the character's
   * variables. Absent from an older owner bridge, where the owner's write
   * decides.
   */
  containerWritable?: boolean;
  /**
   * Whether Tavern Helper runs the stored collection, apart from the state
   * running scripts rewrite. Present only when the capture was asked to
   * compare (`compareActive`); an older owner bridge omits it, and its writer
   * would write an already stored target again, so nothing recovers there.
   */
  activeMatchesStored?: boolean;
}>;
export type CapturedWorkshopTavernState =
  WorkshopTavernOwnershipScan & Readonly<{
    worldbooks: readonly WorkshopTavernWorldbookProjection[];
    regexes: readonly WorkshopTavernObservedRegexV1[];
    externalRegexes: readonly WorkshopTavernExternalRegexV1[];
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
  target: CharacterRegexTarget;
  expectedRawRegexes: readonly unknown[];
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
export type WorkshopTavernCharacterScriptMutation = Readonly<{
  target: CharacterRegexTarget;
  expectedRawTrees: readonly unknown[];
  removals: readonly string[];
  updates: readonly (
    | Readonly<{ kind: 'enabled'; id: string; enabled: boolean }>
    | Readonly<{ kind: 'content'; existing: boolean; script: WorkshopTavernObservedScriptV1 }>
  )[];
}>;

export type WorkshopTavernWorldbookEnabledChange = Readonly<{
  uid: number;
  expectedEnabled: boolean;
  enabled: boolean;
}>;

type ReadAdapter = Readonly<{
  getCurrentCharacterId(): Promise<string>;
  scanOwnership(): Promise<WorkshopTavernOwnershipScan>;
  /**
   * `skipUnusableEntries` leaves out entries the read model cannot represent,
   * unless they claim Workshop identity. Only a book Workshop does not manage
   * may ask for it: every managed entry is part of the installation.
   * `fingerprintOnly` skips the content projection (no entries) and keeps the
   * canonical raw fingerprint, which is all maintenance writes compare.
   */
  readWorldbook(
    name: string,
    options?: Readonly<{ skipUnusableEntries?: boolean; fingerprintOnly?: boolean }>,
  ): Promise<WorkshopTavernWorldbookProjection>;
  captureCharacterRegexes(): Promise<WorkshopTavernCharacterRegexCapture>;
  readCharacterRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]>;
  /**
   * Null when the host cannot read and install Tavern Helper scripts.
   * `compareActive` also compares Helper's collection with the stored one.
   */
  captureCharacterScripts(
    options?: Readonly<{ compareActive?: boolean }>,
  ): Promise<WorkshopTavernCharacterScriptCapture | null>;
  readGlobalRegexes(): Promise<WorkshopTavernRegexCollection>;
  readPresetRegexes(): Promise<WorkshopTavernRegexCollection>;
  readEnvironment(): Promise<EnvironmentCapture>;
  scanInstallations(): Promise<WorkshopTavernInstallationScan>;
  /** Other cards' saved Workshop links, with the names of `characterIds`. */
  describeCharacterLinks(characterIds: readonly string[]): Promise<WorkshopTavernCharacterLinks>;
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
  createReadScope(options?: Readonly<{ freshness?: WorkshopTavernReadFreshness }>): ReadAdapter;
  /** Character Regex writes resolve after the owning host confirms persistence. */
  mutateCharacterRegexes(
    mutation: WorkshopTavernCharacterRegexMutation,
    assertCanSubmit?: () => void,
  ): Promise<void>;
  /**
   * Re-renders the current chat with the stored scoped Regexes, once, after an
   * apply that changed them is verified and recorded. Does nothing when
   * `characterId` is no longer the current character; the owner lets a native
   * chat save in flight land first. Optional for test doubles.
   */
  reloadChat?(characterId: string): Promise<void>;
  /** Resolves after durable readback, before which Helper never runs the change. */
  mutateCharacterScripts(
    mutation: WorkshopTavernCharacterScriptMutation,
    assertCanSubmit?: () => void,
  ): Promise<void>;
  /**
   * Read-only preflight check of the host's active World Info cache against
   * the captured book. Optional so older owner bridges and test doubles keep
   * working; the submission guard still checks the cache at write time.
   */
  checkWorldbookCache?(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    options?: Readonly<{ signal?: AbortSignal; ifAvailable?: boolean }>,
  ): Promise<void>;
  /** Current Worldbook saves return `submitted`; final readback confirms them. */
  setWorldbookEntriesEnabled(
    name: string,
    changes: readonly WorkshopTavernWorldbookEnabledChange[],
    expected?: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): Promise<WorkshopTavernWriteResult>;
  replaceWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection | null,
    entries: readonly WorkshopTavernHostWorldbookEntry[],
    assertCanSubmit?: () => void,
  ): Promise<WorkshopTavernWriteResult>;
  rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
    assertCanSubmit?: () => void,
  ): Promise<void>;
  /**
   * Installation maintenance, or null when this adapter cannot inspect.
   * Older owner bridges lack the optional character-link read, detach and deletion.
   */
  readonly installationMaintenance: Readonly<{
    characterLinks: boolean;
    detachWorldbookBinding: boolean;
    deleteWorldbook: boolean;
  }> | null;
  /**
   * Removes only the Binding entries from a Workshop book the owner finds
   * still `expected`. Always `submitted`: the final inspection verifies it.
   */
  detachWorldbookBinding(
    name: string,
    expected: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): Promise<WorkshopTavernWriteResult>;
  /** Deletes a whole Workshop book whose raw content the owner finds still `expected`. */
  deleteWorldbook(
    name: string,
    expected: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): Promise<void>;
}>;

// Cards with saved Workshop links, and requested cards, are each bounded by
// the maintenance linking-card count.
const characterLinksSchema = z.strictObject({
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

/** A write refused before submission because its admitted target no longer holds. */
export class WorkshopTavernMutationConflictError extends Error {
  /** The comparison that refused it; null when an owner from an older bundle did not name one. */
  readonly conflict: WorkshopTavernMutationConflict | null;
  /** Bounded Worldbook cache-conflict differences, when the owner reported them. */
  readonly cacheConflict: WorkshopTavernCacheConflictEvidenceV1 | undefined;

  constructor(options?: ErrorOptions & Readonly<{
    conflict?: WorkshopTavernMutationConflict;
  }>) {
    super('Workshop Tavern mutation target changed', options);
    this.name = 'WorkshopTavernMutationConflictError';
    this.conflict = options?.conflict ?? readMutationConflict(options?.cause);
    const raw = readMutationConflictCacheEvidence(options?.cause);
    this.cacheConflict = raw === undefined ? undefined : boundWorkshopTavernFailureEvidenceV3({ cacheConflict: raw }).cacheConflict;
  }
}

type HostFunction = (...args: unknown[]) => unknown;

// Host reply and mutation schemas, built once rather than per call.
const booleanSchema = z.boolean();
const nonEmptyStringSchema = z.string().min(1);
const nonEmptyStringsSchema = z.array(nonEmptyStringSchema);
const unknownArraySchema = z.array(z.unknown());
const boundedRawEntriesSchema = z.array(z.unknown())
  .max(WORKSHOP_TAVERN_READ_LIMITS.entries);
const characterNameSchema = z.string().max(WORKSHOP_TAVERN_READ_LIMITS.name);
const worldbookNamesSchema = z.array(z.string())
  .max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames);
const workshopWorldbookNamesSchema = z.array(workshopTavernWorldbookNameSchema);
const linkingCharacterIdsSchema = z.array(workshopTavernCharacterIdSchema)
  .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards);
const managedOrderIdsSchema = z.array(z.string().min(1).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier))
  .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries);
const worldbookEnabledChangesSchema = z.array(z.strictObject({
  uid: z.number().int().nonnegative().safe(),
  expectedEnabled: z.boolean(),
  enabled: z.boolean(),
})).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries);
const hostFunctionSchema = z.custom<HostFunction>((entry) => typeof entry === 'function');
const applyWorldbookWritesSchema = z.object({
  checkWorldbookCache: hostFunctionSchema.optional(),
  createOrReplaceWorldbook: hostFunctionSchema,
  setWorkshopWorldbookEntriesEnabled: hostFunctionSchema,
  rebindWorkshopCharacterWorldbooks: hostFunctionSchema,
});

type ApplyWorldbookWrites = Readonly<{
  checkWorldbookCache?: HostFunction;
  createOrReplaceWorldbook: HostFunction;
  setWorkshopWorldbookEntriesEnabled: HostFunction;
  rebindWorkshopCharacterWorldbooks: HostFunction;
}>;

type SillyTavernHost = Readonly<{
  /** Current owners can defer Worldbook verification to the apply's readback. */
  applyWorldbookWrites?: ApplyWorldbookWrites;
  createWorkshopReadScope?: HostFunction;
  describeWorkshopReads?: HostFunction;
  /** Absent from bridges released before script support and without Helper's script API. */
  captureWorkshopCharacterScripts?: HostFunction;
  /** Absent from bridges released before installation maintenance. */
  describeWorkshopCharacterLinks?: HostFunction;
  detachWorkshopWorldbookBinding?: HostFunction;
  deleteWorldbook?: HostFunction;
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

/** SillyTavern reads additional books as a distinct, non-empty set. */
function withDistinctAdditionalBindings(input: unknown): unknown {
  return isRecord(input) && Array.isArray(input.additional)
    ? { ...input, additional: [...new Set(input.additional.filter((name) => name !== ''))] }
    : input;
}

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
    requireCanonicalJson(value);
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
    group: raw.group ?? '',
    groupOverride: raw.groupOverride ?? false,
    groupWeight: normalizeFiniteNumber(raw.groupWeight ?? 100, 100),
    useGroupScoring: raw.useGroupScoring ?? 'same_as_global',
    outletName: raw.outletName ?? '',
    matchWholeWords: raw.matchWholeWords ?? null,
    caseSensitive: raw.caseSensitive ?? null,
    automationId: raw.automationId ?? '',
    matchPersonaDescription: raw.matchPersonaDescription ?? false,
    matchCharacterDescription: raw.matchCharacterDescription ?? false,
    matchCharacterPersonality: raw.matchCharacterPersonality ?? false,
    matchCharacterDepthPrompt: raw.matchCharacterDepthPrompt ?? false,
    matchScenario: raw.matchScenario ?? false,
    matchCreatorNotes: raw.matchCreatorNotes ?? false,
    triggers: raw.triggers ?? [],
    ignoreBudget: raw.ignoreBudget ?? false,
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

function normalizePlacement(
  regex: Record<string, unknown>,
  diagnostic: WorkshopTavernFailureDiagnostic,
): readonly number[] {
  const value = regex.placement;
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new WorkshopTavernAdapterError({
      ...diagnostic,
      field: 'character-regex.placement',
      reason: 'schema-invalid',
    }, undefined, 'unknown', { regex });
  }
  const placements: number[] = [];
  for (const placement of value) {
    if (
      typeof placement !== 'number'
      || !CHARACTER_REGEX_PLACEMENTS.has(placement)
    ) {
      throw new WorkshopTavernAdapterError({
        ...diagnostic,
        field: 'character-regex.placement',
        reason: 'schema-invalid',
      }, undefined, 'unknown', { regex });
    }
    placements.push(placement);
  }
  return placements;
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
  const placement = normalizePlacement(raw, diagnostic);
  const parsed = workshopTavernObservedRegexSchemaV1.safeParse({
    id: raw.id,
    scriptName: raw.scriptName ?? '',
    enabled: workshopTavernRegexEnabledFromDisabled(raw.disabled),
    findRegex: raw.findRegex ?? '',
    replaceString: raw.replaceString ?? '',
    trimStrings: raw.trimStrings ?? [],
    source: {
      userInput: placement.includes(1),
      aiOutput: placement.includes(2),
      slashCommand: placement.includes(3),
      worldInfo: placement.includes(5),
      reasoning: placement.includes(6),
    },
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

function sameObservedRegex(
  left: WorkshopTavernObservedRegexV1,
  right: WorkshopTavernObservedRegexV1,
): boolean {
  return canonicalJsonEquals(left, right);
}

function claimsWorkshopIdentity(input: unknown): boolean {
  return controlEntryKind(input) !== null
    || (isRecord(input) && (
      parseWorkshopManagedEntryMarkerV1(input.name) !== null
      || projectControlledWorldbookExtra(input.extra) !== undefined
    ));
}

/** A stored name fit for display: bounded, without control characters. */
function displayName(name: unknown): string | null {
  // Slice by code point first so a truncated name never contains a lone surrogate.
  return typeof name === 'string'
    ? Array.from(name).slice(0, 80).join('').replace(/[\p{Cc}\p{Cs}]/gu, ' ')
    : null;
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
    name: displayName(raw.name),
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
    name: displayName(raw.scriptName),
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
    accept: (item: Item, raw: unknown) => void;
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
    rule.accept(item, raw);
  });
}

function normalizeWorldbookSnapshot(
  name: string,
  input: unknown,
  skipUnusableEntries: boolean,
  fingerprintOnly = false,
): Readonly<{
  projection: WorkshopTavernWorldbookProjection | null;
}> {
  const snapshot = parseHostShape(worldbookSnapshotSchema, input, 'worldbook-response-invalid');
  if (snapshot.status === 'absent') {
    return Object.freeze({ projection: null });
  }
  if (fingerprintOnly) {
    return Object.freeze({
      projection: Object.freeze({ name, entries: [], rawFingerprint: requireCanonicalJson(snapshot.raw), unusableItems: [] }),
    });
  }
  // Managed replacement compares canonical fingerprints. A primary patch only
  // needs the complete serialized raw, including unusable/unmodelled fields.
  const rawFingerprint = skipUnusableEntries
    ? JSON.stringify(snapshot.raw)
    : requireCanonicalJson(snapshot.raw);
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
      rawFingerprint,
      unusableItems: Object.freeze(unusableItems),
    }),
  });
}

function normalizeCharacterRegexCapture(
  input: unknown,
): WorkshopTavernCharacterRegexCapture & Readonly<{
  /** The raw item of each entry in `regexes`, by position. */
  observedRawRegexes: readonly unknown[];
}> {
  const capture = parseHostShape(characterRegexCaptureSchema, input, 'character-response-invalid');
  const regexes: WorkshopTavernObservedRegexV1[] = [];
  const observedRawRegexes: unknown[] = [];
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
      observedRawRegexes.push(raw);
    },
    skip: (raw, position) => { unusableItems.push(unusableRegex(raw, position)); },
  });
  return Object.freeze({
    target: Object.freeze(capture.target),
    rawRegexes: Object.freeze(capture.rawRegexes),
    regexes: Object.freeze(regexes),
    observedRawRegexes: Object.freeze(observedRawRegexes),
    unusableItems: Object.freeze(unusableItems),
  });
}

async function captureRawCharacterRegexes(
  host: SillyTavernHost,
  timers: HostTimers,
): Promise<WorkshopTavernCharacterRegexCapture> {
  return normalizeCharacterRegexCapture(
    await withDeadline(
      timers,
      'captureWorkshopCharacterRegexes',
      (signal) => host.captureWorkshopCharacterRegexes({ signal }),
      undefined,
      host.describeWorkshopReads,
    ),
  );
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

async function readRegexCollection(
  timers: HostTimers,
  hostOperation: 'getWorkshopGlobalRegexes' | 'getWorkshopPresetRegexes',
  operation: () => unknown,
): Promise<WorkshopTavernRegexCollection> {
  return withDiagnostic(
    { stage: 'content-projection', field: 'regexes' },
    async () => {
      const rawRegexes = boundedRawEntriesSchema
        .parse(await withDeadline(timers, hostOperation, operation));
      const regexes: WorkshopTavernObservedRegexV1[] = [];
      const unusableItems: WorkshopTavernUnusableRegexV1[] = [];
      projectHostItems(rawRegexes, {
        project: (raw) => normalizeCharacterRegex(raw, {
          stage: 'content-projection',
          field: 'regexes',
        }),
        ownedFailure: () => null,
        accept: (regex) => { regexes.push(regex); },
        skip: (raw, position) => { unusableItems.push(unusableRegex(raw, position)); },
      });
      return Object.freeze({
        regexes: Object.freeze(regexes),
        unusableItems: Object.freeze(unusableItems),
      });
    },
  );
}

async function readRegexExecution(
  host: SillyTavernHost,
  timers: HostTimers,
): Promise<WorkshopTavernEnvironmentV2['regexExecution']> {
  try {
    return workshopTavernEnvironmentSchemaV2.shape.regexExecution.unwrap()
      .parse(await withDeadline(timers, 'captureWorkshopRegexExecution', () => host.captureWorkshopRegexExecution()));
  } catch {
    return null;
  }
}

/** Unknown, never off, when the bridge or Helper cannot state the switch. */
async function readScriptExecution(
  host: SillyTavernHost,
  timers: HostTimers,
): Promise<WorkshopTavernEnvironmentV2['scriptExecution']> {
  const capture = host.captureWorkshopScriptExecution;
  if (capture === undefined) return null;
  try {
    return workshopTavernEnvironmentSchemaV2.shape.scriptExecution.unwrap()
      .parse(await withDeadline(timers, 'captureWorkshopScriptExecution', () => capture()));
  } catch {
    return null;
  }
}

function toRawCharacterScript(
  script: WorkshopTavernObservedScriptV1,
): Readonly<Record<string, unknown>> {
  return { type: 'script', ...workshopTavernObservedScriptSchemaV1.parse(script) };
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
  regex: WorkshopTavernObservedRegexV1,
): Readonly<Record<string, unknown>> {
  const parsed = workshopTavernObservedRegexSchemaV1.parse(regex);
  return {
    id: parsed.id,
    scriptName: parsed.scriptName,
    disabled: !parsed.enabled,
    runOnEdit: parsed.runOnEdit,
    findRegex: parsed.findRegex,
    trimStrings: [...parsed.trimStrings],
    replaceString: parsed.replaceString,
    placement: [
      ...(parsed.source.userInput ? [1] : []),
      ...(parsed.source.aiOutput ? [2] : []),
      ...(parsed.source.slashCommand ? [3] : []),
      ...(parsed.source.worldInfo ? [5] : []),
      ...(parsed.source.reasoning ? [6] : []),
    ],
    substituteRegex: parsed.substituteRegex,
    minDepth: parsed.minDepth,
    maxDepth: parsed.maxDepth,
    markdownOnly: parsed.destination.display,
    promptOnly: parsed.destination.prompt,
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
async function withDeadline<Value>(
  timers: HostTimers,
  hostOperation: keyof SillyTavernHost | keyof ApplyWorldbookWrites,
  operation: (signal: AbortSignal) => PromiseLike<Value> | Value,
  worldbookName?: string,
  describeReads?: HostFunction,
  externalSignal?: AbortSignal,
): Promise<Value> {
  const wait = createHostOperationScope({
    operation: hostOperation,
    ...(timers === undefined ? {} : { timers }),
    ...(externalSignal === undefined ? {} : { signal: externalSignal }),
  });
  try {
    return await withHostReadDeadline(wait, {
      hostOperation,
      ...(worldbookName === undefined ? {} : { worldbookName }),
      describeRequests: () => describeOwnedReads(describeReads).reads,
    }, operation);
  } finally {
    wait.end();
  }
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

async function withDiagnostic<Value>(
  diagnostic: WorkshopTavernFailureDiagnostic,
  operation: () => PromiseLike<Value> | Value,
): Promise<Value> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof WorkshopTavernAdapterError || error instanceof WorkshopTavernMutationConflictError) {
      throw error;
    }
    if (
      (diagnostic.stage === 'apply-write' || diagnostic.stage === 'apply-preflight')
      && isMutationConflict(error)
    ) {
      throw new WorkshopTavernMutationConflictError({ cause: error });
    }
    const submission = workshopTavernMutationNotSubmittedSchema.safeParse(error).success ? 'not-submitted' : 'unknown';
    throw new WorkshopTavernAdapterError(diagnostic, { cause: error }, submission);
  }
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
async function readOwnershipControls(
  host: SillyTavernHost,
  timers: HostTimers,
  name: string,
  hostCache: boolean,
): Promise<Readonly<{ rawControls: unknown[]; controls: ControlEntryScan[] }>> {
  const rawEntries = await withDiagnostic(
    { stage: 'ownership-scan', field: 'worldbook-control-entry' },
    async () => unknownArraySchema.parse(
      await withDeadline(
        timers,
        'getWorldbook',
        (signal) => host.getWorldbook(name, {
          scope: 'ownership',
          ...(hostCache ? { cache: 'host' } : {}),
          signal,
        }),
        name,
        host.describeWorkshopReads,
      ),
    ),
  );
  // Older bridges ignore the scope and still return ordinary entries.
  const rawControls = rawEntries.filter((entry) => controlEntryKind(entry) !== null);
  return { rawControls, controls: normalizeOwnershipControls(rawControls) };
}

/** The current card, its bindings and every Worldbook name, read together. */
async function readCharacterWorldbooks(
  host: SillyTavernHost,
  timers: HostTimers,
  getCurrentCharacterId: () => Promise<string>,
): Promise<Readonly<{
  characterId: string;
  cardName: string;
  bindings: WorkshopTavernCharacterBindings;
  names: string[];
}>> {
  const [
    characterId,
    cardName,
    bindings,
    names,
  ] = await Promise.all([
    getCurrentCharacterId(),
    withDiagnostic(
      { stage: 'character-session', field: 'card-name' },
      async () => characterNameSchema.parse(
        await withDeadline(timers, 'getCurrentCharacterName', () => host.getCurrentCharacterName()),
      ),
    ),
    withDiagnostic(
      { stage: 'ownership-scan', field: 'worldbook-bindings' },
      async () => workshopTavernCharacterBindingsSchema.parse(
        withDistinctAdditionalBindings(await withDeadline(
          timers,
          'getCharWorldbookNames',
          (signal) => host.getCharWorldbookNames('current', { signal }),
          undefined,
          host.describeWorkshopReads,
        )),
      ),
    ),
    withDiagnostic(
      { stage: 'ownership-scan', field: 'worldbook-names' },
      async () => worldbookNamesSchema
        .parse(await withDeadline(
          timers,
          'getWorldbookNames',
          (signal) => host.getWorldbookNames({ signal }),
          undefined,
          host.describeWorkshopReads,
        )),
    ),
  ]);
  return { characterId, cardName, bindings, names };
}

function createReadAdapter(
  host: SillyTavernHost,
  timers: HostTimers,
  close: () => void = () => undefined,
  freshness: WorkshopTavernReadFreshness = 'durable',
): ReadAdapter {
  return Object.freeze({
    close,

    async getCurrentCharacterId(): Promise<string> {
      return withDiagnostic(
        { stage: 'character-session', field: 'character-id' },
        async () => workshopTavernCharacterIdSchema.parse(
          await withDeadline(timers, 'getCurrentCharacterId', () => host.getCurrentCharacterId()),
        ),
      );
    },

    async scanOwnership(): Promise<WorkshopTavernOwnershipScan> {
      const {
        characterId,
        cardName,
        bindings,
        names,
      } = await readCharacterWorldbooks(host, timers, () => this.getCurrentCharacterId());
      const uniqueNames = [...new Set(names)];
      if (bindings.additional.some((name) => (
        name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
        && !uniqueNames.includes(name)
      ))) {
        throw new WorkshopTavernAdapterError({
          stage: 'ownership-scan',
          field: 'worldbook-bindings',
          reason: 'worldbook-binding-missing',
        });
      }
      const candidateNames = await withDiagnostic(
        { stage: 'ownership-scan', field: 'worldbook-names' },
        async () => workshopWorldbookNamesSchema.parse(uniqueNames.filter((name) => (
          name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)
        ))),
      );
      const candidateNameSet = new Set(candidateNames);
      if (names.some((name, index) => (
        (name === bindings.primary || candidateNameSet.has(name))
        && names.indexOf(name) !== index
      ))) {
        throw new WorkshopTavernAdapterError({
          stage: 'ownership-scan',
          field: 'worldbook-names',
          reason: 'worldbook-name-duplicate',
        });
      }

      let entryCount = 0;
      let controlWorldbookCount = 0;
      const ownershipWorldbooks: OwnershipWorldbookScan[] = [];
      for (let offset = 0; offset < candidateNames.length; offset += OWNERSHIP_READ_CONCURRENCY) {
        // Settle a bounded batch before consuming results in discovery order.
        // A later fast failure must not hide earlier ownership evidence/errors.
        const batch = await Promise.allSettled(candidateNames
          .slice(offset, offset + OWNERSHIP_READ_CONCURRENCY)
          .map(async (name) => {
            const readControls = (hostCache: boolean) => readOwnershipControls(host, timers, name, hostCache);
            // A session preview may take an unbound book from the host cache.
            // Bound books are content targets, and any possible claim on this
            // character is read from persistence before it can count.
            if (
              freshness !== 'session'
              || name === bindings.primary
              || bindings.additional.includes(name)
            ) {
              return { name, ...await readControls(false) };
            }
            const cached = await readControls(true);
            return {
              name,
              ...mayClaimCharacter(cached.controls, characterId) ? await readControls(false) : cached,
            };
          }));
        for (const result of batch) {
          if (result.status === 'rejected') throw result.reason;
          const { name, rawControls, controls } = result.value;
          entryCount += rawControls.length;
          if (entryCount > WORKSHOP_TAVERN_READ_LIMITS.entries) {
            throw new WorkshopTavernAdapterError({
              stage: 'ownership-scan',
              field: 'worldbook-control-entry',
              reason: 'size-limit-exceeded',
            });
          }
          if (rawControls.length > 0) {
            controlWorldbookCount += 1;
            if (controlWorldbookCount > WORKSHOP_TAVERN_READ_LIMITS.worldbooks) {
              throw new WorkshopTavernAdapterError({
                stage: 'ownership-scan',
                field: 'worldbook-names',
                reason: 'size-limit-exceeded',
              });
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
    },

    async scanInstallations(): Promise<WorkshopTavernInstallationScan> {
      const { characterId, cardName, bindings, names } = await readCharacterWorldbooks(
        host,
        timers,
        () => this.getCurrentCharacterId(),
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
        const batch = await Promise.allSettled(
          batchNames.map((name) => readOwnershipControls(host, timers, name, false)),
        );
        batch.forEach((result, index) => {
          const name = batchNames[index]!;
          if (result.status === 'rejected') {
            const reason: unknown = result.reason;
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
          if (entryCount + result.value.rawControls.length > WORKSHOP_TAVERN_READ_LIMITS.entries) {
            omittedBookCount += 1;
            return;
          }
          entryCount += result.value.rawControls.length;
          books.push(Object.freeze({
            name,
            status: 'read',
            controls: Object.freeze(result.value.controls),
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
    },

    async describeCharacterLinks(characterIds: readonly string[]): Promise<WorkshopTavernCharacterLinks> {
      const describe = host.describeWorkshopCharacterLinks;
      return withDiagnostic(
        { stage: 'ownership-scan', field: 'worldbook-bindings' },
        async () => {
          if (describe === undefined) {
            throw new WorkshopTavernHostError(
              'host-capability-unavailable',
              'SillyTavern character links are unavailable',
            );
          }
          const requested = linkingCharacterIdsSchema
            .parse([...new Set(characterIds)]);
          return characterLinksSchema.parse(await withDeadline(
            timers,
            'describeWorkshopCharacterLinks',
            (signal) => describe({ characterIds: requested, signal }),
          ));
        },
      );
    },

    async readWorldbook(name, options): Promise<WorkshopTavernWorldbookProjection> {
      const parsedName = await withDiagnostic(
        { stage: 'content-projection', field: 'worldbook' },
        async () => workshopTavernWorldbookNameSchema.parse(name),
      );
      return withDiagnostic(
        { stage: 'content-projection', field: 'worldbook-entry' },
        async () => {
          const snapshot = normalizeWorldbookSnapshot(
            parsedName,
            await withDeadline(
              timers,
              'readWorkshopWorldbookSnapshot',
              (signal) => host.readWorkshopWorldbookSnapshot(parsedName as never, { signal }),
              parsedName,
              host.describeWorkshopReads,
            ),
            options?.skipUnusableEntries === true,
            options?.fingerprintOnly === true,
          );
          if (snapshot.projection === null) {
            throw new WorkshopTavernHostError('worldbook-missing', 'SillyTavern Worldbook is unavailable');
          }
          return snapshot.projection;
        },
      );
    },

    async captureCharacterRegexes(): Promise<WorkshopTavernCharacterRegexCapture> {
      return withDiagnostic(
        { stage: 'content-projection', field: 'character-regex' },
        async () => captureRawCharacterRegexes(host, timers),
      );
    },

    async readCharacterRegexes(): Promise<readonly WorkshopTavernObservedRegexV1[]> {
      return (await this.captureCharacterRegexes()).regexes;
    },

    async captureCharacterScripts(options): Promise<WorkshopTavernCharacterScriptCapture | null> {
      const capture = host.captureWorkshopCharacterScripts;
      if (capture === undefined) return null;
      return withDiagnostic(
        { stage: 'content-projection', field: 'character-scripts' },
        async () => normalizeCharacterScriptCapture(await withDeadline(
          timers,
          'captureWorkshopCharacterScripts',
          (signal) => capture(options?.compareActive === true ? { signal, compareActive: true } : { signal }),
          undefined,
          host.describeWorkshopReads,
        )),
      );
    },

    async readGlobalRegexes(): Promise<WorkshopTavernRegexCollection> {
      return readRegexCollection(
        timers,
        'getWorkshopGlobalRegexes',
        () => host.getWorkshopGlobalRegexes(),
      );
    },

    async readPresetRegexes(): Promise<WorkshopTavernRegexCollection> {
      return readRegexCollection(
        timers,
        'getWorkshopPresetRegexes',
        () => host.getWorkshopPresetRegexes(),
      );
    },

    async readEnvironment(): Promise<EnvironmentCapture> {
      const [regexExecution, scriptExecution] = await Promise.all([
        readRegexExecution(host, timers),
        readScriptExecution(host, timers),
      ]);
      return Object.freeze({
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
      });
    },
  });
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

  // Both maintenance operations use the same captured file identity. Their
  // owners reread that file before applying the detach or deletion.
  async function mutateStoredWorldbook(
    field: 'worldbook' | 'worldbook-control-entry',
    mutate: HostFunction | undefined,
    name: string,
    expected: WorkshopTavernWorldbookProjection,
    assertCanSubmit?: () => void,
  ): Promise<void> {
    await withDiagnostic({ stage: 'apply-write', field }, async () => {
      if (mutate === undefined) {
        throw new WorkshopTavernAdapterError({
          stage: 'apply-write', field, reason: 'host-capability-unavailable',
        }, undefined, 'not-submitted');
      }
      const parsedName = workshopTavernWorldbookNameSchema.parse(name);
      if (!parsedName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX) || expected.name !== parsedName) {
        throw new WorkshopTavernMutationConflictError({ conflict: 'target-changed' });
      }
      await mutate(parsedName, expected.rawFingerprint, assertCanSubmit);
    });
  }

  return Object.freeze({
    ...reader,
    createReadScope(options): ReadAdapter {
      // A cached controller can still receive a bridge from an older release.
      if (host.createWorkshopReadScope === undefined) return reader;
      // Older bridges ignore the options, which keeps their scopes durable.
      const scope = host.createWorkshopReadScope(
        options?.freshness === 'session' ? { freshness: 'session' } : undefined,
      );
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
      return createReadAdapter({
        ...host,
        ...reads,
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

    async mutateCharacterRegexes(
      mutation: WorkshopTavernCharacterRegexMutation,
      assertCanSubmit?: () => void,
    ): Promise<void> {
      await withDiagnostic(
        { stage: 'apply-write', field: 'regexes' },
        async () => {
          const capture = normalizeCharacterRegexCapture({
            target: mutation.target,
            rawRegexes: mutation.expectedRawRegexes,
          });
          // One pass: the positions of each ID, so an ID held twice stays ambiguous.
          const positions = new Map<string, number[]>();
          capture.regexes.forEach(({ id }, index) => {
            const found = positions.get(id);
            if (found === undefined) positions.set(id, [index]);
            else found.push(index);
          });
          const exactTarget = (
            expectedInput: WorkshopTavernObservedRegexV1,
          ): Readonly<{ expected: WorkshopTavernObservedRegexV1; raw: unknown }> => {
            const expected = workshopTavernObservedRegexSchemaV1.parse(expectedInput);
            const found = positions.get(expected.id);
            const index = found?.length === 1 ? found[0]! : undefined;
            const observed = index === undefined ? undefined : capture.regexes[index]!;
            if (
              observed === undefined
              || observed.scriptName !== expected.scriptName
              || !sameObservedRegex(observed, expected)
            ) {
              throw new WorkshopTavernMutationConflictError({ conflict: 'target-changed' });
            }
            return { expected, raw: capture.observedRawRegexes[index!] };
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
                fields: { disabled: !booleanSchema.parse(update.enabled) },
              };
            }
            const regex = workshopTavernObservedRegexSchemaV1.parse(update.regex);
            const target = update.expected === null
              ? null
              : exactTarget(update.expected);
            if (target === null && positions.has(regex.id)) {
              throw new WorkshopTavernMutationConflictError({ conflict: 'target-exists' });
            }
            return {
              id: regex.id,
              scriptName: regex.scriptName,
              expectedScriptName: target?.expected.scriptName ?? null,
              expected: target?.raw ?? null,
              mode: update.preserveUnknownFields ? 'merge' as const : 'replace' as const,
              fields: toRawCharacterRegex(regex),
            };
          });
          const managedOrderIds = managedOrderIdsSchema
            .parse(mutation.managedOrderIds);
          await host.mutateWorkshopCharacterRegexes({
            target: capture.target,
            expectedRawRegexes: capture.rawRegexes,
            removals,
            updates,
            managedOrderIds,
          }, assertCanSubmit);
        },
      );
    },

    async mutateCharacterScripts(
      mutation: WorkshopTavernCharacterScriptMutation,
      assertCanSubmit?: () => void,
    ): Promise<void> {
      const mutate = host.mutateWorkshopCharacterScripts;
      await withDiagnostic(
        { stage: 'apply-write', field: 'character-scripts' },
        async () => {
          if (mutate === undefined) {
            throw new WorkshopTavernAdapterError({
              stage: 'apply-write',
              field: 'character-scripts',
              reason: 'host-capability-unavailable',
            }, undefined, 'not-submitted');
          }
          const capture = characterScriptCaptureSchema.shape.rawTrees.parse(
            mutation.expectedRawTrees,
          );
          const removals = nonEmptyStringsSchema.parse(mutation.removals);
          const updates = mutation.updates.map((update) => (
            update.kind === 'enabled'
              ? { id: nonEmptyStringSchema.parse(update.id), mode: 'enabled' as const, enabled: booleanSchema.parse(update.enabled) }
              : {
                  id: update.script.id,
                  mode: 'replace' as const,
                  existing: booleanSchema.parse(update.existing),
                  fields: toRawCharacterScript(update.script),
                }
          ));
          await mutate({
            target: characterRegexTargetSchema.parse(mutation.target),
            expectedRawTrees: capture,
            removals,
            updates,
          }, assertCanSubmit);
        },
      );
    },

    async checkWorldbookCache(name, expected, options): Promise<void> {
      const check = host.applyWorldbookWrites?.checkWorldbookCache;
      if (check === undefined) return;
      const parsedName = workshopTavernWorldbookNameSchema.parse(name);
      if (expected !== null && expected.name !== parsedName) {
        throw new WorkshopTavernMutationConflictError({ conflict: 'target-changed' });
      }
      await withDiagnostic(
        { stage: 'apply-preflight', field: 'worldbook' },
        () => withDeadline(timers, 'checkWorldbookCache', (signal) => check(parsedName, expected?.rawFingerprint ?? null, {
          signal, ...(options?.ifAvailable ? { ifAvailable: true } : {}),
        }), parsedName, undefined, options?.signal),
      );
    },

    async setWorldbookEntriesEnabled(
      name: string,
      changes: readonly WorkshopTavernWorldbookEnabledChange[],
      expected?: WorkshopTavernWorldbookProjection,
      assertCanSubmit?: () => void,
    ): Promise<WorkshopTavernWriteResult> {
      if (expected !== undefined && expected.name !== name) {
        throw new WorkshopTavernMutationConflictError({ conflict: 'target-changed' });
      }
      const parsedChanges = worldbookEnabledChangesSchema.parse(changes);
      const applyWrites = expected === undefined ? undefined : host.applyWorldbookWrites;
      await withDiagnostic(
        { stage: 'apply-write', field: 'worldbook-entry' },
        () => (applyWrites?.setWorkshopWorldbookEntriesEnabled
          ?? host.setWorkshopWorldbookEntriesEnabled)(
          workshopTavernWorldbookNameSchema.parse(name),
          parsedChanges,
          expected?.rawFingerprint,
          assertCanSubmit,
        ),
      );
      return applyWrites === undefined ? undefined : 'submitted';
    },

    async replaceWorldbook(
      name: string,
      expected: WorkshopTavernWorldbookProjection | null,
      entries: readonly WorkshopTavernHostWorldbookEntry[],
      assertCanSubmit?: () => void,
    ): Promise<WorkshopTavernWriteResult> {
      const parsedName = workshopTavernWorldbookNameSchema.parse(name);
      if (expected !== null && expected.name !== parsedName) {
        throw new WorkshopTavernMutationConflictError({ conflict: 'target-changed' });
      }
      // Apply preflight already read the target. Older owners retain their
      // independent precondition and durable-confirmation reads.
      await withDiagnostic(
        { stage: 'apply-write', field: 'worldbook-entry' },
        () => (host.applyWorldbookWrites?.createOrReplaceWorldbook
          ?? host.createOrReplaceWorldbook)(
          parsedName,
          entries.map(toHostWorldbookEntry),
          { render: 'debounced' },
          expected?.rawFingerprint ?? null,
          assertCanSubmit,
        ),
      );
      return host.applyWorldbookWrites === undefined ? undefined : 'submitted';
    },

    async rebindCurrentCharacter(
      expectedCharacterId: string,
      expectedBindings: WorkshopTavernCharacterBindings,
      targetBindings: WorkshopTavernCharacterBindings,
      assertCanSubmit?: () => void,
    ): Promise<void> {
      await withDiagnostic(
        { stage: 'apply-write', field: 'worldbook-bindings' },
        () => (host.applyWorldbookWrites?.rebindWorkshopCharacterWorldbooks
          ?? host.rebindWorkshopCharacterWorldbooks)(
          workshopTavernCharacterIdSchema.parse(expectedCharacterId),
          workshopTavernCharacterBindingsSchema.parse(expectedBindings),
          workshopTavernCharacterBindingsSchema.parse(targetBindings),
          assertCanSubmit,
        ),
      );
    },

    async reloadChat(characterId: string): Promise<void> {
      // An owner released before this call reloads inside its Regex writer.
      if (host.reloadWorkshopChat === undefined) return;
      await host.reloadWorkshopChat(workshopTavernCharacterIdSchema.parse(characterId));
    },

    installationMaintenance: Object.freeze({
      characterLinks: host.describeWorkshopCharacterLinks !== undefined,
      detachWorldbookBinding: host.detachWorkshopWorldbookBinding !== undefined,
      deleteWorldbook: host.deleteWorldbook !== undefined,
    }),

    async detachWorldbookBinding(name, expected, assertCanSubmit?: () => void) {
      await mutateStoredWorldbook('worldbook-control-entry', host.detachWorkshopWorldbookBinding, name, expected, assertCanSubmit);
      return 'submitted' as const;
    },

    deleteWorldbook(name, expected, assertCanSubmit?: () => void) {
      return mutateStoredWorldbook('worldbook', host.deleteWorldbook, name, expected, assertCanSubmit);
    },
  });
}
