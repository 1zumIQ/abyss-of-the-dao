'use client';

import {
  isWorkshopTavernLocalStateRefusal,
  isWorkshopTavernRefusalAfterSubmission,
  workshopTavernFailureDiagnosticSchemaV8,
  workshopTavernFailureEvidenceSchemaV4,
  workshopTavernWriteOutcome,
  type WorkshopTavernCacheConflictDifferenceV1,
  type WorkshopTavernFailureEvidence,
  type WorkshopTavernWriteCompletion,
} from '@daoyuan/domain/tavern/apply-status';
import { failureLabel } from '@daoyuan/monitoring/failure-facts';

import {
  workshopTavernApplyEvidenceOmissionSchemaV1,
  workshopTavernApplyEvidenceOmissionV1,
  workshopTavernApplyPlanFailureEvidenceSchemaV1,
  type WorkshopTavernApplyEvidenceOmissionV1,
  type WorkshopTavernApplyPlanFailureEvidenceV1,
  type WorkshopTavernApplyRegexObservationV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';
import { joinFailureReports } from '@daoyuan/monitoring/failure-report';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import {
  projectWorkshopError,
  reportWorkshopClientFailure,
  workshopClientFailureDetails,
  type WorkshopClientFailureContext,
} from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopError, WorkshopFailureOutcome } from '@daoyuan/workshop-observability/failure/contract';
import {
  formatWorkshopFailureDetails,
  type WorkshopFailureDetailsData,
} from '@daoyuan/workshop-observability/support';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
  isWorkshopTavernBridgeError,
  isWorkshopTavernFinalReadbackDrift,
  isWorkshopTavernMutationOperation,
  workshopTavernApplyCompletion,
  type WorkshopTavernBridgeOperation,
} from './errors';

/**
 * What a failed Tavern action is known to have done to Tavern state:
 * `partially-written` when some writes were confirmed and the failed one is
 * known not to have been applied, or when every write was confirmed but the
 * final readback proved the saved state differs from the target;
 * `possibly-partial` when some writes were confirmed and another's
 * completion is unknown (or a host that could not say); and `written-unverified` when every submitted
 * write was confirmed but final verification could not compare the saved
 * state with the target. `unknown`: no write is known to have completed, but
 * one may have.
 */
export type WorkshopTavernStateChange =
  | 'not-modified'
  | 'partially-written'
  | 'possibly-partial'
  | 'written-unverified'
  | 'written'
  | 'unknown';

/**
 * What the page knows of a failed action's writes together, in the host's
 * words. Null when the failure itself does not establish it.
 */
function knownWriteCompletion(error: unknown): WorkshopTavernWriteCompletion | null {
  if (error instanceof WorkshopTavernSessionTerminatedError) {
    return error.interruptedOperation === null
      ? null
      : isWorkshopTavernMutationOperation(error.interruptedOperation) ? 'unknown' : 'not-submitted';
  }
  if (error instanceof WorkshopTavernBridgeActionError) {
    if (error.controllerCode === 'apply-outcome-unknown') return 'unknown';
    if (!error.partial) return 'not-submitted';
    const stated = workshopTavernApplyCompletion(error)?.completion;
    if (stated !== undefined) return stated;
    // A v1-v7 host sends only `partial`: a known partial change cannot be told
    // from an unknown completion. Such a host confirmed every write before
    // final verification.
    return error.diagnostic?.stage === 'apply-final-verification' ? 'confirmed' : 'partial-unknown';
  }
  if (error instanceof WorkshopTavernBridgeTransportError) {
    // Undelivered or unconnected actions never reached Tavern; an apply that
    // timed out after delivery is unknown.
    return isWorkshopTavernMutationOperation(error.operation) && error.reason === 'timeout'
      ? 'unknown'
      : 'not-submitted';
  }
  return null;
}

