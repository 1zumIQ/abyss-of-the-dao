import type { OperatorClient } from '@daoyuan/cli/operator';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { begunEntryContentUploadSchemaV1, uploadedEntryContentSchemaV1 } from '@daoyuan/domain/assets/entry-content';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntityEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { reviewDiffDataTransportSchemaV2 } from '@daoyuan/domain/content-diff';
import { validationFindingSchemaV1 } from '@daoyuan/rules/findings';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import type { RegexContent } from '../creator/artifact';

/**
 * The existing Workshop routes the CLI calls as the operator.
 * The owning wire schemas live in packages that depend on catalog data, which
 * depends on this CLI for its declaration, so the CLI decodes only the fields
 * it uses with loose local schemas. Each names the schema it mirrors; request
 * bodies keep exactly the shape those schemas require.
 */
const segment = encodeURIComponent;
const draftPath = (draftId: string) => `/workshop/api/drafts/${segment(draftId)}`;
const envelope = <Data extends z.ZodType>(versions: readonly [number, ...number[]], data: Data) => z.looseObject({
  schemaVersion: z.union(versions.map((version) => z.literal(version)) as unknown as [z.ZodLiteral<number>, z.ZodLiteral<number>]),
  data,
});
const revisionSchema = z.number().int().nonnegative().safe();

// @daoyuan/editor/authoring/domain `workshopAuthoringDraftDiffTransportResponseSchemaV2`.
// Decode the complete bounded diff with its owning Domain schema.
const draftDiffResponseSchema = envelope([2], z.object({
  draftId: z.uuidv7(), revision: revisionSchema, diff: reviewDiffDataTransportSchemaV2,
}));

// @daoyuan/editor/authoring/domain `workshopAuthoringValidationFindingsPageSchemaV1`.
// Keep the page projection local; the pure Rules leaf owns findings and locators.
const validationFindingsResponseSchema = envelope([1], z.object({
  validationRunId: z.uuidv7(),
  findings: z.array(validationFindingSchemaV1).max(100),
  // @daoyuan/validation/domain `MAX_VALIDATION_REPORT_FINDINGS`.
  total: z.number().int().nonnegative().safe().max(4_096),
  nextOffset: revisionSchema.nullable(),
}));

// @daoyuan/validation/domain `workshopAuthorValidationRunTransportSchemaV1`.
const validationRunSchema = z.discriminatedUnion('status', [
  z.looseObject({ status: z.enum(['queued', 'running']) }),
  z.looseObject({
    status: z.literal('completed'),
    summary: z.looseObject({
      errorCount: z.number(), warningCount: z.number(), infoCount: z.number(), gate: z.enum(['passed', 'blocked']),
    }),
  }),
  z.looseObject({ status: z.literal('failed'), failure: z.looseObject({ code: z.string() }) }),
]).and(z.looseObject({
  purpose: z.string(),
  validationRunId: z.string(),
  revision: revisionSchema,
  rulesetVersion: z.string(),
  isStale: z.boolean(),
  canSubmit: z.boolean(),
}));

// @daoyuan/editor/authoring/domain `workshopAuthoringEditorReadModelSchemaV1`,
// in the version-1 authoring envelope.
const editorResponseSchema = envelope([1], z.looseObject({
  package: z.looseObject({ packageRecordId: z.string(), packageId: z.string(), slug: z.string() }),
  stage: z.string(),
  draft: z.looseObject({ draftId: z.string(), revision: revisionSchema, frozen: z.boolean() }),
  validation: validationRunSchema.nullable(),
  submission: z.looseObject({ submissionId: z.string(), version: z.string(), submittedAt: z.string() }).nullable(),
  publication: z.looseObject({ releasePublicationId: z.string(), version: z.string(), status: z.string() }).nullable(),
  permissions: z.record(z.string(), z.boolean()),
  baseRelease: z.object({ releaseId: z.uuidv7(), version: z.string() }).nullable().optional(),
  latestRelease: z.object({ releaseId: z.uuidv7(), version: z.string() }).nullable().optional(),
}));

// @daoyuan/editor `workshopAuthoringEntrySourceCodec`, the materialized native source.
const entryResponseSchema = envelope([1], z.looseObject({
  draftId: z.string(),
  revision: revisionSchema,
  entryId: z.string(),
  contentVersion: z.number(),
  entry: z.looseObject({ type: z.string(), content: z.unknown() }),
}));

