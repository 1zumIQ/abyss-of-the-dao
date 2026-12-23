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

function parseUnknownJson(source: string, status: number): Effect.Effect<unknown, WikiCatalogDataError> {
  return Effect.try({
    try: () => JSON.parse(source) as unknown,
    catch: (cause) => new WikiCatalogDataError('response-not-json', "The server returned unrecognized Wiki catalog data", status, { cause }),
  });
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

const decodeWikiCatalogResponse = Effect.fn('wiki.catalog-http.decode-response')(function* <
  Data extends IdentifiedWikiCatalogData,
>(
  response: Response,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Effect.fn.Return<Data, WikiCatalogDataError> {
  const { status } = response;
  const workload = {
    declaredResponseBytes: declaredResponseBytes(response),
    responseByteLimit: WIKI_CATALOG_RESPONSE_MAX_BYTES,
  };
  return yield* Effect.gen(function* () {
    const raw = yield* parseUnknownJson(yield* readJsonSource(response, workload), status);
    const { data } = yield* Effect.try({
      try: () => decoder.decode(raw),
      catch: (cause) => new WikiCatalogDataError('response-incompatible', "The server returned incompatible Wiki catalog data", status, { cause }),
    });
    if (data.sourceVersion !== expectedIdentity.sourceVersion) {
      return yield* Effect.fail(new WikiCatalogDataError('identity-mismatch', "Wiki catalog data identity mismatch", status));
    }
    return data;
  }).pipe(Effect.tapError((error) => Effect.sync(() => { error.workload = workload; })));
});

/** Keeps the response's server failure ID and Ray ID on its error, so reports can name them. */
export function identifyResponse(error: WikiCatalogDataError, response: Response): void {
  const failureId = readFailureIdHeader(response.headers);
  const requestId = readRayIdHeader(response.headers);
  if (failureId !== null) error.failureId = failureId;
  if (requestId !== null) error.requestId = requestId;
}

/**
 * Reads one catalog resource. The error names the response it failed on;
 * `accept` refuses a response before its body is read.
 */
const readWikiCatalogResource = Effect.fn('wiki.catalog-http.read')(function* <
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  accept: (response: Response) => Effect.Effect<void, WikiCatalogDataError> = () => Effect.void,
): Effect.fn.Return<Data, WikiCatalogDataError> {
  const response = yield* fetchWikiCatalogResource(pathname);
  return yield* Effect.gen(function* () {
    if (!response.ok) {
      return yield* Effect.fail(new WikiCatalogDataError(
        'http-status',
        "Wiki catalog data is temporarily unavailable",
        response.status,
      ));
    }
    yield* accept(response);
    return yield* decodeWikiCatalogResponse(response, decoder, expectedIdentity);
  }).pipe(Effect.tapError((error) => Effect.sync(() => { identifyResponse(error, response); })));
});

/**
 * Reports a failed read of catalog or search data. A failure the server
 * recorded keeps its ID, so the browser and server events share it.
 */
export function reportWikiCatalogReadFailure(error: unknown, details: Readonly<Record<string, unknown>>): void {
  const response = error instanceof WikiCatalogDataError ? error : undefined;
  reportWikiClientFailure(error, {
    operation: 'catalog_data_read',
    failureId: response?.failureId,
    requestId: response?.requestId,
    httpStatus: response?.status,
    details,
  }, { logToConsole: false });
}

/** Reads catalog data that the page's own surface shows; every failure is reported here. */
export function requestWikiCatalogData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  const report = (error: unknown) => Effect.sync(() => {
    reportWikiCatalogReadFailure(error, { pathname, ...expectedIdentity });
  });
  return runPromise(readWikiCatalogResource(pathname, decoder, expectedIdentity, (response) => (
    response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER) === expectedIdentity.revision
      ? Effect.void
      : Effect.fail(new WikiCatalogDataError('identity-mismatch', "Wiki catalog cache version mismatch", response.status))
  )).pipe(Effect.tapError(report), Effect.tapDefect(report)));
}

/** Reads a built catalog asset. The surface that shows its failure reports it, naming the response. */
export function requestWikiCatalogAssetData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  return runPromise(readWikiCatalogResource(pathname, decoder, expectedIdentity));
}
