import 'server-only';

import {
  workshopActorSchema,
  WorkshopIdentityError,
  workshopProfileIdSchema,
  workshopPublisherPublicProjectionSchema,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  workshopProfileUsage,
  workshopPublisherProfiles,
  workshopRoleGrants,
} from '@/platform/database/schema';
import {
  findPostgresError,
  withWorkshopDb,
  type WorkshopDatabase,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import {
  authIdentitySnapshotSchema,
  deriveDiscordPublicDisplayName,
  type AuthIdentitySnapshot,
} from '@daoyuan/auth/contracts';
import { and, asc, eq, inArray, isNull, lte, or } from 'drizzle-orm';

import {
  discordSubjectKeySchema,
  type DerivedDiscordSubjectKeyCandidate,
} from './identifiers';
import type {
  WorkshopExistingProfileCallback,
  WorkshopExistingProfileOutcome,
  WorkshopProfileCreation,
  WorkshopProfileLookup,
  WorkshopProfilePersistence,
  WorkshopProfileResolution,
  WorkshopMutationDecision,
  WorkshopPublisherPublicProjectionProducer,
  WorkshopReadOnlyProfileCallback,
  WorkshopReadOnlyProfileOutcome,
} from './profile-persistence';

export type { WorkshopDatabaseTransaction } from '@/platform/database/server';

type ActorProfileRow = Readonly<{
  profileId: string;
  publisherId: string;
  status: 'active' | 'banned';
}>;

type ProfileRow = ActorProfileRow & Readonly<{
  discordSubjectKey: string;
  lastKnownUsername: string;
  lastKnownDisplayName: string;
  lastKnownAvatarHash: string | null;
  identitySnapshotObservedAt: Date;
  publicDisplayName: string;
  publicProjectionRevision: number;
  publicProjectionChangedAt: Date;
  updatedAt: Date;
  lastSeenAt: Date;
}>;

const PROFILE_DISCORD_SUBJECT_KEY_CONSTRAINT =
  'workshop_publisher_profiles_discord_subject_key_unique';
const LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1_000;

class WorkshopProfileMutationRollback extends Error {
  constructor(readonly reason: unknown) {
    super('Workshop profile mutation requested a transaction rollback');
    this.name = 'WorkshopProfileMutationRollback';
  }
}

class WorkshopProfileMutationContractError extends Error {
  readonly code = 'WORKSHOP_PROFILE_MUTATION_DECISION_INVALID';

  constructor() {
    super('Workshop profile mutation did not return an explicit transaction decision');
    this.name = 'WorkshopProfileMutationContractError';
  }
}

function unwrapMutationDecision<Result>(
  decision: WorkshopMutationDecision<Result>,
): Result {
  if (typeof decision !== 'object' || decision === null) {
    throw new WorkshopProfileMutationContractError();
  }
  if (decision.status === 'commit' && Object.hasOwn(decision, 'value')) {
    return decision.value;
  }
  if (decision.status === 'rollback' && Object.hasOwn(decision, 'error')) {
    throw new WorkshopProfileMutationRollback(decision.error);
  }
  throw new WorkshopProfileMutationContractError();
}

function validateLookup(lookup: WorkshopProfileLookup): Readonly<{
  candidates: readonly DerivedDiscordSubjectKeyCandidate[];
  activeDiscordSubjectKey: string;
  identitySnapshot: AuthIdentitySnapshot;
  publicDisplayName: string;
  identitySnapshotObservedAt: Date;
  requestObservedAt: Date;
}> {
  const candidates = lookup.candidates.map((candidate) => Object.freeze({
    keyVersion: candidate.keyVersion,
    discordSubjectKey: discordSubjectKeySchema.parse(candidate.discordSubjectKey),
    isActive: candidate.isActive,
  }));
  const activeCandidates = candidates.filter((candidate) => candidate.isActive);
  const candidateKeys = candidates.map((candidate) => candidate.discordSubjectKey);
  if (
    activeCandidates.length !== 1
    || candidates[0]?.isActive !== true
    || new Set(candidateKeys).size !== candidateKeys.length
  ) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop identity lookup keys are inconsistent',
    );
  }
  if (
    !(lookup.identitySnapshotObservedAt instanceof Date)
    || Number.isNaN(lookup.identitySnapshotObservedAt.getTime())
    || !(lookup.requestObservedAt instanceof Date)
    || Number.isNaN(lookup.requestObservedAt.getTime())
  ) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop identity observation time is invalid',
    );
  }
  const identitySnapshot = authIdentitySnapshotSchema.parse(lookup.identitySnapshot);
  return Object.freeze({
    candidates: Object.freeze(candidates),
    activeDiscordSubjectKey: activeCandidates[0]!.discordSubjectKey,
    identitySnapshot,
    publicDisplayName: deriveDiscordPublicDisplayName(identitySnapshot),
    identitySnapshotObservedAt: new Date(lookup.identitySnapshotObservedAt),
    requestObservedAt: new Date(lookup.requestObservedAt),
  });
}

