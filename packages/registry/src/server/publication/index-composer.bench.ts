import 'server-only';

// Read-only production profile. Run from apps/workshop with:
// node --conditions=react-server --import tsx src/server/publication/index-composer.bench.ts

import { createHash } from 'node:crypto';

import * as Effect from 'effect/Effect';
import semver from 'semver';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import {
  parseRegistryReleaseLocatorPathnameV1,
  assertRegistrySnapshotDescriptorFreshAtV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistryIndexCanonicalBytes,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { OPENING_DIRECTORY_MAX_BYTES } from '@daoyuan/domain/opening/directory';
import { REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE } from '@daoyuan/domain/registry/snapshot-limits';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryReleasePublishedMutationV5,
} from '@daoyuan/registry/domain/snapshot-publication';
import { verifyOpeningDirectoryCanonicalBytes } from '@daoyuan/domain/registry/opening-directory';
import { REGISTRY_DISCOVERY_PATH_V1, REGISTRY_INDEX_MAX_CANONICAL_BYTES, REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/authority';
import { composeRegistryIndexPublicationV1 } from './index-composer';

const CURRENT_URL = `https://daoyuan.mayuworld.com${REGISTRY_DISCOVERY_PATH_V1}`;
const CONTENT_BASE_URL = 'https://workshop-objects.daoyuan.mayuworld.com/';
const READ_TIMEOUT_MS = 30_000;
const SAMPLE_COUNT = 3;
const releasePublicationId = '018f0000-0000-7000-8000-000000000010';
const plannedReleaseId = '018f0000-0000-7000-8000-000000000011';

type Sample = Readonly<{ wallMs: number; cpuMs: number }>;

/** One read, its body included, within `READ_TIMEOUT_MS`. */
function fetchBytesWithinLimit(url: string, maxBytes: number): Promise<Uint8Array> {
  return runServerEffect(Effect.tryPromise({
    try: (signal) => readBytesWithinLimit(url, maxBytes, signal),
    catch: (cause) => cause,
  }).pipe(Effect.timeoutOrElse({
    duration: READ_TIMEOUT_MS,
    orElse: () => Effect.fail(new Error(`Registry profile read timed out: ${url}`)),
  })));
}

async function readBytesWithinLimit(url: string, maxBytes: number, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'error',
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
    throw new Error(`Registry profile read failed: ${url} (${response.status})`);
  }
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && Number(declaredLength) > maxBytes) {
    throw new RangeError(`Registry profile object exceeds ${maxBytes} bytes: ${url}`);
  }
  if (response.body === null) throw new Error(`Registry profile object has no body: ${url}`);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new RangeError(`Registry profile object exceeds ${maxBytes} bytes: ${url}`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function immutableUrl(pathname: string): string {
  const url = new URL(pathname, CONTENT_BASE_URL);
  if (url.toString() !== `${CONTENT_BASE_URL}${pathname}`) {
    throw new TypeError('Registry immutable pathname escaped the production content origin');
  }
  return url.toString();
}

function localHash(label: string): string {
  return createHash('sha256').update(`read-only registry profile: ${label}`).digest('hex');
}

function localReleaseMutation(
  index: RegistryIndex,
  publishedAt: string,
): RegistryReleasePublishedMutationV5 {
  const pkg = index.packages.find((candidate) => (
    candidate.availability === 'available'
    && candidate.type === 'mod'
    && candidate.releases.length < REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE
    && candidate.releases[0]?.availability === 'available'
    && candidate.releases.every((release) => release.counts.openingPresets === 0)
  ));
  if (!pkg || pkg.availability !== 'available' || pkg.type !== 'mod') {
    throw new Error('No existing MOD package can accept a local release without changing the OpeningDirectory');
  }
  const latest = pkg.releases[0];
  if (latest.availability !== 'available') throw new Error('Expected an available latest release');
  const version = semver.inc(latest.version, 'patch');
  if (version === null) throw new Error('Unable to increment the latest release version');
  const locator = parseRegistryReleaseLocatorPathnameV1(latest.releaseDocument.pathname);
  if (locator === null) throw new Error('Verified release has no package record locator');

  const nextRelease = {
    ...latest,
    version,
    publishedAt,
    thumbnail: null,
    releaseDocument: {
      ...latest.releaseDocument,
      pathname: `packages/${locator.packageRecordId}/releases/${version}/release-document.json`,
      sha256: localHash(`${pkg.packageId}:${version}:document`),
    },
    artifact: {
      ...latest.artifact,
      sha256: localHash(`${pkg.packageId}:${version}:artifact`),
    },
  };
  return {
    kind: 'release_published',
    releasePublicationId,
    plannedReleaseId,
    package: {
      packageRecordId: locator.packageRecordId,
      packageId: pkg.packageId,
      type: 'mod',
      publisher: pkg.publisher,
    },
    release: nextRelease,
    targetPackage: { ...pkg, releases: [nextRelease, ...pkg.releases] },
    publisherAuthority: {
      type: 'mod',
      publisher: {
        publisherId: pkg.publisher.publisherId,
        publicProjectionRevision: 1,
        publicProjectionChangedAt: publishedAt,
      },
    },
  };
}

async function measure(action: () => unknown | Promise<unknown>): Promise<Sample> {
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  await action();
  const cpu = process.cpuUsage(cpuStart);
  return {
    wallMs: performance.now() - wallStart,
    cpuMs: (cpu.user + cpu.system) / 1_000,
  };
}

async function profile(label: string, action: () => unknown | Promise<unknown>): Promise<void> {
  await action();
  const samples: Sample[] = [];
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    samples.push(await measure(action));
  }
  const median = (key: keyof Sample) => samples.map((sample) => sample[key])
    .sort((left, right) => left - right)[Math.floor(SAMPLE_COUNT / 2)];
  process.stdout.write(`${label}: wall=${median('wallMs')?.toFixed(1)}ms cpu=${median('cpuMs')?.toFixed(1)}ms\n`);
}

