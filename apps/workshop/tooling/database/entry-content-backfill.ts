import { createHash } from 'node:crypto';

import { scheduleReleasedEntryContentObjects } from '@daoyuan/assets/server/drizzle-entry-content-references';
import type { WorkshopBlobStorePort } from '@daoyuan/blob/workshop';
import { buildPrivateEntryContentBlobPathname } from '@daoyuan/blob/workshop';
import { scheduleAssetExpiryCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type {
  WorkshopDatabaseEnvironment,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopAuthoringDraftSlices,
  workshopDraftEntryContentReferences,
  workshopImageUploadIntents,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopReleaseEntryContentReferences,
  workshopSubmissionEntryContentReferences,
  workshopSubmissions,
  workshopUnpublishedQuotaAllocations,
  workshopValidationRuns,
  workshopValidationSnapshotEntryContentReferences,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
import { WORKSHOP_ENTRY_CONTENT_PROFILE } from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  isWorkshopEntryResourceKind,
  parseEntryContentResource,
  seedWorkshopEntryResourceMetadata,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import { collectDraftEntryContentSources, legacyAuthoringDraftCodecV3 } from '@daoyuan/domain/mod-content/draft';
import { applyAuthoringDraftSlices } from '@daoyuan/domain/mod-content/draft-slices';
import {
  LEGACY_ENTRY_CONTENT_MARKER_KEY,
  legacyEntryContentMarker,
} from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  decodeAuthoringDraftFromStorage,
  decodeAuthoringDraftSliceFromStorage,
  encodeAuthoringDraftSliceForStorage,
  encodeValidatedAuthoringDraftForStorage,
  materializeAuthoringDraftFromStorage,
  parseAuthoringDraftForStorage,
} from '@daoyuan/editor/drafts';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';

/**
 * Maintenance-window move of inline Regex/script bodies into entry-content
 * resources. Each package is converted independently and only rows that still
 * hold inline bodies are selected, so a run is idempotent and resumes from
 * whatever an interrupted run left. Mutable Drafts become reference Drafts;
 * frozen snapshot, candidate and release rows keep their version, hash and
 * length and hold markers whose reconstruction is their original value.
 */
export type EntryContentBackfillLocation =
  | 'draft'
  | 'draft_slice'
  | 'validation_snapshot'
  | 'submission_candidate'
  | 'release_authoring_snapshot';

const LOCATIONS: readonly EntryContentBackfillLocation[] = [
  'draft',
  'draft_slice',
  'validation_snapshot',
  'submission_candidate',
  'release_authoring_snapshot',
];

const RESOURCE_KIND = { regex: 'regex_entry', script: 'script_entry' } as const;
const UPLOAD_DEADLINE_MS = 3 * 60 * 1000;

export type EntryContentBackfillDependencies = Readonly<{
  execute: WorkshopDatabaseExecutor;
  privateStore: Pick<WorkshopBlobStorePort<'private'>, 'put'>;
  environment: WorkshopDatabaseEnvironment;
  now?: () => Date;
  generateId: () => string;
}>;

type LocationCount = { rows: number; entries: number; bytes: number };

export type EntryContentBackfillPlan = Readonly<{
  schemaVersion: 1;
  packageCount: number;
  locations: Readonly<Record<EntryContentBackfillLocation, LocationCount>>;
}>;

export type EntryContentBackfillReceipt = Readonly<{
  schemaVersion: 1;
  convertedPackages: readonly string[];
  failedPackages: readonly Readonly<{ packageRecordId: string; reason: string }>[];
  remainingPackageCount: number;
  locations: Readonly<Record<EntryContentBackfillLocation, { rows: number; entries: number; bytesBefore: number; bytesAfter: number }>>;
  objects: Readonly<{ created: number; reused: number; createdBytes: number }>;
}>;

export type EntryContentBackfillVerification = Readonly<{
  schemaVersion: 1;
  remaining: Readonly<Record<EntryContentBackfillLocation, number>>;
  referenceCountMismatches: number;
  frozenReferenceGaps: number;
  draftReferenceGaps: number;
  verified: boolean;
}>;

/** An inline Regex/script entry is a `{ type, content }` whose content is not a marker. */
function inlineEntriesPredicate(entries: SQL): SQL {
  return sql`(jsonb_typeof(${entries}) = 'object' and exists (
    select 1 from jsonb_each(${entries}) as entry(key, value)
    where entry.value->>'type' in ('regex', 'script')
      and jsonb_typeof(entry.value->'content') = 'object'
      and not (entry.value->'content' ? ${LEGACY_ENTRY_CONTENT_MARKER_KEY})
  ))`;
}

function inlineEntryCount(entries: SQL): SQL<number> {
  return sql<number>`(case when jsonb_typeof(${entries}) = 'object' then (
    select count(*)::integer from jsonb_each(${entries}) as entry(key, value)
    where entry.value->>'type' in ('regex', 'script')
      and jsonb_typeof(entry.value->'content') = 'object'
      and not (entry.value->'content' ? ${LEGACY_ENTRY_CONTENT_MARKER_KEY})
  ) else 0 end)`;
}

const draftEntries = sql`${workshopAuthoringDrafts.contentEnvelope}->'data'->'entries'`;
const sliceEntry = sql`jsonb_build_object('entry', ${workshopAuthoringDraftSlices.valueEnvelope}->'data'->'value')`;
const snapshotEntries = sql`${workshopValidationSnapshots.contentEnvelope}->'data'->'draft'->'data'->'entries'`;
const candidateEntries = sql`${workshopValidationRuns.submissionCandidateEnvelope}->'data'->'entries'`;
const releaseEntries = sql`${workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope}->'data'->'content'->'data'->'entries'`;

/** Rows per location, each with its owning package. */
function locationSelect(location: EntryContentBackfillLocation, db: WorkshopDatabaseTransaction) {
  switch (location) {
    case 'draft':
      return db.select({
        packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
        entries: inlineEntryCount(draftEntries),
        bytes: sql<number>`octet_length(${workshopAuthoringDrafts.contentEnvelope}::text)`,
      }).from(workshopAuthoringDrafts)
        .innerJoin(workshopPackageVersionWorkflows, eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId))
        .where(inlineEntriesPredicate(draftEntries));
    case 'draft_slice':
      return db.select({
        packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
        entries: inlineEntryCount(sliceEntry),
        bytes: sql<number>`octet_length(${workshopAuthoringDraftSlices.valueEnvelope}::text)`,
      }).from(workshopAuthoringDraftSlices)
        .innerJoin(workshopAuthoringDrafts, eq(workshopAuthoringDrafts.draftId, workshopAuthoringDraftSlices.draftId))
        .innerJoin(workshopPackageVersionWorkflows, eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId))
        .where(and(eq(workshopAuthoringDraftSlices.kind, 'entry'), inlineEntriesPredicate(sliceEntry)));
    case 'validation_snapshot':
      return db.select({
        packageRecordId: workshopValidationSnapshots.packageRecordId,
        entries: inlineEntryCount(snapshotEntries),
        bytes: sql<number>`octet_length(${workshopValidationSnapshots.contentEnvelope}::text)`,
      }).from(workshopValidationSnapshots).where(inlineEntriesPredicate(snapshotEntries));
    case 'submission_candidate':
      return db.select({
        packageRecordId: workshopValidationSnapshots.packageRecordId,
        entries: inlineEntryCount(candidateEntries),
        bytes: sql<number>`octet_length(${workshopValidationRuns.submissionCandidateEnvelope}::text)`,
      }).from(workshopValidationRuns)
        .innerJoin(workshopValidationSnapshots, eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId))
        .where(inlineEntriesPredicate(candidateEntries));
    case 'release_authoring_snapshot':
      return db.select({
        packageRecordId: workshopPackageReleases.packageRecordId,
        entries: inlineEntryCount(releaseEntries),
        bytes: sql<number>`octet_length(${workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope}::text)`,
      }).from(workshopPackageReleaseAuthoringSnapshots)
        .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, workshopPackageReleaseAuthoringSnapshots.releaseId))
        .where(inlineEntriesPredicate(releaseEntries));
  }
}

