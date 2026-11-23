import 'server-only';

import {
  UnsupportedRegistryWireSchemaVersionError,
  registryOpeningDirectoryLocatorSchemaV1,
  assertRegistrySnapshotDescriptorFreshAtV1,
} from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import {
  authenticateOpeningDirectoryCanonicalBytes,
  selectOpeningDirectoryReleases,
  type VerifiedOpeningDirectoryV1,
} from '@daoyuan/domain/registry/opening-directory';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './registry-reader';

export type MaterializedOpeningDirectoryByteFetcher = (
  url: string,
  options: Readonly<{ cache: 'force-cache'; expectedByteLength: number }>,
) => Promise<Uint8Array>;

export type MaterializedOpeningDirectoryReader = () => Promise<string>;

export class MaterializedOpeningDirectoryReadError extends Error {
  constructor(readonly code: 'unavailable' | 'incompatible' | 'invalid-directory', options?: ErrorOptions) {
    super('Workshop opening directory cannot be read', options);
    this.name = 'MaterializedOpeningDirectoryReadError';
  }
}

/** The signed Index identifies the complete current source set; no RD reads are needed. */
function assertCurrentDirectorySources(
  snapshot: MaterializedRegistrySnapshot,
  directory: VerifiedOpeningDirectoryV1,
): void {
  const expected = selectOpeningDirectoryReleases(snapshot.index).map(({ pkg, release }) => ({
    packageId: pkg.packageId,
    version: release.version,
    displayName: release.displayName,
    count: release.counts.openingPresets,
  })).sort((left, right) => left.packageId < right.packageId ? -1 : left.packageId > right.packageId ? 1 : 0);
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
  // Isolate scope holds only settled, verified directories; each request reads
  // and verifies with its own I/O, so a canceled request cannot strand another.
  const verifiedDirectories = new Map<string, VerifiedOpeningDirectoryV1>();

  function assertFresh(snapshot: MaterializedRegistrySnapshot): void {
    try {
      assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    } catch (cause) {
      throw new MaterializedOpeningDirectoryReadError('unavailable', { cause });
    }
  }

  return async () => {
    let snapshot: MaterializedRegistrySnapshot;
    try {
      snapshot = await options.loadSnapshot();
    } catch (cause) {
      throw new MaterializedOpeningDirectoryReadError('unavailable', { cause });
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
    } catch (cause) {
      throw new MaterializedOpeningDirectoryReadError('invalid-directory', { cause });
    }

    let directory = verifiedDirectories.get(locator.sha256);
    if (!directory) {
      let bytes: Uint8Array;
      try {
        bytes = await options.fetchBytes(directoryUrl, {
          cache: 'force-cache', expectedByteLength: locator.byteLength,
        });
      } catch (cause) {
        throw new MaterializedOpeningDirectoryReadError('unavailable', { cause });
      }
      try {
        const authenticated = await authenticateOpeningDirectoryCanonicalBytes(bytes, locator);
        // The digest was the last await: reuse a directory another request
        // settled meanwhile, or decode and cache it below in one synchronous run.
        directory = verifiedDirectories.get(locator.sha256) ?? authenticated.decode();
      } catch (error) {
        throw new MaterializedOpeningDirectoryReadError(
          error instanceof UnsupportedRegistryWireSchemaVersionError
            ? 'incompatible' : 'invalid-directory',
          { cause: error },
        );
      }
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
