import { discordPublicAvatarUrlSchema } from '@daoyuan/schema/discord-avatar';
import 'server-only';

import {
  workshopActorSchema,
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPublisherProfiles,
  workshopRoleGrants,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import {
  authIdentitySnapshotSchema,
  deriveDiscordPublicDisplayName,
  discordSubjectSchema,
  type AuthIdentitySnapshot,
} from '@daoyuan/auth/contracts';
import { and, asc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, onDatabase, settledPortStep } from '@daoyuan/effect-kit/ports';

import {
  discordSubjectKeySchema,
  type DerivedDiscordSubjectKeyCandidate,
} from './identifiers';
import type {
  WorkshopProfileLookup,
  WorkshopReadOnlyProfileCallback,
  WorkshopReadOnlyProfileOutcome,
  WorkshopReadOnlyProfilePersistence,
} from './profile-persistence';
import { inProfileTransaction } from './profile-transaction';

export type WorkshopActorProfileRow = Readonly<{
  profileId: string;
  publisherId: string;
  status: 'active' | 'banned';
}>;

export type WorkshopProfileRow = WorkshopActorProfileRow & Readonly<{
  discordAccountId: string | null;
  discordSubjectKey: string;
  lastKnownUsername: string;
  lastKnownDisplayName: string;
  lastKnownAvatarHash: string | null;
  identitySnapshotObservedAt: Date;
  publicDisplayName: string;
  publicAvatarUrl: string | null;
  publicProjectionRevision: number;
  publicProjectionChangedAt: Date;
  updatedAt: Date;
  lastSeenAt: Date;
}>;

type ValidatedWorkshopProfileLookup = Readonly<{
  discordAccountId: string;
  candidates: readonly DerivedDiscordSubjectKeyCandidate[];
  activeDiscordSubjectKey: string;
  identitySnapshot: AuthIdentitySnapshot;
  publicDisplayName: string;
  publicAvatarUrl: string | null;
  identitySnapshotObservedAt: Date;
  requestObservedAt: Date;
}>;

export type WorkshopReadOnlyProfileResolution = Readonly<{
  actor: WorkshopActor;
  profile: WorkshopProfileRow;
}>;

export function validateWorkshopProfileLookup(
  lookup: WorkshopProfileLookup,
): ValidatedWorkshopProfileLookup {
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
    discordAccountId: discordSubjectSchema.parse(lookup.discordAccountId),
    candidates: Object.freeze(candidates),
    activeDiscordSubjectKey: activeCandidates[0]!.discordSubjectKey,
    identitySnapshot,
    publicDisplayName: deriveDiscordPublicDisplayName(identitySnapshot),
    publicAvatarUrl: discordPublicAvatarUrlSchema.nullable().parse(lookup.publicAvatarUrl),
    identitySnapshotObservedAt: new Date(lookup.identitySnapshotObservedAt),
    requestObservedAt: new Date(lookup.requestObservedAt),
  });
}

function queryWorkshopMatchingProfiles(
  transaction: WorkshopDatabaseTransaction,
  condition: SQL,
) {
  return transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      discordAccountId: workshopPublisherProfiles.discordAccountId,
      discordSubjectKey: workshopPublisherProfiles.discordSubjectKey,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
      lastKnownUsername: workshopPublisherProfiles.lastKnownUsername,
      lastKnownDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
      lastKnownAvatarHash: workshopPublisherProfiles.lastKnownAvatarHash,
      identitySnapshotObservedAt: workshopPublisherProfiles.identitySnapshotObservedAt,
      publicDisplayName: workshopPublisherProfiles.publicDisplayName,
      publicAvatarUrl: workshopPublisherProfiles.publicAvatarUrl,
      publicProjectionRevision: workshopPublisherProfiles.publicProjectionRevision,
      publicProjectionChangedAt: workshopPublisherProfiles.publicProjectionChangedAt,
      updatedAt: workshopPublisherProfiles.updatedAt,
      lastSeenAt: workshopPublisherProfiles.lastSeenAt,
    })
    .from(workshopPublisherProfiles)
    .where(condition)
    .orderBy(asc(workshopPublisherProfiles.profileId));
}

