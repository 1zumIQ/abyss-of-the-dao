import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { applyDraftUpdate } from '@/modules/authoring/server/drizzle-draft-write';
import {
  createWorkshopImageAttachmentOperations,
} from '@/modules/assets/server/attachment-operations';
import {
  createDrizzleWorkshopImageAttachmentPersistence,
} from '@/modules/assets/server/drizzle-attachment-persistence';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob-config';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  createWorkshopAssetAttachmentHttpHandlers,
} from './handlers';

export const workshopAssetAttachmentHttpHandlers =
  createWorkshopAssetAttachmentHttpHandlers({
    createOperations: () => createWorkshopImageAttachmentOperations({
      persistence: createDrizzleWorkshopImageAttachmentPersistence({
        apply: (transaction, record, createProposal) => (
          applyDraftUpdate(transaction, record, createProposal)
        ),
      }),
      requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
      environment: resolveWorkshopBlobProviderConfig(process.env).environment,
      deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
    }),
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
