import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { workshopRegistryPublicationBusinessPort } from '@daoyuan/publication/server/registry-publication-business-port';
import { publicationCanonicalIdentity } from '@daoyuan/publication/server/canonical';
import { registryAvailablePackageSchemaV5 } from '@daoyuan/domain/registry/snapshot';
import { decodeReleaseDocumentWire, releaseDocumentCounts } from '@daoyuan/domain/registry/release-document';
import { readVerifiedPublicationArtifact, publicationFinalizationIdentity } from '@daoyuan/publication/server/verified-build-content';
import type { WorkshopBlobStorePort, WorkshopBlobMetadata, ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';

import { encodeProjectedReleaseDocument } from '../src/server/publication/projected-document';
import { projectReleaseDocumentWireV1 } from '../src/server/publication/release-document-projector';
import { publishReleaseDocumentObjectV1 } from '../src/server/publication/object-publisher';
import { createLargePublicationRead } from './large-publication-fixture';

const shape = process.argv[2];
assert(shape === 'dense' || shape === 'prose' || shape === 'unsplittable' || shape === 'script');
const samples: Array<{ stage: string; heap: number; arrayBuffers: number }> = [];
function sample(stage: string) {
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  samples.push({ stage, heap: heapUsed, arrayBuffers });
  if (process.env.DAOYUAN_MEMORY_PROBE_VERBOSE === 'true') process.stderr.write(`${JSON.stringify(samples.at(-1))}\n`);
}

async function buildAndProject(shape: Parameters<typeof createLargePublicationRead>[0]) {
  const { read, bytes, signatureVerifier } = await createLargePublicationRead(shape);
  if (shape === 'script') {
    assert.equal(read.build.data.signedManifest.manifest.schemaVersion, 3);
    assert(read.build.data.signedManifest.manifest.payload.files.some(file => file.path.startsWith('scripts/') && file.byteLength > 1_024 * 1_024));
  }
  const upload = new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(bytes); controller.close(); },
  }));
  const uploadedHash = createHash('sha256');
  for await (const chunk of upload.body!) uploadedHash.update(chunk);
  assert.equal(uploadedHash.digest('hex'), read.build.data.artifact.sha256);
  sample('built-and-uploaded');
  const compiled = readVerifiedPublicationArtifact(bytes, read.build.data, signatureVerifier);
  const document = projectReleaseDocumentWireV1(read, workshopRegistryPublicationBusinessPort, compiled);
  sample('projected');
  return { read, verified: encodeProjectedReleaseDocument(document) };
}

const { read, verified } = await buildAndProject(shape);
sample('verified');
const evidence = publicationFinalizationIdentity(read);
const current = decodeReleaseDocumentWire(verified.wire);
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
assert.equal(publicationCanonicalIdentity(read.submissionContent.envelope).sha256, read.submissionContent.hash);
assert.equal(publicationFinalizationIdentity(read), evidence);
sample('rechecked');
workshopRegistryPublicationBusinessPort.projectPackageRelease(read, read.build.data.builtAt);
sample('private-release');
process.stdout.write(`${JSON.stringify({ shape, submissionBytes: read.submissionContent.payloadBytes,
  artifactBytes: read.build.data.artifact.byteLength, documentBytes: verified.identity.byteLength, samples })}\n`);
