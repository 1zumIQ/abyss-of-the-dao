import 'server-only';

import {
  UnsupportedRegistryWireSchemaVersionError,
} from '@/modules/registry/domain/snapshot-codec';
import {
  verifyOpeningDirectoryCanonicalBytes,
  type VerifiedOpeningDirectoryV1,
} from '@/modules/registry/domain/opening-directory';
import {
  registryContentBaseUrlSchema,
  registryOpeningDirectoryLocatorSchemaV1,
} from '@/modules/registry/domain/snapshot-common';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
} from '@/modules/registry/domain/snapshot-descriptor';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './materialized-registry-reader';

export type MaterializedOpeningDirectoryByteFetcher = (
  url: string,
  options: Readonly<{ cache: 'force-cache'; expectedByteLength: number }>,
) => Promise<Uint8Array>;

export type MaterializedOpeningDirectoryReader = () => Promise<string>;

export class MaterializedOpeningDirectoryReadError extends Error {
  constructor(readonly code: 'unavailable' | 'incompatible' | 'invalid-directory') {
    super('Workshop opening directory cannot be read');
    this.name = 'MaterializedOpeningDirectoryReadError';
  }
}

/** The signed Index identifies the complete current source set; no RD reads are needed. */
function assertCurrentDirectorySources(
  snapshot: MaterializedRegistrySnapshot,
  directory: VerifiedOpeningDirectoryV1,
): void {
  const expected = snapshot.index.packages.flatMap((pkg) => {
    if (pkg.availability !== 'available') return [];
    const release = pkg.releases.find((candidate) => candidate.availability === 'available');
    return !release || release.counts.openingPresets === 0 ? [] : [{
      packageId: pkg.packageId,
      version: release.version,
      displayName: release.displayName,
      count: release.counts.openingPresets,
    }];
  }).sort((left, right) => left.packageId < right.packageId ? -1 : left.packageId > right.packageId ? 1 : 0);
  const { sources, presets } = directory.wire.data;
  const sourceCounts = new Map<number, number>();
  for (const preset of presets) {
    sourceCounts.set(preset.source, (sourceCounts.get(preset.source) ?? 0) + 1);
  }
  if (expected.length !== sources.length || expected.some((source, index) => (
    source.packageId !== sources[index]?.packageId
    || source.version !== sources[index]?.version
    || source.displayName !== sources[index]?.displayName
    || source.count !== sourceCounts.get(index)
  ))) {
    throw new MaterializedOpeningDirectoryReadError('invalid-directory');
  }
}

/**
 * Each call obtains a current authenticated snapshot and checks its complete
 * validity interval, including cache hits. Only immutable directory validation
 * is shared across calls; user access remains owned by the HTTP operation.
 */
export function createMaterializedOpeningDirectoryReader(options: Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  fetchBytes: MaterializedOpeningDirectoryByteFetcher;
  now?: () => number;
}>): MaterializedOpeningDirectoryReader {
  const now = options.now ?? Date.now;
  const verifiedDirectories = new Map<string, VerifiedOpeningDirectoryV1>();
  const inFlight = new Map<string, Promise<VerifiedOpeningDirectoryV1>>();

  function assertFresh(snapshot: MaterializedRegistrySnapshot): void {
    try {
      assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    } catch {
      throw new MaterializedOpeningDirectoryReadError('unavailable');
    }
  }

  return async () => {
    let snapshot: MaterializedRegistrySnapshot;
    try {
      snapshot = await options.loadSnapshot();
    } catch {
      throw new MaterializedOpeningDirectoryReadError('unavailable');
    }
    assertFresh(snapshot);
    if (snapshot.index.openingDirectory === null) {
      throw new MaterializedOpeningDirectoryReadError('incompatible');
    }
    let locator;
    let directoryUrl: string;
    try {
      locator = registryOpeningDirectoryLocatorSchemaV1.parse(snapshot.index.openingDirectory);
      const base = registryContentBaseUrlSchema.parse(snapshot.descriptor.contentBaseUrl);
      directoryUrl = new URL(locator.pathname, base).toString();
      if (directoryUrl !== `${base}${locator.pathname}`) throw new TypeError('Invalid locator');
    } catch {
      throw new MaterializedOpeningDirectoryReadError('invalid-directory');
    }

    let directory = verifiedDirectories.get(locator.sha256);
    if (!directory) {
      let pending = inFlight.get(locator.sha256);
      if (!pending) {
        const identity = locator;
        pending = (async () => {
          let bytes: Uint8Array;
          try {
            bytes = await options.fetchBytes(directoryUrl, {
              cache: 'force-cache', expectedByteLength: identity.byteLength,
            });
          } catch {
            throw new MaterializedOpeningDirectoryReadError('unavailable');
          }
          try {
            return await verifyOpeningDirectoryCanonicalBytes(bytes, identity);
          } catch (error) {
            throw new MaterializedOpeningDirectoryReadError(
              error instanceof UnsupportedRegistryWireSchemaVersionError
                ? 'incompatible' : 'invalid-directory',
            );
          }
        })();
        inFlight.set(locator.sha256, pending);
        void pending.finally(() => {
          if (inFlight.get(identity.sha256) === pending) inFlight.delete(identity.sha256);
        }).catch(() => undefined);
      }
      directory = await pending;
    }
    if (directory.identity.byteLength !== locator.byteLength) {
      throw new MaterializedOpeningDirectoryReadError('invalid-directory');
    }
    assertCurrentDirectorySources(snapshot, directory);
    assertFresh(snapshot);
    verifiedDirectories.delete(locator.sha256);
    verifiedDirectories.set(locator.sha256, directory);
    if (verifiedDirectories.size > 2) {
      const oldest = verifiedDirectories.keys().next().value;
      if (oldest !== undefined) verifiedDirectories.delete(oldest);
    }
    return directory.identity.canonicalJson;
  };
}
