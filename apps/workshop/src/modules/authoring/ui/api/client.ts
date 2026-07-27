'use client';

import { upload } from '@vercel/blob/client';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  attachedNormalizedImageSchemaV2,
  begunImageUploadSchemaV2,
  normalizedImageUploadSchemaV2,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  workshopSourceImageDeclarationSchema,
  workshopSourceImageMetadataSchema,
  type AttachedNormalizedImageV2,
  type NormalizedImageUploadV2,
  type WorkshopImageUploadPurpose,
} from '@/modules/assets/domain';
import {
  createdDraftEntrySchemaV1,
  createdNextVersionDraftSchemaV1,
  createdPackageDraftSchemaV1,
  createdPortraitVariantSchemaV1,
  deletedDraftAssetSchemaV1,
  deletedUnpublishedPackageSchemaV1,
  renamedDraftAssetSchemaV1,
  savedAuthoringDraftSchemaV1,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringDraftDiffTransportSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopDraftResolutionPreviewSchemaV1,
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  workshopAuthoringValidationFindingsPageSchemaV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringDashboardV1,
  type WorkshopAuthoringDraftDiffTransportV1,
  type WorkshopAuthoringEditorBasicV1,
  type WorkshopAuthoringEditorReadModelV1,
  type WorkshopAuthoringEditorRelationsV1,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
  type WorkshopAuthoringReadmeReadModelV1,
  type WorkshopDraftResolutionPreviewV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
  type WorkshopAuthoringValidationFindingsPageV1,
} from '@/modules/authoring/domain';
import type { DraftEntryV1 } from '@/modules/content/domain';
import {
  registryTargetsResponseEnvelopeSchemaV1,
  registryTargetsApiPath,
  type RegistryTargetV1,
} from '@/modules/registry/domain';
import {
  authorRejectedRevisionTransportResponseSchemaV1,
  authorSubmissionRejectionTransportResponseSchemaV1,
  type AuthorRejectedRevisionTransportV1,
  type AuthorSubmissionRejectionTransportV1,
} from '@/modules/review/domain';
import {
  workshopAuthorSubmitDraftTransportResponseSchemaV1,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  type WorkshopAuthorSubmitDraftOutcomeTransportV1,
  type WorkshopAuthorValidationRunTransportV1,
} from '@/modules/validation/domain';

import {
  parseRetryAfterMilliseconds,
  WorkshopDataError,
} from '@/modules/client-data';
import {
  DraftMutationRequestError,
  DraftRevisionConflictError,
  type DraftSectionSaveResult,
} from '../state';

const envelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.unknown(),
});

const errorEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

export class WorkshopAuthoringApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopAuthoringApiError';
  }
}

function encoded(value: string): string {
  return encodeURIComponent(value);
}

function draftPath(draftId: string, suffix = ''): string {
  return `/workshop/api/drafts/${encoded(draftId)}${suffix}`;
}

function styleName(path: string): string {
  if (!path.startsWith('assets/') || path.slice('assets/'.length).includes('/')) {
    throw new TypeError('Expected a canonical Workshop CSS path');
  }
  return path.slice('assets/'.length);
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

async function readJson(response: Response, uncertain: boolean): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new DraftMutationRequestError('服务器返回了无法识别的响应', uncertain);
  }
}