function validateCreation(creation: WorkshopProfileCreation): WorkshopProfileCreation {
  return Object.freeze({
    profileId: workshopProfileIdSchema.parse(creation.profileId),
    publisherId: workshopActorSchema.shape.publisherId.parse(creation.publisherId),
  });
}

function rethrowProfilePersistenceError(error: unknown): never {
  if (findPostgresError(error, {
    code: '23505',
    constraint: PROFILE_DISCORD_SUBJECT_KEY_CONSTRAINT,
  })) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop identity key rotation conflicts with another profile',
    );
  }
  throw error;
}

function matchingProfilesQuery(
  transaction: WorkshopDatabaseTransaction,
  candidates: readonly DerivedDiscordSubjectKeyCandidate[],
) {
  return transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      discordSubjectKey: workshopPublisherProfiles.discordSubjectKey,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
      lastKnownUsername: workshopPublisherProfiles.lastKnownUsername,
      lastKnownDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
      lastKnownAvatarHash: workshopPublisherProfiles.lastKnownAvatarHash,
      identitySnapshotObservedAt: workshopPublisherProfiles.identitySnapshotObservedAt,
      publicDisplayName: workshopPublisherProfiles.publicDisplayName,
      publicProjectionRevision: workshopPublisherProfiles.publicProjectionRevision,
      publicProjectionChangedAt: workshopPublisherProfiles.publicProjectionChangedAt,
      updatedAt: workshopPublisherProfiles.updatedAt,
      lastSeenAt: workshopPublisherProfiles.lastSeenAt,
    })
    .from(workshopPublisherProfiles)
    .where(inArray(
      workshopPublisherProfiles.discordSubjectKey,
      candidates.map((candidate) => candidate.discordSubjectKey),
    ))
    .orderBy(asc(workshopPublisherProfiles.profileId));
}

async function readMatchingProfiles(
  transaction: WorkshopDatabaseTransaction,
  candidates: readonly DerivedDiscordSubjectKeyCandidate[],
): Promise<readonly ProfileRow[]> {
  return matchingProfilesQuery(transaction, candidates);
}

async function lockMatchingProfiles(
  transaction: WorkshopDatabaseTransaction,
  candidates: readonly DerivedDiscordSubjectKeyCandidate[],
): Promise<readonly ProfileRow[]> {
  return matchingProfilesQuery(transaction, candidates).for('update');
}

async function readCurrentActor(
  transaction: WorkshopDatabaseTransaction,
  profile: ActorProfileRow,
): Promise<WorkshopActor> {
  const activeRoleRows = await transaction
    .select({ role: workshopRoleGrants.role })
    .from(workshopRoleGrants)
    .where(and(
      eq(workshopRoleGrants.profileId, profile.profileId),
      isNull(workshopRoleGrants.revokedAt),
    ))
    .orderBy(asc(workshopRoleGrants.role));

  return workshopActorSchema.parse({
    profileId: profile.profileId,
    publisherId: profile.publisherId,
    status: profile.status,
    roles: activeRoleRows.map(({ role }) => role),
  });
}

async function resolveReadOnlyProfile(
  transaction: WorkshopDatabaseTransaction,
  lookup: ReturnType<typeof validateLookup>,
): Promise<Readonly<{
  actor: WorkshopActor;
  profile: ProfileRow;
}> | null> {
  const matches = await readMatchingProfiles(transaction, lookup.candidates);
  if (matches.length > 1) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Multiple Workshop profiles match the verified Discord identity',
    );
  }
  const profile = matches[0];
  if (!profile) return null;
  return Object.freeze({
    actor: await readCurrentActor(transaction, profile),
    profile,
  });
}

function hasNewIdentityObservation(
  profile: ProfileRow,
  lookup: ReturnType<typeof validateLookup>,
): boolean {
  return (
    profile.discordSubjectKey !== lookup.activeDiscordSubjectKey
    || lookup.identitySnapshotObservedAt.getTime()
      > profile.identitySnapshotObservedAt.getTime()
  );
}

