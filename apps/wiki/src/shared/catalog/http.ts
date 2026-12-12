'use client';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { reportWikiClientFailure } from '@daoyuan/wiki-observability/client';

import type { VersionKey } from '@daoyuan/content/versioning';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import {
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  WIKI_CATALOG_RESPONSE_MAX_BYTES,
} from '@/shared/catalog/projection-contracts';

const UTF8_ENCODER = new TextEncoder();

export type WikiCatalogDataErrorKind =
  | 'decode'
  | 'http'
  | 'identity'
  | 'network';

type WikiCatalogResponseWorkload = {
  declaredResponseBytes?: number;
  responseBytes?: number;
  responseByteLimit: number;
};

export class WikiCatalogDataError extends Error {
  workload?: Readonly<WikiCatalogResponseWorkload>;
  /** The server failure ID of the response, which its Workers Logs record and server event carry. */
  failureId?: string;
  /** Cloudflare Ray ID of the response, which locates its Worker invocation. */
  requestId?: string;

  constructor(
    readonly kind: WikiCatalogDataErrorKind,
    message: string,
    readonly status: number | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WikiCatalogDataError';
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

async function readJsonSource(
  response: Response,
  workload: WikiCatalogResponseWorkload,
): Promise<string> {
  if (workload.declaredResponseBytes !== undefined
    && (!Number.isSafeInteger(workload.declaredResponseBytes)
      || workload.declaredResponseBytes > WIKI_CATALOG_RESPONSE_MAX_BYTES)) {
    throw new WikiCatalogDataError(
      'decode',
      "The server returned too much Wiki catalog data",
      response.status,
    );
  }

  let source: string;
  try {
    source = await response.text();
  } catch (cause) {
    throw new WikiCatalogDataError('network', "Wiki catalog transfer was interrupted. Try again later.", response.status, { cause });
  }

  workload.responseBytes = UTF8_ENCODER.encode(source).byteLength;
  if (workload.responseBytes > WIKI_CATALOG_RESPONSE_MAX_BYTES) {
    throw new WikiCatalogDataError(
      'decode',
      "The server returned too much Wiki catalog data",
      response.status,
    );
  }

  return source;
}

function parseUnknownJson(source: string, status: number): unknown {
  try {
    return JSON.parse(source) as unknown;
  } catch (cause) {
    throw new WikiCatalogDataError('decode', "The server returned unrecognized Wiki catalog data", status, { cause });
  }
}

async function fetchWikiCatalogResource(pathname: string): Promise<Response> {
  try {
    return await fetch(pathname, {
      cache: 'force-cache',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
  } catch (cause) {
    throw new WikiCatalogDataError('network', "The network connection was interrupted. Try again later.", undefined, { cause });
  }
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
    throw new WikiCatalogDataError('decode', "The server returned incompatible Wiki catalog data", status, { cause });
  }

  if (data.sourceVersion !== expectedIdentity.sourceVersion) {
    throw new WikiCatalogDataError(
      'identity',
      "Wiki catalog data identity mismatch",
      status,
    );
  }

  return data;
}

async function decodeWikiCatalogResponse<Data extends IdentifiedWikiCatalogData>(
  response: Response,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  const workload = {
    declaredResponseBytes: declaredResponseBytes(response),
    responseByteLimit: WIKI_CATALOG_RESPONSE_MAX_BYTES,
  };
  try {
    const source = await readJsonSource(response, workload);
    return decodeIdentifiedData(parseUnknownJson(source, response.status), decoder, expectedIdentity, response.status);
  } catch (error) {
    if (error instanceof WikiCatalogDataError) error.workload = workload;
    throw error;
  }
}

/** Keeps the response's server failure ID and Ray ID on its error, so reports can name them. */
function identifyResponse(error: WikiCatalogDataError, failureId: string | null, requestId: string | null): void {
  if (failureId !== null) error.failureId = failureId;
  if (requestId !== null) error.requestId = requestId;
}

export async function requestWikiCatalogData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  let response: Response | undefined;
  try {
    response = await fetchWikiCatalogResource(pathname);

    if (!response.ok) {
      throw new WikiCatalogDataError(
        'http',
        "Wiki catalog data is temporarily unavailable",
        response.status,
      );
    }

    if (
      response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER)
      !== expectedIdentity.revision
    ) {
      throw new WikiCatalogDataError(
        'identity',
        "Wiki catalog cache version mismatch",
        response.status,
      );
    }

    return await decodeWikiCatalogResponse(response, decoder, expectedIdentity);
  } catch (error) {
    const failureId = response === undefined ? null : readFailureIdHeader(response.headers);
    const requestId = response === undefined ? null : readRayIdHeader(response.headers);
    if (error instanceof WikiCatalogDataError) identifyResponse(error, failureId, requestId);
    // A failure the server recorded keeps its ID, so the browser and server events share it.
    reportWikiClientFailure(error, 'catalog_data_read', {
      ...(failureId === null ? {} : { failureId }),
      details: { pathname, ...expectedIdentity, ...(requestId === null ? {} : { requestId }) },
      logToConsole: false,
    });
    throw error;
  }
}

export async function requestWikiCatalogAssetData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  const response = await fetchWikiCatalogResource(pathname);
  try {
    if (!response.ok) {
      throw new WikiCatalogDataError(
        'http',
        "Wiki catalog data is temporarily unavailable",
        response.status,
      );
    }

    return await decodeWikiCatalogResponse(response, decoder, expectedIdentity);
  } catch (error) {
    // The surface that shows this failure reports it; its report names the response.
    if (error instanceof WikiCatalogDataError) {
      identifyResponse(error, readFailureIdHeader(response.headers), readRayIdHeader(response.headers));
    }
    throw error;
  }
}