async function requestData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
): Promise<Value> {
  const mutating = Boolean(init?.method && init.method !== 'GET');
  let response: Response;
  try {
    response = await fetch(pathname, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    });
  } catch {
    if (!mutating) {
      throw new WorkshopDataError('network', '网络连接中断，请稍后重试');
    }
    throw new DraftMutationRequestError('网络连接中断，正在确认保存结果', true);
  }
  let body: unknown;
  try {
    body = await readJson(response, mutating);
  } catch (error) {
    if (!mutating && error instanceof DraftMutationRequestError) {
      if (!response.ok) {
        throw new WorkshopDataError(
          'http',
          'Workshop 服务暂时不可用',
          response.status,
          'SERVICE_UNAVAILABLE',
          parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        );
      }
      throw new WorkshopDataError(
        'decode',
        '服务器返回了无法识别的 Workshop 数据',
        response.status,
      );
    }
    throw error;
  }
  if (!response.ok) {
    const error = errorEnvelopeSchema.safeParse(body);
    const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
    const message = error.success ? error.data.data.message : 'Workshop 服务暂时不可用';
    if (!mutating) {
      throw new WorkshopDataError(
        'http',
        message,
        response.status,
        code,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      );
    }
    if (
      response.status === 409
      && (code === 'DRAFT_REVISION_CONFLICT' || code === 'VALIDATION_RUN_STALE')
    ) {
      throw new DraftRevisionConflictError(message);
    }
    if (mutating && response.status >= 500) {
      throw new DraftMutationRequestError(message, true);
    }
    throw new WorkshopAuthoringApiError(response.status, code, message);
  }
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) {
    if (!mutating) {
      throw new WorkshopDataError(
        'decode',
        '服务器返回了不兼容的 Workshop 数据',
        response.status,
      );
    }
    throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true);
  }
  const parsed = schema.safeParse(envelope.data.data);
  if (!parsed.success) {
    if (!mutating) {
      throw new WorkshopDataError(
        'decode',
        '服务器返回了不兼容的 Workshop 数据',
        response.status,
      );
    }
    throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true);
  }
  return parsed.data;
}

async function requestEnvelope<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
  acceptedOutcomeStatuses: readonly number[] = [],
): Promise<Value> {
  const mutating = Boolean(init?.method && init.method !== 'GET');
  let response: Response;
  try {
    response = await fetch(pathname, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    });
  } catch {
    if (!mutating) {
      throw new WorkshopDataError('network', '网络连接中断，请稍后重试');
    }
    throw new DraftMutationRequestError('网络连接中断，正在确认保存结果', true);
  }
  let body: unknown;
  try {
    body = await readJson(response, mutating);
  } catch (error) {
    if (!mutating && error instanceof DraftMutationRequestError) {
      if (
        !response.ok
        && !acceptedOutcomeStatuses.includes(response.status)
      ) {
        throw new WorkshopDataError(
          'http',
          'Workshop 服务暂时不可用',
          response.status,
          'SERVICE_UNAVAILABLE',
          parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        );
      }
      throw new WorkshopDataError(
        'decode',
        '服务器返回了无法识别的 Workshop 数据',
        response.status,
      );
    }
    throw error;
  }
  if (!response.ok && !acceptedOutcomeStatuses.includes(response.status)) {
    const error = errorEnvelopeSchema.safeParse(body);
    const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
    const message = error.success ? error.data.data.message : 'Workshop 服务暂时不可用';
    if (!mutating) {
      throw new WorkshopDataError(
        'http',
        message,
        response.status,
        code,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      );
    }
    if (response.status === 409 && code === 'DRAFT_REVISION_CONFLICT') {
      throw new DraftRevisionConflictError(message);
    }
    if (mutating && response.status >= 500) {
      throw new DraftMutationRequestError(message, true);
    }
    throw new WorkshopAuthoringApiError(response.status, code, message);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    if (!mutating) {
      throw new WorkshopDataError(
        'decode',
        '服务器返回了不兼容的 Workshop 数据',
        response.status,
      );
    }
    throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true);
  }
  return parsed.data;
}

export function getAuthoringDashboard(): Promise<WorkshopAuthoringDashboardV1> {
  return requestData(
    '/workshop/api/authoring/dashboard',
    workshopAuthoringDashboardSchemaV1,
  );
}

export async function createWorkshopPackage(input: Readonly<{
  type: 'mod' | 'dlc';
  displayName: string;
  slug: string;
}>) {
  return requestData(
    `/workshop/api/authoring/${input.type === 'mod' ? 'mods' : 'dlcs'}`,
    createdPackageDraftSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { displayName: input.displayName, slug: input.slug },
    }),
  );
}

