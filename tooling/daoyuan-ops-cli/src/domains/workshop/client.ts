import { failed } from '@daoyuan/cli/operation';
import { workshopTextPatchSchema, type WorkshopEntryEdits } from '@daoyuan/domain/entry-patch';
import type { WorkshopDraftSection } from '@daoyuan/app-manifest/provisions';
import type { OperatorClient } from '@daoyuan/cli/operator';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { begunEntryContentUploadSchemaV1, uploadedEntryContentSchemaV1 } from '@daoyuan/domain/assets/entry-content';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryContentVersionSchema, workshopEntityEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry, type WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { reviewDiffDataTransportSchemaV2 } from '@daoyuan/domain/content-diff';
import { validationFindingSchemaV1 } from '@daoyuan/rules/findings';
import { v7 as uuidV7 } from 'uuid';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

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
export const envelope = <const Versions extends readonly [number, ...number[]], Data extends z.ZodType>(
  versions: Versions, data: Data,
) => z.looseObject({ schemaVersion: z.literal(versions), data });
const revisionSchema = z.number().int().nonnegative().safe();
const draftRevision = { draftId: z.string(), revision: revisionSchema };
const draftEntry = { ...draftRevision, entryId: z.string() };
const releaseReference = z.object({ releaseId: z.uuidv7(), version: z.string() }).nullish();
const validationCounts = { errorCount: z.number(), warningCount: z.number(), infoCount: z.number() };

// @daoyuan/editor/authoring/domain `workshopAuthoringDraftDiffTransportResponseSchemaV2`.
// Decode the complete bounded diff with its owning Domain schema.
const draftDiffResponseSchema = envelope([2], z.object({
  draftId: z.uuidv7(), revision: revisionSchema, diff: reviewDiffDataTransportSchemaV2,
}));

// @daoyuan/editor/authoring/domain `workshopAuthoringValidationFindingsPageSchemaV1`.
// Keep the page projection local; the pure Rules leaf owns findings and locators.
const validationFindingsResponseSchema = envelope([1], z.object({
  validationRunId: z.uuidv7(),
  findings: z.array(validationFindingSchemaV1),
  total: z.number().int().nonnegative().safe(),
  nextOffset: revisionSchema.nullable(),
}));