function hostConflict(error: unknown): WorkshopTavernFailureEvidence['conflict'] {
  return error instanceof WorkshopTavernBridgeActionError ? error.evidence?.conflict : undefined;
}

/** Whether the final read decoded and does not show the target, or the planned maintenance result. */
function isTargetMissed(error: unknown): boolean {
  return error instanceof WorkshopTavernBridgeActionError
    // A v1-v7 host states no verification; its diagnostic alone says so.
    && (error.evidence?.verification?.status === 'mismatch' || isWorkshopTavernFinalReadbackDrift(error));
}

/** Null when the failure itself does not establish the change. */
export function workshopTavernStateChange(error: unknown): WorkshopTavernStateChange | null {
  switch (knownWriteCompletion(error)) {
    case null: return null;
    case 'not-submitted': return isWorkshopTavernRefusalAfterSubmission(hostConflict(error)) ? 'unknown' : 'not-modified';
    case 'partial-confirmed':
      return isWorkshopTavernRefusalAfterSubmission(hostConflict(error)) ? 'possibly-partial' : 'partially-written';
    case 'partial-unknown': return 'possibly-partial';
    case 'unknown': return 'unknown';
    case 'confirmed':
      // A final readback mismatch proves the saved state is not the target.
      return isTargetMissed(error)
        ? 'partially-written'
        : 'written-unverified';
  }
}

/** The bridge action each failure operation reports. */
const actionOperations = {
  apply: 'tavern_apply_prepared',
  cancel: 'tavern_cancel_prepared',
  capture: 'tavern_capture_snapshot',
  prepare: 'tavern_prepare_apply',
  inspect: 'tavern_inspect_installations',
  'prepare-maintenance': 'tavern_prepare_maintenance',
  'prepare-reset': 'tavern_prepare_reset',
  'prepare-global-reset': 'tavern_prepare_global_reset',
  'apply-maintenance': 'tavern_apply_maintenance',
} as const satisfies Record<WorkshopTavernBridgeOperation, string>;

type WorkshopTavernActionOperation = typeof actionOperations[WorkshopTavernBridgeOperation];

/** Reads have no write whose outcome a record could state. */
const readOperations: ReadonlySet<string> = new Set<WorkshopTavernActionOperation>([
  'tavern_capture_snapshot', 'tavern_inspect_installations',
]);

export type WorkshopTavernClientFailureOperation =
  | WorkshopTavernActionOperation
  | 'bridge_activation'
  | 'card_manifest_read'
  | 'connection_deadline'
  | 'dismissal_delivery'
  | 'handshake_delivery'
  | 'port_message_decoding'
  | 'port_message_identity'
  | 'port_message_sequencing'
  | 'port_messageerror'
  | 'window_message_decoding'
  | 'window_message_identity'
  | 'window_message_sequencing'
  | 'window_messageerror';

type WorkshopTavernClientRuntimeFailureCode =
  | 'connection-timeout'
  | 'port-message-invalid'
  | 'port-message-mismatched'
  | 'port-message-out-of-order'
  | 'port-messageerror'
  | 'window-message-invalid'
  | 'window-message-mismatched'
  | 'window-message-out-of-order'
  | 'window-message-ports-invalid'
  | 'window-messageerror';

export class WorkshopTavernClientRuntimeError extends Error {
  readonly _tag = 'WorkshopTavernClientRuntimeError' as const;

  constructor(readonly code: WorkshopTavernClientRuntimeFailureCode, options?: ErrorOptions) {
    super(`Workshop Tavern client runtime failed: ${code}`, options);
    this.name = 'WorkshopTavernClientRuntimeError';
  }
}

/**
 * The facts a refused or failed action's host established: the guard and
 * checkpoint that refused a write (`unavailable` for a conflict whose host
 * did not name them, such as one released before v13), the host read that
 * failed with its timing, and the outcome of each write.
 */