// @daoyuan/editor/authoring/domain workshopAuthoringEntryReadModelSchemaV3.
// Entity content is inline on this existing route; no resource materialization is needed.
const entityResponseSchema = envelope([3], z.looseObject({
  draftId: z.string(), revision: revisionSchema, entryId: z.string(),
  contentVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  entry: z.looseObject({
    type: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
    content: z.unknown(),
  }),
}));

// @daoyuan/editor `workshopAuthoringEntryListCodec`, written at version 2; `localId`
// is the entry's own content id (the Regex `id`), `entryId` the platform id.
const entryListResponseSchema = envelope([2], z.looseObject({
  draftId: z.string(),
  revision: revisionSchema,
  entries: z.array(z.looseObject({
    entryId: z.string(),
    type: z.string(),
    label: z.string(),
    localId: z.union([z.string(), z.number(), z.null()]),
  })),
}));

// @daoyuan/editor/domain/contracts `savedAuthoringDraftSchemaV1`, in the version-1 authoring envelope.
const savedDraftResponseSchema = envelope([1], z.looseObject({ revision: revisionSchema, changed: z.boolean() }));

// @daoyuan/validation/domain `WorkshopValidationProtocolSchemaVersion`.
const VALIDATION_PROTOCOL_VERSION = 1;
const validationRunResponseSchema = envelope([VALIDATION_PROTOCOL_VERSION], validationRunSchema);
// @daoyuan/validation/domain `workshopAuthorSubmitDraftOutcomeTransportSchemaV1`.
const submitResponseSchema = envelope([VALIDATION_PROTOCOL_VERSION], z.discriminatedUnion('outcome', [
  z.looseObject({
    outcome: z.literal('submitted'),
    submission: z.looseObject({ submissionId: z.string(), version: z.string(), changed: z.boolean() }),
    validation: validationRunSchema,
  }),
  z.looseObject({ outcome: z.enum(['validation_blocked', 'validation_failed', 'validation_pending']), validation: validationRunSchema }),
]));

// @daoyuan/review/domain `reviewDecisionTransportSchemaV2` (and its shipped v1, which only adds a reviewer label).
const decisionSchema = z.discriminatedUnion('outcome', [
  z.looseObject({
    outcome: z.literal('approved'),
    decidedAt: z.string(),
    releasePublication: z.looseObject({ releasePublicationId: z.string(), status: z.string() }),
  }),
  z.looseObject({ outcome: z.literal('rejected'), decidedAt: z.string(), reason: z.string() }),
]);
// @daoyuan/review/domain `reviewSubmissionDetailTransportCodec`: every shipped version carries these fields.
const submissionResponseSchema = envelope([1, 2, 3, 4], z.looseObject({
  submission: z.looseObject({ submissionId: z.string(), packageId: z.string(), version: z.string(), submittedAt: z.string() }),
  mutationToken: z.string(),
  validation: z.looseObject({
    rulesetVersion: z.string(),
    summary: z.looseObject({ errorCount: z.number(), warningCount: z.number(), infoCount: z.number(), gate: z.string() }),
    findingCount: z.number(),
  }),
  decision: decisionSchema.nullable(),
}));
// @daoyuan/review/domain `reviewSubmissionSectionTransportCodec`, validation section.
const sectionResponseSchema = envelope([1, 2, 3], z.looseObject({
  kind: z.string(),
  items: z.array(z.unknown()).optional(),
  total: z.number().optional(),
}));
// @daoyuan/review/domain `reviewDecisionTransportCodec`.
const decisionResponseSchema = envelope([1, 2], decisionSchema);
// @daoyuan/review/domain `WorkshopReviewProtocolSchemaVersion`, the decision command envelope.
const REVIEW_PROTOCOL_VERSION = 1;

// @daoyuan/publication/domain/browser-transport `workshopPublicationStatusResponseSchemaV1`.
const publicationResponseSchema = envelope([1], z.looseObject({
  releasePublicationId: z.string(),
  packageId: z.string(),
  version: z.string(),
  status: z.enum(['pending', 'running', 'failed', 'succeeded']),
  releaseId: z.string().nullable(),
  attemptCount: z.number(),
  canRetry: z.boolean(),
  attempts: z.array(z.looseObject({
    attemptId: z.uuidv7(), reason: z.enum(['initial', 'manual_retry']),
    status: z.string(), failure: z.looseObject({ code: z.string() }).nullable(),
  })),
}));