async function main(): Promise<void> {
  const descriptorBytes = await fetchBytesWithinLimit(
    CURRENT_URL,
    REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  );
  const verifiedDescriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(descriptorBytes);
  const descriptor = verifiedDescriptor.wire;
  if (descriptor.trustDomain !== 'production' || descriptor.contentBaseUrl !== CONTENT_BASE_URL) {
    throw new Error('Current descriptor does not identify the pinned production content origin');
  }
  assertRegistrySnapshotDescriptorFreshAtV1(descriptor, Date.now());

  const indexBytes = await fetchBytesWithinLimit(
    immutableUrl(descriptor.indexPath),
    REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  );
  const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes);
  const directoryLocator = verifiedIndex.current.openingDirectory;
  if (directoryLocator === null) throw new Error('Current Index has no OpeningDirectory');
  const directoryBytes = await fetchBytesWithinLimit(
    immutableUrl(directoryLocator.pathname),
    OPENING_DIRECTORY_MAX_BYTES,
  );
  const verifiedDirectory = await verifyOpeningDirectoryCanonicalBytes(
    directoryBytes,
    directoryLocator,
  );

  const mutation = localReleaseMutation(verifiedIndex.current, descriptor.createdAt);
  const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode(mutation);
  const compositionInput = {
    base: { kind: 'previous' as const, verifiedIndex },
    sourceEnvelope,
    expectedReleaseExecutionIdentity: {
      releasePublicationId,
      plannedReleaseId,
      packageRecordId: mutation.package.packageRecordId,
      version: mutation.release.version,
    },
    resolveOpeningDirectory: async () => ({ directory: verifiedDirectory, stored: true }),
  };
  const releaseCount = verifiedIndex.current.packages.reduce(
    (count, pkg) => count + pkg.releases.length,
    0,
  );
  process.stdout.write(`current: generation=${descriptor.generation} packages=${verifiedIndex.current.packages.length} releases=${releaseCount} cardManifests=${verifiedIndex.current.cardManifests.length} indexBytes=${indexBytes.byteLength} openingDirectoryBytes=${directoryBytes.byteLength} sha256=${verifiedIndex.identity.sha256}\n`);
  process.stdout.write(`local mutation: package=${mutation.package.packageId} version=${mutation.release.version} existingReleases=${mutation.targetPackage.releases.length - 1}\n`);

  await profile('current Index verification', () => verifyRegistryIndexBytesAgainstDescriptorV1(
    descriptor,
    indexBytes,
  ));
  const composed = await composeRegistryIndexPublicationV1(compositionInput);
  if (composed.kind !== 'release_published') throw new Error('Expected a composed release');
  await profile('release Index composition', () => composeRegistryIndexPublicationV1(compositionInput));
  const composedBytes = composed.verifiedIndex.identity.bytes;
  await profile('composed bytes re-verification', () => verifyRegistryIndexCanonicalBytes(
    composedBytes,
    composed.verifiedIndex.identity,
  ));
  const readback = await verifyRegistryIndexCanonicalBytes(
    composedBytes,
    composed.verifiedIndex.identity,
  );
  if (readback.identity.sha256 !== composed.verifiedIndex.identity.sha256) {
    throw new Error('Composed Index identity changed on readback');
  }
  process.stdout.write(`composed: packages=${composed.verifiedIndex.current.packages.length} releases=${releaseCount + 1} canonicalBytes=${composedBytes.byteLength} sha256=${readback.identity.sha256}\n`);
}

await main();
