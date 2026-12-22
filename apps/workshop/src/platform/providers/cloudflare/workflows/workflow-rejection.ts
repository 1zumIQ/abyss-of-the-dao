import 'server-only';

import { readFailureFacts } from '@daoyuan/monitoring/failure-facts';
import { NonRetryableError } from 'cloudflare:workflows';

/**
 * Why a Workflow run rejected what reached it: a payload or a recorded step
 * output this version cannot use, an instance that does not belong to the work
 * item its payload names, or a binding the run needs and lacks.
 */
type WorkflowRejectionReason = 'input_invalid' | 'instance_mismatch' | 'binding_missing' | 'step_output_invalid';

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

/**
 * The error that ends a step's retries for a failure running it again cannot
 * change. It states that failure's own facts, and keeps the failure as `cause`.
 */
export function nonRetryableFailure(error: unknown): NonRetryableError {
  const failure = new NonRetryableError(error instanceof Error ? error.message : String(error));
  const facts = readFailureFacts(error);
  if (facts !== undefined) {
    const { kind, ...own } = facts;
    Object.assign(failure, { _tag: kind, ...own });
  }
  return Object.assign(failure, { cause: error });
}
