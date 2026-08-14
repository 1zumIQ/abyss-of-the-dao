import 'server-only';

function unsupportedPreviewRelay(_options?: unknown) {
  return async (): Promise<never> => {
    throw new Error('Cloudflare maintenance never relays across environments');
  };
}

export const createWorkshopPreviewMaintenanceRelay =
  unsupportedPreviewRelay;
export const createWorkshopPublicationCleanupPreviewRelay =
  unsupportedPreviewRelay;
export const createWorkshopPreviewRegistryMaintenanceRelay =
  unsupportedPreviewRelay;
export const createWorkshopPreviewWorkflowDispatchMaintenanceRelay =
  unsupportedPreviewRelay;
