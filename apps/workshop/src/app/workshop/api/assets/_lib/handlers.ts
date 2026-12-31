import 'server-only';

import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  attachNormalizedImageBodySchemaV1,
  beginImageUploadCommandCodec,
  cancelImageUploadBodySchemaV1,
  draftAssetPreviewParametersSchema,
  workshopImageUploadIntentIdSchema,
  workshopPrivateImageObjectIdSchema,
  workshopSourceImageMediaTypeSchema,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import type {
  WorkshopImageAttachmentOperations,
} from '@daoyuan/assets/server/attachment-operations';
import type {
  WorkshopImageNormalizationOperations,
  WorkshopImageSourceUpload,
} from '@daoyuan/assets/server/normalization-operations';
import type {
  WorkshopImagePreviewOperations,
} from '@daoyuan/assets/server/preview-operations';
import type {
  WorkshopImageUploadOperations,
} from '@daoyuan/assets/server/upload-operations';
import type {
  WorkshopEntryContentOperations,
  WorkshopEntryContentUpload,
} from '@daoyuan/assets/server/entry-content-operations';
import {
  attachEntryContentBodySchemaV1,
  beginEntryContentUploadCommandCodec,
} from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
} from '@daoyuan/domain/entry-content/resource';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  WORKSHOP_UNTRUSTED_SOURCE_HEADERS,
  WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import * as z from 'zod';
import type { WorkshopHttpFailureReporter } from '@daoyuan/workshop-observability/failure';
import { WorkshopHttpRejection } from '@daoyuan/workshop-observability/failure';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

import {
  WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS,
  projectWorkshopAssetError,
  workshopAssetError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

/** The provider's token becomes a response header, so it is checked here. */
const privatePreviewEtagSchema = z.string().min(1).max(1_024).refine(
  (value) => (
    /^[!#-~]+$/u.test(value)
    || /^"[\u0021\u0023-\u007e]*"$/u.test(value)
  ),
  'Private image ETag must be a strong HTTP entity tag or opaque provider token',
);

const uploadIntentParametersSchema = z.strictObject({
  uploadIntentId: workshopImageUploadIntentIdSchema,
});
const privateObjectParametersSchema = z.strictObject({
  privateObjectId: workshopPrivateImageObjectIdSchema,
});

const PRIVATE_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS,
  ...WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
  ...WORKSHOP_UNTRUSTED_SOURCE_HEADERS,
} satisfies Readonly<Record<string, string>>);

function previewEtagHeader(etag: string): string {
  return etag.startsWith('"') ? etag : `"${etag}"`;
}

/**
 * Streams a private image the preview operations verified against its decoded
 * identity; a read with an unsafe ETag is cancelled and thrown.
 */
const privatePreviewResponse = Effect.fn('workshop.api.private-preview-response')(function* (
  preview: Awaited<ReturnType<WorkshopImagePreviewOperations['getPrivatePreview']>>,
): Effect.fn.Return<Response, unknown> {
  const etag = privatePreviewEtagSchema.safeParse(preview.metadata.etag);
  if (!etag.success) {
    yield* portStep(() => preview.stream.cancel()).pipe(
      // The unsafe ETag is the failure raised below; a failed cleanup cancel has nothing to add.
      Effect.ignore,
    );
    return yield* Effect.fail(etag.error);
  }
  return new Response(preview.stream, {
    headers: {
      ...PRIVATE_PREVIEW_HEADERS,
      'Content-Type': WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      'Content-Length': String(preview.metadata.size),
      ETag: previewEtagHeader(etag.data),
    },
  });
});

type DynamicParameter = Readonly<Record<string, string>>;
type WorkshopAssetHandlerDependencies<Operations> = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  /** The installed Workshop reporter by default. */
  reportFailure?: WorkshopHttpFailureReporter;
  /** Runs once, on the first request that passes the zone, origin and request checks. */
  createOperations: () => Operations;
}>;

/** Composes operations lazily, so rejected requests never resolve provider configuration. */
function lazyOperations<Operations>(
  dependencies: WorkshopAssetHandlerDependencies<Operations>,
): () => Operations {
  let operations: Operations | undefined;
  return () => operations ??= runFailurePhaseSync(
    'runtime_initialization',
    dependencies.createOperations,
  );
}

