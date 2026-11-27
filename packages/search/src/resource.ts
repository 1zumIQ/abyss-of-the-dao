import { digestSha256, digestSha256Hex } from '@daoyuan/crypto/sha256';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  CATALOG_SEARCH_LIMITS,
  createCatalogSearchRevisionDescriptor,
  type searchDocumentsCodec,
  type CatalogSearchManifestData,
  catalogSearchOramaSnapshotSchema,
  type CatalogSearchManifest,
  type CatalogSearchDocument,
  type CatalogSearchDocuments,
} from '@daoyuan/search/contracts';

/** Content integrations refine the shared format before resources enter an index. */
export type SearchArtifactPolicy = Readonly<{
  manifest: { safeDecode(value: unknown): { success: true; data: CatalogSearchManifest } | { success: false; error: Error } };
  encodeManifest?(data: CatalogSearchManifestData): unknown;
  /** Physical manifest scope to the logical scope stored in document payloads. */
  documentScope?(scope: string): string;
  documents: Pick<typeof searchDocumentsCodec, 'safeDecode'>;
  validateDocumentKeys(scope: string, documents: readonly Pick<CatalogSearchDocument, 'key'>[], expectedKeys: ReadonlySet<string>): void;
}>;

/** The artifacts every manifest scope binds: a native Orama index and its document set. */
export const CATALOG_SEARCH_ARTIFACT_KINDS = ['orama', 'legacy'] as const satisfies readonly (
  keyof CatalogSearchManifest['data']['scopes'][string]['artifacts']
)[];
export type CatalogSearchArtifactKind = typeof CATALOG_SEARCH_ARTIFACT_KINDS[number];

export type CatalogSearchResource = Readonly<{
  bytes: Uint8Array<ArrayBuffer>;
  sha256: `sha256:${string}`;
}>;

type CatalogSearchManifestResource = Readonly<{
  manifest: CatalogSearchManifest;
  resource: CatalogSearchResource;
}>;

export type CatalogSearchArtifactResource =
  | Readonly<CatalogSearchResource & { kind: 'legacy'; value: CatalogSearchDocuments }>
  | Readonly<CatalogSearchResource & { kind: 'orama'; value: unknown }>;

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

/** SHA-256 of the UTF-8 document key, most significant bit first. */
export async function searchShardBits(key: string, depth: number): Promise<string> {
  const digest = await digestSha256(utf8Encoder.encode(key));
  const prefix = new Uint8Array(digest).subarray(0, Math.ceil(depth / 8));
  return Array.from(prefix, (byte) => byte.toString(2).padStart(8, '0')).join('').slice(0, depth);
}

async function readSearchResourceBytes(
  input: unknown,
  maxBytes: number,
): Promise<CatalogSearchResource> {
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

function decodeSearchJson(resource: CatalogSearchResource): unknown {
  try {
    return JSON.parse(utf8Decoder.decode(resource.bytes)) as unknown;
  } catch (error) {
    throw resourceFailure('Catalog search resource is not valid UTF-8 JSON', resource.bytes.byteLength, { cause: error });
  }
}

/**
 * A manifest of `version` whose descriptor hashes to its declared revision
 * and, when supplied, to the expected revision.
 */
export async function decodeCatalogSearchManifestResource(
  version: string,
  expectedSearchRevision: `sha256:${string}` | null,
  input: unknown,
  policy: SearchArtifactPolicy,
): Promise<CatalogSearchManifestResource> {
  const resource = await readSearchResourceBytes(input, CATALOG_SEARCH_LIMITS.manifestBytes);
  const decoded = policy.manifest.safeDecode(decodeSearchJson(resource));
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || (expectedSearchRevision !== null && decoded.data.data.searchRevision !== expectedSearchRevision)
    || decoded.data.data.searchRevision !== await catalogSearchManifestRevision(decoded.data)
  ) {
    throw resourceFailure(`Invalid Catalog search manifest for ${version}`, resource.bytes.byteLength, {
      cause: decoded.success ? undefined : decoded.error,
    });
  }

  return Object.freeze({ manifest: decoded.data, resource });
}

export async function decodeCatalogSearchArtifactResource(
  version: string,
  scope: string,
  kind: CatalogSearchArtifactKind,
  input: unknown,
  manifest: CatalogSearchManifest,
  policy: SearchArtifactPolicy,
): Promise<CatalogSearchArtifactResource> {
  const descriptor = manifest.data.scopes[scope]!;
  const expected = descriptor.artifacts[kind].sha256;
  const rawResource = await readSearchResourceBytes(
    input,
    kind === 'orama'
      ? CATALOG_SEARCH_LIMITS.oramaBytes
      : CATALOG_SEARCH_LIMITS.legacyBytes,
  );
  if (rawResource.sha256 !== expected) {
    throw resourceFailure(`Invalid Catalog search ${scope}.${kind} hash for ${version}`, rawResource.bytes.byteLength);
  }

  const rawValue = decodeSearchJson(rawResource);
  if (kind === 'legacy') {
    const decoded = policy.documents.safeDecode(rawValue);
    if (
      !decoded.success
      || decoded.data.data.sourceVersion !== version
      || decoded.data.data.scope !== (policy.documentScope?.(scope) ?? scope)
      || decoded.data.data.documentSetHash
        !== descriptor.documentSetHash
    ) {
      throw resourceFailure(`Invalid Catalog search ${scope}.legacy payload for ${version}`, rawResource.bytes.byteLength, {
        cause: decoded.success ? undefined : decoded.error,
      });
    }
    return Object.freeze({ ...rawResource, kind, value: decoded.data });
  }
  const decoded = catalogSearchOramaSnapshotSchema.safeParse(rawValue);
  if (!decoded.success) {
    throw resourceFailure(`Invalid Catalog search ${scope}.orama payload for ${version}`, rawResource.bytes.byteLength, { cause: decoded.error });
  }
  return Object.freeze({ ...rawResource, kind, value: rawValue });
}
