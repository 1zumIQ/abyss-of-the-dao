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
  validateWorkshopProfileLookup,
  type WorkshopActorProfileRow,
  type WorkshopProfileRow,
  type WorkshopReadOnlyProfileResolution,
} from './drizzle-read-only-profile-persistence';
import type {
  WorkshopExistingProfileCallback,
  WorkshopExistingProfileOutcome,
  WorkshopProfileCreation,
  WorkshopProfileLookup,
  WorkshopProfileMutation,
  WorkshopProfileMutationInput,
  WorkshopProfilePersistence,
  WorkshopProfileResolution,
  WorkshopPublisherPublicProjectionProducer,
} from './profile-persistence';
import {
  assertProfileUsageExists,
  inProfileTransaction,
  runWorkshopProfileMutation,
  workshopProfileMutationFailure,
} from './profile-transaction';

const PROFILE_DISCORD_SUBJECT_KEY_CONSTRAINT =
  'workshop_publisher_profiles_discord_subject_key_unique';
const PROFILE_DISCORD_ACCOUNT_ID_CONSTRAINT =
  'workshop_publisher_profiles_discord_account_id_unique';
const LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1_000;

function validateCreation(creation: WorkshopProfileCreation): WorkshopProfileCreation {
  return Object.freeze({
    profileId: workshopProfileIdSchema.parse(creation.profileId),
    publisherId: workshopActorSchema.shape.publisherId.parse(creation.publisherId),
  });
}

