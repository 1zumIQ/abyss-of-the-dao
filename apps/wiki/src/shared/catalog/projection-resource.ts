import 'server-only';

import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  WIKI_CATALOG_RESPONSE_MAX_BYTES,
} from '@/shared/catalog/projection-contracts';

const UTF8_ENCODER = new TextEncoder();
const IMMUTABLE_CACHE_CONTROL = [
  'public',
  'max-age=31536000',
  'immutable',
].join(', ');

type EnvelopeEncoder<Data> = Readonly<{
  encode(data: Data): Readonly<{
    schemaVersion: number;
    data: Data;
  }>;
}>;

export type WikiCatalogProjectionResource<Data> = Readonly<{
  envelope: Readonly<{
    schemaVersion: number;
    data: Data;
  }>;
  revision: `sha256:${string}`;
  body: string;
}>;

export function createWikiCatalogProjectionResource<Data>(
  encoder: EnvelopeEncoder<Data>,
  data: Data,
): WikiCatalogProjectionResource<Data> {
  const envelope = encoder.encode(data);
  const body = canonicalizeJson(envelope);
  const revision: `sha256:${string}` = `sha256:${createHash('sha256')
    .update(body, 'utf8')
    .digest('hex')}`;

  return {
    envelope,
    revision,
    body,
  };
}

export function createWikiCatalogProjectionResponse<Data>(
  resource: WikiCatalogProjectionResource<Data>,
  cacheHeaders: Readonly<Record<string, string>> = {},
): Response {
  const encodedBody = UTF8_ENCODER.encode(resource.body);
  if (encodedBody.byteLength > WIKI_CATALOG_RESPONSE_MAX_BYTES) {
    throw new Error('Wiki catalog projection exceeds the browser response budget');
  }

  return new Response(encodedBody, {
    headers: {
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
      ...cacheHeaders,
      'Content-Length': String(encodedBody.byteLength),
      'Content-Type': 'application/json; charset=utf-8',
      ETag: `W/"${resource.revision}"`,
      [WIKI_CATALOG_PROJECTION_REVISION_HEADER]: resource.revision,
    },
  });
}
