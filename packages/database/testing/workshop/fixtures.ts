import { createHash } from 'node:crypto';

import { sql } from 'drizzle-orm';
import type { PgInsertValue, PgTable } from 'drizzle-orm/pg-core';

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
} from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackageAuditEvents,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopProfileUsage,
  workshopPublisherProfiles,
  workshopReviewDecisions,
  workshopRoleGrants,
  workshopSubmissions,
  workshopUnpublishedQuotaAllocations,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';

/**
 * Typed Workshop row seeders for integration tests. Each seeder writes one row
 * with the columns a test names and schema defaults for the rest, and returns
 * the stored row.
 *
 * A target is a PGlite test database (anything with `execute`), a Drizzle
 * database or a transaction. Seeders run inside `withReplicaFixtureWrites`
 * too, where triggers and foreign keys are off; they never rely on a trigger.
 */
export type WorkshopFixtureTarget =
  | Readonly<{ execute: WorkshopDatabaseExecutor }>
  | Pick<WorkshopDatabase, 'insert'>;

/** Column values a seed may give; any column also takes a SQL expression. */
type Insert<Table extends PgTable> = PgInsertValue<Table>;

function write<Result>(
  target: WorkshopFixtureTarget,
  operation: (database: Pick<WorkshopDatabase, 'insert'>) => Promise<Result>,
): Promise<Result> {
  // A Drizzle database or transaction has `execute` too, so test for `insert`.
  return 'insert' in target ? operation(target) : target.execute(operation);
}

function fixtureHex(seed: string, label: string, length: number): string {
  return createHash('sha256').update(label).update('\0').update(seed).digest('hex').slice(0, length);
}

/** The publisher ID a profile seeded without one receives. */
function fixturePublisherId(profileId: string): string {
  return `pub_v1_${fixtureHex(profileId, 'publisher', 32)}`;
}

type PublisherProfileSeed =
  & Partial<Insert<typeof workshopPublisherProfiles>>
  & Readonly<{ profileId: string }>;

/**
 * A publisher profile. The publisher ID and Discord subject key derive from
 * the profile ID unless given, and the public display name is projected from
 * the last known names as the insert trigger would.
 */
export async function seedWorkshopPublisherProfile(
  target: WorkshopFixtureTarget,
  seed: PublisherProfileSeed,
) {
  const lastKnownUsername = seed.lastKnownUsername ?? 'publisher';
  const lastKnownDisplayName = seed.lastKnownDisplayName ?? 'Publisher';
  const [row] = await write(target, (database) => database.insert(workshopPublisherProfiles).values({
    publisherId: fixturePublisherId(seed.profileId),
    discordSubjectKey: `dsk_v1_${fixtureHex(seed.profileId, 'discord-subject', 64)}`,
    publicDisplayName: sql`coalesce(
      workshop_try_public_display_name(${lastKnownDisplayName}),
      workshop_try_public_display_name(${lastKnownUsername})
    )`,
    ...seed,
    lastKnownUsername,
    lastKnownDisplayName,
  }).returning());
  return row!;
}

/** The quota usage row every live profile owns. */
export async function seedWorkshopProfileUsage(
  target: WorkshopFixtureTarget,
  seed: Insert<typeof workshopProfileUsage>,
) {
  const [row] = await write(target, (database) => (
    database.insert(workshopProfileUsage).values(seed).returning()
  ));
  return row!;
}

/** A role grant; an `admin` grant made by its own profile unless stated. */
export async function seedWorkshopRoleGrant(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<Insert<typeof workshopRoleGrants>, 'roleGrantId' | 'profileId' | 'role'>
    & Partial<Insert<typeof workshopRoleGrants>>,
) {
  const [row] = await write(target, (database) => database.insert(workshopRoleGrants).values({
    grantSource: 'admin',
    grantedByProfileId: seed.profileId,
    ...seed,
  }).returning());
  return row!;
}

type PackageSeed =
  & Pick<Insert<typeof workshopPackages>, 'packageRecordId' | 'slug'>
  & Partial<Insert<typeof workshopPackages>>;

/**
 * A package. A MOD (the default) is created by its owner; the stored row
 * carries the generated `packageId`.
 */
