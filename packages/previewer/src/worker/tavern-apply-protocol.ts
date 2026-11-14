import {
  workshopTavernApplyPlanSchemaV2,
  workshopTavernReleaseIdentitySchemaV1,
  workshopTavernSnapshotSchemaV4,
} from '@daoyuan/domain/tavern';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopTavernApplyEvidenceOmissionSchemaV1,
  workshopTavernApplyPlanFailureEvidenceSchemaV1,
  workshopTavernApplyPlanFailureReasonsV1,
  workshopTavernApplyPlanFailureSubjectSchemaV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';
import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';

import { workshopWorkerExceptionSchemaV1 } from './worker-exception';

export const WorkshopTavernApplyWorkerSchemaVersion = 1 as const;
/** Reply v3 adds the Worker's failure ID and carries the exception as bounded text. */
const WorkshopTavernApplyWorkerResponseSchemaVersion = 3 as const;
const WORKSHOP_TAVERN_APPLY_WORKER_SOURCE =
  'daoyuan-workshop-tavern-apply-worker' as const;

const requestIdSchema = z.string()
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

const workshopTavernApplyWorkerRequestDataSchemaV1 = z.strictObject({
  source: z.literal(WORKSHOP_TAVERN_APPLY_WORKER_SOURCE),
  type: z.literal('create-apply-plan'),
  requestId: requestIdSchema,
  snapshotId: workshopTavernSnapshotSchemaV4.shape.snapshotId,
  sessionRevision: sessionRevisionSchema,
});

const workshopTavernReleaseDocumentTransferSchemaV1 = z.strictObject({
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

export const workshopTavernApplyPlanWorkerResponseSchemaV1 =
  workshopTavernApplyPlanWorkerResponseBaseSchemaV1.extend({
    plan: workshopTavernApplyPlanSchemaV2,
    releaseDocuments: releaseDocumentTransfersSchemaV1,
  });

export const workshopTavernApplyWorkerErrorResponseSchemaV3 = z.strictObject({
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
  /**
   * The ID of the Worker's own Console record of an unexpected failure, which
   * the page reuses for its report so both records correlate.
   */
  failureId: z.uuid().optional(),
  // Diagnostic only: never part of the Tavern apply plan. Structured clone
  // drops the Error's own fields, so its subject and evidence travel below.
  exception: workshopWorkerExceptionSchemaV1.optional(),
  // Optional additions to v2: an absent value means the rejection named none.
  subject: workshopTavernApplyPlanFailureSubjectSchemaV1.optional(),
  evidence: workshopTavernApplyPlanFailureEvidenceSchemaV1.optional(),
  /** Evidence the Worker held but could not send within its schema. */
  evidenceOmission: workshopTavernApplyEvidenceOmissionSchemaV1.optional(),
}).superRefine((response, context) => {
  if ((response.code === 'plan-invalid') !== (response.reason !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['reason'],
      message: 'Plan-invalid responses must carry one safe reason',
    });
  }
  if (
    response.code !== 'plan-invalid'
    && (
      response.subject !== undefined
      || response.evidence !== undefined
      || response.evidenceOmission !== undefined
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['subject'],
      message: 'Only plan-invalid responses carry a rejected subject or evidence',
    });
  }
});

export const workshopTavernApplyWorkerResponseDataSchemaV3 = z.union([
  workshopTavernApplyPlanWorkerResponseSchemaV1,
  workshopTavernApplyWorkerErrorResponseSchemaV3,
]);

export const workshopTavernApplyWorkerRequestCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WorkshopTavernApplyWorkerSchemaVersion,
    dataSchema: workshopTavernApplyWorkerRequestDataSchemaV1,
  });

// Page and dedicated Worker share the same build-owned session; no reply is persisted.
export const workshopTavernApplyWorkerResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopTavernApplyWorkerResponseSchemaVersion,
  dataSchema: workshopTavernApplyWorkerResponseDataSchemaV3,
});

export type WorkshopTavernApplyWorkerRequestV1 = z.infer<
  typeof workshopTavernApplyWorkerRequestDataSchemaV1
>;
export type WorkshopTavernApplyWorkerResponseV3 = z.infer<
  typeof workshopTavernApplyWorkerResponseDataSchemaV3
>;
export type WorkshopTavernApplyPlanWorkerResponseV1 = Extract<
  WorkshopTavernApplyWorkerResponseV3,
  { type: 'apply-plan' }
>;
