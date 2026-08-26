import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { applyDraftUpdate } from '@/modules/authoring/server/drizzle-draft-write';
import {
  createWorkshopImageAttachmentOperations,
  type WorkshopImageAttachmentOperations,
} from '@/modules/assets/server/attachment-operations';
import {
  createDrizzleWorkshopImageAttachmentPersistence,
} from '@/modules/assets/server/drizzle-attachment-persistence';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob-config';
import {
  createWorkshopAssetAttachmentHttpHandlers,
} from '@/app/workshop/api/assets/_lib/handlers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

let operations: WorkshopImageAttachmentOperations | undefined;

function loadWorkshopImageAttachmentOperations(): WorkshopImageAttachmentOperations {
  if (operations) return operations;
  const config = resolveWorkshopBlobProviderConfig(process.env);
  operations = createWorkshopImageAttachmentOperations({
    persistence: createDrizzleWorkshopImageAttachmentPersistence({
      apply: (transaction, record, createProposal) => (
        applyDraftUpdate(transaction, record, createProposal)
      ),
    }),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    environment: config.environment,
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  });
  return operations;
}

export const workshopAssetAttachmentHttpHandlers =
  createWorkshopAssetAttachmentHttpHandlers({
    getOperations: loadWorkshopImageAttachmentOperations,
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
