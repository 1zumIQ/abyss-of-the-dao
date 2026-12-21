/** Isolated publication bytes; production readers and authentication own every admission decision. */
import { generateKeyPairSync } from 'node:crypto';
import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import type { DpopConsumerReplayPort } from '@daoyuan/auth/server/dpop-consumer';
import { createWorkshopAccessPolicy } from '@daoyuan/workshop-governance/access/server';
import { createArtifactConsumerAuthenticator } from '@daoyuan/registry/server/artifact-consumer-auth';
import { createArtifactConsumerDpopVerifier } from '@daoyuan/registry/server/artifact-consumer-dpop';
import { createConsumerPreviewAuthorizer } from '@/platform/registry/consumer-preview-access';
import { createWorkshopEntryPreviewHttpHandler } from '@/platform/registry/entry-preview-http';
import { loadWorkshopModalEntryWithDependencies } from '@daoyuan/registry/server/modal-entry';
import { createMaterializedRegistryReader } from '@daoyuan/registry/server/materialized/registry-reader';
import { loadVerifiedMaterializedReleaseDocument } from '@daoyuan/registry/server/materialized/release-document';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from '@daoyuan/registry/server/publication/signer';
import { identifyRegistryIndex, registryIndexWireSchemaV3 } from '@daoyuan/domain/registry/snapshot';
import { registryOpeningDirectoryPathnameV1 } from '@daoyuan/domain/registry/authority';
import { identifyReleaseDocument, releaseDocumentWireSchemaV2 } from '@daoyuan/domain/registry/release-document';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';

export const previewFixtureEntry = workshopModalTestIds;
export const previewFixturePath = `/workshop/api/registry/packages/${encodeURIComponent(previewFixtureEntry.packageId)}/releases/${previewFixtureEntry.version}/entries/${previewFixtureEntry.entryId}/preview`;

export async function createAuthenticatedPreviewFixture(environment: Readonly<Record<string, string | undefined>>, replay: DpopConsumerReplayPort) {
  const { packageId, version, entryId } = previewFixtureEntry;
  const document = releaseDocumentWireSchemaV2.parse({
    schemaVersion: 2,
    package: { type: 'dlc', id: packageId, name: 'daoyuan.cloud_guest', version, displayName: '云海访客' },
    summary: 'Local signed preview acceptance', tags: [],
    artifact: { sha256: 'a'.repeat(64), byteLength: 1024, mediaType: 'application/vnd.daoyuan.dymod+zip' },
    dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {},
    entries: { [entryId]: { type: 'character', defaultEnabled: true, content: { ...createWorkshopModalTestDocument(), images: [] } } },
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [], openingPresetOrder: [] },
    openingPresets: {}, readme: '', styles: {}, assets: {},
  });
  const documentIdentity = await identifyReleaseDocument(document);
  const documentPath = `packages/018f0000-0000-7000-8000-000000000001/releases/${version}/release-document.json`;
  const index = registryIndexWireSchemaV3.parse({
    schemaVersion: 3, cardManifests: [],
    openingDirectory: { pathname: registryOpeningDirectoryPathnameV1('b'.repeat(64)), sha256: 'b'.repeat(64), byteLength: 128 },
    packages: [{ packageId, type: 'dlc', publisher: null, availability: 'available', releases: [{
      version, displayName: document.package.displayName, summary: document.summary, tags: [],
      publishedAt: new Date().toISOString(), availability: 'available', artifact: document.artifact,
      dependencies: document.dependencies, conflicts: {}, thumbnail: null,
      counts: { dependencies: 1, conflicts: 0, worldbookEntries: 0, characterEntries: 1, regexEntries: 0, styles: 0, assets: 0, openingPresets: 0 },
      releaseDocument: { pathname: documentPath, sha256: documentIdentity.sha256, byteLength: documentIdentity.byteLength, mediaType: 'application/json' },
    }] }],
  });
  const indexIdentity = await identifyRegistryIndex(index);
  const keys = generateKeyPairSync('ed25519');
  const keyId = 'browser-preview-fixture';
  const contentBaseUrl = 'https://preview-fixture.invalid/';
  const signed = createEd25519RegistrySnapshotDescriptorSignerV1({ trustDomain: 'preview', keyId, privateKey: keys.privateKey }).sign({
    trustDomain: 'preview', generation: '1', createdAtEpochMilliseconds: Date.now() - 1000, contentBaseUrl,
    indexIdentity: { sha256: indexIdentity.sha256, byteLength: indexIdentity.byteLength },
  });
  const bytes = new Map([[signed.descriptor.indexPath, indexIdentity.bytes], [documentPath, documentIdentity.bytes]]);
  const fetchBytes = async (url: string) => {
    if (!url.startsWith(contentBaseUrl)) throw new Error('Unexpected fixture origin');
    const value = bytes.get(url.slice(contentBaseUrl.length));
    if (!value) throw new Error('Missing fixture publication bytes');
    return Uint8Array.from(value);
  };
  const loadSnapshot = createMaterializedRegistryReader({
    readCurrentPointer: async () => signed.identity.bytes,
    fetchImmutableBytes: fetchBytes,
    builtInTrustRoot: { trustDomain: 'preview', contentBaseUrl, keys: [{ keyId, rawPublicKey: Buffer.from(keys.publicKey.export({ format: 'jwk' }).x!, 'base64url') }] },
  });
  const authorize = createConsumerPreviewAuthorizer({
    readAccess: createWorkshopAccessPolicy({ readSession: readVerifiedAuthSession, accessProvider: { evaluate: async subject => subject === '123456789012345678' } }),
    authenticate: createArtifactConsumerAuthenticator({ dpopVerifier: createArtifactConsumerDpopVerifier({ environment, replay }) }),
    // As in the OAuth fixture, Redis rate persistence is isolated; identity and
    // proof/replay checks are real and must complete before this port is used.
    admitSiteRequest: async () => ({ allowed: true }),
  });
  return createWorkshopEntryPreviewHttpHandler({
    environment, authorize,
    loadEntry: params => loadWorkshopModalEntryWithDependencies(params, {
      loadSnapshot,
      getRuntime: () => ({ fetchReleaseDocumentBytes: fetchBytes, releaseDocuments: loadSnapshot.releaseDocuments }),
      loadVerified: loadVerifiedMaterializedReleaseDocument,
    }),
  });
}