function shouldAdvanceLastSeen(
  profile: Pick<ProfileRow, 'lastSeenAt'>,
  requestObservedAt: Date,
): boolean {
  return requestObservedAt.getTime() - profile.lastSeenAt.getTime()
    >= LAST_SEEN_WRITE_INTERVAL_MS;
}

async function resolveExistingProfile(
  transaction: WorkshopDatabaseTransaction,
  lookup: ReturnType<typeof validateLookup>,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Promise<WorkshopProfileResolution | null> {
  const matches = await lockMatchingProfiles(transaction, lookup.candidates);
  if (matches.length > 1) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Multiple Workshop profiles match the verified Discord identity',
    );
  }
  const profile = matches[0];
  if (!profile) return null;

  const lookupKeyRotated = profile.discordSubjectKey !== lookup.activeDiscordSubjectKey;
  const refreshSnapshot = (
    lookup.identitySnapshotObservedAt.getTime()
    > profile.identitySnapshotObservedAt.getTime()
  );
  const identityChanged = (
    lookupKeyRotated
    || (
      refreshSnapshot
      && (
        profile.lastKnownUsername !== lookup.identitySnapshot.username
        || profile.lastKnownDisplayName !== lookup.identitySnapshot.displayName
        || profile.lastKnownAvatarHash !== lookup.identitySnapshot.avatarHash
      )
    )
  );
  const publicProjection = workshopPublisherPublicProjectionSchema.parse({
    publicDisplayName: profile.publicDisplayName,
    publicProjectionRevision: profile.publicProjectionRevision,
    publicProjectionChangedAt: profile.publicProjectionChangedAt,
  });
  const refreshPublicProjection = (
    refreshSnapshot
    && lookup.publicDisplayName !== publicProjection.publicDisplayName
  );
  if (
    refreshPublicProjection
    && publicProjection.publicProjectionRevision === Number.MAX_SAFE_INTEGER
  ) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop publisher public projection revision is exhausted',
    );
  }
  const publicProjectionChangedAt = refreshPublicProjection
    ? new Date(Math.max(
        publicProjection.publicProjectionChangedAt.getTime() + 1,
        lookup.requestObservedAt.getTime(),
      ))
    : publicProjection.publicProjectionChangedAt;
  const advanceLastSeen = shouldAdvanceLastSeen(profile, lookup.requestObservedAt);
  const refreshIdentityObservation = lookupKeyRotated || refreshSnapshot;
  let resolvedProfile: ActorProfileRow = profile;
  if (refreshIdentityObservation || advanceLastSeen) {
    const updatedAt = identityChanged
      ? new Date(Math.max(
          profile.updatedAt.getTime(),
          lookup.requestObservedAt.getTime(),
          publicProjectionChangedAt.getTime(),
        ))
      : profile.updatedAt;
    const [updated] = await transaction
      .update(workshopPublisherProfiles)
      .set({
        ...(lookupKeyRotated
          ? { discordSubjectKey: lookup.activeDiscordSubjectKey }
          : {}),
        ...(refreshSnapshot ? {
          lastKnownUsername: lookup.identitySnapshot.username,
          lastKnownDisplayName: lookup.identitySnapshot.displayName,
          lastKnownAvatarHash: lookup.identitySnapshot.avatarHash,
          identitySnapshotObservedAt: lookup.identitySnapshotObservedAt,
        } : {}),
        ...(refreshPublicProjection ? {
          publicDisplayName: lookup.publicDisplayName,
          publicProjectionRevision: publicProjection.publicProjectionRevision + 1,
          publicProjectionChangedAt,
        } : {}),
        ...(identityChanged ? { updatedAt } : {}),
        ...(advanceLastSeen ? { lastSeenAt: lookup.requestObservedAt } : {}),
      })
      .where(eq(workshopPublisherProfiles.profileId, profile.profileId))
      .returning({
        profileId: workshopPublisherProfiles.profileId,
        discordSubjectKey: workshopPublisherProfiles.discordSubjectKey,
        publisherId: workshopPublisherProfiles.publisherId,
        status: workshopPublisherProfiles.status,
      });
    if (!updated) {
      throw new WorkshopIdentityError(
        'IDENTITY_CONFLICT',
        'Workshop profile disappeared during identity resolution',
      );
    }
    resolvedProfile = updated;
  }
  if (refreshPublicProjection && publicProjectionProducer !== undefined) {
    await publicProjectionProducer.prepareCurrentPublisherProfile(
      transaction,
      resolvedProfile.publisherId,
    );
  }

  return Object.freeze({
    actor: await readCurrentActor(transaction, resolvedProfile),
    created: false,
    lookupKeyRotated,
  });
}