async function countLocations(
  db: WorkshopDatabaseTransaction,
): Promise<Readonly<{ packages: readonly string[]; locations: Record<EntryContentBackfillLocation, LocationCount> }>> {
  const packages = new Set<string>();
  const locations = {} as Record<EntryContentBackfillLocation, LocationCount>;
  for (const location of LOCATIONS) {
    const rows = await locationSelect(location, db);
    locations[location] = rows.reduce<LocationCount>((total, row) => {
      if (row.packageRecordId) packages.add(row.packageRecordId);
      return { rows: total.rows + 1, entries: total.entries + Number(row.entries), bytes: total.bytes + Number(row.bytes) };
    }, { rows: 0, entries: 0, bytes: 0 });
  }
  return { packages: [...packages].sort(), locations };
}

function read<Result>(dependencies: EntryContentBackfillDependencies, operation: (tx: WorkshopDatabaseTransaction) => Promise<Result>) {
  return dependencies.execute((database) => database.transaction(operation));
}

/** Read-only inventory of the rows that still hold inline Regex/script bodies. */
export async function planEntryContentBackfill(dependencies: EntryContentBackfillDependencies): Promise<EntryContentBackfillPlan> {
  const { packages, locations } = await read(dependencies, countLocations);
  return Object.freeze({ schemaVersion: 1, packageCount: packages.length, locations });
}

type Recorded = Readonly<{ sha256: string; payloadBytes: number }>;

type InlineEntry = Readonly<{
  entryId: string;
  type: WorkshopEntryResourceKind;
  content: Record<string, unknown>;
  contentVersion: number;
}>;

