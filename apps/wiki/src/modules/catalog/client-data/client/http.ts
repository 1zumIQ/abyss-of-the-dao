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
  generatedAt: string;
  revision: string;
}>;

type IdentifiedWikiCatalogData = Readonly<{
  sourceVersion: VersionKey;
  generatedAt: string;
}>;

function responseExceedsDeclaredByteLimit(response: Response): boolean {
  const raw = response.headers.get('content-length');
  if (!raw || !/^\d+$/u.test(raw)) return false;
  const declaredBytes = Number(raw);
  return !Number.isSafeInteger(declaredBytes)
    || declaredBytes > WIKI_CATALOG_RESPONSE_MAX_BYTES;
}

async function readUnknownJson(response: Response): Promise<unknown> {
  if (responseExceedsDeclaredByteLimit(response)) {
    throw new WikiCatalogDataError(
      'decode',
      '服务器返回的 Wiki 目录数据过大',
      response.status,
    );
  }

  let source: string;
  try {
    source = await response.text();
  } catch {
    throw new WikiCatalogDataError(
      'network',
      'Wiki 目录数据传输中断，请稍后重试',
      response.status,
    );
  }

  if (
    new TextEncoder().encode(source).byteLength
    > WIKI_CATALOG_RESPONSE_MAX_BYTES
  ) {
    throw new WikiCatalogDataError(
      'decode',
      '服务器返回的 Wiki 目录数据过大',
      response.status,
    );
  }

  try {
    return JSON.parse(source) as unknown;
  } catch {
    throw new WikiCatalogDataError(
      'decode',
      '服务器返回了无法识别的 Wiki 目录数据',
      response.status,
    );
  }
}

export async function requestWikiCatalogData<
  Data extends IdentifiedWikiCatalogData,
>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
): Promise<Data> {
  let response: Response;
  try {
    response = await fetch(pathname, {
      cache: 'force-cache',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new WikiCatalogDataError(
      'network',
      '网络连接中断，请稍后重试',
    );
  }

  if (!response.ok) {
    throw new WikiCatalogDataError(
      'http',
      'Wiki 目录数据暂时不可用',
      response.status,
    );
  }

  if (
    response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER)
    !== expectedIdentity.revision
  ) {
    throw new WikiCatalogDataError(
      'identity',
      'Wiki 目录数据缓存版本不匹配',
      response.status,
    );
  }

  const raw = await readUnknownJson(response);
  let data: Data;
  try {
    data = decoder.decode(raw).data;
  } catch {
    throw new WikiCatalogDataError(
      'decode',
      '服务器返回了不兼容的 Wiki 目录数据',
      response.status,
    );
  }

  if (
    data.sourceVersion !== expectedIdentity.sourceVersion
    || data.generatedAt !== expectedIdentity.generatedAt
  ) {
    throw new WikiCatalogDataError(
      'identity',
      'Wiki 目录数据身份不匹配',
      response.status,
    );
  }

  return data;
}
