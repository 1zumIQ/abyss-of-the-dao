import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { buildOramaSnapshot, restoreOramaSnapshot } from '@daoyuan/search/orama';
import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_LIMITS,
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  catalogSearchDocumentSchema,
  catalogSearchRevisionDescriptorSchema,
  searchDocumentsCodec,
  searchManifestCodec,
  type CatalogSearchDocument,
  type CatalogSearchManifest,
  type CatalogSearchScopeDescriptor,
} from '@daoyuan/search/contracts';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';

export type CatalogSearchPayload = Readonly<{ bytes: string; sha256: `sha256:${string}` }>;

function sha256(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

const prettyJsonIndent = 2;

function formatPayloadBytes(value: unknown, pretty: boolean): string {
  const canonical = canonicalizeJson(value);
  if (!pretty) return canonical;
  return `${JSON.stringify(JSON.parse(canonical) as unknown, null, prettyJsonIndent)}\n`;
}

function payload(value: unknown, pretty = false): CatalogSearchPayload {
  const bytes = formatPayloadBytes(value, pretty);
  return Object.freeze({ bytes, sha256: sha256(bytes) });
}

function assertPayloadBudget(
  label: string,
  value: CatalogSearchPayload,
  maximumBytes: number,
): void {
  const actualBytes = Buffer.byteLength(value.bytes, 'utf8');
  if (actualBytes > maximumBytes) {
    throw new TypeError(
      `${label} is ${actualBytes} bytes, exceeding the ${maximumBytes} byte limit`,
    );
  }
}

export async function buildSearchScopeArtifacts(
  sourceVersion: string,
  scope: string,
  documents: readonly CatalogSearchDocument[],
  policy: SearchArtifactPolicy,
): Promise<Readonly<{
  descriptor: CatalogSearchScopeDescriptor;
  orama: CatalogSearchPayload;
  legacy: CatalogSearchPayload;
}>> {
  if (documents.length > CATALOG_SEARCH_LIMITS.documentsPerScope) {
    throw new TypeError(`${scope} exceeds the Catalog search document limit`);
  }
  const documentSetHash = sha256(canonicalizeJson(documents));
  const rawSnapshot = z.json().parse(
    JSON.parse(await buildOramaSnapshot(documents)) as unknown,
  );
  const expectedKeys = new Set(documents.map(({ key }) => key));
  const restored = await restoreOramaSnapshot({
    snapshot: rawSnapshot,
    documentCount: documents.length,
    decodeDocument: (value) => catalogSearchDocumentSchema.parse(value),
    validateDocuments: (value) => policy.validateDocumentKeys(
      scope,
      value,
      expectedKeys,
    ),
  });
  if (canonicalizeJson(restored.documents) !== canonicalizeJson(documents)) {
    throw new TypeError(`${scope} Orama snapshot changed the canonical documents`);
  }
  const orama = payload(rawSnapshot);
  const encodedDocuments = searchDocumentsCodec.encode({
    sourceVersion,
    scope,
    documentSetHash,
    documents: [...documents],
  });
  const admittedDocuments = policy.documents.safeDecode(encodedDocuments);
  if (!admittedDocuments.success) throw admittedDocuments.error;
  const legacy = payload(admittedDocuments.data, true);
  assertPayloadBudget(`${scope}.orama.json`, orama, CATALOG_SEARCH_LIMITS.oramaBytes);
  assertPayloadBudget(`${scope}.legacy.json`, legacy, CATALOG_SEARCH_LIMITS.legacyBytes);

  return Object.freeze({
    descriptor: {
      documentCount: documents.length,
      documentSetHash,
      artifacts: {
        orama: { sha256: orama.sha256 },
        legacy: { sha256: legacy.sha256 },
      },
    },
    orama,
    legacy,
  });
}

/** Encode a content-addressed manifest without changing the persisted format. */
export function buildSearchManifest({
  sourceVersion, generatedAt, scopes, policy,
}: Readonly<{
  sourceVersion: string;
  generatedAt: string;
  scopes: Readonly<Record<string, CatalogSearchScopeDescriptor>>;
  policy: SearchArtifactPolicy;
}>): Readonly<{
  manifest: CatalogSearchManifest;
  manifestPayload: CatalogSearchPayload;
  searchRevision: `sha256:${string}`;
}> {
  const descriptor = catalogSearchRevisionDescriptorSchema.parse({
    schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
    data: { sourceVersion, format: CATALOG_SEARCH_FORMAT, scopes },
  });
  const searchRevision = sha256(canonicalizeJson(descriptor));
  // The timestamp remains in the served manifest, outside its content-addressed revision.
  const encoded = searchManifestCodec.encode({ ...descriptor.data, generatedAt, searchRevision });
  const admitted = policy.manifest.safeDecode(encoded);
  if (!admitted.success) throw admitted.error;
  const manifest = admitted.data;
  const manifestPayload = payload(manifest, true);
  assertPayloadBudget('manifest.json', manifestPayload, CATALOG_SEARCH_LIMITS.manifestBytes);
  return Object.freeze({ manifest, manifestPayload, searchRevision });
}
