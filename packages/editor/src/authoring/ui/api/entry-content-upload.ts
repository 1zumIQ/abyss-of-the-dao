'use client';
import { v7 as uuidV7 } from 'uuid';

import { cancelledImageUploadSchemaV1 } from '@daoyuan/domain/assets';
import {
  attachedEntryContentSchemaV1,
  begunEntryContentUploadSchemaV1,
  uploadedEntryContentSchemaV1,
  type AttachedEntryContentV1,
  type UploadedEntryContentV1,
  type WorkshopEntryContentResourceKind,
} from '@daoyuan/domain/assets/entry-content';
import { WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE } from '@daoyuan/domain/entry-content/resource';
import type { TavernJsonImportEntryCandidateV2 } from '@daoyuan/editor/domain/tavern-json-import';

import { encoded, jsonRequest, requestEnvelope, WorkshopAuthoringApiError } from './request';

const UPLOAD_CANCELLATION_DEADLINE_MS = 1_500;
const BUSY_UPLOAD_ATTEMPTS = 8;
const BUSY_UPLOAD_RETRY_MS = 1_000;
const utf8Encoder = new TextEncoder();

/** A Regex/script resource uploaded for the Draft and ready to attach. */
export type PreparedEntryContent = Readonly<{
  uploadIntentId: string;
  resourceKind: WorkshopEntryContentResourceKind;
  uploaded: UploadedEntryContentV1['data'];
}>;

export type EntryContentImportCandidate = Extract<TavernJsonImportEntryCandidateV2, { type: WorkshopEntryContentResourceKind }>;

/**
 * The native Tavern object of one parsed candidate, the upload body the server
 * prepares again with the same importer.
 */
export function entryContentNativeJson(candidate: EntryContentImportCandidate): string {
  return JSON.stringify(candidate.type === 'regex'
    ? { ...candidate.content, ...(candidate.sourceId ? { id: candidate.sourceId } : {}) }
    : { type: 'script', ...candidate.content });
}

export async function cancelEntryContentUpload(uploadIntentId: string): Promise<void> {
  await requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(uploadIntentId)}/cancel`,
    cancelledImageUploadSchemaV1,
    {
      ...jsonRequest('POST', { schemaVersion: 1, data: {} }),
      keepalive: true,
      signal: AbortSignal.timeout(UPLOAD_CANCELLATION_DEADLINE_MS),
    },
  );
}

type EntryContentUploadInput = Readonly<{
  draftId: string;
  resourceKind: WorkshopEntryContentResourceKind;
  nativeJson: string;
}>;

/**
 * Reserves and uploads one native entry; the Draft does not change until it is
 * attached. An equal object still being stored (an identical entry of the same
 * import) or deleted (a resource just replaced) settles within seconds, so the
 * upload is repeated under a new intent until it reuses or stores the bytes.
 */
export async function prepareEntryContent(input: EntryContentUploadInput): Promise<PreparedEntryContent> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await uploadEntryContent(input);
    } catch (error) {
      if (
        attempt === BUSY_UPLOAD_ATTEMPTS
        || !(error instanceof WorkshopAuthoringApiError)
        || error.code !== 'PRIVATE_RESOURCE_BUSY'
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, error.retryAfterMilliseconds ?? BUSY_UPLOAD_RETRY_MS));
    }
  }
}

async function uploadEntryContent(input: EntryContentUploadInput): Promise<PreparedEntryContent> {
  const body = utf8Encoder.encode(input.nativeJson);
  const begun = await requestEnvelope(
    '/workshop/api/assets/entry-content/upload-intents',
    begunEntryContentUploadSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: {
        draftId: input.draftId,
        clientRequestId: uuidV7(),
        resourceKind: input.resourceKind,
        declaredByteLength: body.byteLength,
      },
    }),
  );
  const { uploadIntentId } = begun.data;
  try {
    const uploaded = await requestEnvelope(
      `/workshop/api/assets/entry-content/upload-intents/${encoded(uploadIntentId)}/content`,
      uploadedEntryContentSchemaV1,
      {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE },
        body,
      },
    );
    return { uploadIntentId, resourceKind: input.resourceKind, uploaded: uploaded.data };
  } catch (error) {
    await cancelEntryContentUpload(uploadIntentId).catch(() => undefined);
    throw error;
  }
}

/** Attaches a prepared resource as a new entry or as an entry's replacement resource. */
export async function attachEntryContent(input: Readonly<{
  prepared: PreparedEntryContent;
  draftId: string;
  expectedRevision: number;
  operation:
    | Readonly<{ kind: 'create'; name: string; enabled: boolean; localId: string | null }>
    | Readonly<{ kind: 'replace'; entryId: string }>;
}>): Promise<AttachedEntryContentV1['data']> {
  try {
    const attached = await requestEnvelope(
      `/workshop/api/assets/entry-content/upload-intents/${encoded(input.prepared.uploadIntentId)}/attach`,
      attachedEntryContentSchemaV1,
      jsonRequest('POST', {
        schemaVersion: 1,
        data: {
          draftId: input.draftId,
          expectedRevision: input.expectedRevision,
          operation: input.operation,
        },
      }),
    );
    return attached.data;
  } catch (error) {
    await cancelEntryContentUpload(input.prepared.uploadIntentId).catch(() => undefined);
    throw error;
  }
}
