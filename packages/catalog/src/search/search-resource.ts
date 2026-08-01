import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

import {
  CATALOG_SEARCH_LIMITS,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  catalogSearchOramaSnapshotSchema,
  type CatalogSearchManifest,
  type CatalogSearchScope,
} from './search-contract';

export type CatalogSearchArtifactKind = 'orama' | 'legacy';

export type CatalogSearchResource = Readonly<{
  value: unknown;
  bytes: Uint8Array<ArrayBuffer>;
  sha256: `sha256:${string}`;
}>;

type CatalogSearchResourceBytes = Omit<CatalogSearchResource, 'value'>;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

async function readSearchResourceBytes(
  input: unknown,
  maxBytes: number,
): Promise<CatalogSearchResourceBytes> {
  if (!(input instanceof Uint8Array)) {
    throw new TypeError('Catalog search resource loader must return bytes');
  }
  if (input.byteLength > maxBytes) {
    throw new Error('Catalog search resource exceeds its server budget');
  }

  const bytes: Uint8Array<ArrayBuffer> = input.buffer instanceof ArrayBuffer
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : Uint8Array.from(input);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Object.freeze({
    bytes,
    sha256: `sha256:${bytesToHex(digest)}`,
  });
}

function decodeSearchResource(
  resource: CatalogSearchResourceBytes,
): CatalogSearchResource {
  let value: unknown;
  try {
    value = JSON.parse(utf8Decoder.decode(resource.bytes));
  } catch (error) {
    throw new Error('Catalog search resource is not valid UTF-8 JSON', {
      cause: error,
    });
  }

  return Object.freeze({ ...resource, value });
}

export async function decodeCatalogSearchManifestResource(
  version: ConcreteVersionKey,
  expectedSearchRevision: `sha256:${string}`,
  input: unknown,
): Promise<Readonly<{
  manifest: CatalogSearchManifest;
  resource: CatalogSearchResource;
}>> {
  const resource = decodeSearchResource(await readSearchResourceBytes(
    input,
    CATALOG_SEARCH_LIMITS.manifestBytes,
  ));
  const decoded = catalogSearchManifestCodec.safeDecode(resource.value);
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || decoded.data.data.searchRevision !== expectedSearchRevision
  ) {
    throw new Error(`Invalid Catalog search manifest for ${version}`);
  }

  return Object.freeze({
    manifest: decoded.data,
    resource,
  });
}

export async function decodeCatalogSearchArtifactResource(
  version: ConcreteVersionKey,
  scope: CatalogSearchScope,
  kind: CatalogSearchArtifactKind,
  input: unknown,
  manifest: CatalogSearchManifest,
): Promise<CatalogSearchResource> {
  const rawResource = await readSearchResourceBytes(
    input,
    kind === 'orama'
      ? CATALOG_SEARCH_LIMITS.oramaBytes
      : CATALOG_SEARCH_LIMITS.legacyBytes,
  );
  const expected = manifest.data.scopes[scope].artifacts[kind].sha256;
  if (rawResource.sha256 !== expected) {
    throw new Error(`Invalid Catalog search ${scope}.${kind} hash for ${version}`);
  }

  const resource = decodeSearchResource(rawResource);
  if (kind === 'legacy') {
    const decoded = catalogSearchDocumentsCodec.safeDecode(resource.value);
    if (
      !decoded.success
      || decoded.data.data.sourceVersion !== version
      || decoded.data.data.generatedAt !== manifest.data.generatedAt
      || decoded.data.data.scope !== scope
      || decoded.data.data.documentSetHash
        !== manifest.data.scopes[scope].documentSetHash
    ) {
      throw new Error(`Invalid Catalog search ${scope}.legacy payload for ${version}`);
    }
  } else if (!catalogSearchOramaSnapshotSchema.safeParse(resource.value).success) {
    throw new Error(`Invalid Catalog search ${scope}.orama payload for ${version}`);
  }

  return resource;
}
