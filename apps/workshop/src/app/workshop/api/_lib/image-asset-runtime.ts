import 'server-only';

import {
  applyDraftUpdate,
} from '@/modules/authoring/server/drizzle-draft-write';
import {
  createWorkshopImageAssetRuntime,
  type WorkshopImageAssetRuntime,
} from '@/modules/assets/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

let runtime: WorkshopImageAssetRuntime | undefined;

/** App-owned wiring keeps the authoring implementation out of the assets module graph. */
function getWorkshopImageAssetRuntime(): WorkshopImageAssetRuntime {
  runtime ??= createWorkshopImageAssetRuntime({
    apply: (transaction, record, createProposal) => (
      applyDraftUpdate(transaction, record, createProposal)
    ),
  }, createWorkshopRegistryBackedRequestIdentity());
  return runtime;
}

/** Runtime secrets and storage clients are resolved only after an enabled request arrives. */
export function getWorkshopImageAssetRequestService() {
  return getWorkshopImageAssetRuntime().requestService;
}

export function getWorkshopImageAssetMaintenanceService() {
  return getWorkshopImageAssetRuntime().maintenanceService;
}