function hostFailureFacts(
  error: WorkshopTavernBridgeActionError,
  reason: string | undefined,
): Partial<SanitizedWorkshopError> {
  const parsed = workshopTavernFailureEvidenceSchemaV4.safeParse(error.evidence);
  const evidence = parsed.success ? parsed.data : null;
  const conflict = evidence?.conflict?.status === 'recorded' ? evidence.conflict : null;
  const hostRead = evidence?.hostRead?.status === 'omitted' ? undefined : evidence?.hostRead;
  const check = evidence?.hostCheck?.status === 'recorded' ? evidence.hostCheck : undefined;
  const timing = hostRead ?? (check?.checkpoint === 'write-timeout' ? check : undefined);
  const persistence = evidence?.persistence?.status === 'recorded' ? evidence.persistence : undefined;
  return {
    ...(evidence?.hostRequest?.status === 'recorded' ? { classification: evidence.hostRequest.response.failure } : {}),
    ...(check === undefined ? {} : {
      checkpoint: check.checkpoint,
      ...('operation' in check ? { hostOperation: check.operation } : {}),
    }),
    ...(conflict !== null
      ? { origin: conflict.origin, checkpoint: conflict.checkpoint }
      : reason?.startsWith('conflict-') === true ? { origin: 'unavailable' } : {}),
    ...(hostRead === undefined ? {} : { hostOperation: hostRead.operation }),
    ...(timing === undefined ? {} : { durationMs: timing.elapsedMs, budgetMs: timing.deadlineMs }),
    ...(persistence === undefined ? {} : {
      writes: persistence.writes.map(({ target, outcome, elapsedMs }) => ({ target, outcome, elapsedMs })),
    }),
  };
}

function hostDiagnostic(error: unknown) {
  if (!(error instanceof WorkshopTavernBridgeActionError)) return undefined;
  const parsed = workshopTavernFailureDiagnosticSchemaV8.safeParse(error.diagnostic);
  return parsed.success ? parsed.data : undefined;
}

/** What the failed action states, beyond what its error class declares about itself. */
function actionFailureFacts(error: unknown): Partial<SanitizedWorkshopError> {
  if (error instanceof WorkshopTavernBridgeActionError) {
    const { stage, field, reason, providerStatus } = hostDiagnostic(error) ?? {};
    return {
      code: error.controllerCode,
      ...(stage === undefined ? {} : { phase: stage }),
      ...(field === undefined ? {} : { field }),
      ...(reason === undefined ? {} : { reason }),
      ...(providerStatus === undefined ? {} : { providerStatus }),
      ...hostFailureFacts(error, reason),
    };
  }
  if (error instanceof WorkshopTavernBridgeTransportError && error.diagnostic !== undefined) {
    const { stage, durationMs, budgetMs, dispatchMs } = error.diagnostic;
    return {
      phase: stage,
      durationMs,
      ...(budgetMs === undefined ? {} : { budgetMs }),
      ...(dispatchMs === undefined ? {} : { counters: { dispatchMs } }),
    };
  }
  if (error instanceof WorkshopTavernSessionTerminatedError && error.interruptedOperation !== null) {
    return { phase: `interrupted-${error.interruptedOperation}` };
  }
  return {};
}

function workshopTavernClientFailureContext(
  error: unknown,
  operation: WorkshopTavernClientFailureOperation,
  connectedRelease?: string,
): WorkshopClientFailureContext {
  const stated = isWorkshopTavernBridgeError(error) ? error : undefined;
  const completion = readOperations.has(operation) ? null : knownWriteCompletion(error);
  const outcome: WorkshopFailureOutcome | null = completion === null
    ? null
    : workshopTavernWriteOutcome(completion, { conflict: hostConflict(error), targetMissed: isTargetMissed(error) });
  const hostRelease = failureLabel(stated?.hostRelease ?? connectedRelease);
  return {
    subsystem: 'session',
    operation,
    ...(stated?.actionId === undefined ? {} : { actionId: stated.actionId }),
    ...(outcome === null ? {} : { outcome }),
    errorProjection: {
      ...projectWorkshopError(error),
      ...actionFailureFacts(error),
      ...(hostRelease === undefined ? {} : { hostRelease }),
    },
  };
}

