import 'server-only';

import {
  createWorkshopPreviewMaintenanceRelay,
  resolveWorkshopPreviewMaintenanceRelayConfiguration,
  type WorkshopPreviewMaintenanceVariable,
} from '../../_lib/preview-relay';
import {
  workshopRegistryMaintenanceSummarySchemaV1,
  type WorkshopRegistryMaintenanceExecution,
} from './contracts';

const REGISTRY_MAINTENANCE_PATH = (
  '/workshop/api/internal/maintenance/registry'
) as const;

export class WorkshopPreviewRegistryMaintenanceRelayError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_REGISTRY_MAINTENANCE_RELAY_FAILED';

  constructor(readonly variableName?: WorkshopPreviewMaintenanceVariable) {
    super('Workshop Preview Registry maintenance relay failed');
    this.name = 'WorkshopPreviewRegistryMaintenanceRelayError';
  }
}

export type WorkshopPreviewRegistryMaintenanceRelay = () => Promise<
  WorkshopRegistryMaintenanceExecution
>;

export type CreateWorkshopPreviewRegistryMaintenanceRelayOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetchImplementation?: typeof fetch;
}>;

function createRelayError(
  variableName?: WorkshopPreviewMaintenanceVariable,
): WorkshopPreviewRegistryMaintenanceRelayError {
  return new WorkshopPreviewRegistryMaintenanceRelayError(variableName);
}

export function resolveWorkshopPreviewRegistryMaintenanceRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return resolveWorkshopPreviewMaintenanceRelayConfiguration(
    environment,
    REGISTRY_MAINTENANCE_PATH,
    createRelayError,
  );
}

export function createWorkshopPreviewRegistryMaintenanceRelay(
  options: CreateWorkshopPreviewRegistryMaintenanceRelayOptions = {},
): WorkshopPreviewRegistryMaintenanceRelay {
  return createWorkshopPreviewMaintenanceRelay({
    endpointPath: REGISTRY_MAINTENANCE_PATH,
    environment: options.environment,
    fetchImplementation: options.fetchImplementation,
    createError: createRelayError,
    decodePreviewExecution: (value) => {
      const parsed = workshopRegistryMaintenanceSummarySchemaV1.safeParse(value);
      if (
        !parsed.success
        || parsed.data.data.environment !== 'preview'
        || parsed.data.data.relayedPreview !== null
      ) {
        throw createRelayError();
      }
      return parsed.data.data.local;
    },
  });
}