export async function createNextVersionDraft(packageRecordId: string) {
  return requestData(
    `/workshop/api/authoring/packages/${encoded(packageRecordId)}/next-version`,
    createdNextVersionDraftSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { packageRecordId },
    }),
  );
}

export async function getSubmissionRejection(
  submissionId: string,
): Promise<AuthorSubmissionRejectionTransportV1> {
  const response = await requestEnvelope(
    `/workshop/api/submissions/${encoded(submissionId)}/rejection`,
    authorSubmissionRejectionTransportResponseSchemaV1,
  );
  return response.data;
}

export async function createRejectedRevision(
  submissionId: string,
  revisionCasToken: string,
): Promise<AuthorRejectedRevisionTransportV1> {
  const response = await requestEnvelope(
    `/workshop/api/authoring/submissions/${encoded(submissionId)}/revision`,
    authorRejectedRevisionTransportResponseSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { submissionId, revisionCasToken },
    }),
  );
  return response.data;
}

export async function deleteUnpublishedPackage(packageRecordId: string) {
  return requestData(
    `/workshop/api/authoring/packages/${encoded(packageRecordId)}`,
    deletedUnpublishedPackageSchemaV1,
    jsonRequest('DELETE', {
      schemaVersion: 1,
      data: { packageRecordId },
    }),
  );
}

export function getEditorShell(draftId: string): Promise<WorkshopAuthoringEditorReadModelV1> {
  return requestData(draftPath(draftId, '/editor'), workshopAuthoringEditorReadModelSchemaV1);
}

export function getBasicSection(draftId: string): Promise<WorkshopAuthoringEditorBasicV1> {
  return requestData(draftPath(draftId, '/basic'), workshopAuthoringEditorBasicSchemaV1);
}

export async function saveBasicSection(
  draftId: string,
  expectedRevision: number,
  value: Pick<WorkshopAuthoringEditorBasicV1, 'version' | 'displayName' | 'summary'>,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/basic'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { draftId, expectedRevision, ...value },
    }),
  );
}

export function getRelationsSection(
  draftId: string,
): Promise<WorkshopAuthoringEditorRelationsV1> {
  return requestData(
    draftPath(draftId, '/relations'),
    workshopAuthoringEditorRelationsSchemaV1,
  );
}

export function getDraftResolutionPreview(
  draftId: string,
): Promise<WorkshopDraftResolutionPreviewV1> {
  return requestData(
    draftPath(draftId, '/resolution-preview'),
    workshopDraftResolutionPreviewSchemaV1,
  );
}

export function getDraftDiff(
  draftId: string,
): Promise<WorkshopAuthoringDraftDiffTransportV1> {
  return requestData(
    draftPath(draftId, '/diff'),
    workshopAuthoringDraftDiffTransportSchemaV1,
  );
}

export async function saveRelationsSection(
  draftId: string,
  expectedRevision: number,
  value: Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/relations'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { draftId, expectedRevision, ...value },
    }),
  );
}

export function getEntryList(draftId: string): Promise<WorkshopAuthoringEntryListV1> {
  return requestData(draftPath(draftId, '/entries'), workshopAuthoringEntryListSchemaV1);
}

export function getEntry(
  draftId: string,
  entryId: string,
): Promise<WorkshopAuthoringEntryReadModelV1> {
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    workshopAuthoringEntryReadModelSchemaV1,
  );
}

export async function createEntry(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  type: 'worldbook' | 'character' | 'regex';
  label: string;
}>) {
  return requestData(
    draftPath(input.draftId, '/entries'),
    createdDraftEntrySchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export async function updateEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  entry: DraftEntryV1;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data: input }),
  );
}

export async function deleteEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data: input }),
  );
}

export async function convertEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  targetType: 'worldbook' | 'character';
  displayName?: string;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}/conversion`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export async function reorderEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  worldbookOrder: readonly string[];
  regexOrder: readonly string[];
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, '/entry-order'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data: input }),
  );
}

export async function createPortraitVariant(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  label: string;
}>) {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}/portrait-variants`),
    createdPortraitVariantSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export async function deletePortraitVariant(input: Readonly<{
  draftId: string;
  entryId: string;
  variantId: string;
  expectedRevision: number;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(
      input.draftId,
      `/entries/${encoded(input.entryId)}/portrait-variants/${encoded(input.variantId)}`,
    ),
    savedAuthoringDraftSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data: input }),
  );
}

