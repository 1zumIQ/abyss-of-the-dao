'use client';

import { workshopTavernFailureDiagnosticSchemaV3 } from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  workshopTavernApplyPlanFailureEvidenceSchemaV1,
  type WorkshopTavernApplyPlanFailureEvidenceV1,
  type WorkshopTavernApplyRegexObservationV1,
} from '@/modules/local-preview/domain/tavern-apply-rejection';
import { reportWorkshopClientFailure } from '@/platform/observability/browser-reporter';
import {
  formatWorkshopFailureDetails,
  type WorkshopFailureDetailsData,
} from '@/platform/observability/support';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
} from './errors';

export type WorkshopTavernClientFailureOperation =
  | 'connection_deadline'
  | 'dismissal_delivery'
  | 'handshake_delivery'
  | 'port_message_decoding'
  | 'port_message_identity'
  | 'port_message_sequencing'
  | 'port_messageerror'
  | 'tavern_apply_prepared'
  | 'tavern_cancel_prepared'
  | 'tavern_capture_snapshot'
  | 'tavern_prepare_apply'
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
  | 'window-messageerror';

export class WorkshopTavernClientRuntimeError extends Error {
  constructor(readonly code: WorkshopTavernClientRuntimeFailureCode, options?: ErrorOptions) {
    super(`Workshop Tavern client runtime failed: ${code}`, options);
    this.name = 'WorkshopTavernClientRuntimeError';
  }
}

/** One projection feeds both copyable details and the existing remote reporter. */
export function describeWorkshopTavernClientFailure(error: unknown): WorkshopFailureDetailsData {
  if (error instanceof WorkshopTavernBridgeActionError) {
    const parsed = workshopTavernFailureDiagnosticSchemaV3.safeParse(error.diagnostic);
    return {
      code: error.controllerCode,
      actionId: error.actionId,
      ...(parsed.success ? parsed.data : {}),
    };
  }
  if (error instanceof WorkshopTavernBridgeTransportError) {
    return { code: error.code, reason: error.reason, ...error.diagnostic };
  }
  if (error instanceof WorkshopTavernClientRuntimeError) return { code: error.code };
  return {};
}

export function reportWorkshopTavernClientFailure(
  error: unknown,
  operation: WorkshopTavernClientFailureOperation,
): string | null {
  const details = describeWorkshopTavernClientFailure(error);
  return reportWorkshopClientFailure(error, {
    subsystem: 'session',
    operation,
    ...(details.actionId == null ? {} : { actionId: details.actionId }),
    errorProjection: {
      kind: 'WorkshopTavernFailure',
      ...(details.code == null ? {} : { code: details.code }),
      ...(details.stage == null ? {} : { phase: details.stage }),
      ...(details.field == null ? {} : { field: details.field }),
      ...(details.reason == null ? {} : { reason: details.reason }),
      ...(details.providerStatus == null ? {} : { providerStatus: details.providerStatus }),
      ...(details.durationMs == null ? {} : { durationMs: details.durationMs }),
    },
  });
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

/**
 * Locale-free lines for a copied report. Only IDs, counts and field names
 * appear; evidence that fails its schema is reported as unavailable instead of
 * being partially rendered.
 */
function formatWorkshopTavernApplyEvidence(input: unknown): string {
  if (input === undefined || input === null) return '';
  const parsed = workshopTavernApplyPlanFailureEvidenceSchemaV1.safeParse(input);
  if (!parsed.success) return 'Evidence: unavailable';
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
      lines.push(`Release: ${release(evidence.release)}`, `Entry: ${value(evidence.entryId)}`);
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
      lines.push(`Check: ${evidence.comparison}`, `Release: ${release(evidence.release)}`);
      lines.push(`Expected entries: ${evidence.expectedCount}`, `Observed entries: ${evidence.observedCount}`);
      lines.push(`Missing: ${ids(evidence.missingEntryIds, evidence.omittedMissingCount)}`);
      lines.push(`Unexpected: ${ids(evidence.unexpectedEntryIds, evidence.omittedUnexpectedCount)}`);
      lines.push(`Duplicated: ${ids(evidence.duplicateEntryIds, evidence.omittedDuplicateCount)}`);
      if (evidence.orderDiffers) lines.push('Order: differs');
      break;
    case 'input-unavailable':
      lines.push(`Unavailable inputs: ${evidence.missing.join(', ')}`);
      break;
  }
  return lines.join('\n');
}

/** Copyable failure facts plus the owner's structured evidence, when any. */
export type WorkshopLocalPreviewFailureDetails = WorkshopFailureDetailsData & Readonly<{
  evidence?: WorkshopTavernApplyPlanFailureEvidenceV1;
}>;

/** One copied report: audited labels first, then the comparison evidence. */
export function formatWorkshopLocalPreviewFailureDetails(
  failures: readonly WorkshopLocalPreviewFailureDetails[],
): string {
  return failures
    .map(({ evidence, ...details }) => [
      formatWorkshopFailureDetails(details),
      formatWorkshopTavernApplyEvidence(evidence),
    ].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}
