import { isClassifiedReason, type FailureFault } from '@daoyuan/monitoring/failure-facts';

export type FailureGroupingInput = Readonly<{
  /** The producer, such as `workshop`, `wiki` or `tavern`. */
  app: string;
  runtime: string;
  /** Who owns the operation and its fixed name, such as a subsystem and an operation. */
  owner: readonly string[];
  fault?: FailureFault | undefined;
  /** The response status, which separates an outage from a missing resource for the reason `http-status`. */
  httpStatus?: number | null | undefined;
  /** The owner's specific reason or code. Absent, or an unclassified reason, for a failure it did not recognise. */
  classification?: string | undefined;
  /** Fixed labels that separate failures of one classification: a stage, a field, a provider status. */
  detail?: readonly (string | undefined)[];
}>;

function statusOf(reason: string, status: number | null | undefined): string[] {
  return reason === 'http-status' && status != null ? [String(status)] : [];
}

/**
 * The one Sentry grouping policy. An issue holds failures that one
 * investigation can resolve:
 *
 * 1. A failed shared component groups by that component, its reason and its
 *    stage, whichever operation ran into it.
 * 2. A failure its owner classified groups by the owner, its operation and the
 *    classification, whatever the message or stack.
 * 3. Anything else is an unknown defect: the SDK's exception grouping decides,
 *    within the runtime and operation that observed it.
 *
 * Inputs are fixed labels. IDs, URLs, releases, package names, routes and
 * message text are context, never grouping components.
 */
export function failureFingerprint(input: FailureGroupingInput): string[] {
  const { app, runtime, owner, fault, classification } = input;
  if (fault !== undefined && isClassifiedReason(fault.reason)) {
    return [
      app, 'component', fault.component, fault.reason,
      ...(fault.stage === undefined ? [] : [fault.stage]),
      ...statusOf(fault.reason, fault.httpStatus),
    ];
  }
  const detail = (input.detail ?? []).filter((label) => label !== undefined);
  return classification === undefined || !isClassifiedReason(classification)
    ? ['{{ default }}', app, runtime, ...owner, ...detail]
    : [app, ...owner, classification, ...detail, ...statusOf(classification, input.httpStatus)];
}
