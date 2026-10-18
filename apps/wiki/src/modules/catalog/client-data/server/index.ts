import 'server-only';

import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  WIKI_CATALOG_RESPONSE_MAX_BYTES,
} from '@/modules/catalog/client-data/domain';

const IMMUTABLE_CACHE_CONTROL = [
  'public',
  'max-age=31536000',
  's-maxage=31536000',
  'immutable',
].join(', ');

type EnvelopeEncoder<Data> = Readonly<{
  encode(data: Data): Readonly<{
    schemaVersion: number;
    data: Data;
  }>;
}>;

export type WikiCatalogProjectionResource<Data> = Readonly<{
  data: Data;
  envelope: Readonly<{
    schemaVersion: number;
    data: Data;
  }>;
  revision: string;
}>;

export function createWikiCatalogProjectionResource<Data>(
  encoder: EnvelopeEncoder<Data>,
  data: Data,
): WikiCatalogProjectionResource<Data> {
  const envelope = encoder.encode(data);
  const revision = `sha256:${createHash('sha256')
    .update(canonicalizeJson(envelope), 'utf8')
    .digest('hex')}`;

  return {
    data: envelope.data,
    envelope,
    revision,
  };
}

export function createWikiCatalogProjectionResponse<Data>(
  resource: WikiCatalogProjectionResource<Data>,
): Response {
  const body = JSON.stringify(resource.envelope);
  const encodedBody = new TextEncoder().encode(body);
  if (encodedBody.byteLength > WIKI_CATALOG_RESPONSE_MAX_BYTES) {
    throw new Error('Wiki catalog projection exceeds the browser response budget');
  }

  return new Response(encodedBody, {
    headers: {
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
      'Content-Length': String(encodedBody.byteLength),
      'Content-Type': 'application/json; charset=utf-8',
      ETag: `W/"${resource.revision}"`,
      [WIKI_CATALOG_PROJECTION_REVISION_HEADER]: resource.revision,
    },
  });
}