/**
 * Reports a failure of the bridge itself and returns what its notice copies.
 * `connectedRelease` names the host the failed connection had announced; an
 * action's own error states its host.
 */
export function reportWorkshopTavernClientFailure(
  error: unknown,
  operation: WorkshopTavernClientFailureOperation,
  connectedRelease?: string,
): WorkshopLocalPreviewFailureDetails {
  const context = workshopTavernClientFailureContext(error, operation, connectedRelease);
  reportWorkshopClientFailure(error, context);
  return workshopClientFailureDetails(error, context);
}

export function shouldReportWorkshopTavernActionError(
  error: unknown,
): boolean {
  if (error instanceof WorkshopTavernSessionTerminatedError) return false;
  // The frame withheld the request from a host that never offered it.
  if (error instanceof WorkshopTavernBridgeTransportError && error.reason === 'unsupported') return false;
  if (!(error instanceof WorkshopTavernBridgeActionError)) return true;
  if (!error.partial && isWorkshopTavernLocalStateRefusal(error.diagnostic)) return false;
  switch (error.controllerCode) {
    case 'verification-failed':
      return error.partial
        || error.diagnostic?.field !== 'snapshot'
        || error.diagnostic.reason !== 'size-limit-exceeded';
    case 'apply-outcome-unknown':
    case 'host-incompatible':
    case 'input-invalid':
    case 'partial-apply':
    case 'write-failed':
      return true;
    case 'busy':
    case 'cancelled':
    case 'ownership-ambiguous':
    case 'replay':
    case 'session-invalid':
    case 'stale':
      return false;
  }
}

/**
 * Reports a failed Tavern action when its class is reported, and returns what
 * its notice copies: the facts of the record, the entry it concerns, what it
 * did to Tavern and the host's evidence. An expected refusal has no record, so
 * its report shows no diagnostic ID.
 */
export function reportWorkshopTavernActionFailure(
  error: unknown,
  action: WorkshopTavernBridgeOperation,
): WorkshopLocalPreviewFailureDetails {
  const context = workshopTavernClientFailureContext(error, actionOperations[action]);
  if (shouldReportWorkshopTavernActionError(error)) reportWorkshopClientFailure(error, context);
  const { packageId, entryId } = hostDiagnostic(error) ?? {};
  return {
    ...workshopClientFailureDetails(error, context),
    packageId,
    entryId,
    tavernChange: workshopTavernStateChange(error),
    ...(error instanceof WorkshopTavernBridgeActionError ? { hostEvidence: error.evidence } : {}),
  };
}

function value(text: string): string {
  // Host IDs are opaque text; keep the copied report on one line per fact.
  return text.replace(/[\p{Cc}\p{Cf}]/gu, '?');
}

function release(evidence: Readonly<{
  packageId: string;
  version: string;
  artifactSha256: string | null;
}>): string {
  return `${value(evidence.packageId)}@${value(evidence.version)}`
    + (evidence.artifactSha256 === null ? ' (artifact unverified)' : ` (${evidence.artifactSha256.slice(0, 16)})`);
}

function observation(item: WorkshopTavernApplyRegexObservationV1): string {
  const claims = item.claims.map(({ packageId, entryId }) => `${value(packageId)}/${value(entryId)}`);
  return `${item.scope} #${item.position}, Regex ID ${item.regexId === null ? 'unreadable' : value(item.regexId)}`
    + (claims.length === 0 ? ', no Workshop claim' : `, claimed by ${claims.join(', ')}`)
    + (item.omittedClaimCount === 0 ? '' : ` (+${item.omittedClaimCount} claims omitted)`);
}