/** Runs an asset route core; its failures are declared by the asset projection and reported to the area's reporter. */
function respondAssetRoute<Result extends Response | null>(
  dependencies: WorkshopAssetHandlerDependencies<unknown>,
  request: Request,
  operation: string,
  read: () => Promise<Result>,
): Promise<Result | Response> {
  return respondWorkshopRoute('assets', portStep(read), {
    request,
    subsystem: 'assets',
    operation,
    project: projectWorkshopAssetError,
    ...(dependencies.reportFailure === undefined ? {} : { reporter: dependencies.reportFailure }),
  });
}

function readCommand<Command>(
  request: Request,
  schema: z.ZodType<Command>,
): Effect.Effect<Readonly<{ ok: true; command: Command }> | Readonly<{ ok: false; response: Response }>, unknown> {
  if (!hasNoQueryParameters(request)) {
    return Effect.succeed({ ok: false, response: workshopAssetError('INVALID_REQUEST') });
  }
  return Effect.map(parseWorkshopJson(request, schema), (body) => (
    body.ok
      ? { ok: true, command: body.value } as const
      : { ok: false, response: workshopAssetError(body.code) } as const
  ));
}

function disabled(dependencies: WorkshopAssetHandlerDependencies<unknown>): Response | null {
  return isWorkshopZoneEnabled(dependencies.environment)
    ? null
    : workshopAssetError('NOT_FOUND');
}

function guardBrowserMutation(
  request: Request,
  dependencies: WorkshopAssetHandlerDependencies<unknown>,
  operation: string,
): Response | null {
  return rejectWorkshopBrowserMutation(
    request, dependencies.environment, 'assets', operation,
    workshopAssetError,
  );
}

function parseExactContentLength(request: Request): number | null {
  const value = request.headers.get('Content-Length');
  if (value === null || !/^[1-9][0-9]*$/u.test(value)) return null;
  const byteLength = Number(value);
  return Number.isSafeInteger(byteLength) ? byteLength : null;
}

/** Stops reading an upload body that failed; a cancel that also fails has nothing to add to the failure. */
function cancelUpload(reader: ReadableStreamDefaultReader<Uint8Array>, reason: unknown): Effect.Effect<void> {
  return portStep(() => reader.cancel(reason)).pipe(
    // The read already failed or was abandoned; its own failure is the one raised.
    Effect.ignore,
  );
}

/** Reads exactly the declared bytes; a longer body fails as soon as it passes them, and an abort cancels the body with its reason. */
function exactBody(
  body: ReadableStream<Uint8Array>,
  expectedByteLength: number,
  signal: AbortSignal,
): Effect.Effect<Uint8Array, unknown> {
  return Effect.acquireUseRelease(
    Effect.sync(() => body.getReader()),
    (reader) => Effect.gen(function* () {
      const bytes = new Uint8Array(expectedByteLength);
      let offset = 0;
      for (;;) {
        const chunk = yield* portStep(() => reader.read());
        if (chunk.done) break;
        if (offset + chunk.value.byteLength > expectedByteLength) {
          return yield* Effect.fail(new WorkshopImageError(
            'UPLOAD_DECLARED_SIZE_MISMATCH',
            'The image upload body exceeds its declared byte length',
          ));
        }
        bytes.set(chunk.value, offset);
        offset += chunk.value.byteLength;
      }
      if (offset !== expectedByteLength) {
        return yield* Effect.fail(new WorkshopImageError(
          'UPLOAD_DECLARED_SIZE_MISMATCH',
          'The image upload body is shorter than its declared byte length',
        ));
      }
      return bytes;
    }),
    (reader, exit) => Effect.gen(function* () {
      if (Exit.hasInterrupts(exit)) {
        // The cancel starts before the lock is released; a stalled cancel must not hold the abandoned upload open.
        fork(cancelUpload(reader, signal.reason));
      } else if (Exit.isFailure(exit)) {
        yield* cancelUpload(reader, Cause.squash(exit.cause));
      }
      reader.releaseLock();
    }),
  );
}

