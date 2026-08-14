import 'server-only';

import {
  workshopWorkflowDispatchMaintenanceSummaryCodec,
  type WorkshopWorkflowDispatchMaintenanceExecution,
} from '@/platform/workflow-dispatch';

import {
  createWorkshopPreviewMaintenanceRelay,
  resolveWorkshopPreviewMaintenanceRelayConfiguration,
  type WorkshopPreviewMaintenanceVariable,
} from '../../_lib/preview-relay';

const ENDPOINT_PATH = '/workshop/api/internal/maintenance/workflow-dispatch' as const;

export class WorkshopPreviewWorkflowDispatchMaintenanceRelayError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_WORKFLOW_DISPATCH_MAINTENANCE_RELAY_FAILED';

  constructor(readonly variableName?: WorkshopPreviewMaintenanceVariable) {
    super('Workshop Preview workflow dispatch maintenance relay failed');
    this.name = 'WorkshopPreviewWorkflowDispatchMaintenanceRelayError';
  }
}

export type WorkshopPreviewWorkflowDispatchMaintenanceRelay = () => Promise<
  WorkshopWorkflowDispatchMaintenanceExecution
>;

function createRelayError(
  variableName?: WorkshopPreviewMaintenanceVariable,
): WorkshopPreviewWorkflowDispatchMaintenanceRelayError {
  return new WorkshopPreviewWorkflowDispatchMaintenanceRelayError(variableName);
}

export function resolveWorkshopPreviewWorkflowDispatchMaintenanceRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return resolveWorkshopPreviewMaintenanceRelayConfiguration(
    environment,
    ENDPOINT_PATH,
    createRelayError,
  );
}

export function createWorkshopPreviewWorkflowDispatchMaintenanceRelay(
  options: Readonly<{
    environment?: Readonly<Record<string, string | undefined>>;
    fetchImplementation?: typeof fetch;
  }> = {},
): WorkshopPreviewWorkflowDispatchMaintenanceRelay {
  return createWorkshopPreviewMaintenanceRelay({
    endpointPath: ENDPOINT_PATH,
    environment: options.environment,
    fetchImplementation: options.fetchImplementation,
    createError: createRelayError,
    responseSchema: workshopWorkflowDispatchMaintenanceSummaryCodec.decodedSchema,
    projectPreviewExecution: (response) => {
      if (
        response.data.environment !== 'preview'
        || response.data.relayedPreview !== null
      ) throw createRelayError();
      return response.data.local;
    },
  });
}