type Resource = {
  readonly key: string;
  readonly type: WorkshopEntryResourceKind;
  readonly canonicalJson: string;
  readonly sha256: string;
  readonly byteLength: number;
  readonly contentVersion: number;
  source?: Readonly<{ privateObjectId: string; blobId: string; byteLength: number }>;
  createdIntentId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function envelopeVersion(envelope: unknown): number {
  return isRecord(envelope) && typeof envelope.schemaVersion === 'number' ? envelope.schemaVersion : 0;
}

/** The entry-content version a shipped envelope's entries are written in. */
function contentVersionOf(envelope: unknown): number {
  if (envelopeVersion(envelope) <= 2) return 1;
  const data = isRecord(envelope) ? envelope.data : undefined;
  return isRecord(data) && typeof data.contentVersion === 'number' ? data.contentVersion : 1;
}

function inlineEntries(entries: unknown, contentVersion: number): InlineEntry[] {
  if (!isRecord(entries)) return [];
  return Object.entries(entries).flatMap(([entryId, entry]) => (
    isRecord(entry) && typeof entry.type === 'string' && isWorkshopEntryResourceKind(entry.type)
      && isRecord(entry.content) && !(LEGACY_ENTRY_CONTENT_MARKER_KEY in entry.content)
      ? [{ entryId, type: entry.type, content: entry.content, contentVersion }]
      : []
  ));
}

function requireIdentity(value: unknown, recorded: Recorded, label: string): void {
  const identity = canonicalJsonIdentity(value);
  if (identity.sha256 !== recorded.sha256 || identity.payloadBytes !== recorded.payloadBytes) {
    throw new Error(`${label} does not match its recorded identity`);
  }
}

/** The seed metadata of an inline body, decoded as the resource readers will decode it. */
function metadataOf(entry: InlineEntry) {
  return seedWorkshopEntryResourceMetadata(parseEntryContentResource(entry.type, {
    contentVersion: entry.contentVersion,
    type: entry.type,
    content: entry.content,
  }));
}

function resourceOf(entry: InlineEntry): Resource {
  const { canonicalJson, sha256, payloadBytes } = canonicalJsonIdentity({
    contentVersion: entry.contentVersion,
    type: entry.type,
    content: entry.content,
  });
  return { key: `${entry.type}:${sha256}`, type: entry.type, canonicalJson, sha256, byteLength: payloadBytes, contentVersion: entry.contentVersion };
}

/** Replaces each listed inline entry of an entry map. */
function mapEntries(
  entries: unknown,
  replace: (entry: InlineEntry) => unknown,
  contentVersion: number,
): Record<string, unknown> {
  const replaced = new Map(inlineEntries(entries, contentVersion).map((entry) => [entry.entryId, replace(entry)]));
  return Object.fromEntries(Object.entries(entries as Record<string, unknown>).map(([entryId, entry]) => [
    entryId,
    replaced.has(entryId) ? replaced.get(entryId) : entry,
  ]));
}

function withPath(value: unknown, path: readonly string[], update: (inner: unknown) => unknown): unknown {
  if (path.length === 0) return update(value);
  const record = value as Record<string, unknown>;
  return { ...record, [path[0]!]: withPath(record[path[0]!], path.slice(1), update) };
}

const FROZEN_PATHS = {
  validation_snapshot: ['data', 'draft'],
  submission_candidate: [],
  release_authoring_snapshot: ['data', 'content'],
} as const;

function contentEnvelopeAt(envelope: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), envelope);
}

/** The marked storage form of a frozen record and the bindings it now retains. */
function markFrozenRecord(
  location: keyof typeof FROZEN_PATHS,
  envelope: unknown,
  resources: ReadonlyMap<string, Resource>,
): Readonly<{ envelope: unknown; bindings: Map<string, Binding> }> {
  const bindings = new Map<string, Binding>();
  const inner = contentEnvelopeAt(envelope, FROZEN_PATHS[location]);
  const contentVersion = contentVersionOf(inner);
  const marked = withPath(envelope, [...FROZEN_PATHS[location], 'data', 'entries'], (entries) => mapEntries(entries, (entry) => {
    const resource = resources.get(resourceOf(entry).key)!;
    bindings.set(entry.entryId, { type: entry.type, source: resource.source! });
    return {
      ...(entries as Record<string, Record<string, unknown>>)[entry.entryId],
      content: legacyEntryContentMarker(resource.source!, metadataOf(entry)),
    };
  }, contentVersion));
  return { envelope: marked, bindings };
}

type Binding = Readonly<{ type: WorkshopEntryResourceKind; source: Pick<EntryContentSourceV1, 'privateObjectId' | 'blobId'> }>;

function referenceRows(packageRecordId: string, bindings: ReadonlyMap<string, Binding>) {
  return [...bindings].map(([entryId, binding]) => ({
    entryId: entryId.slice('entry_'.length),
    packageRecordId,
    privateObjectId: binding.source.privateObjectId,
    blobId: binding.source.blobId,
    resourceKind: RESOURCE_KIND[binding.type],
  }));
}

function draftReference(entry: InlineEntry, resource: Resource) {
  const metadata = metadataOf(entry);
  return {
    type: entry.type,
    name: metadata.name,
    enabled: metadata.enabled,
    ...(entry.type === 'regex' ? { localId: metadata.localId } : {}),
    source: { kind: 'draft_private' as const, ...resource.source! },
  };
}

type LegacyRows = Awaited<ReturnType<typeof readLegacyRows>>;