function ids(values: readonly string[], omitted: number): string {
  return values.length === 0 && omitted === 0
    ? 'none'
    : values.map(value).join(', ') + (omitted === 0 ? '' : ` (+${omitted} omitted)`);
}

function formatEvidenceOmission(omission: WorkshopTavernApplyEvidenceOmissionV1): string {
  return `Evidence: ${omission.kind ?? 'unknown kind'} omitted (schema-invalid, `
    + `${omission.issueCount} issue${omission.issueCount === 1 ? '' : 's'}`
    + (omission.paths.length === 0 ? ')' : ` at ${omission.paths.join(', ')})`);
}

/**
 * Locale-free lines for a copied report. Only IDs, counts and field names
 * appear; evidence that fails its schema is never partially rendered, but is
 * named as omitted with its kind and the failing schema paths.
 */
function formatWorkshopTavernApplyEvidence(
  input: unknown,
  omission: WorkshopTavernApplyEvidenceOmissionV1 | undefined,
): string {
  if (omission !== undefined) {
    const parsed = workshopTavernApplyEvidenceOmissionSchemaV1.safeParse(omission);
    return parsed.success ? formatEvidenceOmission(parsed.data) : 'Evidence: omitted';
  }
  if (input === undefined || input === null) return '';
  const parsed = workshopTavernApplyPlanFailureEvidenceSchemaV1.safeParse(input);
  if (!parsed.success) return formatEvidenceOmission(workshopTavernApplyEvidenceOmissionV1(input, parsed.error));
  const evidence: WorkshopTavernApplyPlanFailureEvidenceV1 = parsed.data;
  const lines = [`Evidence: ${evidence.kind}`];
  const capture = evidence.capture;
  if (capture !== null) {
    lines.push(`Snapshot: ${value(capture.snapshotId)}`);
    lines.push(capture.installation === null
      ? 'Installation Ledger: not captured'
      : `Installation Ledger: ${capture.installation.installationId} revision ${capture.installation.revision}`);
  }
  switch (evidence.kind) {
    case 'regex-identity': {
      lines.push(`Check: ${evidence.basis}`, `Scope: ${evidence.scope}`);
      lines.push(`Package release: ${release(evidence.release)}`, `Entry: ${value(evidence.entryId)}`);
      lines.push(`Ledger record: ${evidence.ledger.status}`
        + (evidence.ledger.version === null ? '' : `, version ${value(evidence.ledger.version)}`)
        + (evidence.ledger.regexId === null ? '' : `, Regex ID ${value(evidence.ledger.regexId)}`));
      lines.push(`Signed Regex ID: ${evidence.signedRegexId === null ? 'unavailable' : value(evidence.signedRegexId)}`
        + ` (Ledger assignment: ${evidence.ledgerAssignment})`);
      evidence.candidates.forEach((item, index) => {
        lines.push(`Observed candidate ${index + 1}: ${observation(item)}`);
      });
      if (evidence.candidates.length === 0) lines.push('Observed candidates: none');
      if (evidence.omittedCandidateCount > 0) {
        lines.push(`Observed candidates omitted: ${evidence.omittedCandidateCount}`);
      }
      if (evidence.signedContent !== null) {
        lines.push(`Signed content: ${evidence.signedContent.status}`
          + (evidence.signedContent.differingFields.length === 0
            ? ''
            : ` (fields: ${evidence.signedContent.differingFields.map(value).join(', ')})`));
      }
      if (evidence.standInRejection !== null) {
        lines.push(`Stand-in rule: ${evidence.standInRejection}`);
      }
      if (evidence.ledger.regexId !== null) {
        evidence.recordedIdObservations.forEach((item, index) => {
          lines.push(`Ledger ID observed ${index + 1}: ${observation(item)}`);
        });
        if (evidence.recordedIdObservations.length === 0) {
          lines.push('Ledger ID observed: nowhere in the captured scopes');
        }
        if (evidence.omittedRecordedIdObservationCount > 0) {
          lines.push(`Ledger ID observations omitted: ${evidence.omittedRecordedIdObservationCount}`);
        }
      }
      break;
    }
    case 'entry-inventory':
      lines.push(`Check: ${evidence.comparison}`, `Package release: ${release(evidence.release)}`);
      lines.push(`Expected entries: ${evidence.expectedCount}`, `Observed entries: ${evidence.observedCount}`);
      lines.push(`Missing: ${ids(evidence.missingEntryIds, evidence.omittedMissingCount)}`);
      lines.push(`Unexpected: ${ids(evidence.unexpectedEntryIds, evidence.omittedUnexpectedCount)}`);
      lines.push(`Duplicated: ${ids(evidence.duplicateEntryIds, evidence.omittedDuplicateCount)}`);
      if (evidence.kindMismatches.length + evidence.omittedKindMismatchCount > 0) {
        lines.push(`Kind differs: ${evidence.kindMismatches
          .map(({ entryId, expectedKind, observedKind }) => `${value(entryId)} (expected ${expectedKind}, observed ${observedKind})`)
          .join(', ')}${evidence.omittedKindMismatchCount === 0 ? '' : ` (+${evidence.omittedKindMismatchCount} omitted)`}`);
      }
      if (evidence.orderDiffers) lines.push('Order: differs');
      break;
    case 'input-unavailable':
      lines.push(`Unavailable inputs: ${evidence.missing.join(', ')}`);
      break;
  }
  return lines.join('\n');
}