export async function seedWorkshopPackage(
  target: WorkshopFixtureTarget,
  seed: PackageSeed & ({ type: 'dlc'; createdByProfileId: string } | {
    type?: 'mod';
    ownerProfileId: string;
    publisherId: string;
  }),
) {
  const [row] = await write(target, (database) => database.insert(workshopPackages).values({
    type: 'mod',
    createdByProfileId: seed.ownerProfileId ?? seed.createdByProfileId!,
    ...seed,
  }).returning());
  return row!;
}

/** A package version workflow, `draft` unless stated. */
export async function seedWorkshopVersionWorkflow(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<Insert<typeof workshopPackageVersionWorkflows>, 'workItemId' | 'packageRecordId' | 'createdByProfileId'>
    & Partial<Insert<typeof workshopPackageVersionWorkflows>>,
) {
  const [row] = await write(target, (database) => (
    database.insert(workshopPackageVersionWorkflows).values(seed).returning()
  ));
  return row!;
}

/**
 * An authoring draft whose base is its own content and whose author last
 * updated it, unless stated.
 */
export async function seedWorkshopAuthoringDraft(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<
      Insert<typeof workshopAuthoringDrafts>,
      'draftId' | 'workItemId' | 'contentEnvelope' | 'contentHash' | 'payloadBytes' | 'createdByProfileId'
    >
    & Partial<Insert<typeof workshopAuthoringDrafts>>,
) {
  const [row] = await write(target, (database) => database.insert(workshopAuthoringDrafts).values({
    baseContentHash: seed.contentHash,
    basePayloadBytes: seed.payloadBytes,
    updatedByProfileId: seed.createdByProfileId,
    ...seed,
  }).returning());
  return row!;
}

/** A validation snapshot at revision 0 unless stated. */
export async function seedWorkshopValidationSnapshot(
  target: WorkshopFixtureTarget,
  seed:
    & Omit<Insert<typeof workshopValidationSnapshots>, 'revision'>
    & Partial<Pick<Insert<typeof workshopValidationSnapshots>, 'revision'>>,
) {
  const [row] = await write(target, (database) => database.insert(workshopValidationSnapshots).values({
    revision: 0,
    ...seed,
  }).returning());
  return row!;
}

/**
 * A validation run. Unless given another status, it completed now without
 * findings, so the caller states only its report and submission candidate.
 */
export async function seedWorkshopValidationRun(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<Insert<typeof workshopValidationRuns>, 'validationRunId' | 'snapshotId' | 'rulesetVersion' | 'createdByProfileId'>
    & Partial<Insert<typeof workshopValidationRuns>>,
) {
  const completed = seed.status === undefined || seed.status === 'completed';
  const [row] = await write(target, (database) => database.insert(workshopValidationRuns).values({
    ...(completed
      ? {
          status: 'completed',
          errorCount: 0,
          warningCount: 0,
          infoCount: 0,
          startedAt: sql`now()`,
          completedAt: sql`now()`,
        }
      : {}),
    ...seed,
  }).returning());
  return row!;
}

/** A committed submission. */
export async function seedWorkshopSubmission(
  target: WorkshopFixtureTarget,
  seed: Insert<typeof workshopSubmissions>,
) {
  const [row] = await write(target, (database) => (
    database.insert(workshopSubmissions).values(seed).returning()
  ));
  return row!;
}

/** The unpublished quota a package's open work item holds. */
export async function seedWorkshopUnpublishedQuotaAllocation(
  target: WorkshopFixtureTarget,
  seed: Insert<typeof workshopUnpublishedQuotaAllocations>,
) {
  const [row] = await write(target, (database) => (
    database.insert(workshopUnpublishedQuotaAllocations).values(seed).returning()
  ));
  return row!;
}

/** A package audit event. */
export async function seedWorkshopPackageAuditEvent(
  target: WorkshopFixtureTarget,
  seed: Insert<typeof workshopPackageAuditEvents>,
) {
  const [row] = await write(target, (database) => (
    database.insert(workshopPackageAuditEvents).values(seed).returning()
  ));
  return row!;
}

/** A review decision, decided by a moderator unless stated. */
export async function seedWorkshopReviewDecision(
  target: WorkshopFixtureTarget,
  seed:
    & Omit<Insert<typeof workshopReviewDecisions>, 'reviewerEffectiveRole'>
    & Partial<Pick<Insert<typeof workshopReviewDecisions>, 'reviewerEffectiveRole'>>,
) {
  const [row] = await write(target, (database) => database.insert(workshopReviewDecisions).values({
    reviewerEffectiveRole: 'moderator',
    ...seed,
  }).returning());
  return row!;
}