export function getReadmeSection(draftId: string): Promise<WorkshopAuthoringReadmeReadModelV1> {
  return requestData(draftPath(draftId, '/readme'), workshopAuthoringReadmeReadModelSchemaV1);
}

export async function saveReadmeSection(
  draftId: string,
  expectedRevision: number,
  readme: string | null,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/readme'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { draftId, expectedRevision, readme },
    }),
  );
}

export function getStyleList(draftId: string): Promise<WorkshopAuthoringStyleListV1> {
  return requestData(draftPath(draftId, '/styles'), workshopAuthoringStyleListSchemaV1);
}

export function getStyle(draftId: string, path: string): Promise<WorkshopAuthoringStyleReadModelV1> {
  return requestData(
    draftPath(draftId, `/styles/${encoded(styleName(path))}`),
    workshopAuthoringStyleReadModelSchemaV1,
  );
}

export async function createStyle(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  path: string;
  content: string;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, '/styles'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export async function updateStyle(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  path: string;
  content: string;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/styles/${encoded(styleName(input.path))}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data: input }),
  );
}

export async function deleteStyle(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  path: string;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/styles/${encoded(styleName(input.path))}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data: input }),
  );
}

export async function reorderStyles(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  styleOrder: readonly string[];
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, '/style-order'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data: input }),
  );
}

export function getAssets(draftId: string): Promise<WorkshopAuthoringAssetsReadModelV1> {
  return requestData(draftPath(draftId, '/assets'), workshopAuthoringAssetsReadModelSchemaV1);
}

export async function renameAsset(input: Readonly<{
  draftId: string;
  assetId: string;
  expectedRevision: number;
  path: string;
}>) {
  return requestData(
    draftPath(input.draftId, `/assets/${encoded(input.assetId)}`),
    renamedDraftAssetSchemaV1,
    jsonRequest('PATCH', { schemaVersion: 1, data: input }),
  );
}

export async function deleteAsset(input: Readonly<{
  draftId: string;
  assetId: string;
  expectedRevision: number;
}>) {
  return requestData(
    draftPath(input.draftId, `/assets/${encoded(input.assetId)}`),
    deletedDraftAssetSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data: input }),
  );
}

export async function deleteCover(input: Readonly<{
  draftId: string;
  assetId: string;
  expectedRevision: number;
}>) {
  return requestData(
    draftPath(input.draftId, '/cover'),
    deletedDraftAssetSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data: input }),
  );
}

async function validateSourceImageBeforeUpload(file: File): Promise<void> {
  const declaration = workshopSourceImageDeclarationSchema.safeParse({
    byteLength: file.size,
    mimeType: file.type,
  });
  if (!declaration.success) {
    if (file.size <= 0) throw new TypeError('图片文件不能为空。');
    if (file.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
      throw new TypeError('图片文件不能超过 10 MiB。');
    }
    throw new TypeError('仅支持 JPEG、PNG 或 WebP 图片。');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new TypeError('无法读取图片尺寸，请选择有效的 JPEG、PNG 或 WebP 图片。');
  }
  try {
    const metadata = workshopSourceImageMetadataSchema.safeParse({
      ...declaration.data,
      width: bitmap.width,
      height: bitmap.height,
    });
    if (metadata.success) return;
    if (
      bitmap.width > WORKSHOP_SOURCE_IMAGE_MAX_EDGE
      || bitmap.height > WORKSHOP_SOURCE_IMAGE_MAX_EDGE
    ) {
      throw new TypeError(
        `图片宽高不能超过 ${WORKSHOP_SOURCE_IMAGE_MAX_EDGE} 像素。`,
      );
    }
    if (bitmap.width * bitmap.height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
      throw new TypeError(
        `图片总像素不能超过 ${WORKSHOP_SOURCE_IMAGE_MAX_PIXELS}。`,
      );
    }
    throw new TypeError('图片尺寸元数据不符合上传要求。');
  } finally {
    bitmap.close();
  }
}

