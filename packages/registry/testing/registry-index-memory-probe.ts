import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import type { ServerOwnedBlobPathname, WorkshopBlobMetadata, WorkshopBlobStorePort } from '@daoyuan/blob/workshop';
import { registryIndexPathnameV1 } from '@daoyuan/domain/registry/authority';
import { identifyOpeningDirectory } from '@daoyuan/domain/registry/opening-directory';
import {
  parseRegistryReleaseLocatorPathnameV1,
  verifyRegistryIndexCanonicalBytes,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryReleasePublishedMutationV5,
} from '@daoyuan/registry/domain/snapshot-publication';
import { runPromise } from '@daoyuan/effect-kit/run';

import { composeRegistryIndexPublicationV1 } from '../src/server/publication/index-composer';
import { publishRegistryIndexObjectV1 } from '../src/server/publication/object-publisher';

// One Registry Queue delivery's Index work, in order: read the current Index,
// compose the next one, publish it with readback, and read it again for the
// consumer page refresh.
const [indexPath, sha256] = process.argv.slice(2);
assert(indexPath !== undefined && sha256 !== undefined);

function releasePublished(index: RegistryIndex): RegistryReleasePublishedMutationV5 {
  const pkg = index.packages[1];
  assert(pkg?.availability === 'available' && pkg.type === 'mod');
  const latest = pkg.releases[0]!;
  const locator = parseRegistryReleaseLocatorPathnameV1(latest.releaseDocument.pathname);
  assert(locator !== null);
  const version = '1.0.9';
  const nextRelease = {
    ...latest, version, thumbnail: null,
    releaseDocument: { ...latest.releaseDocument, pathname: latest.releaseDocument.pathname.replace(latest.version, version), sha256: 'e'.repeat(64) },
    artifact: { ...latest.artifact, sha256: 'f'.repeat(64) },
  };
  return {
    kind: 'release_published',
    releasePublicationId: '018f0000-0000-7000-8000-00000000f010',
    plannedReleaseId: '018f0000-0000-7000-8000-00000000f011',
    package: { packageRecordId: locator.packageRecordId, packageId: pkg.packageId, type: 'mod', publisher: pkg.publisher },
    release: nextRelease,
    targetPackage: { ...pkg, releases: [nextRelease, ...pkg.releases] },
    publisherAuthority: { type: 'mod', publisher: {
      publisherId: pkg.publisher.publisherId, publicProjectionRevision: 1, publicProjectionChangedAt: latest.publishedAt,
    } },
  };
}

function memoryPublicStore(): WorkshopBlobStorePort<'public'> {
  const objects = new Map<string, { body: Uint8Array; metadata: WorkshopBlobMetadata<'public'> }>();
  return {
    access: 'public',
    async put(input) {
      assert(input.body instanceof Uint8Array);
      const url = `https://objects.example/${input.pathname}`;
      const metadata: WorkshopBlobMetadata<'public'> = {
        pathname: input.pathname, url, downloadUrl: `${url}?download=1`, contentType: input.contentType,
        contentDisposition: 'inline', cacheControl: `public, max-age=${input.cacheControlMaxAge}`,
        etag: 'index', size: input.body.byteLength, uploadedAt: new Date(),
      };
      // A provider holds its own copy of the uploaded body.
      objects.set(input.pathname, { body: Uint8Array.from(input.body), metadata });
      return metadata;
    },
    async get(pathname) {
      const object = objects.get(pathname);
      if (object === undefined) return null;
      let offset = 0;
      return { metadata: object.metadata, stream: new ReadableStream<Uint8Array>({
        pull(controller) {
          if (offset >= object.body.byteLength) controller.close();
          else controller.enqueue(object.body.slice(offset, offset += 65_536));
        },
      }) };
    },
    async head(pathname) { return objects.get(pathname)?.metadata ?? null; },
    async delete() { throw new Error('This probe never deletes objects'); },
  };
}

const bytes = new Uint8Array(await readFile(indexPath));
const current = await verifyRegistryIndexCanonicalBytes(bytes, { sha256, byteLength: bytes.byteLength });
const mutation = releasePublished(current.current);
const emptyDirectory = await identifyOpeningDirectory({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
const composition = await composeRegistryIndexPublicationV1({
  base: { kind: 'previous', verifiedIndex: current },
  sourceEnvelope: registrySnapshotPublicationSourceCodec.encode(mutation),
  resolveOpeningDirectory: async () => ({ directory: emptyDirectory, stored: false }),
  expectedReleaseExecutionIdentity: {
    releasePublicationId: mutation.releasePublicationId, plannedReleaseId: mutation.plannedReleaseId,
    packageRecordId: mutation.package.packageRecordId, version: mutation.release.version,
  },
});
const { identity } = composition.verifiedIndex;
const published = await runPromise(publishRegistryIndexObjectV1({
  store: memoryPublicStore(),
  pathname: registryIndexPathnameV1(identity.sha256) as ServerOwnedBlobPathname,
  verifiedIndex: composition.verifiedIndex,
}));
await verifyRegistryIndexCanonicalBytes(identity.bytes, identity);
process.stdout.write(`${JSON.stringify({
  indexBytes: bytes.byteLength,
  publishedBytes: published.identity.byteLength,
})}\n`);
