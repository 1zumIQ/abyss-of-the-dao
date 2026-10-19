'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import {
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  WIKI_CATALOG_RESPONSE_MAX_BYTES,
} from '@/modules/catalog/client-data/domain';

export type WikiCatalogDataErrorKind =
  | 'decode'
  | 'http'
  | 'identity'
  | 'network';

export class WikiCatalogDataError extends Error {
  constructor(
    readonly kind: WikiCatalogDataErrorKind,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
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

function responseExceedsDeclaredByteLimit(response: Response): boolean {
  const raw = response.headers.get('content-length');
  if (!raw || !/^\d+$/u.test(raw)) return false;
  const declaredBytes = Number(raw);
  return !Number.isSafeInteger(declaredBytes)
    || declaredBytes > WIKI_CATALOG_RESPONSE_MAX_BYTES;
}

async function readJsonSource(response: Response): Promise<string> {
  if (responseExceedsDeclaredByteLimit(response)) {
    throw new WikiCatalogDataError(
      'decode',
      "The server returned too much Wiki catalog data",
      response.status,
    );
  }

  let source: string;
  try {
    source = await response.text();
  } catch {
    throw new WikiCatalogDataError(
      'network',
      "Wiki catalog transfer was interrupted. Try again later.",
      response.status,
    );
  }

  if (
    new TextEncoder().encode(source).byteLength
    > WIKI_CATALOG_RESPONSE_MAX_BYTES
  ) {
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
  } catch {
    throw new WikiCatalogDataError(
      'decode',
      "The server returned unrecognized Wiki catalog data",
      status,
    );
  }
}

async function fetchWikiCatalogResource(pathname: string): Promise<Response> {
  try {
    return await fetch(pathname, {
      cache: 'force-cache',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new WikiCatalogDataError(
      'network',
      "The network connection was interrupted. Try again later.",
    );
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
  } catch {
    throw new WikiCatalogDataError(
      'decode',
      "The server returned incompatible Wiki catalog data",
      status,
    );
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

export async function requestWikiCatalogData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  const response = await fetchWikiCatalogResource(pathname);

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

  const source = await readJsonSource(response);
  return decodeIdentifiedData(
    parseUnknownJson(source, response.status),
    decoder,
    expectedIdentity,
    response.status,
  );
}

export async function requestWikiCatalogAssetData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  const response = await fetchWikiCatalogResource(pathname);
  if (!response.ok) {
    throw new WikiCatalogDataError(
      'http',
      "Wiki catalog data is temporarily unavailable",
      response.status,
    );
  }

  const source = await readJsonSource(response);
  return decodeIdentifiedData(
    parseUnknownJson(source, response.status),
    decoder,
    expectedIdentity,
    response.status,
  );
}
