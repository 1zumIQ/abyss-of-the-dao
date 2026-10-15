import 'server-only';

import {
  workshopActorSchema,
  WorkshopIdentityError,
  workshopProfileIdSchema,
  workshopPublisherPublicProjectionSchema,
} from '@/modules/identity/domain';
import {
  workshopProfileUsage,
  workshopPublisherProfiles,
} from '@/platform/database/schema';
import {
  findPostgresError,
  withWorkshopDb,
  type WorkshopDatabase,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import {
  recordWorkshopFailurePhase,
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
  transferWorkshopFailurePhase,
} from '@/platform/observability/server/failure-phase';
import { and, eq, lte, or } from 'drizzle-orm';

import {
  createDrizzleReadOnlyProfilePersistence,
  queryWorkshopMatchingProfiles,
  readWorkshopCurrentActor,
  resolveWorkshopReadOnlyProfile,
  validateWorkshopProfileLookup,
  type WorkshopActorProfileRow,
  type WorkshopProfileRow,
} from './drizzle-read-only-profile-persistence';
import type {
  WorkshopExistingProfileCallback,
  WorkshopExistingProfileOutcome,
  WorkshopProfileCreation,
  WorkshopProfileLookup,
  WorkshopProfilePersistence,
  WorkshopProfileResolution,
  WorkshopMutationDecision,
  WorkshopPublisherPublicProjectionProducer,
} from './profile-persistence';

export type { WorkshopDatabaseTransaction } from '@/platform/database/server';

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
    const mapped = new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop identity key rotation conflicts with another profile',
    );
    transferWorkshopFailurePhase(error, mapped);
    throw mapped;
  }
  throw error;
}

function phaseTime(): number {
  try {
    return performance.now();
  } catch {
    return 0;
  }
}

async function runProfileTransaction<Result>(
  database: WorkshopDatabase,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  const startedAt = phaseTime();
  let commitStartedAt: number | undefined;
  try {
    return await database.transaction(async (transaction) => {
      const result = await callback(transaction);
      commitStartedAt = phaseTime();
      return result;
    }, config);
  } catch (error) {
    recordWorkshopFailurePhase(
      error,
      commitStartedAt === undefined ? 'profile_prepare' : 'transaction_commit',
      phaseTime() - (commitStartedAt ?? startedAt),
    );
    throw error;
  }
}

async function lockMatchingProfiles(
  transaction: WorkshopDatabaseTransaction,
  candidates: Parameters<typeof queryWorkshopMatchingProfiles>[1],
): Promise<readonly WorkshopProfileRow[]> {
  return queryWorkshopMatchingProfiles(transaction, candidates).for('update');
}

function needsAvatarRepair(
  profile: WorkshopProfileRow,
  lookup: ReturnType<typeof validateWorkshopProfileLookup>,
): boolean {
  return lookup.identitySnapshotObservedAt.getTime() === profile.identitySnapshotObservedAt.getTime()
    && lookup.identitySnapshot.avatarHash === profile.lastKnownAvatarHash
    && lookup.publicAvatarUrl !== profile.publicAvatarUrl;
}

function needsProfileRefresh(
  profile: WorkshopProfileRow,
  lookup: ReturnType<typeof validateWorkshopProfileLookup>,
): boolean {
  return (
    profile.discordSubjectKey !== lookup.activeDiscordSubjectKey
    || needsAvatarRepair(profile, lookup)
    || lookup.identitySnapshotObservedAt.getTime()
      > profile.identitySnapshotObservedAt.getTime()
  );
}

function shouldAdvanceLastSeen(
  profile: Pick<WorkshopProfileRow, 'lastSeenAt'>,
  requestObservedAt: Date,
): boolean {
  return requestObservedAt.getTime() - profile.lastSeenAt.getTime()
    >= LAST_SEEN_WRITE_INTERVAL_MS;
}