async function advanceLastSeenWithCompareAndSet(
  database: WorkshopDatabase,
  profile: ProfileRow,
  requestObservedAt: Date,
): Promise<void> {
  if (!shouldAdvanceLastSeen(profile, requestObservedAt)) return;
  const staleBefore = new Date(
    requestObservedAt.getTime() - LAST_SEEN_WRITE_INTERVAL_MS,
  );
  await database
    .update(workshopPublisherProfiles)
    .set({ lastSeenAt: requestObservedAt })
    .where(and(
      eq(workshopPublisherProfiles.profileId, profile.profileId),
      lte(workshopPublisherProfiles.lastSeenAt, staleBefore),
    ));
}

async function maintainReadProfile(
  execute: WorkshopDatabaseExecutor,
  lookup: ReturnType<typeof validateLookup>,
  resolution: NonNullable<Awaited<ReturnType<typeof resolveReadOnlyProfile>>>,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Promise<Readonly<{ lookupKeyRotated: boolean }> | null> {
  if (hasNewIdentityObservation(resolution.profile, lookup)) {
    const refreshed = await execute((database) => database.transaction(
      (transaction) => resolveExistingProfile(
        transaction,
        lookup,
        publicProjectionProducer,
      ),
    ));
    return refreshed === null
      ? null
      : Object.freeze({ lookupKeyRotated: refreshed.lookupKeyRotated });
  }
  if (shouldAdvanceLastSeen(resolution.profile, lookup.requestObservedAt)) {
    await execute((database) => advanceLastSeenWithCompareAndSet(
      database,
      resolution.profile,
      lookup.requestObservedAt,
    ));
  }
  return Object.freeze({ lookupKeyRotated: false });
}

/**
 * Checks the identity invariant without taking a quota lock. Business mutations
 * own their lock order and acquire usage only after their package/object boundary.
 */
async function assertProfileUsageExists(
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
): Promise<void> {
  const [usage] = await transaction
    .select({ profileId: workshopProfileUsage.profileId })
    .from(workshopProfileUsage)
    .where(eq(workshopProfileUsage.profileId, profileId));
  if (!usage) {
    throw new WorkshopIdentityError(
      'PROFILE_USAGE_MISSING',
      'Workshop publisher usage record is missing',
    );
  }
}

async function throwCreationCollision(
  transaction: WorkshopDatabaseTransaction,
  creation: WorkshopProfileCreation,
): Promise<never> {
  const conflicts = await transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
    })
    .from(workshopPublisherProfiles)
    .where(or(
      eq(workshopPublisherProfiles.profileId, creation.profileId),
      eq(workshopPublisherProfiles.publisherId, creation.publisherId),
    ))
    .for('update');
  if (conflicts.some(({ profileId }) => profileId === creation.profileId)) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'The generated Workshop profile identity is already in use',
    );
  }
  if (conflicts.some(({ publisherId }) => publisherId === creation.publisherId)) {
    throw new WorkshopIdentityError(
      'PUBLISHER_ID_COLLISION',
      'The derived Workshop publisher identity is already in use',
    );
  }
  throw new WorkshopIdentityError(
    'IDENTITY_CONFLICT',
    'Workshop profile creation conflicted with an unknown identity',
  );
}