/** The upload body, read until `signal` aborts the read with its reason. */
function readExactBody(
  request: Request,
  expectedByteLength: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const { body } = request;
  return runPromise(body === null
    ? Effect.fail(new WorkshopImageError(
      'UPLOAD_DECLARED_SIZE_MISMATCH',
      'The image upload body is missing',
    ))
    : exactBody(body, expectedByteLength, signal), { signal });
}

/** A request frame rejected before any byte is read: answered with its response, never reported. */
class WorkshopAssetFramingRejection extends WorkshopHttpRejection {
  constructor(response: Response, options?: ErrorOptions) {
    super(response, options);
    this.message = 'The Workshop asset request frame was rejected';
  }
}

/** The declared bytes of an identity-encoded, length-delimited body no larger than `maximumByteLength`. */
function readBinaryFrameByteLength(request: Request, maximumByteLength: number): number {
  const contentLength = parseExactContentLength(request);
  if (
    contentLength === null
    || request.headers.has('Transfer-Encoding')
    || ![null, 'identity'].includes(request.headers.get('Content-Encoding'))
  ) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('INVALID_REQUEST'));
  }
  if (contentLength > maximumByteLength) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('PAYLOAD_TOO_LARGE'));
  }
  return contentLength;
}

/** Describes the request body as an identity-encoded, length-delimited image source. */
function openRequestImageSource(request: Request): WorkshopImageSourceUpload {
  const contentLength = readBinaryFrameByteLength(request, WORKSHOP_RAW_IMAGE_MAX_BYTES);
  const mediaType = workshopSourceImageMediaTypeSchema.safeParse(
    request.headers.get('Content-Type'),
  );
  if (!mediaType.success) {
    throw new WorkshopAssetFramingRejection(
      workshopAssetError('UNSUPPORTED_MEDIA_TYPE'),
    );
  }
  return Object.freeze({
    byteLength: contentLength,
    mediaType: mediaType.data,
    readBytes: signal => readExactBody(request, contentLength, signal),
  });
}

export function createWorkshopAssetUploadHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImageUploadOperations>,
) {
  const operations = lazyOperations(dependencies);
  function beginUpload(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'begin_upload');
      if (denied) return denied;
      const parsed = yield* readCommand(request, beginImageUploadCommandCodec.decodedSchema);
      if (!parsed.ok) return parsed.response;
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'begin_upload', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().beginUpload(
          request,
          parsed.command.data,
          dependencies.environment,
        ));
        return workshopValidatedBrowserJsonResponse(result, {
          status: 201,
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  }
  return Object.freeze({ beginUpload });
}

export function createWorkshopAssetNormalizationHttpHandler(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImageNormalizationOperations>,
) {
  const operations = lazyOperations(dependencies);
  return function normalizeUpload(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'normalize_upload');
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(
        params,
        uploadIntentParametersSchema,
      );
      if (!parameters) return workshopAssetError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopAssetError('INVALID_REQUEST');
      }
      const command = { uploadIntentId: parameters.uploadIntentId };
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'normalize_upload', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().normalizeUpload(
          request,
          command,
          () => openRequestImageSource(request),
          dependencies.environment,
        ));
        return workshopValidatedBrowserJsonResponse(result, {
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  };
}

export function createWorkshopAssetAttachmentHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImageAttachmentOperations>,
) {
  const operations = lazyOperations(dependencies);
  function attachImage(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'attach_image');
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(
        params,
        uploadIntentParametersSchema,
      );
      if (!parameters) return workshopAssetError('NOT_FOUND');
      const { uploadIntentId } = parameters;
      const parsed = yield* readCommand(
        request,
        attachNormalizedImageBodySchemaV1,
      );
      if (!parsed.ok) return parsed.response;
      const command = { ...parsed.command.data, uploadIntentId };
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'attach_image', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().attachImage(
          request,
          command,
          dependencies.environment,
        ));
        return workshopValidatedBrowserJsonResponse(result, {
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  }

  function cancelUpload(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'cancel_upload');
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, uploadIntentParametersSchema);
      if (!parameters) return workshopAssetError('NOT_FOUND');
      const parsed = yield* readCommand(request, cancelImageUploadBodySchemaV1);
      if (!parsed.ok) return parsed.response;
      const command = { ...parsed.command.data, ...parameters };
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'cancel_upload', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().cancelUpload(
          request,
          command,
          dependencies.environment,
        ));
        return workshopValidatedBrowserJsonResponse(result, {
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  }

  return Object.freeze({ attachImage, cancelUpload });
}

export function createWorkshopAssetPreviewHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImagePreviewOperations>,
) {
  const operations = lazyOperations(dependencies);
  function getPrivatePreview(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      if (!hasNoQueryParameters(request)) {
        return workshopAssetError('INVALID_REQUEST');
      }
      const parameters = yield* readWorkshopRouteParameters(
        params,
        privateObjectParametersSchema,
      );
      if (!parameters) return workshopAssetError('NOT_FOUND');
      const { privateObjectId } = parameters;
      const command = { privateObjectId };
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'get_private_preview', () => runPromise(Effect.gen(function* () {
        const preview = yield* portStep(() => operations().getPrivatePreview(
          request,
          command,
          dependencies.environment,
        ));
        return yield* privatePreviewResponse(preview);
      }))));
    }));
  }

  function getDraftAssetPreview(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      if (
        request.method !== 'GET'
        || !hasNoQueryParameters(request)
        || !hasNoRequestBody(request)
      ) {
        return workshopAssetError('INVALID_REQUEST');
      }
      const parameters = yield* readWorkshopRouteParameters(params, draftAssetPreviewParametersSchema);
      if (!parameters) return workshopAssetError('NOT_FOUND');
      const command = parameters;
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'get_draft_asset_preview', () => runPromise(Effect.gen(function* () {
        const preview = yield* portStep(() => operations().getDraftAssetPreview(
          request,
          command,
          dependencies.environment,
        ));
        return yield* privatePreviewResponse(preview);
      }))));
    }));
  }

  return Object.freeze({ getDraftAssetPreview, getPrivatePreview });
}

/** Describes the request body as an identity-encoded, length-delimited JSON resource. */
function openRequestEntryContent(request: Request): WorkshopEntryContentUpload {
  const contentLength = readBinaryFrameByteLength(request, WORKSHOP_ENTRY_CONTENT_MAX_BYTES);
  const mediaType = request.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('UNSUPPORTED_MEDIA_TYPE'));
  }
  return Object.freeze({
    byteLength: contentLength,
    readBytes: signal => readExactBody(request, contentLength, signal),
  });
}

/** Regex/script resource upload: begin an intent, PUT one native object, attach it to an entry. */
export function createWorkshopEntryContentHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopEntryContentOperations>,
) {
  const operations = lazyOperations(dependencies);

  function beginUpload(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'begin_entry_content_upload');
      if (denied) return denied;
      const parsed = yield* readCommand(request, beginEntryContentUploadCommandCodec.decodedSchema);
      if (!parsed.ok) return parsed.response;
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'begin_entry_content_upload', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().beginUpload(request, parsed.command.data, dependencies.environment));
        return workshopValidatedBrowserJsonResponse(result, {
          status: 201,
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  }

  function uploadContent(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'upload_entry_content');
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, uploadIntentParametersSchema);
      if (!parameters) return workshopAssetError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) return workshopAssetError('INVALID_REQUEST');
      const command = { uploadIntentId: parameters.uploadIntentId };
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'upload_entry_content', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().uploadContent(
          request,
          command,
          () => openRequestEntryContent(request),
          dependencies.environment,
        ));
        return workshopValidatedBrowserJsonResponse(result, {
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  }

  function attachContent(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled(dependencies);
      if (unavailable) return unavailable;
      const denied = guardBrowserMutation(request, dependencies, 'attach_entry_content');
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, uploadIntentParametersSchema);
      if (!parameters) return workshopAssetError('NOT_FOUND');
      const parsed = yield* readCommand(request, attachEntryContentBodySchemaV1);
      if (!parsed.ok) return parsed.response;
      const command = { ...parsed.command.data, ...parameters };
      return yield* portStep(() => respondAssetRoute(dependencies, request, 'attach_entry_content', () => runPromise(Effect.gen(function* () {
        const result = yield* portStep(() => operations().attachContent(request, command, dependencies.environment));
        return workshopValidatedBrowserJsonResponse(result, {
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        });
      }))));
    }));
  }

  return Object.freeze({ attachContent, beginUpload, uploadContent });
}
