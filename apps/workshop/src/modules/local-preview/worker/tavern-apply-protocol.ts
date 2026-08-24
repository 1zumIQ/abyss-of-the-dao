import {
  workshopTavernPackageRemovalApplyPlanSchemaV2,
  workshopTavernReleaseIdentitySchemaV1,
  workshopTavernResolvedTargetApplyPlanSchemaV2,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

export const WorkshopTavernApplyWorkerSchemaVersion = 2 as const;
export const WORKSHOP_TAVERN_APPLY_WORKER_SOURCE =
  'daoyuan-workshop-tavern-apply-worker' as const;

export const workshopTavernApplyPlanFailureReasonsV1 = [
  'card-recognition-invalid',
  'proposal-plan-invalid',
  'package-plan-invalid',
  'builtin-regex-change-invalid',
  'primary-switch-change-invalid',
  'plan-contract-invalid',
] as const;

export type WorkshopTavernApplyPlanFailureReasonV1 =
  typeof workshopTavernApplyPlanFailureReasonsV1[number];

const requestIdSchema = z.string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
const snapshotIdSchema = z.string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
const sessionRevisionSchema = z.number().int().nonnegative().safe();
const releaseDocumentBytesSchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array
    && value.byteLength > 0
    && value.byteLength <= RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  'Expected bounded ReleaseDocument bytes',
);

export const workshopTavernApplyWorkerRequestDataSchemaV1 = z.strictObject({
  source: z.literal(WORKSHOP_TAVERN_APPLY_WORKER_SOURCE),
  type: z.literal('create-apply-plan'),
  requestId: requestIdSchema,
  snapshotId: snapshotIdSchema,
  sessionRevision: sessionRevisionSchema,
});

export const workshopTavernReleaseDocumentTransferSchemaV1 = z.strictObject({
  release: workshopTavernReleaseIdentitySchemaV1,
  bytes: releaseDocumentBytesSchema,
});

const releaseDocumentTransfersSchemaV1 = z.unknown().superRefine(
  (input: unknown, context) => {
    if (!Array.isArray(input)) return;
    let bytes = 0;
    for (const value of input) {
      if (typeof value !== 'object' || value === null) continue;
      const candidate = (value as Readonly<Record<string, unknown>>).bytes;
      if (candidate instanceof Uint8Array) bytes += candidate.byteLength;
    }
    if (bytes > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
      context.addIssue({
        code: 'custom',
        message: 'Tavern apply ReleaseDocuments exceed the client profile',
      });
    }
  },
).pipe(
  z.array(workshopTavernReleaseDocumentTransferSchemaV1)
    .max(REGISTRY_PREVIEW_MAX_RELEASES),
);

const workshopTavernApplyPlanWorkerResponseBaseSchemaV1 = z.strictObject({
  source: z.literal(WORKSHOP_TAVERN_APPLY_WORKER_SOURCE),
  type: z.literal('apply-plan'),
  requestId: requestIdSchema,
  sessionRevision: sessionRevisionSchema,
});

export const workshopTavernResolvedTargetApplyPlanWorkerResponseSchemaV1 =
  workshopTavernApplyPlanWorkerResponseBaseSchemaV1.extend({
    plan: workshopTavernResolvedTargetApplyPlanSchemaV2,
    releaseDocuments: releaseDocumentTransfersSchemaV1,
  });

export const workshopTavernPackageRemovalApplyPlanWorkerResponseSchemaV1 =
  workshopTavernApplyPlanWorkerResponseBaseSchemaV1.extend({
    plan: workshopTavernPackageRemovalApplyPlanSchemaV2,
    releaseDocuments: z.tuple([]),
  });

export const workshopTavernApplyPlanWorkerResponseSchemaV1 = z.union([
  workshopTavernResolvedTargetApplyPlanWorkerResponseSchemaV1,
  workshopTavernPackageRemovalApplyPlanWorkerResponseSchemaV1,
]);

export const workshopTavernApplyWorkerErrorResponseSchemaV1 = z.strictObject({
  source: z.literal(WORKSHOP_TAVERN_APPLY_WORKER_SOURCE),
  type: z.literal('error'),
  requestId: requestIdSchema,
  sessionRevision: sessionRevisionSchema,
  code: z.enum([
    'not-ready',
    'not-valid',
    'snapshot-invalid',
    'plan-invalid',
  ]),
  reason: z.enum(workshopTavernApplyPlanFailureReasonsV1).optional(),
}).superRefine((response, context) => {
  if ((response.code === 'plan-invalid') !== (response.reason !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['reason'],
      message: 'Plan-invalid responses must carry one safe reason',
    });
  }
});

export const workshopTavernApplyWorkerResponseDataSchemaV1 = z.union([
  workshopTavernApplyPlanWorkerResponseSchemaV1,
  workshopTavernApplyWorkerErrorResponseSchemaV1,
]);

const requestEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopTavernApplyWorkerSchemaVersion,
  workshopTavernApplyWorkerRequestDataSchemaV1,
);
const responseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopTavernApplyWorkerSchemaVersion,
  workshopTavernApplyWorkerResponseDataSchemaV1,
);

export const workshopTavernApplyWorkerRequestCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WorkshopTavernApplyWorkerSchemaVersion,
    dataSchema: workshopTavernApplyWorkerRequestDataSchemaV1,
    persistedSchema: requestEnvelopeSchemaV2,
    migrate: (persisted) => persisted.data,
  });

export const workshopTavernApplyWorkerResponseCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WorkshopTavernApplyWorkerSchemaVersion,
    dataSchema: workshopTavernApplyWorkerResponseDataSchemaV1,
    persistedSchema: responseEnvelopeSchemaV2,
    migrate: (persisted) => persisted.data,
  });

export type WorkshopTavernApplyWorkerRequestV1 = z.infer<
  typeof workshopTavernApplyWorkerRequestDataSchemaV1
>;
export type WorkshopTavernApplyWorkerResponseV1 = z.infer<
  typeof workshopTavernApplyWorkerResponseDataSchemaV1
>;
export type WorkshopTavernApplyPlanWorkerResponseV1 = Extract<
  WorkshopTavernApplyWorkerResponseV1,
  { type: 'apply-plan' }
>;
export type WorkshopTavernResolvedTargetApplyPlanWorkerResponseV1 = z.infer<
  typeof workshopTavernResolvedTargetApplyPlanWorkerResponseSchemaV1
>;
export type WorkshopTavernPackageRemovalApplyPlanWorkerResponseV1 = z.infer<
  typeof workshopTavernPackageRemovalApplyPlanWorkerResponseSchemaV1
>;
