'use client';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import { v7 as uuidV7 } from 'uuid';

import {
  attachedEntryContentSchemaV1,
  begunEntryContentUploadSchemaV1,
  uploadedEntryContentSchemaV1,
  type AttachedEntryContentV1,
  type UploadedEntryContentV1,
  type WorkshopEntryContentResourceKind,
} from '@daoyuan/domain/assets/entry-content';
import { WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE } from '@daoyuan/domain/entry-content/resource';
import type { EditorImportCandidate } from '@daoyuan/editor/domain/kinds';

import { encoded, jsonRequest, requestEnvelope, WorkshopAuthoringApiError } from './request';
import { runRequest, type RequestTiming } from './request-deadline';
import { cancelUploadIntent, releaseFailedIntent } from './upload-intent';
import { portStep } from '@daoyuan/effect-kit/ports';

const BUSY_UPLOAD_ATTEMPTS = 8;
const BUSY_UPLOAD_RETRY_MS = 1_000;
const utf8Encoder = new TextEncoder();

/** A Regex/script resource uploaded for the Draft and ready to attach. */
export type PreparedEntryContent = Readonly<{
  uploadIntentId: string;
  resourceKind: WorkshopEntryContentResourceKind;
  uploaded: UploadedEntryContentV1['data'];
}>;

export type EntryContentImportCandidate = Extract<EditorImportCandidate, { type: WorkshopEntryContentResourceKind }>;

/**
 * The native Tavern object of one parsed candidate, the upload body the server
 * prepares again with the same importer.
 */
export function entryContentNativeJson(candidate: EntryContentImportCandidate): string {
  return JSON.stringify(candidate.type === 'regex'
    ? { ...candidate.content, ...(candidate.sourceId ? { id: candidate.sourceId } : {}) }
    : { type: 'script', ...candidate.content });
}

export function cancelEntryContentUpload(uploadIntentId: string, timing: RequestTiming = {}): Promise<void> {
  return runRequest(cancelUploadIntent(uploadIntentId), timing);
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
export function prepareEntryContent(
  input: EntryContentUploadInput,
  timing: RequestTiming = {},
): Promise<PreparedEntryContent> {
  return runRequest(prepareEntryContentEffect(input), timing);
}

function isResourceBusy(error: unknown): error is WorkshopAuthoringApiError {
  return error instanceof WorkshopAuthoringApiError && error.code === 'PRIVATE_RESOURCE_BUSY';
}

/** Up to eight uploads, each after the delay the busy answer asked for. */
const busyUploadRetry = Schedule.recurs(BUSY_UPLOAD_ATTEMPTS - 1).pipe(
  Schedule.setInputType<unknown>(),
  Schedule.modifyDelay(({ input }) => Effect.succeed(
    isResourceBusy(input) ? input.retryAfterMilliseconds ?? BUSY_UPLOAD_RETRY_MS : BUSY_UPLOAD_RETRY_MS,
  )),
);

const prepareEntryContentEffect = Effect.fn('authoring.prepare-entry-content')(function* (
  input: EntryContentUploadInput,
) {
  return yield* uploadEntryContent(input).pipe(
    Effect.retry({ schedule: busyUploadRetry, while: isResourceBusy }),
  );
});

const uploadEntryContent = Effect.fn('authoring.upload-entry-content')(function* (input: EntryContentUploadInput) {
  const body = utf8Encoder.encode(input.nativeJson);
  const begun = yield* portStep(() => requestEnvelope(
    '/workshop/api/assets/entry-content/upload-intents',
    begunEntryContentUploadSchemaV1,
    { subsystem: 'assets', operation: 'begin_entry_content_upload' },
    jsonRequest('POST', {
      schemaVersion: 1,
      data: {
        draftId: input.draftId,
        clientRequestId: uuidV7(),
        resourceKind: input.resourceKind,
        declaredByteLength: body.byteLength,
      },
    }),
  ));
  const { uploadIntentId } = begun.data;
  const uploaded = yield* portStep(() => requestEnvelope(
      `/workshop/api/assets/entry-content/upload-intents/${encoded(uploadIntentId)}/content`,
      uploadedEntryContentSchemaV1,
      { subsystem: 'assets', operation: 'upload_entry_content' },
      {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE },
        body,
      },
  )).pipe(Effect.tapError(() => releaseFailedIntent(uploadIntentId)));
  const prepared: PreparedEntryContent = { uploadIntentId, resourceKind: input.resourceKind, uploaded: uploaded.data };
  return prepared;
});

/** Attaches a prepared resource as a new entry or as an entry's replacement resource. */
export function attachEntryContent(input: Readonly<{
  prepared: PreparedEntryContent;
  draftId: string;
  expectedRevision: number;
  operation:
    | Readonly<{ kind: 'create'; name: string; enabled: boolean; localId: string | null }>
    | Readonly<{ kind: 'replace'; entryId: string }>;
}>, timing: RequestTiming = {}): Promise<AttachedEntryContentV1['data']> {
  return runRequest(portStep(() => requestEnvelope(
      `/workshop/api/assets/entry-content/upload-intents/${encoded(input.prepared.uploadIntentId)}/attach`,
      attachedEntryContentSchemaV1,
      { subsystem: 'assets', operation: 'attach_entry_content' },
      jsonRequest('POST', {
        schemaVersion: 1,
        data: {
          draftId: input.draftId,
          expectedRevision: input.expectedRevision,
          operation: input.operation,
        },
      }),
  )).pipe(
    Effect.map((attached) => attached.data),
    Effect.tapError(() => releaseFailedIntent(input.prepared.uploadIntentId)),
  ), timing);
}