/** The package's rows that still hold inline bodies, Drafts locked against concurrent writers. */
async function readLegacyRows(db: WorkshopDatabaseTransaction, packageRecordId: string) {
  const drafts = await db.select({
    draftId: workshopAuthoringDrafts.draftId,
    workItemId: workshopAuthoringDrafts.workItemId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
  }).from(workshopAuthoringDrafts)
    .innerJoin(workshopPackageVersionWorkflows, eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId))
    .where(and(
      eq(workshopPackageVersionWorkflows.packageRecordId, packageRecordId),
      sql`(${inlineEntriesPredicate(draftEntries)} or exists (
        select 1 from ${workshopAuthoringDraftSlices} as slice
        where slice.draft_id = ${workshopAuthoringDrafts.draftId} and slice.kind = 'entry'
          and ${inlineEntriesPredicate(sql`jsonb_build_object('entry', slice.value_envelope->'data'->'value')`)}
      ))`,
    ))
    .orderBy(asc(workshopAuthoringDrafts.draftId))
    .for('update', { of: workshopAuthoringDrafts });
  const slices = drafts.length === 0 ? [] : await db.select().from(workshopAuthoringDraftSlices)
    .where(inArray(workshopAuthoringDraftSlices.draftId, drafts.map((draft) => draft.draftId)))
    .orderBy(asc(workshopAuthoringDraftSlices.draftId), asc(workshopAuthoringDraftSlices.kind), asc(workshopAuthoringDraftSlices.itemKey));
  const snapshots = await db.select({
    snapshotId: workshopValidationSnapshots.snapshotId,
    envelope: workshopValidationSnapshots.contentEnvelope,
    sha256: workshopValidationSnapshots.snapshotHash,
    payloadBytes: workshopValidationSnapshots.payloadBytes,
  }).from(workshopValidationSnapshots).where(and(
    eq(workshopValidationSnapshots.packageRecordId, packageRecordId),
    inlineEntriesPredicate(snapshotEntries),
  ));
  const candidates = await db.select({
    validationRunId: workshopValidationRuns.validationRunId,
    envelope: workshopValidationRuns.submissionCandidateEnvelope,
    sha256: workshopValidationRuns.submissionContentHash,
    payloadBytes: workshopValidationRuns.submissionPayloadBytes,
  }).from(workshopValidationRuns)
    .innerJoin(workshopValidationSnapshots, eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId))
    .where(and(eq(workshopValidationSnapshots.packageRecordId, packageRecordId), inlineEntriesPredicate(candidateEntries)));
  const releases = await db.select({
    releaseId: workshopPackageReleaseAuthoringSnapshots.releaseId,
    envelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    sha256: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
  }).from(workshopPackageReleaseAuthoringSnapshots)
    .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, workshopPackageReleaseAuthoringSnapshots.releaseId))
    .where(and(eq(workshopPackageReleases.packageRecordId, packageRecordId), inlineEntriesPredicate(releaseEntries)));
  return { drafts, slices, snapshots, candidates, releases };
}

function legacySliceEntry(slice: LegacyRows['slices'][number]): InlineEntry | undefined {
  if (slice.kind !== 'entry') return undefined;
  const envelope = slice.valueEnvelope as { schemaVersion: number; data: { present: boolean; value?: unknown } };
  if (!envelope.data.present || !isRecord(envelope.data.value)) return undefined;
  const value = envelope.data.value;
  const contentVersion = envelope.schemaVersion >= 3 && typeof value.contentVersion === 'number' ? value.contentVersion : 1;
  return inlineEntries({ [slice.itemKey]: value }, contentVersion)[0];
}

/** Every inline entry of a package with its row identities checked. */
function collectPackageEntries(rows: LegacyRows): InlineEntry[] {
  const entries: InlineEntry[] = [];
  for (const draft of rows.drafts) {
    const base = inlineEntries(contentEnvelopeAt(draft.contentEnvelope, ['data', 'entries']), contentVersionOf(draft.contentEnvelope));
    if (base.length > 0) {
      requireIdentity(draft.contentEnvelope, { sha256: draft.baseContentHash, payloadBytes: draft.basePayloadBytes }, `Draft ${draft.draftId} base`);
      entries.push(...base);
    }
  }
  for (const slice of rows.slices) {
    const entry = legacySliceEntry(slice);
    if (!entry) continue;
    requireIdentity(slice.valueEnvelope, { sha256: slice.valueHash, payloadBytes: slice.valueBytes }, `Draft ${slice.draftId} slice`);
    entries.push(entry);
  }
  for (const [location, records] of [
    ['validation_snapshot', rows.snapshots],
    ['submission_candidate', rows.candidates],
    ['release_authoring_snapshot', rows.releases],
  ] as const) {
    for (const record of records) {
      // Release authoring snapshots record their hash alone.
      const identity = canonicalJsonIdentity(record.envelope);
      if (identity.sha256 !== record.sha256
        || ('payloadBytes' in record && identity.payloadBytes !== record.payloadBytes)) {
        throw new Error(`A ${location} row does not match its recorded identity`);
      }
      const inner = contentEnvelopeAt(record.envelope, FROZEN_PATHS[location]);
      entries.push(...inlineEntries(contentEnvelopeAt(inner, ['data', 'entries']), contentVersionOf(inner)));
    }
  }
  return entries;
}

type PackageOwner = Readonly<{ ownerProfileId: string; draftId: string; draftRevision: number }>;

async function readPackageOwner(db: WorkshopDatabaseTransaction, packageRecordId: string): Promise<PackageOwner> {
  const [owner] = await db.select({
    // A DLC has no owner; its creator owns the synthetic uploads.
    ownerProfileId: sql<string>`coalesce(${workshopPackages.ownerProfileId}, ${workshopPackages.createdByProfileId})`,
    draftId: workshopAuthoringDrafts.draftId,
    draftRevision: workshopAuthoringDrafts.revision,
  }).from(workshopPackages)
    .innerJoin(workshopPackageVersionWorkflows, eq(workshopPackageVersionWorkflows.packageRecordId, workshopPackages.packageRecordId))
    .innerJoin(workshopAuthoringDrafts, eq(workshopAuthoringDrafts.workItemId, workshopPackageVersionWorkflows.workItemId))
    .where(eq(workshopPackages.packageRecordId, packageRecordId))
    .orderBy(desc(workshopAuthoringDrafts.createdAt))
    .limit(1);
  if (!owner) throw new Error('The package has no Draft to own its synthetic uploads');
  return owner;
}

