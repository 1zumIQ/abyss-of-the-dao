import 'server-only';

const CLOUDFLARE_WORKFLOW_INSTANCE_ID_PATTERN =
  /^[A-Za-z0-9_][A-Za-z0-9-_]{0,99}$/u;

type WorkshopCloudflareWorkflowKind = 'publication' | 'script-review' | 'validation' | 'wiki-generation';

/**
 * Cloudflare accepts only letters, digits, `_`, and `-` in custom Workflow IDs.
 * Keep the business identifier readable while enforcing the provider boundary.
 */
export function cloudflareWorkflowInstanceId(
  kind: WorkshopCloudflareWorkflowKind,
  businessId: string,
): string {
  const instanceId = `${kind}-${businessId}`;
  if (
    businessId.length === 0
    || !CLOUDFLARE_WORKFLOW_INSTANCE_ID_PATTERN.test(instanceId)
  ) {
    throw new TypeError('Cloudflare Workflow instance ID is invalid');
  }
  return instanceId;
}

/** Each validation dispatch gets its own instance under the run's prefix. */
export function cloudflareValidationWorkflowInstanceId(
  validationRunId: string,
  dispatchId: string,
): string {
  return cloudflareWorkflowInstanceId(
    'validation',
    `${validationRunId}-${dispatchId}`,
  );
}

export function isCloudflareValidationWorkflowInstanceOf(
  workflowRunId: string,
  validationRunId: string,
): boolean {
  return workflowRunId.startsWith(`validation-${validationRunId}-`);
}