// @daoyuan/validation/domain `workshopAuthorValidationRunTransportSchemaV1`.
const validationRunSchema = z.discriminatedUnion('status', [
  z.looseObject({ status: z.enum(['queued', 'running']) }),
  z.looseObject({
    status: z.literal('completed'),
    summary: z.looseObject({
      ...validationCounts, gate: z.enum(['passed', 'blocked']),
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
  draft: z.looseObject({ ...draftRevision, frozen: z.boolean() }),
  validation: validationRunSchema.nullable(),
  submission: z.looseObject({ submissionId: z.string(), version: z.string(), submittedAt: z.string() }).nullable(),
  publication: z.looseObject({ releasePublicationId: z.string(), version: z.string(), status: z.string() }).nullable(),
  permissions: z.record(z.string(), z.boolean()),
  baseRelease: releaseReference,
  latestRelease: releaseReference,
}));

// @daoyuan/editor `workshopAuthoringEntrySourceCodec`, the materialized native source of an
// addition: V2 (entry-content 4, whose entries state `operation`) and the shipped V1.
const entryResponseSchema = envelope([1, 2], z.looseObject({
  ...draftEntry,
  contentVersion: z.number(),
  entry: z.looseObject({ type: z.string(), content: z.unknown() }),
}));

// @daoyuan/editor/authoring/domain workshopAuthoringEntryReadModelSchemaV4 (entry-content 4,
// whose additions state `operation: 'add'`) and the shipped V3.
// Entity content is inline on this existing route; no resource materialization is needed.
const entityResponseSchema = envelope([3, 4], z.looseObject({
  ...draftEntry,
  contentVersion: workshopEntryContentVersionSchema,
  entry: z.looseObject({
    type: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
    content: z.unknown(),
  }),
}));

// @daoyuan/domain/entry-patch `workshopEntryPatchTargetSchema`.
const replacementTargetSchema = z.object({ packageId: z.string(), entryId: z.string() });

// @daoyuan/editor `workshopAuthoringEntryListCodec`, V3 and the shipped V2. An addition's
// `localId` is its own content id (the Regex `id`), `entryId` the platform id. From V3 a
// replacement lists its target instead of a label, local ID or switch.
const additionSummarySchema = z.looseObject({
  entryId: z.string(),
  type: z.string(),
  operation: z.literal('add').optional(),
  label: z.string(),
  localId: z.union([z.string(), z.number(), z.null()]),
});
const replacementSummarySchema = z.looseObject({
  entryId: z.string(),
  type: z.string(),
  operation: z.literal('replace'),
  target: replacementTargetSchema,
});
const entryListResponseSchema = envelope([2, 3], z.looseObject({
  ...draftRevision,
  entries: z.array(z.union([replacementSummarySchema, additionSummarySchema])),
}));

// @daoyuan/editor/domain/contracts `savedAuthoringDraftSchemaV1`, in the version-1 authoring envelope.
const draftChange = z.looseObject({ revision: revisionSchema, changed: z.boolean() });
const savedDraftResponseSchema = envelope([1], draftChange);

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
    summary: z.looseObject({ ...validationCounts, gate: z.string() }),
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

export const createPackageDraft = Effect.fn('ops-cli.workshop.create-package-draft')(function* (client: OperatorClient, input: Readonly<{
  type: WorkshopPackageType; slug: string; displayName: string; clientRequestId: string;
}>) {
  return (yield* awaitPort(client.json({
    method: 'POST',
    path: `/workshop/api/authoring/${input.type === 'mod' ? 'mods' : 'dlcs'}`,
    body: { schemaVersion: 1, data: { slug: input.slug, displayName: input.displayName, clientRequestId: input.clientRequestId } },
    schema: createdPackageResponseSchema,
    statuses: [200, 201],
  }))).data.data;
});

export const cancelEntryUpload = Effect.fn('ops-cli.workshop.cancel-entry-upload')(function* (client: OperatorClient, uploadIntentId: string) {
  yield* awaitPort(client.json({
    method: 'POST', path: `/workshop/api/assets/upload-intents/${segment(uploadIntentId)}/cancel`,
    body: { schemaVersion: 1, data: {} }, schema: cancelledResponseSchema,
  }));
});

/** Prepare one native resource; only the final import changes the Draft. */
export const uploadNativeEntry = Effect.fn('ops-cli.workshop.upload-native-entry')(function* (client: OperatorClient, input: Readonly<{
  draftId: string; resourceKind: WorkshopEntryResourceKind; nativeJson: string;
}>) {
  const begun = yield* awaitPort(client.json({
    method: 'POST', path: '/workshop/api/assets/entry-content/upload-intents',
    body: { schemaVersion: 1, data: {
      draftId: input.draftId, clientRequestId: uuidV7(), resourceKind: input.resourceKind,
      declaredByteLength: Buffer.byteLength(input.nativeJson),
    } },
    schema: begunEntryContentUploadSchemaV1, statuses: [200, 201],
  }));
  const uploadIntentId = begun.data.data.uploadIntentId;
  const uploaded = yield* portStep(() => client.json({
    method: 'PUT', path: `/workshop/api/assets/entry-content/upload-intents/${segment(uploadIntentId)}/content`,
    serializedBody: input.nativeJson, schema: uploadedEntryContentSchemaV1,
  })).pipe(
    // Cancelling the upload is cleanup after the step failed; that failure stays the step's, and an intent left open expires on the server.
    Effect.onError(() => cancelEntryUpload(client, uploadIntentId).pipe(Effect.ignore)),
  );
  return { uploadIntentId, ...uploaded.data.data.seed };
});

export const importDraftEntries = Effect.fn('ops-cli.workshop.import-draft-entries')(function* (client: OperatorClient, draftId: string, command: Readonly<{
  schemaVersion: number;
  data: Readonly<{
    contentVersion: number; expectedRevision: number; mode: 'append'; entries: readonly unknown[];
    resourceAttachments: readonly Readonly<{ uploadIntentId: string; name: string; enabled: boolean; localId: string | null }>[];
  }>;
}>) {
  return (yield* awaitPort(client.json({
    method: 'POST', path: `${draftPath(draftId)}/entries/import`, body: command, schema: savedDraftResponseSchema,
  }))).data.data;
});

export const updateDraftSection = Effect.fn('ops-cli.workshop.update-draft-section')(function* (client: OperatorClient, draftId: string, section: WorkshopDraftSection, body: unknown) {
  return (yield* awaitPort(client.json({
    method: 'PUT', path: `${draftPath(draftId)}/${section}`, body, schema: savedDraftResponseSchema,
  }))).data.data;
});

export type DraftEditor = z.infer<typeof editorResponseSchema>['data'];
export type DraftEntry = z.infer<typeof entryResponseSchema>['data'];
export type ValidationRun = z.infer<typeof validationRunSchema>;
export type DraftValidationFinding = z.infer<typeof validationFindingSchemaV1>;
export type SubmitOutcome = z.infer<typeof submitResponseSchema>['data'];
export type SubmissionDetail = z.infer<typeof submissionResponseSchema>['data'];
export type PublicationStatus = z.infer<typeof publicationResponseSchema>['data'];

export const readDraftEditor = Effect.fn('ops-cli.workshop.read-draft-editor')(function* (client: OperatorClient, draftId: string): Effect.fn.Return<DraftEditor, unknown> {
  return (yield* awaitPort(client.json({ path: `${draftPath(draftId)}/editor`, schema: editorResponseSchema }))).data.data;
});

/** The draft's editor, or null when the draft does not exist. */
export const readDraftEditorIfPresent = Effect.fn('ops-cli.workshop.read-draft-editor-if-present')(function* (client: OperatorClient, draftId: string): Effect.fn.Return<DraftEditor | null, unknown> {
  // One schema decodes every listed status, so the 404 body is told apart before the editor is decoded.
  const response = yield* awaitPort(client.json({ path: `${draftPath(draftId)}/editor`, schema: z.unknown(), statuses: [200, 404] }));
  if (response.status === 404) return null;
  const editor = editorResponseSchema.safeParse(response.data);
  if (!editor.success) return yield* Effect.fail(failed(`The editor of draft ${draftId} returned an unrecognized response`, { cause: editor.error }));
  return editor.data.data;
});

export const unpublishedPackagePath = (packageRecordId: string) => `/workshop/api/authoring/packages/${segment(packageRecordId)}`;

// @daoyuan/editor/authoring/domain `deletedUnpublishedPackageSchemaV1`.
const deletedPackageResponseSchema = envelope([1], z.looseObject({ packageRecordId: z.string() }));

/** Deletes a package that was never published; the server refuses any other. */
export const deleteUnpublishedPackage = Effect.fn('ops-cli.workshop.delete-unpublished-package')(function* (client: OperatorClient, packageRecordId: string) {
  yield* awaitPort(client.json({
    method: 'DELETE', path: unpublishedPackagePath(packageRecordId),
    body: { schemaVersion: 1, data: {} }, schema: deletedPackageResponseSchema,
  }));
});

export const readDraftDiff = Effect.fn('ops-cli.workshop.read-draft-diff')(function* (client: OperatorClient, draftId: string) {
  return (yield* awaitPort(client.json({ path: `${draftPath(draftId)}/diff`, schema: draftDiffResponseSchema }))).data;
});

export const readDraftValidationFindings = Effect.fn('ops-cli.workshop.read-draft-validation-findings')(function* (client: OperatorClient, draftId: string, offset: number) {
  return (yield* awaitPort(client.json({
    path: `${draftPath(draftId)}/validation-findings?offset=${offset}`,
    schema: validationFindingsResponseSchema,
  }))).data.data;
});

/** @daoyuan/editor/authoring/domain `resetDraftResponseCodec`, current-only v1. */
export const resetDraft = Effect.fn('ops-cli.workshop.reset-draft')(function* (client: OperatorClient, input: Readonly<{
  draftId: string; packageRecordId: string; expectedReleaseId: string; expectedRevision: number;
}>) {
  const { draftId, ...data } = input;
  return (yield* awaitPort(client.json({
    method: 'POST', path: `${draftPath(draftId)}/reset`, body: { schemaVersion: 1, data },
    schema: envelope([1], z.object({
      draftId: z.uuidv7(), packageRecordId: z.uuidv7(), releaseId: z.uuidv7(),
      revision: revisionSchema, changed: z.boolean(), payloadBytes: z.number().int().nonnegative().safe(),
    })),
  }))).data.data;
});

/** @daoyuan/editor/authoring/domain section responses, envelope v1. */
export const readDraftSection = Effect.fn('ops-cli.workshop.read-draft-section')(function* (client: OperatorClient, draftId: string, section: WorkshopDraftSection) {
  const path = `${draftPath(draftId)}/${section}`;
  if (section === 'basic') {
    return (yield* awaitPort(client.json({ path, schema: envelope([1], z.object({
      ...draftRevision, version: z.string(), displayName: z.string(), summary: z.string(), tags: z.array(z.string()),
    })) }))).data.data;
  }
  return (yield* awaitPort(client.json({ path, schema: envelope([1], z.object({
    ...draftRevision, dependencies: z.record(z.string(), z.string()), conflicts: z.record(z.string(), z.string()),
  })) }))).data.data;
});

export type DraftEntrySummary = z.infer<typeof entryListResponseSchema>['data']['entries'][number];
export type DraftAdditionSummary = z.infer<typeof additionSummarySchema>;

/** The entries with a body of their own; replacements patch another entry in place. */
export function draftAdditions(entries: readonly DraftEntrySummary[]): DraftAdditionSummary[] {
  return entries.filter((summary): summary is DraftAdditionSummary => !isWorkshopReplacementEntry(summary));
}

/** Every entry summary of the draft's current revision. */
export const readDraftEntries = Effect.fn('ops-cli.workshop.read-draft-entries')(function* (client: OperatorClient, draftId: string): Effect.fn.Return<readonly DraftEntrySummary[], unknown> {
  return (yield* awaitPort(client.json({ path: `${draftPath(draftId)}/entries`, schema: entryListResponseSchema }))).data.data.entries;
});

export const readDraftEntry = Effect.fn('ops-cli.workshop.read-draft-entry')(function* (client: OperatorClient, draftId: string, entryId: string): Effect.fn.Return<DraftEntry, unknown> {
  const path = `${draftPath(draftId)}/entries/${segment(entryId)}/source`;
  return (yield* awaitPort(client.json({ path, schema: entryResponseSchema }))).data.data;
});

/** Uploads and replaces one Regex resource at the expected revision. */
export const updateRegexEntry = Effect.fn('ops-cli.workshop.update-regex-entry')(function* (
  client: OperatorClient,
  input: Readonly<{ draftId: string; entryId: string; expectedRevision: number; content: RegexContent }>,
): Effect.fn.Return<z.infer<typeof savedDraftResponseSchema>['data'], unknown> {
  const { uploadIntentId } = yield* uploadNativeEntry(client, {
    draftId: input.draftId,
    resourceKind: 'regex',
    nativeJson: JSON.stringify(input.content),
  });
  const uploadPath = `/workshop/api/assets/entry-content/upload-intents/${segment(uploadIntentId)}`;
  const attached = yield* portStep(() => client.json({
    method: 'POST',
    path: `${uploadPath}/attach`,
    body: { schemaVersion: 1, data: {
      draftId: input.draftId,
      expectedRevision: input.expectedRevision,
      operation: { kind: 'replace', entryId: input.entryId },
    } },
    schema: attachedResponseSchema,
  })).pipe(
    // Cancelling the upload is cleanup after the step failed; that failure stays the step's, and an intent left open expires on the server.
    Effect.onError(() => cancelEntryUpload(client, uploadIntentId).pipe(Effect.ignore)),
  );
  return { revision: attached.data.data.revision, changed: attached.data.data.status === 'attached' };
});

/** Starts or reuses the draft gate run of a revision; 202 while it is queued or running. */
export const startValidationRun = Effect.fn('ops-cli.workshop.start-validation-run')(function* (client: OperatorClient, draftId: string, expectedRevision: number): Effect.fn.Return<ValidationRun, unknown> {
  return (yield* awaitPort(client.json({
    method: 'POST',
    path: `${draftPath(draftId)}/validation-runs`,
    body: { schemaVersion: VALIDATION_PROTOCOL_VERSION, data: { expectedRevision } },
    schema: validationRunResponseSchema,
    statuses: [200, 202],
  }))).data.data;
});

export const readValidationRun = Effect.fn('ops-cli.workshop.read-validation-run')(function* (client: OperatorClient, runId: string): Effect.fn.Return<ValidationRun, unknown> {
  return (yield* awaitPort(client.json({
    path: `/workshop/api/validation-runs/${segment(runId)}`,
    schema: validationRunResponseSchema,
  }))).data.data;
});

/** Every submission outcome, including the gate refusals the server answers 422, 503 and 202. */
export const submitDraft = Effect.fn('ops-cli.workshop.submit-draft')(function* (client: OperatorClient, draftId: string, expectedRevision: number): Effect.fn.Return<SubmitOutcome, unknown> {
  return (yield* awaitPort(client.json({
    method: 'POST',
    path: `${draftPath(draftId)}/submissions`,
    body: { schemaVersion: VALIDATION_PROTOCOL_VERSION, data: { expectedRevision } },
    schema: submitResponseSchema,
    statuses: [200, 201, 202, 422, 503],
  }))).data.data;
});

const submissionPath = (submissionId: string) => `/workshop/api/review/submissions/${segment(submissionId)}`;

export const readSubmission = Effect.fn('ops-cli.workshop.read-submission')(function* (client: OperatorClient, submissionId: string): Effect.fn.Return<SubmissionDetail, unknown> {
  return (yield* awaitPort(client.json({
    path: submissionPath(submissionId),
    schema: submissionResponseSchema,
  }))).data.data;
});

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

export const readScriptReview = Effect.fn('ops-cli.workshop.read-script-review')(function* (client: OperatorClient, submissionId: string) {
  return (yield* awaitPort(client.json({
    path: `${submissionPath(submissionId)}/script-review`, schema: scriptReviewResponseSchema,
  }))).data.data;
});

/** The first page of the submission's validation findings. */
export const readSubmissionFindings = Effect.fn('ops-cli.workshop.read-submission-findings')(function* (client: OperatorClient, submissionId: string) {
  const section = (yield* awaitPort(client.json({
    path: `${submissionPath(submissionId)}/section?section=validation`,
    schema: sectionResponseSchema,
  }))).data.data;
  return section.kind === 'validation' ? section : null;
});

/** Sends either decision with the detail's mutation token; a replay answers 200. */
export const submitReviewDecision = Effect.fn('ops-cli.workshop.submit-review-decision')(function* (
  client: OperatorClient,
  input: Readonly<{
    submissionId: string;
    mutationToken: string;
    analysisViewToken?: string | undefined;
  } & ({ action: 'approve'; note: string | null } | { action: 'reject'; reason: string })>,
) {
  const { submissionId, ...decision } = input;
  const response = yield* awaitPort(client.json({
    method: 'POST',
    path: `${submissionPath(submissionId)}/decisions`,
    body: {
      schemaVersion: REVIEW_PROTOCOL_VERSION,
      data: decision.action === 'reject' ? { ...decision, feedback: [] } : decision,
    },
    schema: decisionResponseSchema,
    statuses: [200, 201],
  }));
  return { changed: response.status === 201, decision: response.data.data };
});

export const readPublication = Effect.fn('ops-cli.workshop.read-publication')(function* (client: OperatorClient, releasePublicationId: string): Effect.fn.Return<PublicationStatus, unknown> {
  return (yield* awaitPort(client.json({
    path: `/workshop/api/review/publications/${segment(releasePublicationId)}`,
    schema: publicationResponseSchema,
  }))).data.data;
});

export const readConversionEntry = Effect.fn('ops-cli.workshop.read-conversion-entry')(function* (client: OperatorClient, draftId: string, entryId: string) {
  return (yield* awaitPort(client.json({
    path: `${draftPath(draftId)}/entries/${segment(entryId)}`,
    schema: entityResponseSchema,
  }))).data.data;
});

/** Existing @daoyuan/editor/domain/entry-mutations convertDraftEntryBodySchemaV1. */
export const convertDraftEntry = Effect.fn('ops-cli.workshop.convert-draft-entry')(function* (client: OperatorClient, input: Readonly<{
  draftId: string; entryId: string; expectedRevision: number; targetType: WorkshopEntityEntryKind;
}>) {
  const { draftId, entryId, ...data } = input;
  return (yield* awaitPort(client.json({
    method: 'POST',
    path: `${draftPath(draftId)}/entries/${segment(entryId)}/conversion`,
    body: { schemaVersion: 1, data },
    schema: savedDraftResponseSchema,
  }))).data.data;
});

// @daoyuan/publication/domain/browser-transport workshopPublicationRetryResponseSchemaV1.
const retryResponseSchema = envelope([1], z.object({
  releasePublicationId: z.uuidv7(),
  attemptId: z.uuidv7(),
  changed: z.boolean(),
}));

export const retryPublication = Effect.fn('ops-cli.workshop.retry-publication')(function* (client: OperatorClient, input: Readonly<{
  publicationId: string;
  clientRequestId: string;
}>) {
  return (yield* awaitPort(client.json({
    method: 'POST',
    path: `/workshop/api/review/publications/${segment(input.publicationId)}/attempts`,
    body: { schemaVersion: 1, data: { clientRequestId: input.clientRequestId } },
    schema: retryResponseSchema,
    statuses: [200, 201],
  }))).data.data;
});

// Workshop Injection also supplies a signed controller edit.

// @daoyuan/editor/authoring/domain workshopAuthoringEntryReadModelSchemaV4, a replacement's
// stored patch. Additions answer the other member of the same union.
const replacementResponseSchema = envelope([4], z.looseObject({
  ...draftEntry, contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  entry: z.looseObject({
    type: z.string(), operation: z.literal('replace'), target: replacementTargetSchema, patch: z.array(z.unknown()).optional(), textPatch: workshopTextPatchSchema.optional(),
  }),
}));
// @daoyuan/editor/authoring/domain `workshopReplacementTargetListSchemaV1`, in the version-1 authoring envelope.
const replacementTargetListResponseSchema = envelope([1], z.looseObject({
  ownerId: z.string(), ownerVersion: z.string(),
  entries: z.array(z.looseObject({ entryId: z.string(), kind: z.string(), label: z.string() })),
}));
// @daoyuan/editor/domain/entry-mutations `createdDraftEntrySchemaV1`, in the version-1 authoring envelope.
const createdEntryResponseSchema = envelope([1], draftChange.extend({ entryId: z.string() }));
export type DraftReplacement = z.infer<typeof replacementResponseSchema>['data'];

export const readDraftReplacement = Effect.fn('ops-cli.workshop.read-draft-replacement')(function* (client: OperatorClient, draftId: string, entryId: string): Effect.fn.Return<DraftReplacement, unknown> {
  return (yield* awaitPort(client.json({
    path: `${draftPath(draftId)}/entries/${segment(entryId)}`,
    schema: replacementResponseSchema,
  }))).data.data;
});

/** The entries one exact owner version offers as replacement targets. */
export const readReplacementTargets = Effect.fn('ops-cli.workshop.read-replacement-targets')(function* (client: OperatorClient, owner: Readonly<{
  ownerId: string; ownerVersion: string;
}>) {
  return (yield* awaitPort(client.json({
    path: `/workshop/api/authoring/entry-targets?${new URLSearchParams(owner).toString()}`,
    schema: replacementTargetListResponseSchema,
  }))).data.data;
});

type ReplacementCommand = Readonly<{
  expectedRevision: number; ownerVersion: string;
  entry: Readonly<Pick<DraftReplacement['entry'], 'operation' | 'type' | 'target'> & WorkshopEntryEdits>;
}>;

export const createDraftReplacement = Effect.fn('ops-cli.workshop.create-draft-replacement')(function* (client: OperatorClient, draftId: string, command: ReplacementCommand) {
  return (yield* awaitPort(client.json({
    method: 'POST', path: `${draftPath(draftId)}/entries`,
    body: { schemaVersion: 3, data: { ...command, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } },
    schema: createdEntryResponseSchema, statuses: [200, 201],
  }))).data.data;
});

export const updateDraftReplacement = Effect.fn('ops-cli.workshop.update-draft-replacement')(function* (client: OperatorClient, draftId: string, entryId: string, command: ReplacementCommand) {
  return (yield* awaitPort(client.json({
    method: 'PUT', path: `${draftPath(draftId)}/entries/${segment(entryId)}`,
    body: { schemaVersion: 3, data: { ...command, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } },
    schema: savedDraftResponseSchema,
  }))).data.data;
});
