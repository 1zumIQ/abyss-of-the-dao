/**
 * Test stub for the Cloudflare scheduled-maintenance provider. The Workflow
 * test runner loads the Cloudflare worker entry module without the vinext
 * condition resolution that normally selects this provider.
 */
export async function runWorkshopScheduledMaintenance(
  _scheduledTime: number,
): Promise<{
  assets: {
    expiry: { claimedCount: number };
    garbageCollection: { claimedCount: number };
  };
  publicationCleanup: { claimedCount: number };
}> {
  throw new Error(
    'Scheduled maintenance is not available in Workflow entrypoint tests',
  );
}
