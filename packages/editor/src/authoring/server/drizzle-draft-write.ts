import 'server-only';

import { workshopEntryUuid, workshopAssetUuid } from '@daoyuan/content/workshop-identity';
import type { WorkshopAuthoringMode } from '@daoyuan/editor/authoring/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type {
  SavedAuthoringDraft,
  WorkshopAuthoringCheck,
} from '@daoyuan/editor/domain/contracts';
import { requireWorkshopAuthoringChangedSliceSizes } from '@daoyuan/editor/domain/section-size';
import {
  assetIdSchema,
  entryIdSchema,
} from '@daoyuan/domain/mod-content/primitives';
import {
  authoringDraftSliceAddressSchemaV2,
  type AuthoringDraftSliceAddressV2,
} from '@daoyuan/domain/mod-content/draft-slices';
import {
  authoringDraftDataSchema,
  collectDraftEntryContentSources,
  type AuthoringDraftData,
  type ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import {
  encodeSliceFromValidatedDraft,
  type AuthoringDraftSliceWrite,
  type MaterializedAuthoringDraftStorage,
} from '@daoyuan/editor/drafts/draft-slice-storage';
import {
  encodeValidatedAuthoringDraftForStorage,
  type EncodedAuthoringDraft,
} from '@daoyuan/editor/drafts/draft-storage';
import {
  persistAuthoringDraftSlices,
  readMaterializedAuthoringDraft,
} from '@daoyuan/editor/drafts/drizzle-draft-slices';
import {
  hasWorkshopPackageMutationCapability,
  hasWorkshopCapability,
  unpublishedContentCharge,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { syncDraftEntryContentReferences } from '@daoyuan/assets/server/drizzle-entry-content-references';
import { effectivePrivateResourceOwner, lockUsageLedgers } from '@daoyuan/assets/server/drizzle-persistence-primitives';
import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';
import {
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import {
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  eq,
  inArray,
  isNull,
} from 'drizzle-orm';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { isExactWorkshopOrder } from '@daoyuan/domain/entry-content';

import type {
  AuthoringDraftIdentityDelta,
  MutateAuthoringDraftRecord,
  MutatedAuthoringDraft,
  PersistenceFailure,
  PersistenceResult,
} from './persistence';
import { permitsQuickCharacterUpdate } from './quick-character-policy';

type EditableDraftLockRequest = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  /** The mutation attaches private uploads, so the ledger that owns them is locked too. */
  attachesPrivateResources?: true;
  /** Additional quota ledgers required by a package-scoped mutation, locked lexically. */
  requiredPrivateUsageProfileIds?: readonly string[];
}>;

export type DraftUpdateProfilePhase =
  | 'materialize'
  | 'proposal-schema'
  | 'canonical-hash'
  | 'slice-planning'
  | 'lock-held';

export type DraftUpdateProfileRecorder = (
  phase: DraftUpdateProfilePhase,
  durationMs: number,
) => void;

type LockedEditableDraft = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  workItemId: string;
  packageRecordId: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  authoringMode: WorkshopAuthoringMode;
  revision: number;
  updatedAt: Date;
  draft: ReadonlyAuthoringDraftData;
  payloadBytes: number;
  allocationContentBytes: number;
  usage: Readonly<{ unpublishedContentBytes: number }> | undefined;
}>;

/** A deliberately read-only Drizzle surface; proposal writes must use `afterWrite`. */
type DraftProposalReadTransaction = Pick<WorkshopDatabaseTransaction, 'select'>;

type DraftProposalContext = Readonly<{
  transaction: DraftProposalReadTransaction;
  lockedDraft: LockedEditableDraft;
}>;

type DraftAfterWriteContext = Readonly<{
  transaction: WorkshopDatabaseTransaction;
  lockedDraft: LockedEditableDraft;
  proposedDraft: ReadonlyAuthoringDraftData;
  savedDraft: SavedAuthoringDraft;
}>;

type Awaitable<Value> = Value | Promise<Value>;

type DraftUpdateProposal<Result> = Readonly<{
  draft: ReadonlyAuthoringDraftData;
  changedSlices: readonly AuthoringDraftSliceAddressV2[];
  identityDelta: AuthoringDraftIdentityDelta;
  result: Result;
  /** Only a verified immutable release of this package may restore registered identities and fixed character fields. */
  restoringPublishedSnapshot?: true;
  /**
   * Runs after the defensive Draft CAS; throw to roll back the whole caller-owned transaction.
   * Keep this to short database writes. Blob/network I/O and image processing belong outside the
   * transaction and must complete before calling `applyDraftUpdate`.
   */
  afterWrite?: (context: DraftAfterWriteContext) => Awaitable<void>;
}>;

/**
 * Builds a proposal after ownership, workflow editability and revision locks succeed.
 * Keep this callback to short database reads and row locks. Blob/network I/O, Sharp processing and
 * other long CPU work must finish before entering this transaction. Mutations belong in
 * `afterWrite` so a failed CAS or content no-op cannot commit proposal-side effects.
 */
type DraftProposalFactory<Result> = (
  context: DraftProposalContext,
) => Awaitable<PersistenceFailure | DraftUpdateProposal<Result>>;

/** A `DraftUpdateProposal` whose `afterWrite` is an Effect, run on the writer's fiber. */
type DraftEffectProposal<Result> = Omit<DraftUpdateProposal<Result>, 'afterWrite'> & Readonly<{
  afterWrite?: (context: DraftAfterWriteContext) => Effect.Effect<void, unknown>;
}>;

/** A `DraftProposalFactory` that is an Effect. */
type DraftProposalEffect<Result> = (
  context: DraftProposalContext,
) => Effect.Effect<PersistenceFailure | DraftEffectProposal<Result>, unknown>;

/** A Promise proposal as an Effect one: its `afterWrite` becomes a port step. */
function effectProposal<Result>(
  proposal: PersistenceFailure | DraftUpdateProposal<Result>,
): PersistenceFailure | DraftEffectProposal<Result> {
  if (isPersistenceFailure(proposal)) return proposal;
  const { afterWrite, ...rest } = proposal;
  return afterWrite === undefined ? rest : { ...rest, afterWrite: (context) => portStep(() => afterWrite(context)) };
}

const failure = (
  code: PersistenceFailure['code'],
  cause?: unknown,
  check?: WorkshopAuthoringCheck,
): PersistenceFailure => ({
  ok: false,
  code,
  ...(cause === undefined ? {} : { cause }),
  ...(check === undefined ? {} : { check }),
});

const check = (
  reason: string,
  expected: WorkshopAuthoringCheck['expected'],
  observed: WorkshopAuthoringCheck['observed'],
): WorkshopAuthoringCheck => Object.freeze({ reason, expected, observed });

/** An internal invariant failure that keeps its compared counts, never the IDs. */
function identityDeltaMismatch(
  message: string,
  declared: Readonly<{ created: number; deleted: number }>,
  diffed: Readonly<{ created: number; deleted: number }>,
): Error {
  return Object.assign(new Error(message), {
    check: check('identity_delta_mismatch', declared, diffed),
  });
}

function isPersistenceFailure<Proposal extends object>(
  value: PersistenceFailure | Proposal,
): value is PersistenceFailure {
  return 'ok' in value && value.ok === false;
}

function changedRecordIds(
  current: Readonly<Record<string, unknown>>,
  proposed: Readonly<Record<string, unknown>>,
): Readonly<{ created: readonly string[]; deleted: readonly string[] }> {
  const currentIds = new Set(Object.keys(current));
  const proposedIds = new Set(Object.keys(proposed));
  return {
    created: Object.freeze([...proposedIds].filter((id) => !currentIds.has(id)).sort()),
    deleted: Object.freeze([...currentIds].filter((id) => !proposedIds.has(id)).sort()),
  };
}

function requireExactIdentityDelta(
  current: ReadonlyAuthoringDraftData,
  proposed: ReadonlyAuthoringDraftData,
  declared: AuthoringDraftIdentityDelta,
): AuthoringDraftIdentityDelta {
  const entries = changedRecordIds(current.entries, proposed.entries);
  const assets = changedRecordIds(current.assets, proposed.assets);
  const declaredCreatedEntryIds = declared.createdEntryIds.map((id) => entryIdSchema.parse(id));
  const declaredDeletedEntryIds = declared.deletedEntryIds.map((id) => entryIdSchema.parse(id));
  const declaredCreatedAssetIds = declared.createdAssetIds
    .map((id) => assetIdSchema.parse(id));
  const declaredDeletedAssetIds = declared.deletedAssetIds
    .map((id) => assetIdSchema.parse(id));

  if (
    !isExactWorkshopOrder(declaredCreatedEntryIds, entries.created)
    || !isExactWorkshopOrder(declaredDeletedEntryIds, entries.deleted)
  ) {
    throw identityDeltaMismatch(
      'Trusted Draft mutation entry identity delta does not match its content diff',
      { created: declaredCreatedEntryIds.length, deleted: declaredDeletedEntryIds.length },
      { created: entries.created.length, deleted: entries.deleted.length },
    );
  }
  if (
    !isExactWorkshopOrder(declaredCreatedAssetIds, assets.created)
    || !isExactWorkshopOrder(declaredDeletedAssetIds, assets.deleted)
  ) {
    throw identityDeltaMismatch(
      'Trusted Draft mutation asset identity delta does not match its content diff',
      { created: declaredCreatedAssetIds.length, deleted: declaredDeletedAssetIds.length },
      { created: assets.created.length, deleted: assets.deleted.length },
    );
  }

  return Object.freeze({
    createdEntryIds: entries.created,
    deletedEntryIds: entries.deleted,
    createdAssetIds: assets.created,
    deletedAssetIds: assets.deleted,
  });
}

function requireChangedSlices(
  rawAddresses: readonly AuthoringDraftSliceAddressV2[],
): readonly AuthoringDraftSliceAddressV2[] {
  const addresses: AuthoringDraftSliceAddressV2[] = [];
  const identities = new Set<string>();
  for (const rawAddress of rawAddresses) {
    const address = authoringDraftSliceAddressSchemaV2.parse(rawAddress);
    const identity = `${address.kind}\0${address.itemKey}`;
    if (identities.has(identity)) {
      throw new Error('Trusted Draft mutation declared a duplicate slice address');
    }
    identities.add(identity);
    addresses.push(address);
  }
  return Object.freeze(addresses);
}

function encodeChangedSlices(
  proposedDraft: AuthoringDraftData,
  changedSlices: readonly AuthoringDraftSliceAddressV2[],
): readonly AuthoringDraftSliceWrite[] {
  return Object.freeze(changedSlices.map((address) => Object.freeze({
    address,
    encoded: encodeSliceFromValidatedDraft(address, proposedDraft),
  })));
}

/**
 * Whether a package registered every one of these entry and asset IDs. Content
 * restored from a release or a submission may use no other identity.
 */
export const readPackageIdentitiesRegistered = Effect.fn('editor.read-package-identities-registered')(function* (
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  packageRecordId: string,
  ids: Readonly<{ entryIds: readonly string[]; assetIds: readonly string[] }>,
): Effect.fn.Return<boolean, unknown> {
  const entryIds = ids.entryIds.map((id) => workshopEntryUuid(id));
  const assetIds = ids.assetIds.map((id) => workshopAssetUuid(id));
  const entries = entryIds.length === 0 ? [] : (yield* awaitPort(transaction
    .select({ id: workshopPackageEntryIdentities.entryId })
    .from(workshopPackageEntryIdentities).where(and(
      eq(workshopPackageEntryIdentities.packageRecordId, packageRecordId),
      inArray(workshopPackageEntryIdentities.entryId, entryIds),
    ))));
  const assets = assetIds.length === 0 ? [] : (yield* awaitPort(transaction
    .select({ id: workshopPackageAssetIdentities.assetId })
    .from(workshopPackageAssetIdentities).where(and(
      eq(workshopPackageAssetIdentities.packageRecordId, packageRecordId),
      inArray(workshopPackageAssetIdentities.assetId, assetIds),
    ))));
  return entries.length === entryIds.length && assets.length === assetIds.length;
});

type VerifiedEditableDraft = Readonly<{
  row: MaterializedAuthoringDraftStorage & Readonly<{
    workItemId: string;
    packageRecordId: string;
  }>;
  draft: ReadonlyAuthoringDraftData;
  currentContentHash: string;
}>;

const readEditableDraft = Effect.fn('editor.read-editable-draft')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: EditableDraftLockRequest,
  profile?: DraftUpdateProfileRecorder,
): Effect.fn.Return<PersistenceResult<VerifiedEditableDraft>, unknown> {
  const [lookup] = yield* awaitPort(transaction
    .select({
      workItemId: workshopAuthoringDrafts.workItemId,
      packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
      workflowStatus: workshopPackageVersionWorkflows.status,
      draftId: workshopAuthoringDrafts.draftId,
      revision: workshopAuthoringDrafts.revision,
      contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
      contentHash: workshopAuthoringDrafts.contentHash,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
      baseContentHash: workshopAuthoringDrafts.baseContentHash,
      basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
      frozenAt: workshopAuthoringDrafts.frozenAt,
    })
    .from(workshopAuthoringDrafts)
    .innerJoin(
      workshopPackageVersionWorkflows,
      eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
    )
    .innerJoin(
      workshopPackages,
      eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
    )
    .where(and(
      eq(workshopAuthoringDrafts.draftId, record.draftId),
      isNull(workshopPackages.deletedAt),
    ))
    .limit(1));
  if (
    !lookup
    || !hasWorkshopPackageMutationCapability(
      record.actor,
      lookup.packageType,
      lookup.ownerProfileId,
      'edit_owned_mod',
    )
  ) {
    return failure('DRAFT_NOT_FOUND');
  }
  if (lookup.workflowStatus !== 'draft' || lookup.frozenAt !== null) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  if (lookup.revision !== record.expectedRevision) {
    return failure('DRAFT_REVISION_CONFLICT', undefined, check(
      'revision_stale',
      { revision: record.expectedRevision },
      { revision: lookup.revision },
    ));
  }

  // Read and verify the content before taking package and shared account locks.
  // The locked identity below must still match before this value can be written.
  const materializeStartedAt = profile ? performance.now() : 0;
  const materialized = yield* portStep(() => readMaterializedAuthoringDraft(transaction, lookup)).pipe(
    withFailurePhase('draft_materialize'),
    Effect.result,
  );
  if (Result.isFailure(materialized)) {
    const cause = materialized.failure;
    // A concurrent writer may advance the parent between the two reads. Its
    // newer slices are a revision conflict, rather than corrupt Draft content.
    const [current] = yield* awaitPort(transaction.select({
      revision: workshopAuthoringDrafts.revision,
    }).from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, record.draftId)));
    if (!current) return failure('DRAFT_NOT_FOUND');
    if (current.revision !== lookup.revision) {
      return failure('DRAFT_REVISION_CONFLICT', cause, check(
        'revision_advanced_during_read',
        { revision: lookup.revision },
        { revision: current.revision },
      ));
    }
    return failure('DRAFT_DATA_INVALID', cause);
  }
  profile?.('materialize', performance.now() - materializeStartedAt);
  const decodedDraft = materialized.success;
  return {
    ok: true,
    value: { row: lookup, draft: decodedDraft.data, currentContentHash: decodedDraft.currentContentHash },
  };
});

