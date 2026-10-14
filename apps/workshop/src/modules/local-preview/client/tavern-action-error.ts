'use client';

import {
  WORKSHOP_TAVERN_READ_LIMITS,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernSessionTerminatedError,
} from './workshop-preview-errors';

export type WorkshopTavernAction =
  | 'capture'
  | 'prepare'
  | 'apply'
  | 'cancel';

const actionLabels: Record<WorkshopTavernAction, string> = {
  capture: "Read current character",
  prepare: "Prepare apply",
  apply: "Apply to Tavern",
  cancel: "Cancel apply",
};

const controllerCodeMessages: Record<
  WorkshopTavernBridgeActionError['controllerCode'],
  string
> = {
  'apply-outcome-unknown':
    "Tavern confirmation timed out. Content may have been partially applied."
    + " Reopen Workshop and read the current character. Verify the result before continuing.",
  busy: "Another local operation is still running.",
  cancelled: "The local operation was cancelled.",
  'host-incompatible': "Local Tavern data cannot be read safely.",
  'input-invalid': "The operation data is incomplete or unsupported. Read the current character again and retry.",
  'ownership-ambiguous': "Content managed by DaoYuan Workshop cannot be identified.",
  'partial-apply': "Writing failed partway through. Local state may have changed partially; read the current character again before continuing.",
  replay: "This operation expired and cannot be replayed.",
  'session-invalid': "The local Tavern session expired.",
  stale: "Local state changed. Read it again and preview.",
  'verification-failed': "Installation content or apply plan validation failed.",
  'write-failed': "Tavern writing did not finish. Read the current character again before continuing.",
};

const stageLabels: Record<
  WorkshopTavernFailureDiagnostic['stage'],
  string
> = {
  'character-session': "Character session",
  'ownership-scan': "Scan Workshop installation records",
  'content-projection': "Read current character content",
  'snapshot-encoding': "Encode character snapshot",
  'plan-validation': "Verify apply plan",
  'target-materialization': "Materialize apply target",
  'action-input': "Validate operation input",
  'artifact-verification': "Verify installation content",
  'apply-preflight': "Apply preflight",
  'apply-write': "Local write",
  'apply-readback': "Read saved results",
  'apply-final-verification': "Final state verification",
};

const fieldLabels: Record<
  NonNullable<WorkshopTavernFailureDiagnostic['field']>,
  string
> = {
  'character-id': "Current character ID",
  'card-name': "Character name",
  'worldbook-bindings': "Character worldbook bindings",
  'worldbook-names': "Worldbook index",
  'worldbook-control-entry': "Workshop records in worldbook",
  'worldbook-entry': "Worldbook entry",
  'worldbook-entry.strategy.keys-secondary.logic': "Worldbook secondary keyword logic",
  'character-regex': "Current character Regex",
  'character-regex.identity': "Current character Regex ID",
  'character-regex.placement': "Current character Regex placement",
  'character-regex.find-regex': "Current character Regex pattern",
  'character-regex.replace-string': "Current character Regex replacement text",
  'character-regex.substitute-mode': "Current character Regex substitution mode",
  'character-regex.depth': "Current character Regex depth",
  plan: "Apply plan",
  artifacts: "Installation content",
  'registry-snapshot': "Release directory verification data",
  snapshot: "Captured character data",
  worldbook: "Worldbook",
  regexes: "Character Regex",
};

