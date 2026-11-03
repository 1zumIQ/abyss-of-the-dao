import 'server-only';

import {
  workshopActorSchema,
  WorkshopIdentityError,
  workshopProfileIdSchema,
  workshopPublisherPublicProjectionSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopProfileUsage,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import { findPostgresError } from '@daoyuan/database/workshop/server';
import type { WorkshopDatabase, WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runFailurePhase, runFailurePhaseSync, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { and, eq, lte, or } from 'drizzle-orm';

import {
  createDrizzleReadOnlyProfilePersistence,
  findWorkshopMatchingProfile,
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
import { runProfileTransaction } from './profile-transaction';

export type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

const PROFILE_DISCORD_SUBJECT_KEY_CONSTRAINT =
  'workshop_publisher_profiles_discord_subject_key_unique';
const PROFILE_DISCORD_ACCOUNT_ID_CONSTRAINT =
  'workshop_publisher_profiles_discord_account_id_unique';
const LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1_000;

class WorkshopProfileMutationRollback extends Error {
  constructor(readonly reason: unknown, options?: ErrorOptions) {
    super('Workshop profile mutation requested a transaction rollback', options);
    this.name = 'WorkshopProfileMutationRollback';
  }
}

class WorkshopProfileMutationContractError extends Error {
  readonly code = 'WORKSHOP_PROFILE_MUTATION_DECISION_INVALID';

  constructor(options?: ErrorOptions) {
    super('Workshop profile mutation did not return an explicit transaction decision', options);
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
    constraint: [PROFILE_DISCORD_SUBJECT_KEY_CONSTRAINT, PROFILE_DISCORD_ACCOUNT_ID_CONSTRAINT],
  })) {
    const mapped = new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop identity maintenance conflicts with another profile',
      { cause: error },
    );
    transferFailurePhase(error, mapped);
    throw mapped;
  }
  throw error;
}

function rethrowProfileMutationError(error: unknown): never {
  if (error instanceof WorkshopProfileMutationRollback) {
    transferFailurePhase(error, error.reason);
    throw error.reason;
  }
  return rethrowProfilePersistenceError(error);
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
    profile.discordAccountId === null
    || profile.discordSubjectKey !== lookup.activeDiscordSubjectKey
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
  const profile = await findWorkshopMatchingProfile(transaction, lookup, true);
  if (!profile) return null;

  const bindDiscordAccount = profile.discordAccountId === null;
  const lookupKeyRotated = profile.discordSubjectKey !== lookup.activeDiscordSubjectKey;
  const refreshSnapshot = (
    lookup.identitySnapshotObservedAt.getTime()
    > profile.identitySnapshotObservedAt.getTime()
  );
  const identityChanged = (
    bindDiscordAccount
    || lookupKeyRotated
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
  const refreshIdentityObservation = bindDiscordAccount || lookupKeyRotated || refreshSnapshot;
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
        ...(bindDiscordAccount ? { discordAccountId: lookup.discordAccountId } : {}),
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
    .for(WORKSHOP_PROFILE_ROW_LOCK);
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
  execute: WorkshopDatabaseExecutor,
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
  const persistence: WorkshopProfilePersistence<WorkshopDatabaseTransaction> = Object.freeze({
    findProfile: readOnlyPersistence.findProfile,

    async findMaintainedProfile(rawLookup) {
      const lookup = runFailurePhaseSync(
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
        const maintenance = await runFailurePhase('profile_prepare', () => (
          maintainReadProfile(execute, lookup, resolution, publicProjectionProducer)
        ));
        if (!maintenance) return null;
        const { registryRequestId } = maintenance;
        if (registryRequestId !== null) {
          runFailurePhaseSync(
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
      const lookup = runFailurePhaseSync(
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
              result: await runFailurePhase(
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
        const maintenance = await runFailurePhase('profile_prepare', () => (
          maintainReadProfile(execute, lookup, outcome.resolution, publicProjectionProducer)
        ));
        if (!maintenance) return null;
        const { registryRequestId } = maintenance;
        if (registryRequestId !== null) {
          runFailurePhaseSync(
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
      const lookup = runFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawInput),
      );
      const creation = runFailurePhaseSync(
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
                  discordAccountId: lookup.discordAccountId,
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
            const result = await runFailurePhase(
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
          runFailurePhaseSync(
            'metadata_handoff', () => deferRegistryRequest?.(registryRequestId),
          );
        }
        return Object.freeze({
          resolution: outcome.resolution,
          result: outcome.result,
        });
      } catch (error) {
        return rethrowProfileMutationError(error);
      }
    },

    async withCallerLockedMutationProfile(rawInput, mutation) {
      const lookup = runFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawInput),
      );
      const maintained = await persistence.findMaintainedProfile(rawInput);
      if (!maintained) return persistence.withMutationProfile(rawInput, mutation);
      try {
        return await execute((database) => runProfileTransaction(
          database,
          async (transaction) => {
            const current = await resolveWorkshopReadOnlyProfile(transaction, lookup);
            if (!current) {
              throw new WorkshopIdentityError(
                'IDENTITY_CONFLICT',
                'Workshop profile disappeared during identity resolution',
              );
            }
            await assertProfileUsageExists(transaction, current.actor.profileId);
            const result = await runFailurePhase(
              'profile_mutation', async () => unwrapMutationDecision(
                await mutation(current.actor, transaction),
              ),
            );
            return Object.freeze({
              resolution: Object.freeze({
                actor: current.actor,
                created: false,
                lookupKeyRotated: maintained.lookupKeyRotated,
              }),
              result,
            });
          },
        ));
      } catch (error) {
        return rethrowProfileMutationError(error);
      }
    },
  });
  return persistence;
}