const lockEditableDraft = Effect.fn('editor.lock-editable-draft')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: EditableDraftLockRequest,
  source: VerifiedEditableDraft,
): Effect.fn.Return<PersistenceResult<LockedEditableDraft>, unknown> {
  const lookup = source.row;
  const [lockedPackage] = yield* awaitPort(transaction
    .select({
      packageRecordId: workshopPackages.packageRecordId,
      packageType: workshopPackages.type,
      authoringMode: workshopPackages.authoringMode,
      ownerProfileId: workshopPackages.ownerProfileId,
    })
    .from(workshopPackages)
    .where(and(
      eq(workshopPackages.packageRecordId, lookup.packageRecordId),
      isNull(workshopPackages.deletedAt),
    ))
    .for('update'));
  if (
    !lockedPackage
    || !hasWorkshopPackageMutationCapability(
      record.actor,
      lockedPackage.packageType,
      lockedPackage.ownerProfileId,
      'edit_owned_mod',
    )
  ) {
    return failure('DRAFT_NOT_FOUND');
  }

  const requiredUsageProfileIds = [...new Set([
    ...(lockedPackage.ownerProfileId === null ? [] : [lockedPackage.ownerProfileId]),
    ...(record.attachesPrivateResources ? [effectivePrivateResourceOwner(record.actor, lockedPackage)] : []),
    ...(record.requiredPrivateUsageProfileIds ?? []),
  ])];
  let usage: { unpublishedContentBytes: number } | undefined;
  if (requiredUsageProfileIds.length > 0) {
    const ledgers = yield* lockUsageLedgers(transaction, requiredUsageProfileIds);
    if (ledgers.size !== requiredUsageProfileIds.length) return failure('PROFILE_USAGE_NOT_FOUND');
    if (lockedPackage.packageType === 'mod') {
      usage = lockedPackage.ownerProfileId === null ? undefined : ledgers.get(lockedPackage.ownerProfileId);
      if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
    }
  }

  const [workItem] = yield* awaitPort(transaction
    .select({
      workItemId: workshopPackageVersionWorkflows.workItemId,
      status: workshopPackageVersionWorkflows.status,
    })
    .from(workshopPackageVersionWorkflows)
    .where(and(
      eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
      eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
    ))
    .for('update'));
  if (!workItem) return failure('DRAFT_NOT_FOUND');

  const [allocation] = yield* awaitPort(transaction
    .select({
      workItemId: workshopUnpublishedQuotaAllocations.workItemId,
      contentOwnerProfileId: workshopUnpublishedQuotaAllocations.contentOwnerProfileId,
      contentBytes: workshopUnpublishedQuotaAllocations.contentBytes,
    })
    .from(workshopUnpublishedQuotaAllocations)
    .where(eq(
      workshopUnpublishedQuotaAllocations.packageRecordId,
      lockedPackage.packageRecordId,
    ))
    .for('update'));
  if (!allocation) {
    return failure('DRAFT_DATA_INVALID', undefined, check(
      'quota_allocation_missing', { allocations: 1 }, { allocations: 0 },
    ));
  }
  if (allocation.workItemId !== workItem.workItemId) {
    return failure('DRAFT_DATA_INVALID', undefined, check(
      'quota_allocation_work_item_mismatch',
      { workItemId: workItem.workItemId },
      { workItemId: allocation.workItemId },
    ));
  }
  const charge = unpublishedContentCharge(lockedPackage, allocation.contentBytes);
  if (
    allocation.contentOwnerProfileId !== charge.contentOwnerProfileId
    || allocation.contentBytes !== charge.contentBytes
  ) {
    // Profile IDs identify people, so only their presence is compared here.
    return failure('DRAFT_DATA_INVALID', undefined, check(
      'quota_allocation_owner_mismatch',
      lockedPackage.packageType === 'mod'
        ? { packageType: 'mod', contentOwner: 'package_owner' }
        : { packageType: lockedPackage.packageType, contentOwner: null, contentBytes: 0 },
      {
        contentOwner: allocation.contentOwnerProfileId === null
          ? null
          : allocation.contentOwnerProfileId === lockedPackage.ownerProfileId ? 'package_owner' : 'other',
        contentBytes: allocation.contentBytes,
      },
    ));
  }

  const [draft] = yield* awaitPort(transaction
    .select({
      draftId: workshopAuthoringDrafts.draftId,
      revision: workshopAuthoringDrafts.revision,
      contentHash: workshopAuthoringDrafts.contentHash,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
      baseContentHash: workshopAuthoringDrafts.baseContentHash,
      basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
      updatedAt: workshopAuthoringDrafts.updatedAt,
      frozenAt: workshopAuthoringDrafts.frozenAt,
    })
    .from(workshopAuthoringDrafts)
    .where(and(
      eq(workshopAuthoringDrafts.draftId, record.draftId),
      eq(workshopAuthoringDrafts.workItemId, workItem.workItemId),
    ))
    .for('update'));
  if (!draft) return failure('DRAFT_NOT_FOUND');
  if (workItem.status !== 'draft' || draft.frozenAt !== null) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  if (draft.revision !== record.expectedRevision) {
    return failure('DRAFT_REVISION_CONFLICT', undefined, check(
      'revision_stale_at_lock',
      { revision: record.expectedRevision },
      { revision: draft.revision },
    ));
  }

  if (
    draft.contentHash !== lookup.contentHash
    || draft.payloadBytes !== lookup.payloadBytes
    || draft.baseContentHash !== lookup.baseContentHash
    || draft.basePayloadBytes !== lookup.basePayloadBytes
  ) {
    // The same revision changed content between the unlocked read and the lock.
    return failure('DRAFT_DATA_INVALID', undefined, check(
      'content_changed_before_lock',
      {
        revision: lookup.revision,
        contentHash: lookup.contentHash,
        payloadBytes: lookup.payloadBytes,
        baseContentHash: lookup.baseContentHash,
        basePayloadBytes: lookup.basePayloadBytes,
      },
      {
        revision: draft.revision,
        contentHash: draft.contentHash,
        payloadBytes: draft.payloadBytes,
        baseContentHash: draft.baseContentHash,
        basePayloadBytes: draft.basePayloadBytes,
      },
    ));
  }

  return {
    ok: true,
    value: {
      actor: record.actor,
      draftId: record.draftId,
      workItemId: workItem.workItemId,
      packageRecordId: lockedPackage.packageRecordId,
      packageType: lockedPackage.packageType,
      ownerProfileId: lockedPackage.ownerProfileId,
      authoringMode: lockedPackage.authoringMode,
      revision: draft.revision,
      updatedAt: draft.updatedAt,
      draft: source.draft,
      payloadBytes: draft.payloadBytes,
      allocationContentBytes: allocation.contentBytes,
      usage,
    },
  };
});

