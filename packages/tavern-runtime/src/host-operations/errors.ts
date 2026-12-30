import type {
  WorkshopTavernConflictCheckpoint,
  WorkshopTavernConflictOrigin,
  WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';
import { failureCauses, readFailureFacts } from '@daoyuan/monitoring/failure-facts';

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
export type MutationConflict = typeof MUTATION_CONFLICTS[number];

const MUTATION_CONFLICTS = ['cache-diverged', 'target-exists', 'target-changed'] as const;
const mutationConflicts: ReadonlySet<string> = new Set(MUTATION_CONFLICTS);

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
  readonly _tag = 'WorkshopTavernHostError';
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
export type HostOperationEnding = typeof OPERATION_ENDINGS[number];

const OPERATION_ENDINGS = ['completed', 'cancelled', 'superseded', 'session-invalid', 'disposed'] as const;
const endings: ReadonlySet<string> = new Set(OPERATION_ENDINGS);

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

type HostFailure = Readonly<{ reason: string; providerStatus?: number }>;

/** The host failure one error states, matched by its code and owner. */
function statedHostFailure(error: unknown): HostFailure | null {
  if (
    readProperty(error, 'code') !== HOST_FAILURE_CODE
    || readProperty(error, 'owner') !== HOST_FAILURE_OWNER
  ) return null;
  const reason = readProperty(error, 'reason');
  if (typeof reason !== 'string') return null;
  const providerStatus = readProperty(error, 'providerStatus');
  return Object.freeze({
    reason,
    ...(typeof providerStatus === 'number' ? { providerStatus } : {}),
  });
}

/** The nearest host failure among an error and the causes its report covers. */
export function readHostFailure(error: unknown): HostFailure | null {
  for (const cause of failureCauses(error)) {
    const failure = statedHostFailure(cause);
    if (failure !== null) return failure;
  }
  return null;
}

/**
 * The loader and controller are separate bundles in different realms. A
 * release before errors stated `_tag` branded its reason under this symbol,
 * and such a controller still reaches a newer loader, so both write and read it.
 */
const FAILURE_REASON_BRAND = Symbol.for('@daoyuan/workshop/tavern/failure-reason');

export function brandWorkshopTavernFailure(target: object, reason: string): void {
  Object.defineProperty(target, FAILURE_REASON_BRAND, { value: reason });
}

function brandedReason(error: object): string | null {
  try {
    const reason: unknown = Object.getOwnPropertyDescriptor(error, FAILURE_REASON_BRAND)?.value;
    return typeof reason === 'string' ? reason : null;
  } catch {
    // A hostile host proxy names nothing.
    return null;
  }
}

/** An owner that could not classify its failure states this, which never hides a cause that can. */
const UNCLASSIFIED_REASON = 'unexpected-error';

/** The schema failure one error is. Errors are matched by shape because each bundle has its own copy of zod. */
function schemaFailureReason(error: unknown): string | null {
  const issues = readProperty(error, 'issues');
  if (readProperty(error, 'name') !== 'ZodError' || !Array.isArray(issues)) return null;
  return issues.some((issue) => readProperty(issue, 'code') === 'too_big')
    ? 'size-limit-exceeded'
    : 'schema-invalid';
}

/**
 * The one reading of why a host failure happened: the reason stated by the
 * nearest error, among the failure and the causes its report covers, that
 * classifies itself. Reports, wire diagnostics, notices and copied reports
 * all take it. Null when none does.
 */
export function readStatedFailureReason(error: unknown): string | null {
  for (const cause of failureCauses(error)) {
    const reason = statedHostFailure(cause)?.reason
      ?? brandedReason(cause)
      ?? readFailureFacts(cause)?.reason
      ?? schemaFailureReason(cause);
    if (reason !== null && reason !== UNCLASSIFIED_REASON) return reason;
  }
  return null;
}

/** The host did not answer in time, or the transfer broke: the same read may succeed when sent again. */
const TRANSIENT_READ_REASONS: ReadonlySet<string | null> = new Set<HostFailureReason>([
  'host-operation-timeout',
  'host-request-failed',
]);

/** Whether a failed host read says nothing about the state it asked for, so one more read is worth its cost. */
export function isTransientHostReadFailure(error: unknown): boolean {
  return TRANSIENT_READ_REASONS.has(readStatedFailureReason(error));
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