const reasonLabels: Record<NonNullable<WorkshopTavernFailureDiagnostic['reason']>, string> = {
  'size-limit-exceeded': "Data exceeds the read capacity limit",
  'schema-invalid': "Data does not match the required format",
  'host-capability-unavailable': "Tavern read or save capabilities unavailable",
  'host-request-failed': "Tavern request failed",
  'host-http-error': "Tavern returned a failure status",
  'host-response-invalid': "Invalid Tavern response format",
  'host-json-invalid': "Tavern response is not valid JSON",
  'host-operation-timeout': "Tavern operation timed out",
  'worldbook-binding-missing': "Character is still bound to a missing Workshop worldbook",
  'worldbook-missing': "Target worldbook does not exist",
  'worldbook-name-duplicate': "Duplicate names in worldbook index",
  'worldbook-response-invalid': "Invalid worldbook data structure",
  'worldbook-entry-invalid': "Invalid worldbook entry structure",
  'settings-response-invalid': "Invalid Tavern settings structure",
  'settings-json-invalid': "Tavern settings are not valid JSON",
  'character-binding-record-duplicate': "Duplicate binding records for the current character",
  'character-bindings-invalid': "Invalid character binding record format",
  'character-bindings-unsynchronized': "Character bindings have not synchronized with saved results",
  'character-changed': "Current character changed during reading",
  'character-unavailable': "Current character unavailable",
  'character-response-invalid': "Invalid saved character data structure",
  'snapshot-unavailable': "No character snapshot available",
  'target-not-writable': "Target content cannot be written safely according to the plan",
  'artifact-invalid': "Installation artifact validation failed",
  CRYPTO_UNAVAILABLE: "Security verification unavailable",
  CRYPTO_ALGORITHM_UNSUPPORTED: "Required verification algorithm unsupported in this environment",
  CRYPTO_OPERATION_FAILED: "Security verification failed",
  'unexpected-error': "Unclassified operation error",
};

function formatDiagnostic(
  diagnostic: WorkshopTavernFailureDiagnostic | undefined,
): string {
  if (diagnostic === undefined) return '';
  const field = diagnostic.field === undefined
    ? ''
    : `, field: ${fieldLabels[diagnostic.field]}`;
  const reason = diagnostic.reason === 'size-limit-exceeded'
    && (diagnostic.field === 'character-regex.find-regex' || diagnostic.field === 'character-regex.replace-string')
    ? `, reason: text segment exceeds the limit of ${WORKSHOP_TAVERN_READ_LIMITS.text} UTF-16 code units`
    : diagnostic.reason === undefined ? '' : `, reason: ${reasonLabels[diagnostic.reason]}`;
  return ` Diagnostic stage: ${stageLabels[diagnostic.stage]}${field}${reason}.`;
}

export function presentWorkshopTavernActionError(
  action: WorkshopTavernAction,
  error: unknown,
): string {
  const actionLabel = actionLabels[action];
  if (error instanceof WorkshopTavernSessionTerminatedError) {
    return `${actionLabel} failed: the Tavern session ended. Reopen Workshop.`;
  }
  if (!(error instanceof WorkshopTavernBridgeActionError)) {
    return `${actionLabel} failed: the operation did not finish. Retry;`
      + " reopen Workshop if the session refreshed.";
  }
  if (
    error.controllerCode === 'partial-apply'
    && error.diagnostic?.stage === 'apply-final-verification'
  ) {
    const outcome = error.diagnostic.reason === undefined
      || error.diagnostic.reason === 'unexpected-error'
      ? "Content was written, but final verification found subsequent local changes;"
      : "Content was written, but final verification did not finish;";
    return `${actionLabel} failed: ${outcome}`
      + " read the current character again to verify the result."
      + formatDiagnostic(error.diagnostic);
  }
  const partial = error.partial
    && error.controllerCode !== 'partial-apply'
    && error.controllerCode !== 'apply-outcome-unknown'
    ? " Local state may have changed partially."
    : '';
  const message = error.controllerCode === 'write-failed' && !error.partial
    ? "Apply preflight did not finish. Tavern content was not modified. Read the current character again and retry."
    : error.controllerCode === 'host-incompatible'
    && error.diagnostic?.stage === 'artifact-verification'
    ? "The current Tavern runtime could not complete security verification. Nothing was applied; retry,"
      + " and include diagnostics in feedback if it still fails."
    : controllerCodeMessages[error.controllerCode];
  return `${actionLabel} failed: ${message}`
    + formatDiagnostic(error.diagnostic)
    + partial;
}

export function shouldReportWorkshopTavernActionError(
  error: unknown,
): boolean {
  if (error instanceof WorkshopTavernSessionTerminatedError) return false;
  if (!(error instanceof WorkshopTavernBridgeActionError)) return true;
  switch (error.controllerCode) {
    case 'apply-outcome-unknown':
    case 'host-incompatible':
    case 'input-invalid':
    case 'partial-apply':
    case 'verification-failed':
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