function profilePersistenceFailure(error: unknown): unknown {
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

const resolveExistingProfile = Effect.fn('governance.resolve-existing-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  lookup: ReturnType<typeof validateWorkshopProfileLookup>,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Effect.fn.Return<Readonly<{
  resolution: WorkshopProfileResolution;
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
    resolution: Object.freeze({
      actor: yield* readWorkshopCurrentActor(transaction, resolvedProfile),
      created: false,
      lookupKeyRotated,
    }),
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
  lookup: ReturnType<typeof validateWorkshopProfileLookup>,
  resolution: WorkshopReadOnlyProfileResolution,
  publicProjectionProducer?: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
): Effect.fn.Return<Readonly<{
  lookupKeyRotated: boolean;
  registryRequestId: string | null;
}> | null, unknown> {
  if (needsProfileRefresh(resolution.profile, lookup)) {
    const refreshed = yield* onDatabase(execute, (database) => inProfileTransaction(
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
    yield* onDatabase(execute, (database) => advanceLastSeenWithCompareAndSet(
      database,
      resolution.profile,
      lookup.requestObservedAt,
    ));
  }
  return Object.freeze({
    lookupKeyRotated: false,
    registryRequestId: null,
  });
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

  function prepareLookup(rawLookup: WorkshopProfileLookup) {
    return runFailurePhaseSync(
      'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
    );
  }

  function handOffRegistryRequest(registryRequestId: string | null): void {
    if (registryRequestId === null) return;
    runFailurePhaseSync(
      'metadata_handoff', () => deferRegistryRequest?.(registryRequestId),
    );
  }

  function maintain(
    lookup: ReturnType<typeof validateWorkshopProfileLookup>,
    resolution: WorkshopReadOnlyProfileResolution,
  ) {
    return maintainReadProfile(execute, lookup, resolution, publicProjectionProducer).pipe(
      withFailurePhase('profile_prepare'),
    );
  }

  const findMaintainedProfile = Effect.fn('governance.find-maintained-profile')(function* (
    rawLookup: WorkshopProfileLookup,
  ): Effect.fn.Return<WorkshopProfileResolution | null, unknown> {
    const lookup = prepareLookup(rawLookup);
    return yield* Effect.gen(function* () {
      const resolution = yield* inReadOnlyProfileTransaction(
        execute,
        (transaction) => resolveWorkshopReadOnlyProfile(transaction, lookup),
      );
      if (!resolution) return null;
      const maintenance = yield* maintain(lookup, resolution);
      if (!maintenance) return null;
      handOffRegistryRequest(maintenance.registryRequestId);
      return Object.freeze({
        actor: resolution.actor,
        created: false,
        lookupKeyRotated: maintenance.lookupKeyRotated,
      });
    }).pipe(Effect.catchDefect(Effect.fail), Effect.mapError(profilePersistenceFailure));
  });

  function withMaintainedProfile<Result>(
    rawLookup: WorkshopProfileLookup,
    callback: WorkshopExistingProfileCallback<WorkshopDatabaseTransaction, Result>,
  ): Effect.Effect<WorkshopExistingProfileOutcome<Result> | null, unknown> {
    return Effect.gen(function* () {
      const lookup = prepareLookup(rawLookup);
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
        return Object.freeze({
          resolution: Object.freeze({
            actor: outcome.resolution.actor,
            created: false as const,
            lookupKeyRotated: maintenance.lookupKeyRotated,
          }),
          result: outcome.result,
        });
      }).pipe(Effect.catchDefect(Effect.fail), Effect.mapError(profilePersistenceFailure));
    });
  }

  function withMutationProfile<Result>(
    rawInput: WorkshopProfileMutationInput,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
  ): Effect.Effect<Readonly<{ resolution: WorkshopProfileResolution; result: Result }>, unknown> {
    return Effect.gen(function* () {
      const lookup = prepareLookup(rawInput);
      const creation = runFailurePhaseSync(
        'profile_prepare', () => validateCreation(rawInput),
      );
      const outcome = yield* onDatabase(execute, (database) => inProfileTransaction(
        database,
        (transaction) => Effect.gen(function* () {
          let resolved = yield* resolveExistingProfile(
            transaction,
            lookup,
            publicProjectionProducer,
          );

          if (!resolved) {
            const [created] = yield* awaitPort(transaction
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
              }));

            if (created) {
              yield* awaitPort(transaction.insert(workshopProfileUsage).values({
                profileId: created.profileId,
                updatedAt: lookup.requestObservedAt,
              }));
              resolved = Object.freeze({
                resolution: Object.freeze({
                  actor: yield* readWorkshopCurrentActor(transaction, created),
                  created: true,
                  lookupKeyRotated: false,
                }),
                registryRequestId: null,
              });
            } else {
              resolved = yield* resolveExistingProfile(
                transaction,
                lookup,
                publicProjectionProducer,
              );
              if (!resolved) {
                return yield* throwCreationCollision(transaction, creation);
              }
            }
          }
          yield* assertProfileUsageExists(transaction, resolved.resolution.actor.profileId);
          const { resolution } = resolved;
          const result = yield* runWorkshopProfileMutation(mutation, resolution.actor, transaction);
          return Object.freeze({
            resolution,
            result,
            registryRequestId: resolved.registryRequestId,
          });
        }),
      )).pipe(Effect.mapError(profileMutationFailure));
      handOffRegistryRequest(outcome.registryRequestId);
      return Object.freeze({
        resolution: outcome.resolution,
        result: outcome.result,
      });
    });
  }

  function withCallerLockedMutationProfile<Result>(
    rawInput: WorkshopProfileMutationInput,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
  ): Effect.Effect<Readonly<{ resolution: WorkshopProfileResolution; result: Result }>, unknown> {
    return Effect.gen(function* () {
      const lookup = prepareLookup(rawInput);
      const maintained = yield* findMaintainedProfile(rawInput);
      if (!maintained) return yield* withMutationProfile(rawInput, mutation);
      return yield* onDatabase(execute, (database) => inProfileTransaction(
        database,
        (transaction) => Effect.gen(function* () {
          const current = yield* resolveWorkshopReadOnlyProfile(transaction, lookup);
          if (!current) {
            throw new WorkshopIdentityError(
              'IDENTITY_CONFLICT',
              'Workshop profile disappeared during identity resolution',
            );
          }
          yield* assertProfileUsageExists(transaction, current.actor.profileId);
          const result = yield* runWorkshopProfileMutation(mutation, current.actor, transaction);
          return Object.freeze({
            resolution: Object.freeze({
              actor: current.actor,
              created: false,
              lookupKeyRotated: maintained.lookupKeyRotated,
            }),
            result,
          });
        }),
      )).pipe(Effect.mapError(profileMutationFailure));
    });
  }

  return Object.freeze({
    findProfile: readOnlyPersistence.findProfile,
    findMaintainedProfile: promiseFunction(findMaintainedProfile),
    withReadOnlyProfile: readOnlyPersistence.withReadOnlyProfile,
    withMaintainedProfile: (rawLookup, callback) => runPromise(withMaintainedProfile(rawLookup, callback)),
    withMutationProfile: (rawInput, mutation) => runPromise(withMutationProfile(rawInput, mutation)),
    withCallerLockedMutationProfile: (rawInput, mutation) => runPromise(
      withCallerLockedMutationProfile(rawInput, mutation),
    ),
  });
}
