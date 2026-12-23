import 'server-only';

import {
  WorkshopIdentityError,
  workshopPublisherPublicProjectionSchema,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopProfileDiscordConstraints,
  workshopProfileUsage,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import { findPostgresError } from '@daoyuan/database/workshop/server';
import type { WorkshopDatabase, WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runFailurePhaseSync, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { and, eq, lte, or } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, onDatabase, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  createDrizzleReadOnlyProfilePersistence,
  findWorkshopMatchingProfile,
  inReadOnlyProfileTransaction,
  readWorkshopCurrentActor,
  resolveWorkshopReadOnlyProfile,
  type WorkshopActorProfileRow,
  type WorkshopProfileRow,
  type WorkshopReadOnlyProfileResolution,
} from './drizzle-read-only-profile-persistence';
import type {
  WorkshopActorOutcome,
  WorkshopExistingProfileCallback,
  WorkshopProfileCreation,
  WorkshopProfileLookup,
  WorkshopProfileMutation,
  WorkshopProfileMutationInput,
  WorkshopProfilePersistence,
  WorkshopPublisherPublicProjectionProducer,
} from './profile-persistence';
import {
  assertProfileUsageExists,
  inProfileTransaction,
  runWorkshopProfileMutation,
  workshopProfileMutationFailure,
} from './profile-transaction';

const LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1_000;

function profilePersistenceFailure(error: unknown): unknown {
  if (findPostgresError(error, {
    code: '23505',
    constraint: Object.values(workshopProfileDiscordConstraints),
  })) {
    const mapped = new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Workshop identity maintenance conflicts with another profile',
      { cause: error },
    );
    transferFailurePhase(error, mapped);
    return mapped;
  }
  return error;
}

function profileMutationFailure(error: unknown): unknown {
  const reason = workshopProfileMutationFailure(error);
  return reason === error ? profilePersistenceFailure(error) : reason;
}

function needsAvatarRepair(
  profile: WorkshopProfileRow,
  lookup: WorkshopProfileLookup,
): boolean {
  return lookup.identitySnapshotObservedAt.getTime() === profile.identitySnapshotObservedAt.getTime()
    && lookup.identitySnapshot.avatarHash === profile.lastKnownAvatarHash
    && lookup.publicAvatarUrl !== profile.publicAvatarUrl;
}

function needsProfileRefresh(
  profile: WorkshopProfileRow,
  lookup: WorkshopProfileLookup,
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

const resolveExistingProfile = Effect.fn('governance.resolve-existing-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  lookup: WorkshopProfileLookup,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Effect.fn.Return<Readonly<{
  actor: WorkshopActor;
  registryRequestId: string | null;
}> | null, unknown> {
  const profile = yield* findWorkshopMatchingProfile(transaction, lookup, true);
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
    const [updated] = yield* awaitPort(transaction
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
      }));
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
    ? yield* awaitPort(publicProjectionProducer.prepareCurrentPublisherProfile(
      transaction,
      resolvedProfile.publisherId,
    ))
    : null;

  return Object.freeze({
    actor: yield* readWorkshopCurrentActor(transaction, resolvedProfile),
    registryRequestId: registryPreparation !== null
      && 'requestId' in registryPreparation
      ? registryPreparation.requestId
      : null,
  });
});

const advanceLastSeenWithCompareAndSet = Effect.fn('governance.advance-last-seen-with-compare-and-set')(function* (
  database: WorkshopDatabase,
  profile: WorkshopProfileRow,
  requestObservedAt: Date,
): Effect.fn.Return<void, unknown> {
  if (!shouldAdvanceLastSeen(profile, requestObservedAt)) return;
  const staleBefore = new Date(
    requestObservedAt.getTime() - LAST_SEEN_WRITE_INTERVAL_MS,
  );
  yield* awaitPort(database
    .update(workshopPublisherProfiles)
    .set({ lastSeenAt: requestObservedAt })
    .where(and(
      eq(workshopPublisherProfiles.profileId, profile.profileId),
      lte(workshopPublisherProfiles.lastSeenAt, staleBefore),
    )));
});

