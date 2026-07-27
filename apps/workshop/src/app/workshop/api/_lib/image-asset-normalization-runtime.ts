import 'server-only';

import {
  applyDraftUpdate,
} from '@/modules/authoring/server/drizzle-draft-write';
import {
  normalizeWorkshopImage,
} from '@/modules/assets/server/image-normalizer';
import {
  createWorkshopImageAssetRuntime,
  type WorkshopImageAssetRuntime,
} from '@/modules/assets/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

let runtime: WorkshopImageAssetRuntime | undefined;

function getWorkshopImageAssetNormalizationRuntime(): WorkshopImageAssetRuntime {
  runtime ??= createWorkshopImageAssetRuntime(
    {
      apply: (transaction, record, createProposal) => (
        applyDraftUpdate(transaction, record, createProposal)
      ),
    },
    createWorkshopRegistryBackedRequestIdentity(),
    process.env,
    normalizeWorkshopImage,
  );
  return runtime;
}

export function getWorkshopImageAssetNormalizationRequestService() {
  return getWorkshopImageAssetNormalizationRuntime().requestService;
}
