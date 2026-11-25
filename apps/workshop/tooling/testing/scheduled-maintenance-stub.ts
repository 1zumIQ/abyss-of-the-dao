/**
 * Test stub for the Cloudflare scheduled-maintenance module. The Workflow
 * test runner loads the Cloudflare worker entry module without the server
 * runtime dependencies needed by scheduled maintenance.
 */
export async function runWorkshopScheduledMaintenance(
  _scheduledTime: number,
  _environment: CloudflareEnv['DAOYUAN_ENVIRONMENT'],
  _dependencies: Readonly<{
    sendRegistryReconciliation: () => Promise<void>;
  }>,
  _budget: AbortSignal,
): Promise<never> {
  throw new Error(
    'Scheduled maintenance is not available in Workflow entrypoint tests',
  );
}
