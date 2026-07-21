import 'server-only';

import {
  createWorkshopPreviewMaintenanceRelay as createPreviewMaintenanceRelay,
  resolveWorkshopPreviewMaintenanceRelayConfiguration as resolvePreviewRelayConfiguration,
  type WorkshopPreviewMaintenanceVariable,
} from '../../_lib/preview-relay';
import { workshopMaintenanceSecretSchema } from '@/platform/maintenance';
import {
  workshopAssetMaintenanceSummarySchemaV1,
  type WorkshopAssetMaintenanceExecution,
} from './contracts';

const ASSET_MAINTENANCE_PATH = (
  '/workshop/api/internal/maintenance/assets'
) as const;

export const workshopPreviewMaintenanceSecretSchema = workshopMaintenanceSecretSchema;

export class WorkshopPreviewMaintenanceRelayError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_MAINTENANCE_RELAY_FAILED';

  constructor(readonly variableName?: WorkshopPreviewMaintenanceVariable) {
    super('Workshop Preview asset maintenance relay failed');
    this.name = 'WorkshopPreviewMaintenanceRelayError';
  }
}

export type WorkshopPreviewMaintenanceRelay = () => Promise<
  WorkshopAssetMaintenanceExecution
>;

export type CreateWorkshopPreviewMaintenanceRelayOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetchImplementation?: typeof fetch;
}>;

function createRelayError(
  variableName?: WorkshopPreviewMaintenanceVariable,
): WorkshopPreviewMaintenanceRelayError {
  return new WorkshopPreviewMaintenanceRelayError(variableName);
}

export function resolveWorkshopPreviewMaintenanceRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return resolvePreviewRelayConfiguration(
    environment,
    ASSET_MAINTENANCE_PATH,
    createRelayError,
  );
}

export function createWorkshopPreviewMaintenanceRelay(
  options: CreateWorkshopPreviewMaintenanceRelayOptions = {},
): WorkshopPreviewMaintenanceRelay {
  return createPreviewMaintenanceRelay({
    endpointPath: ASSET_MAINTENANCE_PATH,
    environment: options.environment,
    fetchImplementation: options.fetchImplementation,
    createError: createRelayError,
    responseSchema: workshopAssetMaintenanceSummarySchemaV1,
    projectPreviewExecution: (response) => {
      if (
        response.data.environment !== 'preview'
        || response.data.relayedPreview !== null
      ) {
        throw createRelayError();
      }
      return response.data.local;
    },
  });
}