function omitted(section: Readonly<{ issueCount: number }>): string {
  return `omitted (schema-invalid, ${section.issueCount} issue${section.issueCount === 1 ? '' : 's'})`;
}

function formatCacheConflictDifference(difference: WorkshopTavernCacheConflictDifferenceV1, baseline: 'persisted' | 'superseded'): string {
  const change = {
    'cached-only': 'cached only',
    'expected-only': `${baseline} only`,
    'changed': 'changed',
    'shape-mismatch': 'shape differs',
    'uncomparable': 'could not be compared',
  }[difference.change];
  const subject = difference.scope === 'book' ? 'book level'
    : difference.uid === null ? 'entry unreadable UID' : `entry UID ${difference.uid}`;
  if (!('field' in difference)) return difference.scope === 'book' ? `${subject}: document ${change}` : `${subject} (${change})`;
  const field = difference.field === null ? 'unrepresentable field' : `field ${difference.field}`;
  return `${subject}${difference.scope === 'book' ? ': ' : ', '}${field} (${change})`;
}

/**
 * Locale-free lines for the Tavern runtime's failure evidence. Null means
 * the host could not send it; a section the host marked omitted says so.
 */
function formatWorkshopTavernHostEvidence(input: unknown): string {
  if (input === undefined) return '';
  if (input === null) return 'Tavern evidence: unavailable (sent by an older Tavern runtime, or no result arrived)';
  const parsed = workshopTavernFailureEvidenceSchemaV4.safeParse(input);
  if (!parsed.success) return 'Tavern evidence: unavailable';
  const { ledger, persistence, verification, readback, hostCheck, hostRead, hostRequest, cacheConflict, conflict, changes } = parsed.data;
  const lines: string[] = [];
  if (changes?.status === 'omitted') {
    lines.push(`Tavern requested changes: ${omitted(changes)}`);
  } else if (changes !== undefined) {
    const { status: _status, kind, ...counts } = changes;
    const facts = Object.entries(counts).map(([key, count]) => `${key} ${count}`);
    lines.push(`Tavern requested changes: ${[kind, ...facts].join(', ')}`);
  }
  if (hostCheck?.status === 'omitted') {
    lines.push(`Tavern host check: ${omitted(hostCheck)}`);
  } else if (hostCheck !== undefined) {
    const operation = 'operation' in hostCheck ? `${hostCheck.operation} ` : '';
    lines.push(`Tavern host check: ${operation}${hostCheck.checkpoint}`);
    if ('comparison' in hostCheck) {
      const { differences, ...facts } = hostCheck.comparison;
      const summary = Object.entries(facts).map(([key, fact]) => `${key} ${fact}`);
      if (differences?.length) summary.push(`differences ${differences.join(', ')}`);
      lines.push(`Tavern script comparison: ${summary.join(', ')}`);
    }
  }
  if (conflict !== undefined) {
    lines.push(`Tavern conflict: ${conflict.status === 'omitted'
      ? omitted(conflict)
      : `${conflict.origin} at ${conflict.checkpoint}`}`);
  }
  if (ledger !== undefined) {
    lines.push(`Tavern Ledger: ${ledger.status === 'read'
      ? `read, ${ledger.installationId} revision ${ledger.revision} (${ledger.packageCount} packages, ${ledger.entryCount} entries)`
      : ledger.status === 'omitted' ? omitted(ledger) : ledger.status}`);
  }
  if (persistence?.status === 'omitted') {
    lines.push(`Tavern writes: ${omitted(persistence)}`);
  } else if (persistence !== undefined) {
    lines.push(`Tavern write completion: ${persistence.completion}`
      + ` (${persistence.confirmedWriteCount} of ${persistence.writes.length + persistence.omittedWriteCount} writes confirmed)`);
    persistence.writes.forEach((write, index) => {
      lines.push(`Tavern write ${index + 1}: ${write.target} ${write.outcome} (${write.elapsedMs} ms)`);
    });
    if (persistence.omittedWriteCount > 0) {
      lines.push(`Tavern writes omitted before the last: ${persistence.omittedWriteCount}`);
    }
    // An unknown completion names every listed write's outcome, so none
    // reads as written or as safe to repeat by omission.
    if (persistence.completion === 'unknown' || persistence.completion === 'partial-unknown') {
      for (const outcome of ['confirmed', 'not-submitted', 'conflict-not-applied', 'unknown'] as const) {
        const targets = persistence.writes.filter((write) => write.outcome === outcome).map((write) => write.target);
        lines.push(`Tavern writes ${outcome}: ${targets.length === 0 ? 'none' : targets.join(', ')}`);
      }
    }
  }
  if (verification !== undefined) {
    lines.push(`Tavern final verification: ${verification.status === 'omitted'
      ? omitted(verification)
      : verification.status
        + ('slot' in verification
          ? `, slot ${verification.slot ?? 'final capture'}`
          : '')
        + ('invalidation' in verification ? `, ${verification.invalidation}` : '')}`);
  }
  if (readback?.status === 'omitted') {
    lines.push(`Tavern final readback: ${omitted(readback)}`);
  } else if (readback !== undefined) {
    const { blocked, firstRead, firstDifference } = readback;
    if (firstDifference !== undefined) {
      const { path, observed, target, ...numbers } = firstDifference;
      const facts = Object.entries(numbers).map(([key, count]) => `${key} ${count}`);
      lines.push(`Tavern first difference: ${[path, `observed ${observed}`, `target ${target}`, ...facts].join(', ')}`);
    }
    if (blocked !== undefined) {
      lines.push(`Tavern final snapshot blocked by: ${ids(blocked.reasons, blocked.omittedReasonCount)}`);
    }
    if (firstRead !== undefined) {
      lines.push(`Tavern first final read: ${[firstRead.reason ?? 'failed', firstRead.field].filter(Boolean).join(', ')}`);
    }
  }
  if (hostRequest?.status === 'omitted') {
    lines.push(`Tavern failed request: ${omitted(hostRequest)}`);
  } else if (hostRequest !== undefined) {
    const { method, pathname, elapsedMs, response } = hostRequest;
    const facts = Object.entries(response).map(([key, value]) => `${key} ${value}`);
    lines.push(`Tavern failed request: ${method} ${pathname} after ${elapsedMs} ms, ${facts.join(', ')}`);
  }
  if (hostRead?.status === 'omitted') {
    lines.push(`Tavern host read: ${omitted(hostRead)}`);
  } else if (hostRead !== undefined) {
    lines.push(`Tavern host read: ${hostRead.operation} ${hostRead.status} after ${hostRead.elapsedMs} ms (deadline ${hostRead.deadlineMs} ms)`);
    if (hostRead.requests === null) {
      lines.push('Tavern host requests: unavailable');
    } else {
      hostRead.requests.forEach(({ endpoint, phase, elapsedMs, responseMs, ...progress }, index) => {
        lines.push(`Tavern host request ${index + 1}: ${endpoint} ${phase} after ${elapsedMs} ms`
          + (responseMs === undefined ? '' : `, response at ${responseMs} ms`)
          + Object.entries(progress).map(([key, count]) => `, ${key} ${count}`).join(''));
      });
      if (hostRead.omittedRequestCount > 0) lines.push(`Tavern host requests omitted: ${hostRead.omittedRequestCount}`);
    }
  }
  if (cacheConflict?.status === 'omitted') {
    lines.push(`Tavern Worldbook cache conflict: ${omitted(cacheConflict)}`);
  } else if (cacheConflict !== undefined) {
    const baseline = cacheConflict.baseline ?? 'persisted';
    const counts = cacheConflict.entryCounts;
    const summary = counts === undefined ? 'recorded'
      : `cached ${counts.cached} entries, ${baseline === 'superseded' ? 'superseded revision' : 'persisted'} ${counts.expected} entries`;
    lines.push(`Tavern Worldbook cache conflict: ${summary}${baseline === 'superseded' ? ' (vs superseded revision)' : ''}`);
    cacheConflict.differences.forEach((difference, index) => {
      lines.push(`Tavern Worldbook cache difference ${index + 1}: ${formatCacheConflictDifference(difference, baseline)}`);
    });
    if (cacheConflict.truncated) {
      lines.push('Tavern Worldbook cache differences truncated: more differences omitted');
    }
  }
  return lines.length === 0 ? 'Tavern evidence: none recorded for this failure' : lines.join('\n');
}