type PreparedDraftUpdate<Result> = Readonly<{
  proposal: DraftEffectProposal<Result>;
  proposedDraft: AuthoringDraftData;
  write: Readonly<{
    encodedDraft: EncodedAuthoringDraft;
    sliceWrites: readonly AuthoringDraftSliceWrite[];
  }> | null;
  identityDelta: AuthoringDraftIdentityDelta;
}>;

function prepareDraftUpdate<Result>(
  current: VerifiedEditableDraft,
  proposal: DraftEffectProposal<Result>,
  proposalStartedAt: number,
  profile?: DraftUpdateProfileRecorder,
): PreparedDraftUpdate<Result> {
  const proposedDraft = authoringDraftDataSchema.parse(proposal.draft);
  const changedSlices = requireChangedSlices(proposal.changedSlices);
  requireWorkshopAuthoringChangedSliceSizes(proposedDraft, changedSlices);
  const identityDelta = requireExactIdentityDelta(
    current.draft,
    proposedDraft,
    proposal.identityDelta,
  );
  profile?.('proposal-schema', performance.now() - proposalStartedAt);
  const canonicalStartedAt = profile ? performance.now() : 0;
  const encodedDraft = encodeValidatedAuthoringDraftForStorage(proposedDraft);
  profile?.('canonical-hash', performance.now() - canonicalStartedAt);
  const slicePlanningStartedAt = profile ? performance.now() : 0;
  const write = current.currentContentHash === encodedDraft.contentHash
    ? null
    : { encodedDraft, sliceWrites: encodeChangedSlices(proposedDraft, changedSlices) };
  profile?.('slice-planning', performance.now() - slicePlanningStartedAt);
  return { proposal, proposedDraft, write, identityDelta };
}

