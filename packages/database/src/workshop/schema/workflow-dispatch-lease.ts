/**
 * Lease length of one Workflow start claim. Validation and publication check
 * constraints bound their dispatch deadlines by it, so it is part of the schema.
 */
export const WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS = 30;