/** Copyable failure facts plus the owner's structured evidence, when any. */
export type WorkshopLocalPreviewFailureDetails = WorkshopFailureDetailsData & Readonly<{
  /** What the failed action did to Tavern state, more finely than its `outcome`. */
  tavernChange?: WorkshopTavernStateChange | null;
  evidence?: ReadonlyData<WorkshopTavernApplyPlanFailureEvidenceV1>;
  evidenceOmission?: WorkshopTavernApplyEvidenceOmissionV1;
  /** The Tavern runtime's failure evidence; null when the host could not send it. */
  hostEvidence?: WorkshopTavernFailureEvidence | null;
}>;

/**
 * One copied report: per failure, the canonical block, then what changed in
 * Tavern and the comparison and host evidence.
 */
export function formatWorkshopLocalPreviewFailureDetails(
  failures: readonly WorkshopLocalPreviewFailureDetails[],
): string {
  return joinFailureReports(failures.map(({ evidence, evidenceOmission, hostEvidence, tavernChange, ...details }) => [
    formatWorkshopFailureDetails(details),
    details.error instanceof WorkshopTavernBridgeTransportError && details.error.diagnostic?.dispatchMs !== undefined
      ? `Tavern bridge dispatch: ${details.error.diagnostic.dispatchMs} ms through postMessage` : '',
    tavernChange == null ? '' : `Tavern change: ${tavernChange}`,
    formatWorkshopTavernApplyEvidence(evidence, evidenceOmission),
    formatWorkshopTavernHostEvidence(hostEvidence),
  ].filter(Boolean).join('\n')));
}
