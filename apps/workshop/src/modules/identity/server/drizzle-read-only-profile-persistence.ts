import { discordPublicAvatarUrlSchema } from '@daoyuan/auth/contracts';
import 'server-only';

import {
  workshopActorSchema,
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  workshopPublisherProfiles,
  workshopRoleGrants,
} from '@/platform/database/schema/profiles';
import {
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import {
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
} from '@/platform/observability/server/failure-phase';
import {
  authIdentitySnapshotSchema,
  deriveDiscordPublicDisplayName,
  discordSubjectSchema,
  type AuthIdentitySnapshot,
} from '@daoyuan/auth/contracts';
import { and, asc, eq, inArray, isNull, type SQL } from 'drizzle-orm';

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
import { runProfileTransaction } from './profile-transaction';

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

export type ValidatedWorkshopProfileLookup = Readonly<{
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

export async function findWorkshopMatchingProfile(
  transaction: WorkshopDatabaseTransaction,
  lookup: ValidatedWorkshopProfileLookup,
  lock = false,
): Promise<WorkshopProfileRow | null> {
  const accountQuery = queryWorkshopMatchingProfiles(
    transaction,
    eq(workshopPublisherProfiles.discordAccountId, lookup.discordAccountId),
  );
  const [accountProfile] = await (lock ? accountQuery.for('update') : accountQuery);
  if (accountProfile) return accountProfile;

  const fallbackQuery = queryWorkshopMatchingProfiles(
    transaction,
    inArray(
      workshopPublisherProfiles.discordSubjectKey,
      lookup.candidates.map((candidate) => candidate.discordSubjectKey),
    ),
  );
  const matches = await (lock ? fallbackQuery.for('update') : fallbackQuery);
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
}

export async function readWorkshopCurrentActor(
  transaction: WorkshopDatabaseTransaction,
  profile: WorkshopActorProfileRow,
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

export async function resolveWorkshopReadOnlyProfile(
  transaction: WorkshopDatabaseTransaction,
  lookup: ValidatedWorkshopProfileLookup,
): Promise<WorkshopReadOnlyProfileResolution | null> {
  const profile = await findWorkshopMatchingProfile(transaction, lookup);
  if (!profile) return null;
  return Object.freeze({
    actor: await readWorkshopCurrentActor(transaction, profile),
    profile,
  });
}

export function createDrizzleReadOnlyProfilePersistence(
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopReadOnlyProfilePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async findProfile(rawLookup) {
      const lookup = runWorkshopFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
      );
      const resolution = await execute((database) => runProfileTransaction(
        database,
        (transaction) => resolveWorkshopReadOnlyProfile(transaction, lookup),
        {
          isolationLevel: 'repeatable read',
          accessMode: 'read only',
        },
      ));
      return resolution === null
        ? null
        : Object.freeze({ actor: resolution.actor });
    },

    async withReadOnlyProfile<Result>(
      rawLookup: WorkshopProfileLookup,
      callback: WorkshopReadOnlyProfileCallback<WorkshopDatabaseTransaction, Result>,
    ): Promise<WorkshopReadOnlyProfileOutcome<Result> | null> {
      const lookup = runWorkshopFailurePhaseSync(
        'profile_prepare', () => validateWorkshopProfileLookup(rawLookup),
      );
      const outcome = await execute((database) => runProfileTransaction(
        database,
        async (transaction) => {
          const resolution = await resolveWorkshopReadOnlyProfile(transaction, lookup);
          if (!resolution) return null;
          return Object.freeze({
            resolution: Object.freeze({ actor: resolution.actor }),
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
      return outcome;
    },
  });
}