export function createDrizzleProfilePersistence(
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): WorkshopProfilePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async findProfile(rawLookup) {
      const lookup = validateLookup(rawLookup);
      try {
        const resolution = await execute((database) => database.transaction(
          (transaction) => resolveReadOnlyProfile(transaction, lookup),
          {
            isolationLevel: 'repeatable read',
            accessMode: 'read only',
          },
        ));
        if (!resolution) return null;
        const maintenance = await maintainReadProfile(
          execute,
          lookup,
          resolution,
          publicProjectionProducer,
        );
        if (!maintenance) return null;
        return Object.freeze({
          actor: resolution.actor,
          created: false,
          lookupKeyRotated: maintenance.lookupKeyRotated,
        });
      } catch (error) {
        return rethrowProfilePersistenceError(error);
      }
    },

    async withReadOnlyProfile<Result>(
      rawLookup: WorkshopProfileLookup,
      callback: WorkshopReadOnlyProfileCallback<WorkshopDatabaseTransaction, Result>,
    ): Promise<WorkshopReadOnlyProfileOutcome<Result> | null> {
      const lookup = validateLookup(rawLookup);
      try {
        const outcome = await execute((database) => database.transaction(
          async (transaction) => {
            const resolution = await resolveReadOnlyProfile(transaction, lookup);
            if (!resolution) return null;
            return Object.freeze({
              resolution,
              result: await callback(resolution.actor, transaction),
            });
          },
          {
            isolationLevel: 'repeatable read',
            accessMode: 'read only',
          },
        ));
        if (!outcome) return null;
        return Object.freeze({
          resolution: Object.freeze({ actor: outcome.resolution.actor }),
          result: outcome.result,
        });
      } catch (error) {
        return rethrowProfilePersistenceError(error);
      }
    },

    async withMaintainedProfile<Result>(
      rawLookup: WorkshopProfileLookup,
      callback: WorkshopExistingProfileCallback<WorkshopDatabaseTransaction, Result>,
    ): Promise<WorkshopExistingProfileOutcome<Result> | null> {
      const lookup = validateLookup(rawLookup);
      try {
        const outcome = await execute((database) => database.transaction(
          async (transaction) => {
            const resolution = await resolveReadOnlyProfile(transaction, lookup);
            if (!resolution) return null;
            return Object.freeze({
              resolution,
              result: await callback(resolution.actor, transaction),
            });
          },
          {
            isolationLevel: 'repeatable read',
            accessMode: 'read only',
          },
        ));
        if (!outcome) return null;
        const maintenance = await maintainReadProfile(
          execute,
          lookup,
          outcome.resolution,
          publicProjectionProducer,
        );
        if (!maintenance) return null;
        return Object.freeze({
          resolution: Object.freeze({
            actor: outcome.resolution.actor,
            created: false,
            lookupKeyRotated: maintenance.lookupKeyRotated,
          }),
          result: outcome.result,
        });
      } catch (error) {
        return rethrowProfilePersistenceError(error);
      }
    },

    async withMutationProfile(rawInput, mutation) {
      const lookup = validateLookup(rawInput);
      const creation = validateCreation(rawInput);
      try {
        return await execute((database) => database.transaction(async (transaction) => {
          let resolution = await resolveExistingProfile(
            transaction,
            lookup,
            publicProjectionProducer,
          );

          if (!resolution) {
            const [created] = await transaction
              .insert(workshopPublisherProfiles)
              .values({
                profileId: creation.profileId,
                discordSubjectKey: lookup.activeDiscordSubjectKey,
                publisherId: creation.publisherId,
                lastKnownUsername: lookup.identitySnapshot.username,
                lastKnownDisplayName: lookup.identitySnapshot.displayName,
                lastKnownAvatarHash: lookup.identitySnapshot.avatarHash,
                publicDisplayName: lookup.publicDisplayName,
                publicProjectionRevision: 0,
                publicProjectionChangedAt: lookup.requestObservedAt,
                identitySnapshotObservedAt: lookup.identitySnapshotObservedAt,
                createdAt: lookup.requestObservedAt,
                updatedAt: lookup.requestObservedAt,
                lastSeenAt: lookup.requestObservedAt,
              })
              .onConflictDoNothing()
              .returning({
                profileId: workshopPublisherProfiles.profileId,
                discordSubjectKey: workshopPublisherProfiles.discordSubjectKey,
                publisherId: workshopPublisherProfiles.publisherId,
                status: workshopPublisherProfiles.status,
              });

            if (created) {
              await transaction.insert(workshopProfileUsage).values({
                profileId: created.profileId,
                updatedAt: lookup.requestObservedAt,
              });
              resolution = Object.freeze({
                actor: await readCurrentActor(transaction, created),
                created: true,
                lookupKeyRotated: false,
              });
            } else {
              resolution = await resolveExistingProfile(
                transaction,
                lookup,
                publicProjectionProducer,
              );
              if (!resolution) {
                return throwCreationCollision(transaction, creation);
              }
            }
          }

          await assertProfileUsageExists(transaction, resolution.actor.profileId);
          const result = unwrapMutationDecision(
            await mutation(resolution.actor, transaction),
          );
          return Object.freeze({ resolution, result });
        }));
      } catch (error) {
        if (error instanceof WorkshopProfileMutationRollback) throw error.reason;
        return rethrowProfilePersistenceError(error);
      }
    },
  });
}
