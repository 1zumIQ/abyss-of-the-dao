import 'server-only';

import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  WIKI_CATALOG_RESPONSE_MAX_BYTES,
} from '@/shared/catalog/projection-contracts';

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
    data: envelope.data,
    envelope,
    revision,
    body,
  };
}

export function createWikiCatalogProjectionResponse<Data>(
  resource: WikiCatalogProjectionResource<Data>,
): Response {
  // Encode from the public envelope contract at the response boundary. This
  // keeps callers and test doubles independent from the materializer-only
  // canonical body field while producing the same revision source bytes.
  const encodedBody = new TextEncoder().encode(canonicalizeJson(resource.envelope));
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
