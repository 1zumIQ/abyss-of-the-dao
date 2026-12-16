import {
  workshopTavernApplyPlanSchemaV3,
  workshopTavernReleaseIdentitySchemaV1,
  workshopTavernSnapshotSchemaV4,
} from '@daoyuan/domain/tavern';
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

import { workshopWorkerExceptionSchema } from './worker-exception';

// Page and dedicated Worker come from one build and share one session; no
// request or reply is persisted, so messages carry no Envelope.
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

const workshopTavernApplyWorkerRequestSchema = z.strictObject({
  source: z.literal(WORKSHOP_TAVERN_APPLY_WORKER_SOURCE),
  type: z.literal('create-apply-plan'),
  requestId: requestIdSchema,
  snapshotId: workshopTavernSnapshotSchemaV4.shape.snapshotId,
  sessionRevision: sessionRevisionSchema,
});

const workshopTavernReleaseDocumentTransferSchema = z.strictObject({
  release: workshopTavernReleaseIdentitySchemaV1,
  bytes: releaseDocumentBytesSchema,
});

const releaseDocumentTransfersSchema = z.unknown().superRefine(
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
  z.array(workshopTavernReleaseDocumentTransferSchema)
    .max(REGISTRY_PREVIEW_MAX_RELEASES),
);

const workshopTavernApplyPlanWorkerResponseBaseSchema = z.strictObject({
  source: z.literal(WORKSHOP_TAVERN_APPLY_WORKER_SOURCE),
  type: z.literal('apply-plan'),
  requestId: requestIdSchema,
  sessionRevision: sessionRevisionSchema,
});

export const workshopTavernApplyPlanWorkerResponseSchema =
  workshopTavernApplyPlanWorkerResponseBaseSchema.extend({
    plan: workshopTavernApplyPlanSchemaV3,
    releaseDocuments: releaseDocumentTransfersSchema,
  });

export const workshopTavernApplyWorkerErrorResponseSchema = z.strictObject({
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
  exception: workshopWorkerExceptionSchema.optional(),
  // An absent value means the rejection named none.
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

const workshopTavernApplyWorkerResponseSchema = z.union([
  workshopTavernApplyPlanWorkerResponseSchema,
  workshopTavernApplyWorkerErrorResponseSchema,
]);

export type WorkshopTavernApplyWorkerRequest = z.infer<
  typeof workshopTavernApplyWorkerRequestSchema
>;
export type WorkshopTavernApplyWorkerResponse = z.infer<
  typeof workshopTavernApplyWorkerResponseSchema
>;
export type WorkshopTavernApplyPlanWorkerResponse = Extract<
  WorkshopTavernApplyWorkerResponse,
  { type: 'apply-plan' }
>;

/**
 * Whether a message claims the Tavern apply lineage. Its decoder still
 * validates the whole message; this only routes it without a failed parse.
 */
export function isWorkshopTavernApplyWorkerMessage(input: unknown): boolean {
  return typeof input === 'object'
    && input !== null
    && (input as Readonly<{ source?: unknown }>).source
      === WORKSHOP_TAVERN_APPLY_WORKER_SOURCE;
}

export function encodeWorkshopTavernApplyWorkerRequest(
  input: WorkshopTavernApplyWorkerRequest,
): WorkshopTavernApplyWorkerRequest {
  return workshopTavernApplyWorkerRequestSchema.parse(input);
}

export function decodeWorkshopTavernApplyWorkerRequest(
  input: unknown,
): WorkshopTavernApplyWorkerRequest {
  return workshopTavernApplyWorkerRequestSchema.parse(input);
}

export function encodeWorkshopTavernApplyWorkerResponse(
  input: WorkshopTavernApplyWorkerResponse,
): WorkshopTavernApplyWorkerResponse {
  return workshopTavernApplyWorkerResponseSchema.parse(input);
}

export function decodeWorkshopTavernApplyWorkerResponse(
  input: unknown,
): WorkshopTavernApplyWorkerResponse {
  return workshopTavernApplyWorkerResponseSchema.parse(input);
}