async function resolveExistingProfile(
  transaction: WorkshopDatabaseTransaction,
  lookup: ReturnType<typeof validateWorkshopProfileLookup>,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Promise<Readonly<{
  resolution: WorkshopProfileResolution;
  registryRequestId: string | null;
}> | null> {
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
  // A pre-avatar writer may already have observed this exact session. Repair
  // only its matching snapshot; an older session must never restore an old URL.
  const refreshPublicProjection = (
    (refreshSnapshot && (lookup.publicDisplayName !== publicProjection.publicDisplayName
      || lookup.publicAvatarUrl !== profile.publicAvatarUrl))
    || needsAvatarRepair(profile, lookup)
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
  let resolvedProfile: WorkshopActorProfileRow = profile;
  if (refreshIdentityObservation || refreshPublicProjection || advanceLastSeen) {
    const updatedAt = (identityChanged || refreshPublicProjection)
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
          publicAvatarUrl: lookup.publicAvatarUrl,
          publicProjectionRevision: publicProjection.publicProjectionRevision + 1,
          publicProjectionChangedAt,
        } : {}),
        ...((identityChanged || refreshPublicProjection) ? { updatedAt } : {}),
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
  const registryPreparation = refreshPublicProjection
    && publicProjectionProducer !== undefined
    ? await publicProjectionProducer.prepareCurrentPublisherProfile(
      transaction,
      resolvedProfile.publisherId,
    )
    : null;

  return Object.freeze({
    resolution: Object.freeze({
      actor: await readWorkshopCurrentActor(transaction, resolvedProfile),
      created: false,
      lookupKeyRotated,
    }),
    registryRequestId: registryPreparation !== null
      && 'requestId' in registryPreparation
      ? registryPreparation.requestId
      : null,
  });
}

async function advanceLastSeenWithCompareAndSet(
  database: WorkshopDatabase,
  profile: WorkshopProfileRow,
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
  lookup: ReturnType<typeof validateWorkshopProfileLookup>,
  resolution: NonNullable<Awaited<ReturnType<typeof resolveWorkshopReadOnlyProfile>>>,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Promise<Readonly<{
  lookupKeyRotated: boolean;
  registryRequestId: string | null;
}> | null> {
  if (needsProfileRefresh(resolution.profile, lookup)) {
    const refreshed = await execute((database) => runProfileTransaction(
      database,
      (transaction) => resolveExistingProfile(
        transaction,
        lookup,
        publicProjectionProducer,
      ),
    ));
    if (refreshed === null) return null;
    return Object.freeze({
      lookupKeyRotated: refreshed.resolution.lookupKeyRotated,
      registryRequestId: refreshed.registryRequestId,
    });
  }
  if (shouldAdvanceLastSeen(resolution.profile, lookup.requestObservedAt)) {
    await execute((database) => advanceLastSeenWithCompareAndSet(
      database,
      resolution.profile,
      lookup.requestObservedAt,
    ));
  }
  return Object.freeze({
    lookupKeyRotated: false,
    registryRequestId: null,
  });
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
  deferRegistryRequest?: (requestId: string) => void,
): WorkshopProfilePersistence<WorkshopDatabaseTransaction> {
  if (
    (publicProjectionProducer === undefined)
    !== (deferRegistryRequest === undefined)
  ) {
    throw new TypeError(
      'Workshop public projection producer and Queue handoff must be configured together',
    );
  }
  const readOnlyPersistence = createDrizzleReadOnlyProfilePersistence(execute);
  return Object.freeze({
    async findProfile(rawLookup) {
      const lookup = runWorkshopFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
      );
      try {
        const resolution = await execute((database) => runProfileTransaction(
          database,
          (transaction) => resolveWorkshopReadOnlyProfile(transaction, lookup),
          {
            isolationLevel: 'repeatable read',
            accessMode: 'read only',
          },
        ));
        if (!resolution) return null;
        const maintenance = await runWorkshopFailurePhase('profile_prepare', () => (
          maintainReadProfile(execute, lookup, resolution, publicProjectionProducer)
        ));
        if (!maintenance) return null;
        const { registryRequestId } = maintenance;
        if (registryRequestId !== null) {
          runWorkshopFailurePhaseSync(
            'metadata_handoff', () => deferRegistryRequest?.(registryRequestId),
          );
        }
        return Object.freeze({
          actor: resolution.actor,
          created: false,
          lookupKeyRotated: maintenance.lookupKeyRotated,
        });
      } catch (error) {
        return rethrowProfilePersistenceError(error);
      }
    },

    withReadOnlyProfile: readOnlyPersistence.withReadOnlyProfile,

    async withMaintainedProfile<Result>(
      rawLookup: WorkshopProfileLookup,
      callback: WorkshopExistingProfileCallback<WorkshopDatabaseTransaction, Result>,
    ): Promise<WorkshopExistingProfileOutcome<Result> | null> {
      const lookup = runWorkshopFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
      );
      try {
        const outcome = await execute((database) => runProfileTransaction(
          database,
          async (transaction) => {
            const resolution = await resolveWorkshopReadOnlyProfile(transaction, lookup);
            if (!resolution) return null;
            return Object.freeze({
              resolution,
              result: await runWorkshopFailurePhase(
                'profile_callback', () => callback(resolution.actor, transaction),
              ),
            });
          },
          {
            isolationLevel: 'repeatable read',
            accessMode: 'read only',
          },
        ));
        if (!outcome) return null;
        const maintenance = await runWorkshopFailurePhase('profile_prepare', () => (
          maintainReadProfile(execute, lookup, outcome.resolution, publicProjectionProducer)
        ));
        if (!maintenance) return null;
        const { registryRequestId } = maintenance;
        if (registryRequestId !== null) {
          runWorkshopFailurePhaseSync(
            'metadata_handoff', () => deferRegistryRequest?.(registryRequestId),
          );
        }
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
      const lookup = runWorkshopFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawInput),
      );
      const creation = runWorkshopFailurePhaseSync(
        'profile_prepare', () => validateCreation(rawInput),
      );
      try {
        const outcome = await execute((database) => runProfileTransaction(
          database,
          async (transaction) => {
            let resolved = await resolveExistingProfile(
              transaction,
              lookup,
              publicProjectionProducer,
            );

            if (!resolved) {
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
                  publicAvatarUrl: lookup.publicAvatarUrl,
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
                resolved = Object.freeze({
                  resolution: Object.freeze({
                    actor: await readWorkshopCurrentActor(transaction, created),
                    created: true,
                    lookupKeyRotated: false,
                  }),
                  registryRequestId: null,
                });
              } else {
                resolved = await resolveExistingProfile(
                  transaction,
                  lookup,
                  publicProjectionProducer,
                );
                if (!resolved) {
                  return throwCreationCollision(transaction, creation);
                }
              }
            }
            await assertProfileUsageExists(transaction, resolved.resolution.actor.profileId);
            const { resolution } = resolved;
            const result = await runWorkshopFailurePhase(
              'profile_mutation', async () => unwrapMutationDecision(
                await mutation(resolution.actor, transaction),
              ),
            );
            return Object.freeze({
              resolution,
              result,
              registryRequestId: resolved.registryRequestId,
            });
          },
        ));
        const { registryRequestId } = outcome;
        if (registryRequestId !== null) {
          runWorkshopFailurePhaseSync(
            'metadata_handoff', () => deferRegistryRequest?.(registryRequestId),
          );
        }
        return Object.freeze({
          resolution: outcome.resolution,
          result: outcome.result,
        });
      } catch (error) {
        if (error instanceof WorkshopProfileMutationRollback) {
          transferWorkshopFailurePhase(error, error.reason);
          throw error.reason;
        }
        return rethrowProfilePersistenceError(error);
      }
    },
  });
}