// @daoyuan/domain/assets/entry-content resource upload/attachment protocol, v1.
const attachedResponseSchema = envelope([1], z.looseObject({
  revision: revisionSchema,
  status: z.enum(['attached', 'unchanged']),
}));
const cancelledResponseSchema = envelope([1], z.looseObject({}));
// @daoyuan/editor/authoring/domain `createdPackageDraftSchemaV1`.
const createdPackageResponseSchema = envelope([1], z.looseObject({
  packageRecordId: z.uuidv7(), packageId: z.string(), draftId: z.uuidv7(), revision: revisionSchema,
}));

export async function createPackageDraft(client: OperatorClient, input: Readonly<{
  type: WorkshopPackageType; slug: string; displayName: string; clientRequestId: string;
}>) {
  return (await client.json({
    method: 'POST',
    path: `/workshop/api/authoring/${input.type === 'mod' ? 'mods' : 'dlcs'}`,
    body: { schemaVersion: 1, data: { slug: input.slug, displayName: input.displayName, clientRequestId: input.clientRequestId } },
    schema: createdPackageResponseSchema,
    statuses: [200, 201],
  })).data.data;
}

export async function cancelEntryUpload(client: OperatorClient, uploadIntentId: string) {
  await client.json({
    method: 'POST', path: `/workshop/api/assets/upload-intents/${segment(uploadIntentId)}/cancel`,
    body: { schemaVersion: 1, data: {} }, schema: cancelledResponseSchema,
  });
}

/** Prepare one native resource; only the final import changes the Draft. */
export async function uploadNativeEntry(client: OperatorClient, input: Readonly<{
  draftId: string; resourceKind: WorkshopEntryResourceKind; nativeJson: string;
}>) {
  const begun = await client.json({
    method: 'POST', path: '/workshop/api/assets/entry-content/upload-intents',
    body: { schemaVersion: 1, data: {
      draftId: input.draftId, clientRequestId: uuidV7(), resourceKind: input.resourceKind,
      declaredByteLength: Buffer.byteLength(input.nativeJson),
    } },
    schema: begunEntryContentUploadSchemaV1, statuses: [200, 201],
  });
  const uploadIntentId = begun.data.data.uploadIntentId;
  try {
    const uploaded = (await client.json({
      method: 'PUT', path: `/workshop/api/assets/entry-content/upload-intents/${segment(uploadIntentId)}/content`,
      serializedBody: input.nativeJson, schema: uploadedEntryContentSchemaV1,
    })).data.data;
    return { uploadIntentId, ...uploaded.seed };
  } catch (error) {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Cancelling the upload is cleanup after the step failed; that failure is rethrown next, and an intent left open expires on the server.
    await cancelEntryUpload(client, uploadIntentId).catch(() => undefined);
    throw error;
  }
}

export async function importDraftEntries(client: OperatorClient, draftId: string, command: Readonly<{
  schemaVersion: number;
  data: Readonly<{
    contentVersion: number; expectedRevision: number; mode: 'append'; entries: readonly unknown[];
    resourceAttachments: readonly Readonly<{ uploadIntentId: string; name: string; enabled: boolean; localId: string | null }>[];
  }>;
}>) {
  return (await client.json({
    method: 'POST', path: `${draftPath(draftId)}/entries/import`, body: command, schema: savedDraftResponseSchema,
  })).data.data;
}

export async function updateDraftSection(client: OperatorClient, draftId: string, section: 'basic' | 'relations', body: unknown) {
  return (await client.json({
    method: 'PUT', path: `${draftPath(draftId)}/${section}`, body, schema: savedDraftResponseSchema,
  })).data.data;
}

export type DraftEditor = z.infer<typeof editorResponseSchema>['data'];
export type DraftEntry = z.infer<typeof entryResponseSchema>['data'];
export type ValidationRun = z.infer<typeof validationRunSchema>;
export type DraftValidationFinding = z.infer<typeof validationFindingSchemaV1>;
export type SubmitOutcome = z.infer<typeof submitResponseSchema>['data'];
export type SubmissionDetail = z.infer<typeof submissionResponseSchema>['data'];
export type PublicationStatus = z.infer<typeof publicationResponseSchema>['data'];

export async function readDraftEditor(client: OperatorClient, draftId: string): Promise<DraftEditor> {
  return (await client.json({ path: `${draftPath(draftId)}/editor`, schema: editorResponseSchema })).data.data;
}

export async function readDraftDiff(client: OperatorClient, draftId: string) {
  return (await client.json({ path: `${draftPath(draftId)}/diff`, schema: draftDiffResponseSchema })).data;
}

export async function readDraftValidationFindings(client: OperatorClient, draftId: string, offset: number) {
  return (await client.json({
    path: `${draftPath(draftId)}/validation-findings?offset=${offset}`,
    schema: validationFindingsResponseSchema,
  })).data.data;
}