/**
 * Stores one resource through the upload lifecycle: a reserved synthetic
 * intent with its expiry handoff, a planned object, the verified R2 write,
 * then activation. The intent is attached by the conversion transaction; if
 * that never commits, the scheduled expiry releases the unreferenced object.
 */
async function storeResource(
  dependencies: EntryContentBackfillDependencies,
  packageRecordId: string,
  owner: PackageOwner,
  resource: Resource,
): Promise<'created' | 'reused'> {
  const now = dependencies.now ?? (() => new Date());
  const pathname = buildPrivateEntryContentBlobPathname({ packageRecordId, sha256: resource.sha256 });
  const blobId = `sha256:${resource.sha256}`;
  const planned = await read(dependencies, async (tx) => {
    const [existing] = await tx.select().from(workshopPrivateImageObjects).where(and(
      eq(workshopPrivateImageObjects.environment, dependencies.environment),
      eq(workshopPrivateImageObjects.packageRecordId, packageRecordId),
      eq(workshopPrivateImageObjects.resourceKind, RESOURCE_KIND[resource.type]),
      eq(workshopPrivateImageObjects.sha256, resource.sha256),
      inArray(workshopPrivateImageObjects.state, ['planned', 'active', 'pending_delete']),
    )).for('update');
    if (existing) {
      if (existing.state !== 'active' || existing.quotaReleasedAt !== null) {
        throw new Error(`Entry-content object ${existing.privateObjectId} is busy (${existing.state})`);
      }
      resource.source = { privateObjectId: existing.privateObjectId, blobId, byteLength: resource.byteLength };
      return null;
    }
    const createdAt = now();
    const uploadIntentId = dependencies.generateId();
    const privateObjectId = dependencies.generateId();
    const uploadDeadlineAt = new Date(createdAt.getTime() + UPLOAD_DEADLINE_MS);
    const [usage] = await tx.select().from(workshopProfileUsage)
      .where(eq(workshopProfileUsage.profileId, owner.ownerProfileId)).for('update');
    if (!usage) throw new Error('The package owner has no usage ledger');
    await tx.insert(workshopImageUploadIntents).values({
      uploadIntentId,
      clientRequestId: dependencies.generateId(),
      ownerProfileId: owner.ownerProfileId,
      packageRecordId,
      draftId: owner.draftId,
      environment: dependencies.environment,
      resourceKind: RESOURCE_KIND[resource.type],
      declaredByteLength: resource.byteLength,
      declaredMediaType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
      reservedBytes: resource.byteLength,
      privateObjectId,
      uploadDeadlineAt,
      createdAt,
      updatedAt: createdAt,
    });
    await scheduleAssetExpiryCleanup(tx, { outboxId: dependencies.generateId(), uploadIntentId, availableAt: uploadDeadlineAt });
    const leaseId = dependencies.generateId();
    await tx.update(workshopImageUploadIntents).set({
      state: 'processing', leaseId, leaseAcquiredAt: createdAt, attemptCount: 1, updatedAt: createdAt,
    }).where(eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId));
    await tx.insert(workshopPrivateImageObjects).values({
      privateObjectId,
      sourceUploadIntentId: uploadIntentId,
      ownerProfileId: owner.ownerProfileId,
      packageRecordId,
      environment: dependencies.environment,
      resourceKind: RESOURCE_KIND[resource.type],
      state: 'planned',
      pathname,
      blobId,
      sha256: resource.sha256,
      mimeType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
      normalizerVersion: WORKSHOP_ENTRY_CONTENT_PROFILE,
      byteLength: resource.byteLength,
      entryContentVersion: resource.contentVersion,
      createdAt,
      updatedAt: createdAt,
    });
    // The reservation becomes canonical object bytes, as a planned upload's does.
    await tx.update(workshopProfileUsage).set({
      unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes + resource.byteLength,
      updatedAt: createdAt,
    }).where(eq(workshopProfileUsage.profileId, owner.ownerProfileId));
    await tx.update(workshopImageUploadIntents).set({ reservedBytes: 0, quotaReleasedAt: createdAt, updatedAt: createdAt })
      .where(eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId));
    return { uploadIntentId, privateObjectId };
  });
  if (!planned) return 'reused';

  const written = await dependencies.privateStore.put({
    pathname,
    body: Buffer.from(resource.canonicalJson, 'utf8'),
    contentType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
    cacheControlMaxAge: 0,
    maximumSizeInBytes: WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
    expectedSha256: resource.sha256,
  });
  if (written.pathname !== pathname || written.etag.length === 0
    || (written.verifiedSha256 !== undefined && written.verifiedSha256 !== resource.sha256)) {
    throw new Error(`The entry-content write for ${pathname} was not verified`);
  }
  await read(dependencies, async (tx) => {
    const completedAt = now();
    await tx.update(workshopPrivateImageObjects).set({
      state: 'active', blobUrl: written.url, etag: written.etag, unreferencedAt: completedAt, updatedAt: completedAt,
    }).where(and(eq(workshopPrivateImageObjects.privateObjectId, planned.privateObjectId), eq(workshopPrivateImageObjects.state, 'planned')));
    await tx.update(workshopImageUploadIntents).set({
      state: 'ready', resolvedPrivateObjectId: planned.privateObjectId, readyAt: completedAt,
      leaseId: null, leaseAcquiredAt: null, updatedAt: completedAt,
    }).where(eq(workshopImageUploadIntents.uploadIntentId, planned.uploadIntentId));
  });
  resource.source = { privateObjectId: planned.privateObjectId, blobId, byteLength: resource.byteLength };
  resource.createdIntentId = planned.uploadIntentId;
  return 'created';
}

