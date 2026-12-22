'use client';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { requestFailureStage, type RequestFailureReason, type RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { reportWikiClientFailure } from '@daoyuan/wiki-observability/client';

import type { VersionKey } from '@daoyuan/content/versioning';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import {
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  WIKI_CATALOG_RESPONSE_MAX_BYTES,
} from '@/shared/catalog/projection-contracts';

const UTF8_ENCODER = new TextEncoder();

export type WikiCatalogDataErrorReason =
  | RequestFailureReason
  /** The response exceeds the browser's byte budget. */
  | 'response-too-large'
  /** The response belongs to another catalog version or revision. */
  | 'identity-mismatch';

/** What a failed read means to the reader: recovery and copy depend on it. */
export type WikiCatalogDataErrorKind = 'decode' | 'http' | 'identity' | 'network';

const REASON_KINDS: Readonly<Record<WikiCatalogDataErrorReason, WikiCatalogDataErrorKind>> = {
  'request-failed': 'network',
  'response-interrupted': 'network',
  'http-status': 'http',
  'response-not-json': 'decode',
  'response-incompatible': 'decode',
  'response-too-large': 'decode',
  'identity-mismatch': 'identity',
};

function failureStage(reason: WikiCatalogDataErrorReason): RequestFailureStage {
  if (reason === 'response-too-large') return 'response';
  if (reason === 'identity-mismatch') return 'result';
  return requestFailureStage(reason);
}

type WikiCatalogResponseWorkload = {
  declaredResponseBytes?: number;
  responseBytes?: number;
  responseByteLimit: number;
};

export class WikiCatalogDataError extends Error {
  readonly _tag = 'WikiCatalogDataError';
  readonly kind: WikiCatalogDataErrorKind;
  readonly stage: RequestFailureStage;
  workload?: Readonly<WikiCatalogResponseWorkload>;
  /** The server failure ID of the response, which its Workers Logs record and server event carry. */
  failureId?: string;
  /** Cloudflare Ray ID of the response, which locates its Worker invocation. */
  requestId?: string;

  constructor(
    readonly reason: WikiCatalogDataErrorReason,
    message: string,
    readonly status: number | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WikiCatalogDataError';
    this.kind = REASON_KINDS[reason];
    this.stage = failureStage(reason);
  }
}

export function isRetryableWikiCatalogDataError(
  error: WikiCatalogDataError | undefined,
): boolean {
  if (error?.kind === 'network') return true;
  if (error?.kind !== 'http' || error.status === null) return false;
  return error.status === 408
    || error.status === 425
    || error.status === 429
    || error.status >= 500;
}

export type WikiCatalogDataIdentity = Readonly<{
  sourceVersion: VersionKey;
  revision: string;
}>;

type IdentifiedWikiCatalogData = Readonly<{
  sourceVersion: VersionKey;
}>;

function declaredResponseBytes(response: Response): number | undefined {
  const raw = response.headers.get('content-length');
  return raw && /^\d+$/u.test(raw) ? Number(raw) : undefined;
}

const readJsonSource = Effect.fn('wiki.catalog-http.read-json-source')(function* (
  response: Response,
  workload: WikiCatalogResponseWorkload,
) {
  if (workload.declaredResponseBytes !== undefined
    && (!Number.isSafeInteger(workload.declaredResponseBytes)
      || workload.declaredResponseBytes > WIKI_CATALOG_RESPONSE_MAX_BYTES)) {
    return yield* Effect.fail(new WikiCatalogDataError(
      'response-too-large',
      "The server returned too much Wiki catalog data",
      response.status,
    ));
  }

  const source = yield* portStep(() => response.text()).pipe(Effect.mapError((cause) => (
    new WikiCatalogDataError('response-interrupted', "Wiki catalog transfer was interrupted. Try again later.", response.status, { cause })
  )));

  workload.responseBytes = UTF8_ENCODER.encode(source).byteLength;
  if (workload.responseBytes > WIKI_CATALOG_RESPONSE_MAX_BYTES) {
    return yield* Effect.fail(new WikiCatalogDataError(
      'response-too-large',
      "The server returned too much Wiki catalog data",
      response.status,
    ));
  }

  return source;
});

function parseUnknownJson(source: string, status: number): unknown {
  try {
    return JSON.parse(source) as unknown;
  } catch (cause) {
    throw new WikiCatalogDataError('response-not-json', "The server returned unrecognized Wiki catalog data", status, { cause });
  }
}

function fetchWikiCatalogResource(pathname: string): Effect.Effect<Response, WikiCatalogDataError> {
  return portStep(() => fetch(pathname, {
    cache: 'force-cache',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
  })).pipe(Effect.mapError((cause) => (
    new WikiCatalogDataError('request-failed', "The network connection was interrupted. Try again later.", undefined, { cause })
  )));
}

function decodeIdentifiedData<Data extends IdentifiedWikiCatalogData>(
  raw: unknown,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  status: number,
): Data {
  let data: Data;
  try {
    data = decoder.decode(raw).data;
  } catch (cause) {
    throw new WikiCatalogDataError('response-incompatible', "The server returned incompatible Wiki catalog data", status, { cause });
  }

  if (data.sourceVersion !== expectedIdentity.sourceVersion) {
    throw new WikiCatalogDataError(
      'identity-mismatch',
      "Wiki catalog data identity mismatch",
      status,
    );
  }

  return data;
}

function decodeWikiCatalogResponse<Data extends IdentifiedWikiCatalogData>(
  response: Response,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Effect.Effect<Data, unknown> {
  const workload = {
    declaredResponseBytes: declaredResponseBytes(response),
    responseByteLimit: WIKI_CATALOG_RESPONSE_MAX_BYTES,
  };
  return Effect.gen(function* () {
    const source = yield* readJsonSource(response, workload);
    return decodeIdentifiedData(parseUnknownJson(source, response.status), decoder, expectedIdentity, response.status);
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.tapError((error) => Effect.sync(() => {
      if (error instanceof WikiCatalogDataError) error.workload = workload;
    })),
  );
}

/** Keeps the response's server failure ID and Ray ID on its error, so reports can name them. */
function identifyResponse(error: WikiCatalogDataError, failureId: string | null, requestId: string | null): void {
  if (failureId !== null) error.failureId = failureId;
  if (requestId !== null) error.requestId = requestId;
}

export function requestWikiCatalogData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  let response: Response | undefined;
  return runPromise(Effect.gen(function* () {
    const fetched = yield* fetchWikiCatalogResource(pathname);
    response = fetched;

    if (!fetched.ok) {
      return yield* Effect.fail(new WikiCatalogDataError(
        'http-status',
        "Wiki catalog data is temporarily unavailable",
        fetched.status,
      ));
    }

    if (
      fetched.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER)
      !== expectedIdentity.revision
    ) {
      return yield* Effect.fail(new WikiCatalogDataError(
        'identity-mismatch',
        "Wiki catalog cache version mismatch",
        fetched.status,
      ));
    }

    return yield* decodeWikiCatalogResponse(fetched, decoder, expectedIdentity);
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.tapError((error) => Effect.sync(() => {
      const failureId = response === undefined ? null : readFailureIdHeader(response.headers);
      const requestId = response === undefined ? null : readRayIdHeader(response.headers);
      if (error instanceof WikiCatalogDataError) identifyResponse(error, failureId, requestId);
      // A failure the server recorded keeps its ID, so the browser and server events share it.
      reportWikiClientFailure(error, {
        operation: 'catalog_data_read',
        failureId,
        requestId,
        httpStatus: response?.status,
        details: { pathname, ...expectedIdentity },
      }, { logToConsole: false });
    })),
  ));
}

export function requestWikiCatalogAssetData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  return runPromise(Effect.gen(function* () {
    const response = yield* fetchWikiCatalogResource(pathname);
    return yield* Effect.gen(function* () {
      if (!response.ok) {
        return yield* Effect.fail(new WikiCatalogDataError(
          'http-status',
          "Wiki catalog data is temporarily unavailable",
          response.status,
        ));
      }

      return yield* decodeWikiCatalogResponse(response, decoder, expectedIdentity);
    }).pipe(
      Effect.catchDefect(Effect.fail),
      // The surface that shows this failure reports it; its report names the response.
      Effect.tapError((error) => Effect.sync(() => {
        if (error instanceof WikiCatalogDataError) {
          identifyResponse(error, readFailureIdHeader(response.headers), readRayIdHeader(response.headers));
        }
      })),
    );
  }));
}