/** @daoyuan/editor/authoring/domain `resetDraftResponseCodec`, current-only v1. */
export async function resetDraft(client: OperatorClient, input: Readonly<{
  draftId: string; packageRecordId: string; expectedReleaseId: string; expectedRevision: number;
}>) {
  const { draftId, ...data } = input;
  return (await client.json({
    method: 'POST', path: `${draftPath(draftId)}/reset`, body: { schemaVersion: 1, data },
    schema: envelope([1], z.object({
      draftId: z.uuidv7(), packageRecordId: z.uuidv7(), releaseId: z.uuidv7(),
      revision: revisionSchema, changed: z.boolean(), payloadBytes: z.number().int().nonnegative().safe(),
    })),
  })).data.data;
}

/** @daoyuan/editor/authoring/domain section responses, envelope v1. */
export async function readDraftSection(client: OperatorClient, draftId: string, section: 'basic' | 'relations') {
  const common = { draftId: z.string(), revision: revisionSchema };
  const path = `${draftPath(draftId)}/${section}`;
  if (section === 'basic') {
    return (await client.json({ path, schema: envelope([1], z.object({
      ...common, version: z.string(), displayName: z.string(), summary: z.string(), tags: z.array(z.string()),
    })) })).data.data;
  }
  return (await client.json({ path, schema: envelope([1], z.object({
    ...common, dependencies: z.record(z.string(), z.string()), conflicts: z.record(z.string(), z.string()),
  })) })).data.data;
}

export type DraftEntrySummary = z.infer<typeof entryListResponseSchema>['data']['entries'][number];

/** Every entry summary of the draft's current revision. */
export async function readDraftEntries(client: OperatorClient, draftId: string): Promise<readonly DraftEntrySummary[]> {
  return (await client.json({ path: `${draftPath(draftId)}/entries`, schema: entryListResponseSchema })).data.data.entries;
}

export async function readDraftEntry(client: OperatorClient, draftId: string, entryId: string): Promise<DraftEntry> {
  const path = `${draftPath(draftId)}/entries/${segment(entryId)}/source`;
  return (await client.json({ path, schema: entryResponseSchema })).data.data;
}

/** Uploads and replaces one Regex resource at the expected revision. */
export async function updateRegexEntry(
  client: OperatorClient,
  input: Readonly<{ draftId: string; entryId: string; expectedRevision: number; content: RegexContent }>,
): Promise<z.infer<typeof savedDraftResponseSchema>['data']> {
  const { uploadIntentId } = await uploadNativeEntry(client, {
    draftId: input.draftId,
    resourceKind: 'regex',
    nativeJson: JSON.stringify(input.content),
  });
  const uploadPath = `/workshop/api/assets/entry-content/upload-intents/${segment(uploadIntentId)}`;
  try {
    const attached = (await client.json({
      method: 'POST',
      path: `${uploadPath}/attach`,
      body: { schemaVersion: 1, data: {
        draftId: input.draftId,
        expectedRevision: input.expectedRevision,
        operation: { kind: 'replace', entryId: input.entryId },
      } },
      schema: attachedResponseSchema,
    })).data.data;
    return { revision: attached.revision, changed: attached.status === 'attached' };
  } catch (error) {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Cancelling the upload is cleanup after the step failed; that failure is rethrown next, and an intent left open expires on the server.
    await cancelEntryUpload(client, uploadIntentId).catch(() => undefined);
    throw error;
  }
}

/** Starts or reuses the draft gate run of a revision; 202 while it is queued or running. */
export async function startValidationRun(client: OperatorClient, draftId: string, expectedRevision: number): Promise<ValidationRun> {
  return (await client.json({
    method: 'POST',
    path: `${draftPath(draftId)}/validation-runs`,
    body: { schemaVersion: VALIDATION_PROTOCOL_VERSION, data: { expectedRevision } },
    schema: validationRunResponseSchema,
    statuses: [200, 202],
  })).data.data;
}

export async function readValidationRun(client: OperatorClient, runId: string): Promise<ValidationRun> {
  return (await client.json({
    path: `/workshop/api/validation-runs/${segment(runId)}`,
    schema: validationRunResponseSchema,
  })).data.data;
}

/** Every submission outcome, including the gate refusals the server answers 422, 503 and 202. */
export async function submitDraft(client: OperatorClient, draftId: string, expectedRevision: number): Promise<SubmitOutcome> {
  return (await client.json({
    method: 'POST',
    path: `${draftPath(draftId)}/submissions`,
    body: { schemaVersion: VALIDATION_PROTOCOL_VERSION, data: { expectedRevision } },
    schema: submitResponseSchema,
    statuses: [200, 201, 202, 422, 503],
  })).data.data;
}