/** Whether two reads of a package's rows are the same, timestamps included. */
function sameRows(left: LegacyRows, right: LegacyRows): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

type ConversionTotals = Record<EntryContentBackfillLocation, { rows: number; entries: number; bytesBefore: number; bytesAfter: number }>;

function count(totals: ConversionTotals, location: EntryContentBackfillLocation, before: unknown, after: unknown, entries: number) {
  totals[location].rows += 1;
  totals[location].entries += entries;
  totals[location].bytesBefore += Buffer.byteLength(JSON.stringify(before));
  totals[location].bytesAfter += Buffer.byteLength(JSON.stringify(after));
}

/** Converts a Draft's base and entry slices to references and reseals its identity. */
async function convertDraft(
  tx: WorkshopDatabaseTransaction,
  packageRecordId: string,
  draft: LegacyRows['drafts'][number],
  slices: LegacyRows['slices'],
  resources: ReadonlyMap<string, Resource>,
  totals: ConversionTotals,
): Promise<void> {
  const ownSlices = slices.filter((slice) => slice.draftId === draft.draftId);
  let base = { envelope: draft.contentEnvelope, contentHash: draft.baseContentHash, payloadBytes: draft.basePayloadBytes };
  const baseEntries = inlineEntries(contentEnvelopeAt(draft.contentEnvelope, ['data', 'entries']), contentVersionOf(draft.contentEnvelope));
  if (baseEntries.length > 0) {
    const legacy = legacyAuthoringDraftCodecV3.decode(draft.contentEnvelope).data;
    const references = new Map(baseEntries.map((entry) => [entry.entryId, draftReference(entry, resources.get(resourceOf(entry).key)!)]));
    const encoded = encodeValidatedAuthoringDraftForStorage(parseAuthoringDraftForStorage({
      ...legacy,
      entries: Object.fromEntries(Object.entries(legacy.entries).map(([entryId, entry]) => [entryId, references.get(entryId) ?? entry])),
    }));
    base = { envelope: encoded.envelope, contentHash: encoded.contentHash, payloadBytes: encoded.payloadBytes };
    count(totals, 'draft', draft.contentEnvelope, encoded.envelope, baseEntries.length);
  }
  const currentSlices = [];
  for (const slice of ownSlices) {
    const entry = legacySliceEntry(slice);
    if (!entry) {
      currentSlices.push(slice);
      continue;
    }
    const encoded = encodeAuthoringDraftSliceForStorage({ kind: 'entry', itemKey: slice.itemKey as `entry_${string}` }, {
      present: true,
      value: { contentVersion: entry.contentVersion, ...draftReference(entry, resources.get(resourceOf(entry).key)!) },
    });
    await tx.update(workshopAuthoringDraftSlices).set({
      valueEnvelope: encoded.envelope, valueHash: encoded.contentHash, valueBytes: encoded.payloadBytes,
    }).where(and(
      eq(workshopAuthoringDraftSlices.draftId, slice.draftId),
      eq(workshopAuthoringDraftSlices.kind, slice.kind),
      eq(workshopAuthoringDraftSlices.itemKey, slice.itemKey),
    ));
    count(totals, 'draft_slice', slice.valueEnvelope, encoded.envelope, 1);
    currentSlices.push({ ...slice, valueEnvelope: encoded.envelope, valueHash: encoded.contentHash, valueBytes: encoded.payloadBytes });
  }

  // The reference Draft is current data; its aggregate identity is the current encoding.
  const decodedBase = decodeAuthoringDraftFromStorage(base.envelope, { contentHash: base.contentHash, payloadBytes: base.payloadBytes });
  const data = parseAuthoringDraftForStorage(applyAuthoringDraftSlices(decodedBase.data, currentSlices.map((slice) => (
    decodeAuthoringDraftSliceFromStorage({ kind: slice.kind, itemKey: slice.itemKey }, slice.valueEnvelope, {
      contentHash: slice.valueHash, payloadBytes: slice.valueBytes,
    })
  ))));
  const materialized = encodeValidatedAuthoringDraftForStorage(data);
  await tx.update(workshopAuthoringDrafts).set({
    contentEnvelope: base.envelope,
    baseContentHash: base.contentHash,
    basePayloadBytes: base.payloadBytes,
    contentHash: materialized.contentHash,
    payloadBytes: materialized.payloadBytes,
  }).where(eq(workshopAuthoringDrafts.draftId, draft.draftId));
  // A MOD's current unpublished work is charged its Draft bytes.
  await tx.update(workshopUnpublishedQuotaAllocations).set({ contentBytes: materialized.payloadBytes }).where(and(
    eq(workshopUnpublishedQuotaAllocations.packageRecordId, packageRecordId),
    eq(workshopUnpublishedQuotaAllocations.workItemId, draft.workItemId),
    eq(workshopUnpublishedQuotaAllocations.contentBytes, draft.payloadBytes),
    sql`exists (select 1 from ${workshopPackages} where ${workshopPackages.packageRecordId} = ${packageRecordId} and ${workshopPackages.type} = 'mod')`,
  ));
  const bindings = collectDraftEntryContentSources(data);
  const existing = new Set((await tx.select({ entryId: workshopDraftEntryContentReferences.entryId })
    .from(workshopDraftEntryContentReferences)
    .where(eq(workshopDraftEntryContentReferences.draftId, draft.draftId))).map(({ entryId }) => `entry_${entryId}`));
  const added = new Map([...bindings].filter(([entryId]) => !existing.has(entryId)));
  if (added.size > 0) {
    await tx.insert(workshopDraftEntryContentReferences)
      .values(referenceRows(packageRecordId, added).map((row) => ({ ...row, draftId: draft.draftId })));
  }
}

