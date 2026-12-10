import 'server-only';

import { NonRetryableError } from 'cloudflare:workflows';

/**
 * Why a Workflow run rejected what reached it before its first step: a
 * payload this version cannot decode, an instance that does not belong to the
 * work item its payload names, or a binding the run needs and lacks.
 */
type WorkflowRejectionReason = 'input_invalid' | 'instance_mismatch' | 'binding_missing';

/**
 * The failure a Workflow run throws when it rejects its own boundary. It is
 * the `NonRetryableError` the run threw before, so the instance ends the same
 * way; its `_tag` and single-token `reason` name its failure record and Sentry
 * issue (`projectWorkshopError`) instead of `UnknownFailure`, and `cause`
 * keeps what was rejected, such as the decoder's issues.
 */
export function workflowRejection<Tag extends `${string}WorkflowRejected`>(
  tag: Tag,
  reason: WorkflowRejectionReason,
  message: string,
  cause?: unknown,
): NonRetryableError & Readonly<{ _tag: Tag; reason: WorkflowRejectionReason }> {
  return Object.assign(
    new NonRetryableError(message),
    { _tag: tag, reason },
    cause === undefined ? {} : { cause },
  );
}