const maintainReadProfile = Effect.fn('governance.maintain-read-profile')(function* (
  execute: WorkshopDatabaseExecutor,
  lookup: WorkshopProfileLookup,
  resolution: WorkshopReadOnlyProfileResolution,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Effect.fn.Return<Readonly<{ registryRequestId: string | null }> | null, unknown> {
  if (needsProfileRefresh(resolution.profile, lookup)) {
    return yield* onDatabase(execute, (database) => inProfileTransaction(
      database,
      (transaction) => resolveExistingProfile(
        transaction,
        lookup,
        publicProjectionProducer,
      ),
    ));
  }
  if (shouldAdvanceLastSeen(resolution.profile, lookup.requestObservedAt)) {
    yield* onDatabase(execute, (database) => advanceLastSeenWithCompareAndSet(
      database,
      resolution.profile,
      lookup.requestObservedAt,
    ));
  }
  return Object.freeze({ registryRequestId: null });
});

const throwCreationCollision = Effect.fn('governance.throw-creation-collision')(function* (
  transaction: WorkshopDatabaseTransaction,
  creation: WorkshopProfileCreation,
): Effect.fn.Return<never, unknown> {
  const conflicts = yield* awaitPort(transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
    })
    .from(workshopPublisherProfiles)
    .where(or(
      eq(workshopPublisherProfiles.profileId, creation.profileId),
      eq(workshopPublisherProfiles.publisherId, creation.publisherId),
    ))
    .for(WORKSHOP_PROFILE_ROW_LOCK));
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
});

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

  function handOffRegistryRequest(registryRequestId: string | null): void {
    if (registryRequestId === null) return;
    runFailurePhaseSync(
      'metadata_handoff', () => deferRegistryRequest?.(registryRequestId),
    );
  }

  function maintain(
    lookup: WorkshopProfileLookup,
    resolution: WorkshopReadOnlyProfileResolution,
  ) {
    return maintainReadProfile(execute, lookup, resolution, publicProjectionProducer).pipe(
      withFailurePhase('profile_prepare'),
    );
  }

  const findMaintainedProfile = Effect.fn('governance.find-maintained-profile')(function* (
    lookup: WorkshopProfileLookup,
  ): Effect.fn.Return<WorkshopActor | null, unknown> {
    return yield* Effect.gen(function* () {
      const resolution = yield* inReadOnlyProfileTransaction(
        execute,
        (transaction) => resolveWorkshopReadOnlyProfile(transaction, lookup),
      );
      if (!resolution) return null;
      const maintenance = yield* maintain(lookup, resolution);
      if (!maintenance) return null;
      handOffRegistryRequest(maintenance.registryRequestId);
      return resolution.actor;
    }).pipe(Effect.catchDefect(Effect.fail), Effect.mapError(profilePersistenceFailure));
  });

  function withMaintainedProfile<Result>(
    lookup: WorkshopProfileLookup,
    callback: WorkshopExistingProfileCallback<WorkshopDatabaseTransaction, Result>,
  ): Effect.Effect<WorkshopActorOutcome<Result> | null, unknown> {
    return Effect.gen(function* () {
      return yield* Effect.gen(function* () {
        const outcome = yield* inReadOnlyProfileTransaction(execute, (transaction) => Effect.gen(function* () {
          const resolution = yield* resolveWorkshopReadOnlyProfile(transaction, lookup);
          if (!resolution) return null;
          const result = yield* portStep(() => callback(resolution.actor, transaction)).pipe(
            withFailurePhase('profile_callback'),
          );
          return Object.freeze({ resolution, result });
        }));
        if (!outcome) return null;
        const maintenance = yield* maintain(lookup, outcome.resolution);
        if (!maintenance) return null;
        handOffRegistryRequest(maintenance.registryRequestId);
        return Object.freeze({ actor: outcome.resolution.actor, result: outcome.result });
      }).pipe(Effect.catchDefect(Effect.fail), Effect.mapError(profilePersistenceFailure));
    });
  }

  function withMutationProfile<Result>(
    input: WorkshopProfileMutationInput,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
  ): Effect.Effect<WorkshopActorOutcome<Result>, unknown> {
    return Effect.gen(function* () {
      const outcome = yield* onDatabase(execute, (database) => inProfileTransaction(
        database,
        (transaction) => Effect.gen(function* () {
          let resolved = yield* resolveExistingProfile(
            transaction,
            input,
            publicProjectionProducer,
          );

          if (!resolved) {
            const [created] = yield* awaitPort(transaction
              .insert(workshopPublisherProfiles)
              .values({
                profileId: input.profileId,
                discordAccountId: input.discordAccountId,
                discordSubjectKey: input.activeDiscordSubjectKey,
                publisherId: input.publisherId,
                lastKnownUsername: input.identitySnapshot.username,
                lastKnownDisplayName: input.identitySnapshot.displayName,
                lastKnownAvatarHash: input.identitySnapshot.avatarHash,
                publicDisplayName: input.publicDisplayName,
                publicAvatarUrl: input.publicAvatarUrl,
                publicProjectionRevision: 0,
                publicProjectionChangedAt: input.requestObservedAt,
                identitySnapshotObservedAt: input.identitySnapshotObservedAt,
                createdAt: input.requestObservedAt,
                updatedAt: input.requestObservedAt,
                lastSeenAt: input.requestObservedAt,
              })
              .onConflictDoNothing()
              .returning({
                profileId: workshopPublisherProfiles.profileId,
                discordSubjectKey: workshopPublisherProfiles.discordSubjectKey,
                publisherId: workshopPublisherProfiles.publisherId,
                status: workshopPublisherProfiles.status,
              }));

            if (created) {
              yield* awaitPort(transaction.insert(workshopProfileUsage).values({
                profileId: created.profileId,
                updatedAt: input.requestObservedAt,
              }));
              resolved = Object.freeze({
                actor: yield* readWorkshopCurrentActor(transaction, created),
                registryRequestId: null,
              });
            } else {
              resolved = yield* resolveExistingProfile(
                transaction,
                input,
                publicProjectionProducer,
              );
              if (!resolved) {
                return yield* throwCreationCollision(transaction, input);
              }
            }
          }
          yield* assertProfileUsageExists(transaction, resolved.actor.profileId);
          const result = yield* runWorkshopProfileMutation(mutation, resolved.actor, transaction);
          return Object.freeze({
            actor: resolved.actor,
            result,
            registryRequestId: resolved.registryRequestId,
          });
        }),
      )).pipe(Effect.mapError(profileMutationFailure));
      handOffRegistryRequest(outcome.registryRequestId);
      return Object.freeze({ actor: outcome.actor, result: outcome.result });
    });
  }

  function withCallerLockedMutationProfile<Result>(
    input: WorkshopProfileMutationInput,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
  ): Effect.Effect<WorkshopActorOutcome<Result>, unknown> {
    return Effect.gen(function* () {
      if (!(yield* findMaintainedProfile(input))) return yield* withMutationProfile(input, mutation);
      return yield* onDatabase(execute, (database) => inProfileTransaction(
        database,
        (transaction) => Effect.gen(function* () {
          const current = yield* resolveWorkshopReadOnlyProfile(transaction, input);
          if (!current) {
            throw new WorkshopIdentityError(
              'IDENTITY_CONFLICT',
              'Workshop profile disappeared during identity resolution',
            );
          }
          yield* assertProfileUsageExists(transaction, current.actor.profileId);
          const result = yield* runWorkshopProfileMutation(mutation, current.actor, transaction);
          return Object.freeze({ actor: current.actor, result });
        }),
      )).pipe(Effect.mapError(profileMutationFailure));
    });
  }

  return Object.freeze({
    findProfile: readOnlyPersistence.findProfile,
    findMaintainedProfile: promiseFunction(findMaintainedProfile),
    withReadOnlyProfile: readOnlyPersistence.withReadOnlyProfile,
    withMaintainedProfile: (lookup, callback) => runPromise(withMaintainedProfile(lookup, callback)),
    withMutationProfile: (input, mutation) => runPromise(withMutationProfile(input, mutation)),
    withCallerLockedMutationProfile: (input, mutation) => runPromise(
      withCallerLockedMutationProfile(input, mutation),
    ),
  });
}
