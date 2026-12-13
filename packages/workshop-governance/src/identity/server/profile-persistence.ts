import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { AuthIdentitySnapshot } from '@daoyuan/auth/contracts';

import type { DerivedDiscordSubjectKeyCandidate } from './identifiers';

export type WorkshopProfileResolution = Readonly<{
  actor: WorkshopActor;
  created: boolean;
  lookupKeyRotated: boolean;
}>;

type WorkshopExistingProfileResolution = Omit<
  WorkshopProfileResolution,
  'created'
> & Readonly<{ created: false }>;

type WorkshopReadOnlyProfileResolution = Readonly<{
  actor: WorkshopActor;
}>;

export type WorkshopIdentityMutationOutcome<Result> = WorkshopProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopExistingActorOutcome<Result> = WorkshopExistingProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopReadOnlyActorOutcome<Result> = Readonly<{
  actor: WorkshopActor;
  result: Result;
}>;

export type WorkshopProfileLookup = Readonly<{
  discordAccountId: string;
  candidates: readonly DerivedDiscordSubjectKeyCandidate[];
  identitySnapshot: AuthIdentitySnapshot;
  publicAvatarUrl: string | null;
  identitySnapshotObservedAt: Date;
  requestObservedAt: Date;
}>;

export type WorkshopProfileCreation = Readonly<{
  profileId: string;
  publisherId: string;
}>;

export type WorkshopProfileMutationInput = WorkshopProfileLookup & WorkshopProfileCreation;

export type WorkshopMutationDecision<Result> =
  | Readonly<{ status: 'commit'; value: Result }>
  | Readonly<{ status: 'rollback'; error: unknown }>;

export function commitWorkshopProfileMutation<Result>(
  value: Result,
): WorkshopMutationDecision<Result> {
  return Object.freeze({ status: 'commit', value });
}

export function rollbackWorkshopProfileMutation(
  error: unknown,
): WorkshopMutationDecision<never> {
  return Object.freeze({ status: 'rollback', error });
}

export type WorkshopProfileMutation<Transaction, Result> = (
  actor: WorkshopActor,
  transaction: Transaction,
) => Promise<WorkshopMutationDecision<Result>>;

/**
 * Transaction-scoped bridge for the public Registry projection. Identity owns
 * the profile update; the producer must freeze/enqueue its current authority in
 * the same transaction or reject the update so the two durable facts cannot
 * diverge.
 */
export interface WorkshopPublisherPublicProjectionProducer<Transaction> {
  prepareCurrentPublisherProfile(
    transaction: Transaction,
    publisherId: string,
  ): Promise<
    | Readonly<{ status: 'not_applicable' }>
    | Readonly<{ requestId: string }>
  >;
}

/**
 * Transaction-scoped query composition for an existing profile. The callback
 * must remain read-only and perform its own capability check against the current
 * actor. Persistent writes must use WorkshopProfileMutation instead.
 */
export type WorkshopExistingProfileCallback<Transaction, Result> = (
  actor: WorkshopActor,
  transaction: Transaction,
) => Promise<Result>;

/**
 * A read-only query composition on the identity transaction. `signal` aborts
 * when the caller is cancelled; the transaction is released only after the
 * callback settles, so a callback that stops on `signal` issues no query after
 * the cancellation.
 */
export type WorkshopReadOnlyProfileCallback<Transaction, Result> = (
  actor: WorkshopActor,
  transaction: Transaction,
  signal: AbortSignal,
) => Promise<Result>;

export type WorkshopExistingProfileOutcome<Result> = Readonly<{
  resolution: WorkshopExistingProfileResolution;
  result: Result;
}>;

export type WorkshopReadOnlyProfileOutcome<Result> = Readonly<{
  resolution: WorkshopReadOnlyProfileResolution;
  result: Result;
}>;

/**
 * Owns the transaction that resolves a Discord subject to its Workshop profile.
 * The mutation callback is deliberately transaction-scoped so first-write profile
 * creation, usage creation and the caller's persistent mutation commit atomically.
 * Callers must explicitly return commit or rollback, preventing failure-as-data
 * results from accidentally committing the identity rows.
 */
export type WorkshopReadOnlyProfilePersistence<Transaction> = Readonly<{
  /**
   * Reads the current actor without locking or changing the profile.
   */
  findProfile: (
    lookup: WorkshopProfileLookup,
    signal?: AbortSignal,
  ) => Promise<WorkshopReadOnlyProfileResolution | null>;
  /**
   * Resolves the current actor and runs a read-only query composition in one
   * database transaction. It never locks or updates the profile row.
   */
  withReadOnlyProfile: <Result>(
    lookup: WorkshopProfileLookup,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
    signal?: AbortSignal,
  ) => Promise<WorkshopReadOnlyProfileOutcome<Result> | null>;
}>;

export type WorkshopProfilePersistence<Transaction> =
  WorkshopReadOnlyProfilePersistence<Transaction> & Readonly<{
  /**
   * Reads the current actor and applies bounded identity observation
   * maintenance, which may update the profile, prepare Registry metadata and
   * hand off to the Queue. Read-only request paths use findProfile instead.
   */
  findMaintainedProfile: (
    lookup: WorkshopProfileLookup,
  ) => Promise<WorkshopProfileResolution | null>;
  /**
   * Runs an authenticated read in a repeatable-read transaction, then applies
   * bounded identity observation maintenance after that read completes.
   */
  withMaintainedProfile: <Result>(
    lookup: WorkshopProfileLookup,
    callback: WorkshopExistingProfileCallback<Transaction, Result>,
  ) => Promise<WorkshopExistingProfileOutcome<Result> | null>;
  withMutationProfile: <Result>(
    input: WorkshopProfileMutationInput,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<Readonly<{
    resolution: WorkshopProfileResolution;
    result: Result;
  }>>;
  /**
   * Runs a mutation that takes the actor's Profile lock itself, for a mutation
   * locking several Profiles in one canonical order. An existing Profile is
   * maintained in its own committed transaction and stays unlocked when the
   * mutation starts, so the mutation must re-read the actor under its lock. A
   * missing Profile has no authority to lock against and is created as usual.
   */
  withCallerLockedMutationProfile: <Result>(
    input: WorkshopProfileMutationInput,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<Readonly<{
    resolution: WorkshopProfileResolution;
    result: Result;
  }>>;
}>;