async function convertPackage(
  dependencies: EntryContentBackfillDependencies,
  packageRecordId: string,
  totals: ConversionTotals,
  objects: { created: number; reused: number; createdBytes: number },
): Promise<void> {
  const loaded = await read(dependencies, (tx) => readLegacyRows(tx, packageRecordId));
  const resources = new Map<string, Resource>();
  for (const entry of collectPackageEntries(loaded)) {
    const resource = resourceOf(entry);
    if (!resources.has(resource.key)) resources.set(resource.key, resource);
  }
  if (resources.size === 0) return;
  const owner = await read(dependencies, (tx) => readPackageOwner(tx, packageRecordId));
  for (const resource of resources.values()) {
    const stored = await storeResource(dependencies, packageRecordId, owner, resource);
    objects[stored] += 1;
    if (stored === 'created') objects.createdBytes += resource.byteLength;
  }

  await read(dependencies, async (tx) => {
    await tx.execute(sql`select set_config('daoyuan.workshop_entry_content_backfill', 'on', true)`);
    const rows = await readLegacyRows(tx, packageRecordId);
    if (!sameRows(rows, loaded)) throw new Error('The package changed during the backfill; rerun it');
    for (const draft of rows.drafts) await convertDraft(tx, packageRecordId, draft, rows.slices, resources, totals);
    for (const snapshot of rows.snapshots) {
      const marked = markFrozenRecord('validation_snapshot', snapshot.envelope, resources);
      await tx.update(workshopValidationSnapshots).set({ contentEnvelope: marked.envelope })
        .where(eq(workshopValidationSnapshots.snapshotId, snapshot.snapshotId));
      await tx.insert(workshopValidationSnapshotEntryContentReferences)
        .values(referenceRows(packageRecordId, marked.bindings).map((row) => ({ ...row, snapshotId: snapshot.snapshotId })))
        .onConflictDoNothing();
      count(totals, 'validation_snapshot', snapshot.envelope, marked.envelope, marked.bindings.size);
    }
    for (const candidate of rows.candidates) {
      const marked = markFrozenRecord('submission_candidate', candidate.envelope, resources);
      await tx.update(workshopValidationRuns).set({ submissionCandidateEnvelope: marked.envelope })
        .where(eq(workshopValidationRuns.validationRunId, candidate.validationRunId));
      const submissions = await tx.select({ submissionId: workshopSubmissions.submissionId }).from(workshopSubmissions)
        .where(eq(workshopSubmissions.validationRunId, candidate.validationRunId));
      for (const { submissionId } of submissions) {
        await tx.insert(workshopSubmissionEntryContentReferences)
          .values(referenceRows(packageRecordId, marked.bindings).map((row) => ({ ...row, submissionId })))
          .onConflictDoNothing();
      }
      count(totals, 'submission_candidate', candidate.envelope, marked.envelope, marked.bindings.size);
    }
    for (const release of rows.releases) {
      const marked = markFrozenRecord('release_authoring_snapshot', release.envelope, resources);
      await tx.update(workshopPackageReleaseAuthoringSnapshots).set({ snapshotEnvelope: marked.envelope })
        .where(eq(workshopPackageReleaseAuthoringSnapshots.releaseId, release.releaseId));
      await tx.insert(workshopReleaseEntryContentReferences)
        .values(referenceRows(packageRecordId, marked.bindings).map((row) => ({ ...row, releaseId: release.releaseId })))
        .onConflictDoNothing();
      count(totals, 'release_authoring_snapshot', release.envelope, marked.envelope, marked.bindings.size);
    }
    // Each new object's synthetic upload is attached once its references exist.
    const attachedAt = (dependencies.now ?? (() => new Date()))();
    for (const resource of resources.values()) {
      if (!resource.createdIntentId) continue;
      const [attached] = await tx.update(workshopImageUploadIntents).set({
        state: 'attached',
        attachmentFingerprint: createHash('sha256').update(`entry-content-backfill:${resource.createdIntentId}`).digest('hex'),
        attachedEntryId: firstEntryOf(loaded, resource),
        attachedDraftRevision: owner.draftRevision,
        attachedAt,
        updatedAt: attachedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, resource.createdIntentId),
        eq(workshopImageUploadIntents.state, 'ready'),
        sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      // A late attachment leaves the intent to its scheduled expiry, which
      // keeps an object that is now referenced.
      void attached;
    }
    // A body only a shadowed Draft base or slice held retains nothing, as in
    // the image lifecycle; its object enters the existing GC handoff.
    await scheduleReleasedEntryContentObjects(tx, [...resources.values()].map((resource) => resource.source!.privateObjectId));
  });
}

function firstEntryOf(rows: LegacyRows, resource: Resource): string {
  const entry = collectPackageEntries(rows).find((candidate) => resourceOf(candidate).key === resource.key)!;
  return entry.entryId.slice('entry_'.length);
}

function emptyTotals(): ConversionTotals {
  return Object.fromEntries(LOCATIONS.map((location) => [location, { rows: 0, entries: 0, bytesBefore: 0, bytesAfter: 0 }])) as ConversionTotals;
}

/** Converts up to `maxPackages` packages; failures are reported and leave their rows unchanged. */
export async function applyEntryContentBackfill(
  dependencies: EntryContentBackfillDependencies,
  options: Readonly<{ maxPackages: number }>,
): Promise<EntryContentBackfillReceipt> {
  const { packages } = await read(dependencies, countLocations);
  const selected = packages.slice(0, options.maxPackages);
  const totals = emptyTotals();
  const objects = { created: 0, reused: 0, createdBytes: 0 };
  const convertedPackages: string[] = [];
  const failedPackages: { packageRecordId: string; reason: string }[] = [];
  for (const packageRecordId of selected) {
    try {
      await convertPackage(dependencies, packageRecordId, totals, objects);
      convertedPackages.push(packageRecordId);
    } catch (error) {
      failedPackages.push({ packageRecordId, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  const remaining = await read(dependencies, countLocations);
  return Object.freeze({
    schemaVersion: 1,
    convertedPackages,
    failedPackages,
    remainingPackageCount: remaining.packages.length,
    locations: totals,
    objects,
  });
}

/** Checks complete conversion and that every reference and count agrees. */
export async function verifyEntryContentBackfill(
  dependencies: EntryContentBackfillDependencies,
): Promise<EntryContentBackfillVerification> {
  return read(dependencies, async (tx) => {
    const { locations } = await countLocations(tx);
    const remaining = Object.fromEntries(LOCATIONS.map((location) => [location, locations[location].rows])) as Record<EntryContentBackfillLocation, number>;
    const [{ mismatches } = { mismatches: 0 }] = (await tx.execute<{ mismatches: number }>(sql`
      select count(*)::integer as mismatches from ${workshopPrivateImageObjects} as object
      where object.resource_kind <> 'image' and object.state = 'active' and (
        object.reference_count <> (
          (select count(*) from workshop_draft_entry_content_references r where r.private_object_id = object.private_object_id)
          + (select count(*) from workshop_validation_snapshot_entry_content_references r where r.private_object_id = object.private_object_id)
          + (select count(*) from workshop_submission_entry_content_references r where r.private_object_id = object.private_object_id)
          + (select count(*) from workshop_release_entry_content_references r where r.private_object_id = object.private_object_id))
        or object.mutable_reference_count <> (
          select count(*) from workshop_draft_entry_content_references r where r.private_object_id = object.private_object_id))
    `)).rows;
    const markedWithoutReference = (table: string, owner: string, entries: string, ownerColumn: string) => sql.raw(`
      select count(*)::integer as gaps from ${table} as owner_row,
        jsonb_each(case when jsonb_typeof(${entries}) = 'object' then ${entries} else '{}'::jsonb end) as entry(key, value)
      where entry.value->'content' ? '${LEGACY_ENTRY_CONTENT_MARKER_KEY}' and not exists (
        select 1 from ${owner} as reference
        where reference.${ownerColumn} = owner_row.${ownerColumn}
          and 'entry_' || reference.entry_id::text = entry.key
          and reference.private_object_id::text = entry.value->'content'->'${LEGACY_ENTRY_CONTENT_MARKER_KEY}'->>'privateObjectId')
    `);
    let frozenReferenceGaps = 0;
    for (const query of [
      markedWithoutReference('workshop_validation_snapshots', 'workshop_validation_snapshot_entry_content_references', "owner_row.content_envelope->'data'->'draft'->'data'->'entries'", 'snapshot_id'),
      markedWithoutReference('workshop_package_release_authoring_snapshots', 'workshop_release_entry_content_references', "owner_row.snapshot_envelope->'data'->'content'->'data'->'entries'", 'release_id'),
    ]) {
      const [{ gaps } = { gaps: 0 }] = (await tx.execute<{ gaps: number }>(query)).rows;
      frozenReferenceGaps += Number(gaps);
    }
    let draftReferenceGaps = 0;
    const referencedDrafts = await tx.selectDistinct({ draftId: workshopDraftEntryContentReferences.draftId })
      .from(workshopDraftEntryContentReferences);
    for (const { draftId } of referencedDrafts) {
      const [row] = await tx.select().from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, draftId));
      const slices = await tx.select().from(workshopAuthoringDraftSlices).where(eq(workshopAuthoringDraftSlices.draftId, draftId));
      const draft = materializeAuthoringDraftFromStorage(row!, slices);
      const references = await tx.select().from(workshopDraftEntryContentReferences)
        .where(eq(workshopDraftEntryContentReferences.draftId, draftId));
      const bound = new Map(references.map((reference) => [`entry_${reference.entryId}`, reference.privateObjectId]));
      for (const [entryId, binding] of collectDraftEntryContentSources(draft.data)) {
        if (bound.get(entryId) !== binding.source.privateObjectId) draftReferenceGaps += 1;
      }
    }
    const verified = LOCATIONS.every((location) => remaining[location] === 0)
      && Number(mismatches) === 0 && frozenReferenceGaps === 0 && draftReferenceGaps === 0;
    return Object.freeze({
      schemaVersion: 1,
      remaining,
      referenceCountMismatches: Number(mismatches),
      frozenReferenceGaps,
      draftReferenceGaps,
      verified,
    });
  });
}