const updateEditableDraft = Effect.fn('editor.update-editable-draft')(function* <Result>(
  transaction: WorkshopDatabaseTransaction,
  record: EditableDraftLockRequest,
  source: Readonly<{ propose: DraftProposalEffect<Result> }>
    | Readonly<{ reduce: MutateAuthoringDraftRecord<Result>['reduce'] }>,
  profile?: DraftUpdateProfileRecorder,
): Effect.fn.Return<PersistenceResult<MutatedAuthoringDraft<Result>>, unknown> {
  // Each stage records the deepest failed phase; returned rejections carry a check instead.
  const current = yield* readEditableDraft(transaction, record, profile).pipe(withFailurePhase('draft_read'));
  if (!current.ok) return current;
  const proposalStartedAt = profile ? performance.now() : 0;
  const pending = 'reduce' in source
    ? { prepared: runFailurePhaseSync('draft_prepare', () => prepareDraftUpdate(
        current.value,
        source.reduce(current.value.draft),
        proposalStartedAt,
        profile,
      )) }
    : source;
  const lockStartedAt = profile ? performance.now() : 0;
  const locked = yield* lockEditableDraft(transaction, record, current.value).pipe(withFailurePhase('draft_lock'));
  if (!locked.ok) return locked;

  const currentDraft = locked.value.draft;
  let prepared: PreparedDraftUpdate<Result>;
  if ('prepared' in pending) {
    prepared = pending.prepared;
  } else {
    const proposalStartedAt = profile ? performance.now() : 0;
    const proposal = yield* Effect.suspend(() => (
      pending.propose({ transaction, lockedDraft: locked.value })
    )).pipe(withFailurePhase('draft_proposal'));
    if (isPersistenceFailure(proposal)) return proposal;
    prepared = runFailurePhaseSync('draft_prepare', () => (
      prepareDraftUpdate(current.value, proposal, proposalStartedAt, profile)
    ));
  }
  const { proposal, proposedDraft, write, identityDelta } = prepared;

  if (!proposal.restoringPublishedSnapshot && locked.value.authoringMode === 'single_character'
    && !permitsQuickCharacterUpdate(currentDraft, proposedDraft, hasWorkshopCapability(record.actor, 'edit_any_mod'))) {
    return failure('DRAFT_DATA_INVALID', undefined, check(
      'quick_character_update_rejected', {}, {},
    ));
  }
  if (write === null) {
    const result = {
      ok: true,
      value: {
        savedDraft: {
          draftId: record.draftId,
          revision: locked.value.revision,
          changed: false,
          payloadBytes: locked.value.payloadBytes,
        },
        result: proposal.result,
      },
    } as const;
    profile?.('lock-held', performance.now() - lockStartedAt);
    return result;
  }

  const { encodedDraft, sliceWrites } = write;
  let nextUnpublishedContentBytes: number | null = null;
  if (locked.value.packageType === 'mod' && locked.value.usage) {
    const candidateUnpublishedContentBytes = locked.value.usage.unpublishedContentBytes
      - locked.value.allocationContentBytes
      + encodedDraft.payloadBytes;
    if (
      candidateUnpublishedContentBytes < 0
      || candidateUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES
    ) {
      return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
    }
    nextUnpublishedContentBytes = candidateUnpublishedContentBytes;
  }

  const nextRevision = record.expectedRevision + 1;
  const updatedAt = new Date(Math.max(
    Date.now(),
    locked.value.updatedAt.getTime() + 1,
  ));
  const [updated] = yield* portStep(() => (
    transaction.update(workshopAuthoringDrafts).set({
      revision: nextRevision,
      contentHash: encodedDraft.contentHash,
      payloadBytes: encodedDraft.payloadBytes,
      updatedByProfileId: record.actor.profileId,
      updatedAt,
    }).where(and(
      eq(workshopAuthoringDrafts.draftId, record.draftId),
      eq(workshopAuthoringDrafts.revision, record.expectedRevision),
      isNull(workshopAuthoringDrafts.frozenAt),
    )).returning({ revision: workshopAuthoringDrafts.revision })
  )).pipe(withFailurePhase('draft_write'));
  if (!updated) {
    // The conditional write matched no row; the current revision was not read.
    return failure('DRAFT_REVISION_CONFLICT', undefined, check(
      'revision_write_conflict', { revision: record.expectedRevision }, {},
    ));
  }

  yield* persistAuthoringDraftSlices(transaction, {
    draftId: record.draftId,
    draftRevision: nextRevision,
    writes: sliceWrites,
    updatedAt,
  }).pipe(withFailurePhase('draft_slice_write'));

  yield* Effect.gen(function* () {
    if (proposal.restoringPublishedSnapshot) {
      if (!(yield* readPackageIdentitiesRegistered(transaction, locked.value.packageRecordId, {
        entryIds: identityDelta.createdEntryIds,
        assetIds: identityDelta.createdAssetIds,
      }))) {
        return yield* Effect.fail(new Error('Release restoration contains an identity not registered to this package'));
      }
      return;
    }
    if (identityDelta.createdEntryIds.length > 0) {
      yield* awaitPort(transaction.insert(workshopPackageEntryIdentities).values(
        identityDelta.createdEntryIds.map((entryId) => ({
          entryId: workshopEntryUuid(entryId),
          packageRecordId: locked.value.packageRecordId,
        })),
      ));
    }
    if (identityDelta.createdAssetIds.length > 0) {
      yield* awaitPort(transaction.insert(workshopPackageAssetIdentities).values(
        identityDelta.createdAssetIds.map((assetId) => ({
          assetId: workshopAssetUuid(assetId),
          packageRecordId: locked.value.packageRecordId,
        })),
      ));
    }
  }).pipe(withFailurePhase('draft_identity_write'));

  // The Draft aggregate owns its effective resource bindings; base and slices
  // are storage details. Objects released here enter the existing GC path.
  yield* syncDraftEntryContentReferences(transaction, {
    draftId: record.draftId,
    packageRecordId: locked.value.packageRecordId,
    before: collectDraftEntryContentSources(currentDraft),
    after: collectDraftEntryContentSources(proposedDraft),
  }).pipe(withFailurePhase('draft_entry_content_write'));

  if (
    locked.value.packageType === 'mod'
    && nextUnpublishedContentBytes !== null
    && encodedDraft.payloadBytes !== locked.value.allocationContentBytes
  ) {
    const [updatedAllocation] = yield* portStep(() => (
      transaction.update(
        workshopUnpublishedQuotaAllocations,
      ).set({
        contentBytes: encodedDraft.payloadBytes,
        updatedAt,
      }).where(and(
        eq(
          workshopUnpublishedQuotaAllocations.packageRecordId,
          locked.value.packageRecordId,
        ),
        eq(workshopUnpublishedQuotaAllocations.workItemId, locked.value.workItemId),
        eq(
          workshopUnpublishedQuotaAllocations.contentBytes,
          locked.value.allocationContentBytes,
        ),
      )).returning({
        packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId,
      })
    )).pipe(withFailurePhase('draft_quota_write'));
    if (!updatedAllocation) {
      return failure('DRAFT_REVISION_CONFLICT', undefined, check(
        'quota_allocation_write_conflict',
        { contentBytes: locked.value.allocationContentBytes },
        {},
      ));
    }
  }

  const savedDraft: SavedAuthoringDraft = {
    draftId: record.draftId,
    revision: updated.revision,
    changed: true,
    payloadBytes: encodedDraft.payloadBytes,
  };
  if (proposal.afterWrite !== undefined) {
    const { afterWrite } = proposal;
    yield* Effect.suspend(() => afterWrite({
      transaction,
      lockedDraft: locked.value,
      proposedDraft,
      savedDraft,
    })).pipe(withFailurePhase('draft_after_write'));
  }

  profile?.('lock-held', performance.now() - lockStartedAt);

  return {
    ok: true,
    value: {
      savedDraft,
      result: proposal.result,
    },
  };
});

