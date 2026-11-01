import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildPublicationArtifact } from '@daoyuan/publication/server/artifact-builder';
import { workshopRegistryPublicationBusinessPort } from '@daoyuan/publication/server/registry-publication-business-port';
import { publicationCanonicalIdentity } from '@daoyuan/publication/server/canonical';
import { createLargePublicationArtifactTestFixture } from '@daoyuan/publication/testing/artifact-fixtures';
import { publicationBuildCodec, publicationObjectLedgerSchema, releaseArtifactPathname, publicationObjectUrl } from '@daoyuan/publication/domain';
import type { PublicationFinalizationRead } from '@daoyuan/publication/server/persistence';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import { identifyRegistryCanonicalWire, registryAvailablePackageSchemaV5 } from '@daoyuan/domain/registry/snapshot';
import { releaseDocumentPersistedWireSchema, decodeReleaseDocumentWire, releaseDocumentCounts } from '@daoyuan/domain/registry/release-document';
import type { WorkshopBlobStorePort, WorkshopBlobMetadata, ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';

import { projectReleaseDocumentWireV1 } from '../src/server/publication/release-document-projector';
import { publishReleaseDocumentObjectV1 } from '../src/server/publication/object-publisher';

const shape = process.argv[2];
assert(shape === 'dense' || shape === 'prose' || shape === 'unsplittable' || shape === 'script');
const samples: Array<{ stage: string; heap: number; arrayBuffers: number }> = [];
function sample(stage: string) {
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  samples.push({ stage, heap: heapUsed, arrayBuffers });
  if (process.env.DAOYUAN_MEMORY_PROBE_VERBOSE === 'true') process.stderr.write(`${JSON.stringify(samples.at(-1))}\n`);
}

async function buildFinalization(shape: 'dense' | 'prose' | 'unsplittable' | 'script'): Promise<PublicationFinalizationRead> {
  const input = createLargePublicationArtifactTestFixture(shape);
  sample('source');
  const built = await buildPublicationArtifact(input);
  if (shape === 'script') {
    assert.equal(built.manifest.schemaVersion, 3);
    assert(built.manifest.payload.files.some(file => file.path.startsWith('scripts/') && file.byteLength > 1_024 * 1_024));
  }
  // Exercise a Fetch upload's owned body, not the artifactBytes copying getter.
  const upload = new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(built.sharedArtifactBody); controller.close(); },
  }));
  const uploadedHash = createHash('sha256');
  for await (const chunk of upload.body!) uploadedHash.update(chunk);
  assert.equal(uploadedHash.digest('hex'), built.artifactSha256);
  sample('built-and-uploaded');

  const plan = input.buildPlan.data;
  const lineage = plan.sourceLineage;
  const builtAt = '2026-07-20T00:00:00.000Z';
  const inventoryHash = '5'.repeat(64);
  const assetObjectId = '01890d57-02d8-7cc1-98a1-00000000c001';
  const artifactObjectId = '01890d57-02d8-7cc1-98a1-00000000c002';
  const common = {
    releasePublicationId: lineage.releasePublicationId,
    buildPlanHash: input.buildPlan.hash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId: lineage.packageRecordId, packageId: lineage.packageId, version: lineage.version },
    environment: plan.environment,
    publicOrigin: plan.publicOrigin,
    status: 'verified',
    createdAt: builtAt, updatedAt: builtAt, writtenAt: builtAt, verifiedAt: builtAt,
  };
  const asset = input.assets[0]!;
  const assetUrl = publicationObjectUrl(plan.publicOrigin, asset.pathname);
  const assetLedger = publicationObjectLedgerSchema.parse({
    ...common, objectId: assetObjectId, ordinal: 0,
    store: 'public', storeIdentity: plan.publicStoreIdentity, pathname: asset.pathname,
    object: { kind: 'asset', assetId: asset.assetId, ...asset.metadata },
    destination: { store: 'public', url: assetUrl, downloadUrl: `${assetUrl}?download=1`, etag: 'asset', contentType: 'image/webp' },
  });
  const artifactLedger = publicationObjectLedgerSchema.parse({
    ...common, objectId: artifactObjectId, ordinal: 1,
    store: 'private', storeIdentity: 'workshop-preview-blob-private',
    pathname: releaseArtifactPathname(lineage.packageRecordId, lineage.version),
    object: { kind: 'artifact', sha256: built.artifactSha256, byteLength: built.artifactByteLength },
    destination: { store: 'private', url: `https://private.example/${releaseArtifactPathname(lineage.packageRecordId, lineage.version)}`, etag: 'artifact', contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE },
  });
  const envelope = publicationBuildCodec.encode({
    buildId: '01890d57-02d8-7cc1-98a1-00000000c003',
    releasePublicationId: lineage.releasePublicationId,
    buildPlan: input.buildPlan.envelope, buildPlanHash: input.buildPlan.hash,
    buildProfileHash: publicationCanonicalIdentity(plan.buildProfile).sha256,
    objectInventoryHash: inventoryHash, artifactObjectId, assetObjectIds: [assetObjectId],
    signedManifest: {
      manifest: built.manifest, sha256: built.manifestSha256, byteLength: built.manifestByteLength,
      signature: { algorithm: 'Ed25519', keyId: plan.keyId, trustDomain: plan.trustDomain },
    },
    artifact: { sha256: built.artifactSha256, byteLength: built.artifactByteLength },
    verification: 'hostile_reader_verified', builtAt,
  });
  return {
    build: { envelope, data: publicationBuildCodec.decode(envelope).data, hash: publicationCanonicalIdentity(envelope).sha256 },
    submissionContent: input.submissionContent,
    artifact: artifactLedger as PublicationFinalizationRead['artifact'],
    assets: [assetLedger as PublicationFinalizationRead['assets'][number]],
    relationPackageRecords: {},
  };
}

