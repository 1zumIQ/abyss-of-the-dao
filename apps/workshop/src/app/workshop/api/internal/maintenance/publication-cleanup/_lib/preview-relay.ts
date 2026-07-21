import 'server-only';

import {
  createWorkshopPreviewMaintenanceRelay as createPreviewMaintenanceRelay,
  resolveWorkshopPreviewMaintenanceRelayConfiguration as resolvePreviewRelayConfiguration,
  type WorkshopPreviewMaintenanceVariable,
} from '../../_lib/preview-relay';
import { workshopMaintenanceSecretSchema } from '../../_lib/transport';
import {
  workshopPublicationCleanupSummarySchemaV1,
  type WorkshopPublicationCleanupExecution,
} from './contracts';

const PUBLICATION_CLEANUP_MAINTENANCE_PATH = (
  '/workshop/api/internal/maintenance/publication-cleanup'
) as const;

export const workshopPublicationCleanupMaintenanceSecretSchema = (
  workshopMaintenanceSecretSchema
);

export class WorkshopPublicationCleanupPreviewRelayError extends Error {
  readonly code = 'WORKSHOP_PUBLICATION_CLEANUP_PREVIEW_RELAY_FAILED';

  constructor(readonly variableName?: WorkshopPreviewMaintenanceVariable) {
    super('Workshop Preview publication cleanup relay failed');
    this.name = 'WorkshopPublicationCleanupPreviewRelayError';
  }
}

export type WorkshopPublicationCleanupPreviewRelay = () => Promise<
  WorkshopPublicationCleanupExecution
>;

export type CreateWorkshopPublicationCleanupPreviewRelayOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetchImplementation?: typeof fetch;
}>;

function createRelayError(
  variableName?: WorkshopPreviewMaintenanceVariable,
): WorkshopPublicationCleanupPreviewRelayError {
  return new WorkshopPublicationCleanupPreviewRelayError(variableName);
}

export function resolveWorkshopPublicationCleanupPreviewRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return resolvePreviewRelayConfiguration(
    environment,
    PUBLICATION_CLEANUP_MAINTENANCE_PATH,
    createRelayError,
  );
}

export function createWorkshopPublicationCleanupPreviewRelay(
  options: CreateWorkshopPublicationCleanupPreviewRelayOptions = {},
): WorkshopPublicationCleanupPreviewRelay {
  return createPreviewMaintenanceRelay({
    endpointPath: PUBLICATION_CLEANUP_MAINTENANCE_PATH,
    environment: options.environment,
    fetchImplementation: options.fetchImplementation,
    createError: createRelayError,
    decodePreviewExecution: (value) => {
      const parsed = workshopPublicationCleanupSummarySchemaV1.safeParse(value);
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
