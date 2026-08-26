import 'server-only';

function unsupportedPreviewRelay(_options?: unknown) {
  return async (): Promise<never> => {
    throw new Error('Cloudflare maintenance never relays across environments');
  };
}

export const createWorkshopPreviewRegistryMaintenanceRelay =
  unsupportedPreviewRelay;
