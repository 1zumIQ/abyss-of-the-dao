import 'server-only';

const CLOUDFLARE_WORKFLOW_INSTANCE_ID_PATTERN =
  /^[A-Za-z0-9_][A-Za-z0-9-_]{0,99}$/u;

type WorkshopCloudflareWorkflowKind = 'validation' | 'wiki-generation';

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

export function wikiGenerationLaneAgentName(lane: Readonly<{ runId: string; lane: number }>): string {
  return `${lane.runId}-${lane.lane}`;
}

/** The stable Workflow instance ID of a Wiki generation run's lane. */
export function wikiGenerationLaneInstanceId(lane: Readonly<{ runId: string; lane: number }>): string {
  return cloudflareWorkflowInstanceId('wiki-generation', wikiGenerationLaneAgentName(lane));
}
