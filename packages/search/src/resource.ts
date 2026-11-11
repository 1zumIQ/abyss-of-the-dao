import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  CATALOG_SEARCH_LIMITS,
  createCatalogSearchRevisionDescriptor,
  type searchDocumentsCodec,
  type searchManifestCodec,
  catalogSearchOramaSnapshotSchema,
  type CatalogSearchManifest,
  type CatalogSearchDocument,
  type CatalogSearchDocuments,
} from '@daoyuan/search/contracts';

/** Content integrations refine the shared format before resources enter an index. */
export type SearchArtifactPolicy = Readonly<{
  manifest: Pick<typeof searchManifestCodec, 'safeDecode'>;
  documents: Pick<typeof searchDocumentsCodec, 'safeDecode'>;
  validateDocumentKeys(scope: string, documents: readonly Pick<CatalogSearchDocument, 'key'>[], expectedKeys: ReadonlySet<string>): void;
}>;

/** The artifacts every manifest scope binds: a native Orama index and its document set. */
export const CATALOG_SEARCH_ARTIFACT_KINDS = ['orama', 'legacy'] as const satisfies readonly (
  keyof CatalogSearchManifest['data']['scopes'][string]['artifacts']
)[];
export type CatalogSearchArtifactKind = typeof CATALOG_SEARCH_ARTIFACT_KINDS[number];

export type CatalogSearchResource = Readonly<{
  value: unknown;
  bytes: Uint8Array<ArrayBuffer>;
  sha256: `sha256:${string}`;
}>;

type CatalogSearchResourceBytes = Omit<CatalogSearchResource, 'value'>;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

function resourceFailure(
  message: string,
  resourceBytes: number,
  options: ErrorOptions & { resourceByteLimit?: number } = {},
): Error {
  return Object.assign(new Error(message, options), {
    resourceBytes,
    ...(options.resourceByteLimit === undefined ? {} : { resourceByteLimit: options.resourceByteLimit }),
  });
}

/** One digest implementation for resource bytes and canonical search identities. */
export async function hashSearchResourceBytes(bytes: Uint8Array<ArrayBuffer>): Promise<`sha256:${string}`> {
  return `sha256:${await digestSha256Hex(bytes)}`;
}

/** The search revision a manifest's own descriptor hashes to: the only `searchRevision` it may declare. */
export function catalogSearchManifestRevision(manifest: CatalogSearchManifest): Promise<`sha256:${string}`> {
  return hashSearchResourceBytes(utf8Encoder.encode(canonicalizeJson(createCatalogSearchRevisionDescriptor(manifest))));
}

async function readSearchResourceBytes(
  input: unknown,
  maxBytes: number,
): Promise<CatalogSearchResourceBytes> {
  if (!(input instanceof Uint8Array)) {
    throw new TypeError('Catalog search resource loader must return bytes');
  }
  if (input.byteLength > maxBytes) {
    throw resourceFailure('Catalog search resource exceeds its server budget', input.byteLength, { resourceByteLimit: maxBytes });
  }

  const bytes: Uint8Array<ArrayBuffer> = input.buffer instanceof ArrayBuffer
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : Uint8Array.from(input);
  return Object.freeze({ bytes, sha256: await hashSearchResourceBytes(bytes) });
}

function decodeSearchResource(
  resource: CatalogSearchResourceBytes,
): CatalogSearchResource {
  let value: unknown;
  try {
    value = JSON.parse(utf8Decoder.decode(resource.bytes));
  } catch (error) {
    throw resourceFailure('Catalog search resource is not valid UTF-8 JSON', resource.bytes.byteLength, {
      cause: error,
    });
  }

  return Object.freeze({ ...resource, value });
}

/**
 * A manifest of `version` whose `searchRevision` is the expected one, or,
 * when none is expected, the one its own descriptor hashes to.
 */
export async function decodeCatalogSearchManifestResource(
  version: string,
  expectedSearchRevision: `sha256:${string}` | null,
  input: unknown,
  policy: SearchArtifactPolicy,
): Promise<Readonly<{
  manifest: CatalogSearchManifest;
  resource: CatalogSearchResource;
}>> {
  const resource = decodeSearchResource(await readSearchResourceBytes(
    input,
    CATALOG_SEARCH_LIMITS.manifestBytes,
  ));
  const decoded = policy.manifest.safeDecode(resource.value);
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || decoded.data.data.searchRevision !== (expectedSearchRevision ?? await catalogSearchManifestRevision(decoded.data))
  ) {
    throw resourceFailure(`Invalid Catalog search manifest for ${version}`, resource.bytes.byteLength, {
      cause: decoded.success ? undefined : decoded.error,
    });
  }

  return Object.freeze({
    manifest: decoded.data,
    resource,
  });
}

export function decodeCatalogSearchArtifactResource(
  version: string,
  scope: string,
  kind: 'legacy',
  input: unknown,
  manifest: CatalogSearchManifest,
  policy: SearchArtifactPolicy,
): Promise<CatalogSearchResource & Readonly<{ value: CatalogSearchDocuments }>>;
export function decodeCatalogSearchArtifactResource(
  version: string,
  scope: string,
  kind: CatalogSearchArtifactKind,
  input: unknown,
  manifest: CatalogSearchManifest,
  policy: SearchArtifactPolicy,
): Promise<CatalogSearchResource>;
export async function decodeCatalogSearchArtifactResource(
  version: string,
  scope: string,
  kind: CatalogSearchArtifactKind,
  input: unknown,
  manifest: CatalogSearchManifest,
  policy: SearchArtifactPolicy,
): Promise<CatalogSearchResource> {
  const rawResource = await readSearchResourceBytes(
    input,
    kind === 'orama'
      ? CATALOG_SEARCH_LIMITS.oramaBytes
      : CATALOG_SEARCH_LIMITS.legacyBytes,
  );
  const expected = manifest.data.scopes[scope]!.artifacts[kind].sha256;
  if (rawResource.sha256 !== expected) {
    throw resourceFailure(`Invalid Catalog search ${scope}.${kind} hash for ${version}`, rawResource.bytes.byteLength);
  }

  const resource = decodeSearchResource(rawResource);
  if (kind === 'legacy') {
    const decoded = policy.documents.safeDecode(resource.value);
    if (
      !decoded.success
      || decoded.data.data.sourceVersion !== version
      || decoded.data.data.scope !== scope
      || decoded.data.data.documentSetHash
        !== manifest.data.scopes[scope]!.documentSetHash
    ) {
      throw resourceFailure(`Invalid Catalog search ${scope}.legacy payload for ${version}`, resource.bytes.byteLength, {
        cause: decoded.success ? undefined : decoded.error,
      });
    }
    return Object.freeze({ ...resource, value: decoded.data });
  } else {
    const decoded = catalogSearchOramaSnapshotSchema.safeParse(resource.value);
    if (!decoded.success) {
      throw resourceFailure(`Invalid Catalog search ${scope}.orama payload for ${version}`, resource.bytes.byteLength, { cause: decoded.error });
    }
  }

  return resource;
}