export const findWorkshopMatchingProfile = Effect.fn('governance.find-workshop-matching-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  lookup: ValidatedWorkshopProfileLookup,
  lock: boolean = false,
): Effect.fn.Return<WorkshopProfileRow | null, unknown> {
  const accountQuery = queryWorkshopMatchingProfiles(
    transaction,
    eq(workshopPublisherProfiles.discordAccountId, lookup.discordAccountId),
  );
  const [accountProfile] = yield* awaitPort(lock ? accountQuery.for(WORKSHOP_PROFILE_ROW_LOCK) : accountQuery);
  if (accountProfile) return accountProfile;

  const fallbackQuery = queryWorkshopMatchingProfiles(
    transaction,
    inArray(
      workshopPublisherProfiles.discordSubjectKey,
      lookup.candidates.map((candidate) => candidate.discordSubjectKey),
    ),
  );
  const matches = yield* awaitPort(lock ? fallbackQuery.for(WORKSHOP_PROFILE_ROW_LOCK) : fallbackQuery);
  if (matches.length > 1) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'Multiple Workshop profiles match the verified Discord identity',
    );
  }
  const profile = matches[0];
  if (!profile) return null;
  if (profile.discordAccountId !== null && profile.discordAccountId !== lookup.discordAccountId) {
    throw new WorkshopIdentityError(
      'IDENTITY_CONFLICT',
      'The Workshop profile belongs to another Discord account',
    );
  }
  return profile;
});

export const readWorkshopCurrentActor = Effect.fn('governance.read-workshop-current-actor')(function* (
  transaction: WorkshopDatabaseTransaction,
  profile: WorkshopActorProfileRow,
): Effect.fn.Return<WorkshopActor, unknown> {
  const activeRoleRows = yield* awaitPort(transaction
    .select({ role: workshopRoleGrants.role })
    .from(workshopRoleGrants)
    .where(and(
      eq(workshopRoleGrants.profileId, profile.profileId),
      isNull(workshopRoleGrants.revokedAt),
    ))
    .orderBy(asc(workshopRoleGrants.role)));

  return workshopActorSchema.parse({
    profileId: profile.profileId,
    publisherId: profile.publisherId,
    status: profile.status,
    roles: activeRoleRows.map(({ role }) => role),
  });
});

export const resolveWorkshopReadOnlyProfile = Effect.fn('governance.resolve-workshop-read-only-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  lookup: ValidatedWorkshopProfileLookup,
): Effect.fn.Return<WorkshopReadOnlyProfileResolution | null, unknown> {
  const profile = yield* findWorkshopMatchingProfile(transaction, lookup);
  if (!profile) return null;
  return Object.freeze({
    actor: yield* readWorkshopCurrentActor(transaction, profile),
    profile,
  });
});

const READ_ONLY_PROFILE_TRANSACTION = Object.freeze({
  isolationLevel: 'repeatable read',
  accessMode: 'read only',
} as const);

/** Runs `body` in a repeatable-read, read-only profile transaction. */
export function inReadOnlyProfileTransaction<Result>(
  execute: WorkshopDatabaseExecutor,
  body: (transaction: WorkshopDatabaseTransaction) => Effect.Effect<Result, unknown>,
): Effect.Effect<Result, unknown> {
  return onDatabase(execute, (database) => inProfileTransaction(
    database,
    body,
    READ_ONLY_PROFILE_TRANSACTION,
  ));
}

export function createDrizzleReadOnlyProfilePersistence(
  execute: WorkshopDatabaseExecutor,
): WorkshopReadOnlyProfilePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    findProfile(rawLookup, signal) {
      return runPromise(Effect.gen(function* () {
        const lookup = runFailurePhaseSync(
          'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
        );
        const resolution = yield* inReadOnlyProfileTransaction(
          execute,
          (transaction) => resolveWorkshopReadOnlyProfile(transaction, lookup),
        );
        return resolution === null
          ? null
          : Object.freeze({ actor: resolution.actor });
      }), { signal });
    },

    withReadOnlyProfile<Result>(
      rawLookup: WorkshopProfileLookup,
      callback: WorkshopReadOnlyProfileCallback<WorkshopDatabaseTransaction, Result>,
      signal?: AbortSignal,
    ): Promise<WorkshopReadOnlyProfileOutcome<Result> | null> {
      return runPromise(Effect.gen(function* () {
        const lookup = runFailurePhaseSync(
          'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
        );
        return yield* inReadOnlyProfileTransaction(execute, (transaction) => Effect.gen(function* () {
          const resolution = yield* resolveWorkshopReadOnlyProfile(transaction, lookup);
          if (!resolution) return null;
          const result = yield* settledPortStep((stop) => callback(resolution.actor, transaction, stop)).pipe(
            withFailurePhase('profile_callback'),
          );
          return Object.freeze({
            resolution: Object.freeze({ actor: resolution.actor }),
            result,
          });
        }));
      }), { signal });
    },
  });
}