export function applyDraftUpdate<Result>(
  transaction: WorkshopDatabaseTransaction,
  record: EditableDraftLockRequest,
  createProposal: DraftProposalFactory<Result>,
  profile?: DraftUpdateProfileRecorder,
): Promise<PersistenceResult<MutatedAuthoringDraft<Result>>> {
  return runPromise(updateEditableDraft(transaction, record, {
    propose: (context) => portStep(() => createProposal(context)).pipe(Effect.map(effectProposal)),
  }, profile));
}

/** `applyDraftUpdate` for a proposal built by an Effect. */
export const updateDraft = Effect.fn('editor.update-draft')(function* <Result>(
  transaction: WorkshopDatabaseTransaction,
  record: EditableDraftLockRequest,
  propose: DraftProposalEffect<Result>,
  profile?: DraftUpdateProfileRecorder,
): Effect.fn.Return<PersistenceResult<MutatedAuthoringDraft<Result>>, unknown> {
  return yield* updateEditableDraft(transaction, record, { propose }, profile);
});

export const persistWorkshopDraftMutation = Effect.fn('editor.persist-workshop-draft-mutation')(function* <Result>(
  transaction: WorkshopDatabaseTransaction,
  record: MutateAuthoringDraftRecord<Result>,
  profile?: DraftUpdateProfileRecorder,
): Effect.fn.Return<PersistenceResult<MutatedAuthoringDraft<Result>>, unknown> {
  return yield* updateEditableDraft(transaction, record, { reduce: record.reduce }, profile);
});