const read = await buildFinalization(shape);
const document = projectReleaseDocumentWireV1(read, workshopRegistryPublicationBusinessPort);
sample('projected');
const verified = await identifyRegistryCanonicalWire(releaseDocumentPersistedWireSchema, document);
sample('verified');
const current = decodeReleaseDocumentWire(document);
const pathname = `packages/${read.build.data.buildPlan.data.sourceLineage.packageRecordId}/releases/${current.package.version}/release-document.json` as ServerOwnedBlobPathname;
const indexPackage = registryAvailablePackageSchemaV5.parse({
  packageId: current.package.id, type: current.package.type, availability: 'available',
  publisher: current.package.type === 'dlc' ? null : {
    publisherId: current.package.publisherId, currentDisplayName: 'Memory fixture', currentAvatarUrl: null,
  },
  releases: [{
    version: current.package.version, availability: 'available', displayName: current.package.displayName,
    summary: current.summary, tags: current.tags, publishedAt: read.build.data.builtAt,
    contentVersion: current.contentVersion, counts: releaseDocumentCounts(current),
    dependencies: current.dependencies, conflicts: current.conflicts, thumbnail: null,
    releaseDocument: { pathname, sha256: verified.identity.sha256, byteLength: verified.identity.byteLength, mediaType: 'application/json' },
    artifact: current.artifact,
  }],
});
// Disk stands in for remote object storage: uploaded bytes must not stay live
// in the same isolate simply because the regression uses a memory-backed fake.
const directory = await mkdtemp(join(tmpdir(), 'daoyuan-publication-memory-'));
let metadata: WorkshopBlobMetadata<'public'> | null = null;
const store: WorkshopBlobStorePort<'public'> = {
  access: 'public',
  async put(input) {
    assert(Buffer.isBuffer(input.body));
    await writeFile(join(directory, 'document.json'), input.body);
    const url = `https://objects.example/${input.pathname}`;
    metadata = { pathname: input.pathname, url, downloadUrl: `${url}?download=1`, contentType: input.contentType,
      contentDisposition: 'inline', cacheControl: `public, max-age=${input.cacheControlMaxAge}`,
      etag: 'document', size: input.body.byteLength, uploadedAt: new Date() };
    return metadata;
  },
  async get() {
    assert(metadata);
    const file = createReadStream(join(directory, 'document.json'));
    const chunks = file[Symbol.asyncIterator]();
    return { metadata, stream: new ReadableStream<Uint8Array>({
      async pull(controller) {
        const chunk = await chunks.next();
        if (chunk.done) controller.close();
        else { assert(Buffer.isBuffer(chunk.value)); controller.enqueue(chunk.value); }
      },
      cancel() { file.destroy(); },
    }) };
  },
  async head() { return metadata; },
  async delete() { throw new Error('This fixture never deletes remote objects'); },
};
try {
  const published = await publishReleaseDocumentObjectV1({ store, pathname, verifiedDocument: verified,
    indexPackage, releaseVersion: current.package.version });
  assert.equal(published.identity.sha256, verified.identity.sha256);
  sample('published-and-read-back');
} finally {
  await rm(directory, { recursive: true });
}
// The sealing step must recheck the locked facts even after encoding/upload.
const rechecked = projectReleaseDocumentWireV1(read, workshopRegistryPublicationBusinessPort);
assert.equal(publicationCanonicalIdentity(rechecked).sha256, verified.identity.sha256);
sample('rechecked');
process.stdout.write(`${JSON.stringify({
  shape, submissionBytes: read.submissionContent.payloadBytes,
  artifactBytes: read.build.data.artifact.byteLength,
  documentBytes: verified.identity.byteLength, samples,
})}\n`);
