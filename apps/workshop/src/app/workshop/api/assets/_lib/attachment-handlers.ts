import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { applyDraftUpdate } from '@daoyuan/editor/authoring/server/drizzle-draft-write';
import {
  createWorkshopImageAttachmentOperations,
} from '@daoyuan/assets/server/attachment-operations';
import {
  createDrizzleWorkshopImageAttachmentPersistence,
} from '@daoyuan/assets/server/drizzle-attachment-persistence';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import {
  resolveWorkshopR2RuntimeConfig,
} from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  createWorkshopAssetAttachmentHttpHandlers,
} from './handlers';

export const workshopAssetAttachmentHttpHandlers =
  createWorkshopAssetAttachmentHttpHandlers({
    createOperations: () => createWorkshopImageAttachmentOperations({
      persistence: createDrizzleWorkshopImageAttachmentPersistence(drizzleDraftAdmission, {
        apply: (transaction, record, createProposal) => (
          applyDraftUpdate(transaction, record, createProposal)
        ),
      }),
      requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
      environment: resolveWorkshopR2RuntimeConfig(process.env).environment,
      deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
    }),
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