export async function uploadAndAttachImage(input: Readonly<{
  file: File;
  draftId: string;
  expectedRevision: number;
  purpose: WorkshopImageUploadPurpose;
  operation:
    | Readonly<{ kind: 'create'; label: string; path: string }>
    | Readonly<{ kind: 'replace'; assetId: string }>;
  onProgress?: (percentage: number) => void;
}>): Promise<Readonly<{
  normalized: NormalizedImageUploadV2['data'];
  attached: AttachedNormalizedImageV2['data'];
}>> {
  await validateSourceImageBeforeUpload(input.file);
  const clientRequestId = uuidV7();
  const begun = await requestEnvelope(
    '/workshop/api/assets/upload-intents',
    begunImageUploadSchemaV2,
    jsonRequest('POST', {
      schemaVersion: 2,
      data: {
        draftId: input.draftId,
        clientRequestId,
        declaredByteLength: input.file.size,
        purpose: input.purpose,
      },
    }),
  );
  await upload(begun.data.serverChosenUploadPathname, input.file, {
    access: 'private',
    contentType: input.file.type,
    handleUploadUrl: '/workshop/api/assets/uploads',
    clientPayload: begun.data.uploadIntentId,
    multipart: false,
    onUploadProgress: ({ percentage }) => input.onProgress?.(percentage),
  });
  const normalized = await requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/normalize`,
    normalizedImageUploadSchemaV2,
    jsonRequest('POST', {
      schemaVersion: 2,
      data: { uploadIntentId: begun.data.uploadIntentId },
    }),
  );
  const attached = await requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/attach`,
    attachedNormalizedImageSchemaV2,
    jsonRequest('POST', {
      schemaVersion: 2,
      data: {
        draftId: input.draftId,
        uploadIntentId: begun.data.uploadIntentId,
        expectedRevision: input.expectedRevision,
        operation: input.operation,
      },
    }),
  );
  return { normalized: normalized.data, attached: attached.data };
}

export function draftAssetPreviewPath(draftId: string, assetId: string): string {
  return draftPath(draftId, `/assets/${encoded(assetId)}/preview`);
}

export async function searchRegistryTargets(query: string): Promise<readonly RegistryTargetV1[]> {
  const search = new URLSearchParams({ query: query.normalize('NFC').trim() });
  const response = await requestEnvelope(
    `${registryTargetsApiPath()}?${search.toString()}`,
    registryTargetsResponseEnvelopeSchemaV1,
  );
  return response.data.targets;
}

export async function startValidation(
  draftId: string,
  expectedRevision: number,
): Promise<WorkshopAuthorValidationRunTransportV1> {
  const response = await requestEnvelope(
    draftPath(draftId, '/validation-runs'),
    workshopAuthorValidationRunTransportResponseSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { draftId, expectedRevision },
    }),
  );
  return response.data;
}

export async function getValidationRun(
  validationRunId: string,
): Promise<WorkshopAuthorValidationRunTransportV1> {
  const response = await requestEnvelope(
    `/workshop/api/validation-runs/${encoded(validationRunId)}`,
    workshopAuthorValidationRunTransportResponseSchemaV1,
  );
  return response.data;
}

export function getValidationFindings(
  draftId: string,
  offset = 0,
): Promise<WorkshopAuthoringValidationFindingsPageV1> {
  return requestData(
    `${draftPath(draftId, '/validation-findings')}?offset=${offset}`,
    workshopAuthoringValidationFindingsPageSchemaV1,
  );
}

export async function submitDraft(
  draftId: string,
  expectedRevision: number,
): Promise<WorkshopAuthorSubmitDraftOutcomeTransportV1> {
  const response = await requestEnvelope(
    draftPath(draftId, '/submissions'),
    workshopAuthorSubmitDraftTransportResponseSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { draftId, expectedRevision },
    }),
    [422, 503],
  );
  return response.data;
}