const submissionPath = (submissionId: string) => `/workshop/api/review/submissions/${segment(submissionId)}`;

export async function readSubmission(client: OperatorClient, submissionId: string): Promise<SubmissionDetail> {
  return (await client.json({
    path: submissionPath(submissionId),
    schema: submissionResponseSchema,
  })).data.data;
}

// @daoyuan/script-review/domain/analysis-view `scriptReviewAnalysisViewCodec`.
const scriptReviewResponseSchema = envelope([1], z.discriminatedUnion('state', [
  z.looseObject({ state: z.literal('not_applicable') }),
  z.looseObject({ state: z.literal('unavailable') }),
  z.looseObject({
    state: z.literal('available'),
    attempt: z.looseObject({ attemptId: z.uuidv7(), status: z.string() }).nullable(),
    report: z.discriminatedUnion('kind', [
      z.looseObject({ kind: z.literal('none') }),
      z.looseObject({ kind: z.literal('unavailable') }),
      z.looseObject({ kind: z.literal('present'), report: z.record(z.string(), z.unknown()) }),
    ]),
  }),
]));

export async function readScriptReview(client: OperatorClient, submissionId: string) {
  return (await client.json({
    path: `${submissionPath(submissionId)}/script-review`, schema: scriptReviewResponseSchema,
  })).data.data;
}

/** The first page of the submission's validation findings. */
export async function readSubmissionFindings(client: OperatorClient, submissionId: string) {
  const section = (await client.json({
    path: `${submissionPath(submissionId)}/section?section=validation`,
    schema: sectionResponseSchema,
  })).data.data;
  return section.kind === 'validation' ? section : null;
}

/** Sends either decision with the detail's mutation token; a replay answers 200. */
export async function submitReviewDecision(
  client: OperatorClient,
  input: Readonly<{
    submissionId: string;
    mutationToken: string;
    analysisViewToken?: string | undefined;
  } & ({ action: 'approve'; note: string | null } | { action: 'reject'; reason: string })>,
) {
  const { submissionId, ...decision } = input;
  const response = await client.json({
    method: 'POST',
    path: `${submissionPath(submissionId)}/decisions`,
    body: {
      schemaVersion: REVIEW_PROTOCOL_VERSION,
      data: decision.action === 'reject' ? { ...decision, feedback: [] } : decision,
    },
    schema: decisionResponseSchema,
    statuses: [200, 201],
  });
  return { changed: response.status === 201, decision: response.data.data };
}

export async function readPublication(client: OperatorClient, releasePublicationId: string): Promise<PublicationStatus> {
  return (await client.json({
    path: `/workshop/api/review/publications/${segment(releasePublicationId)}`,
    schema: publicationResponseSchema,
  })).data.data;
}

export async function readConversionEntry(client: OperatorClient, draftId: string, entryId: string) {
  return (await client.json({
    path: `${draftPath(draftId)}/entries/${segment(entryId)}`,
    schema: entityResponseSchema,
  })).data.data;
}

/** Existing @daoyuan/editor/domain/entry-mutations convertDraftEntryBodySchemaV1. */
export async function convertDraftEntry(client: OperatorClient, input: Readonly<{
  draftId: string; entryId: string; expectedRevision: number; targetType: WorkshopEntityEntryKind;
}>) {
  const { draftId, entryId, ...data } = input;
  return (await client.json({
    method: 'POST',
    path: `${draftPath(draftId)}/entries/${segment(entryId)}/conversion`,
    body: { schemaVersion: 1, data },
    schema: savedDraftResponseSchema,
  })).data.data;
}

// @daoyuan/publication/domain/browser-transport workshopPublicationRetryResponseSchemaV1.
const retryResponseSchema = envelope([1], z.object({
  releasePublicationId: z.uuidv7(),
  attemptId: z.uuidv7(),
  changed: z.boolean(),
}));

export async function retryPublication(client: OperatorClient, input: Readonly<{
  publicationId: string;
  clientRequestId: string;
}>) {
  return (await client.json({
    method: 'POST',
    path: `/workshop/api/review/publications/${segment(input.publicationId)}/attempts`,
    body: { schemaVersion: 1, data: { clientRequestId: input.clientRequestId } },
    schema: retryResponseSchema,
    statuses: [200, 201],
  })).data.data;
}
