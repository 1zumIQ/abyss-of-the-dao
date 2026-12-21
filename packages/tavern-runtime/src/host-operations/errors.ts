import type {
  WorkshopTavernConflictCheckpoint,
  WorkshopTavernConflictOrigin,
  WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';

import { isHostRecord, readProperty } from './values';

/** How long a caller waits for one host read before it reports `host-operation-timeout`. */
export const HOST_READ_TIMEOUT_MS = 30_000;
/** How long a caller waits for a submitted write to be confirmed; the write itself continues. */
export const HOST_WRITE_TIMEOUT_MS = 60_000;

export type HostFailureReason = NonNullable<WorkshopTavernFailureDiagnostic['reason']>;

const HOST_FAILURE_CODE = 'DAOYUAN_WORKSHOP_HOST_FAILURE';
export const HOST_FAILURE_OWNER = 'daoyuan-workshop-tavern-owner';
export const MUTATION_NOT_SUBMITTED_CODE = 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED';
const MUTATION_CONFLICT_CODE = 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT';
const OPERATION_ENDED_CODE = 'DAOYUAN_TAVERN_OPERATION_ENDED';

/**
 * The owner comparison that refused a write before anything was submitted:
 * `cache-diverged` when a host working copy (SillyTavern's World Info cache,
 * Tavern Helper's loaded scripts) differs from the document the write was
 * admitted against, `target-exists` when a target to create already exists,
 * and `target-changed` when the stored target is no longer the admitted one.
 */
export type MutationConflict = 'cache-diverged' | 'target-exists' | 'target-changed';

const mutationConflicts: ReadonlySet<string> = new Set<MutationConflict>([
  'cache-diverged', 'target-exists', 'target-changed',
]);

/** The bridge and its adapter may belong to different bundles. */
export function isMutationConflict(error: unknown): boolean {
  return isHostRecord(error) && error.code === MUTATION_CONFLICT_CODE && error.owner === HOST_FAILURE_OWNER;
}

/**
 * Where a refusal came from: what the guard found different (`origin`) and
 * which guard it was (`checkpoint`), in the host v13 vocabulary. The message
 * stays local; only these fixed values leave the realm.
 */
export type MutationConflictAttribution = Readonly<{
  origin: WorkshopTavernConflictOrigin;
  checkpoint: WorkshopTavernConflictCheckpoint;
  /** The public comparison class; `target-changed` unless stated. */
  conflict?: MutationConflict;
  /** Bounded Worldbook cache differences, decoded by the adapter. */
  cacheConflict?: unknown;
}>;

export function throwMutationConflict(
  message: string,
  { origin, checkpoint, conflict = 'target-changed', cacheConflict }: MutationConflictAttribution,
): never {
  throw Object.assign(new TypeError(message), {
    code: MUTATION_CONFLICT_CODE,
    owner: HOST_FAILURE_OWNER,
    conflict,
    conflictOrigin: origin,
    conflictCheckpoint: checkpoint,
    ...(cacheConflict === undefined ? {} : { cacheConflict }),
  });
}

/** The comparison a refusal names; null from an owner released before refusals named one. */
export function readMutationConflict(error: unknown): MutationConflict | null {
  const conflict = readProperty(error, 'conflict');
  return typeof conflict === 'string' && mutationConflicts.has(conflict) ? conflict as MutationConflict : null;
}

/**
 * The origin and checkpoint a refusal names, unvalidated: an owner or native
 * save observer released before refusals named them carries neither, and
 * the adapter checks both against the protocol vocabulary.
 */
export function readMutationConflictAttribution(error: unknown): Readonly<{ origin: unknown; checkpoint: unknown }> {
  return { origin: readProperty(error, 'conflictOrigin'), checkpoint: readProperty(error, 'conflictCheckpoint') };
}

/** Raw Worldbook cache-conflict details carried by an owner refusal, decoded by the adapter. */
export function readMutationConflictCacheEvidence(error: unknown): unknown {
  return readProperty(error, 'cacheConflict');
}

export function throwMutationNotSubmitted(cause: unknown): never {
  throw Object.assign(new TypeError('SillyTavern persistence was not confirmed', { cause }), {
    code: MUTATION_NOT_SUBMITTED_CODE,
    owner: HOST_FAILURE_OWNER,
  });
}

/**
 * Local typed cause. Separately built bundles run in the same Tavern window,
 * so readers match its `code` and `owner` instead of its constructor.
 */
export class WorkshopTavernHostError extends TypeError {
  readonly code = HOST_FAILURE_CODE;
  readonly owner = HOST_FAILURE_OWNER;

  constructor(
    readonly reason: HostFailureReason,
    message: string,
    options?: ErrorOptions,
    readonly providerStatus?: number,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernHostError';
  }
}

/**
 * Why an operation stopped without failing. An ended operation is expected
 * work that became obsolete, so it is never reported as a failure.
 */
export type HostOperationEnding =
  | 'completed'
  | 'cancelled'
  | 'superseded'
  | 'session-invalid'
  | 'disposed';

const endings: ReadonlySet<string> = new Set<HostOperationEnding>([
  'completed', 'cancelled', 'superseded', 'session-invalid', 'disposed',
]);

/** The abort reason of a scope that ended; it rejects work the scope still owned. */
export class HostOperationEndedError extends Error {
  readonly code = OPERATION_ENDED_CODE;

  constructor(readonly ending: HostOperationEnding, options?: ErrorOptions) {
    super(`Tavern host operation ${ending}`, options);
    this.name = 'HostOperationEndedError';
  }
}

/** The ending an error carries, matched by shape so another bundle's endings count too. */
export function readHostOperationEnding(error: unknown): HostOperationEnding | null {
  if (readProperty(error, 'code') !== OPERATION_ENDED_CODE) return null;
  const ending = readProperty(error, 'ending');
  return typeof ending === 'string' && endings.has(ending) ? ending as HostOperationEnding : null;
}

/**
 * The owner wraps pre-submission failures once to keep its write admission
 * proof; this is the only wrapper a classification looks through.
 */
function unwrapNotSubmitted(error: unknown): unknown {
  return readProperty(error, 'code') === MUTATION_NOT_SUBMITTED_CODE
    && readProperty(error, 'owner') === HOST_FAILURE_OWNER
    ? readProperty(error, 'cause')
    : error;
}

/** The host failure an error carries, matched by its code and owner. */
export function readHostFailure(error: unknown): Readonly<{
  reason: string;
  providerStatus?: number;
}> | null {
  const cause = unwrapNotSubmitted(error);
  if (
    readProperty(cause, 'code') !== HOST_FAILURE_CODE
    || readProperty(cause, 'owner') !== HOST_FAILURE_OWNER
  ) return null;
  const reason = readProperty(cause, 'reason');
  if (typeof reason !== 'string') return null;
  const providerStatus = readProperty(cause, 'providerStatus');
  return Object.freeze({
    reason,
    ...(typeof providerStatus === 'number' ? { providerStatus } : {}),
  });
}

/**
 * The reason one error states: its host failure, or a schema failure. Schema
 * errors are matched by shape because each bundle has its own copy of zod.
 * Null when the error states neither.
 */
export function readFailureReason(error: unknown): string | null {
  const hostFailure = readHostFailure(error);
  if (hostFailure !== null) return hostFailure.reason;
  const cause = unwrapNotSubmitted(error);
  const issues = readProperty(cause, 'issues');
  if (readProperty(cause, 'name') !== 'ZodError' || !Array.isArray(issues)) return null;
  return issues.some((issue) => readProperty(issue, 'code') === 'too_big')
    ? 'size-limit-exceeded'
    : 'schema-invalid';
}

/**
 * Why a signal aborted. Another realm's errors fail `instanceof`, so any
 * object counts; a runtime that drops the reason, or a foreign non-object
 * reason, reads as a cancellation.
 */
export function readAbortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return typeof reason === 'object' && reason !== null
    ? reason as Error
    : new HostOperationEndedError('cancelled');
}
