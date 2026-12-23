import 'server-only';

import {
  UnsupportedRegistryWireSchemaVersionError,
  registryOpeningDirectoryLocatorSchemaV1,
  assertRegistrySnapshotDescriptorFreshAtV1,
} from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema, registryContentUrl } from '@daoyuan/domain/registry/authority';
import {
  authenticateOpeningDirectoryCanonicalBytes,
  selectOpeningDirectoryReleases,
  type VerifiedOpeningDirectoryV1,
  openingDirectoryMatchesReleases,
} from '@daoyuan/domain/registry/opening-directory';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './registry-reader';

import * as Effect from 'effect/Effect';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createColdReadLeases } from './cold-read-lease';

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

/**
 * Each call obtains a current authenticated snapshot and checks its complete
 * validity interval, including cache hits. Only immutable directory validation
 * is shared across calls; user access remains owned by the HTTP operation.
 */
export function createMaterializedOpeningDirectoryReader(options: Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  fetchBytes: MaterializedOpeningDirectoryByteFetcher;
  now?: () => number;
  /** Runs the cold-read leases; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>): MaterializedOpeningDirectoryReader {
  const now = options.now ?? Date.now;
  // Isolate scope holds only settled values: verified directories and the
  // leases of directories being read cold. Each request reads and verifies with
  // its own I/O, so a canceled request cannot strand another.
  const verifiedDirectories = new Map<string, VerifiedOpeningDirectoryV1>();
  const coldReads = createColdReadLeases();
  const runOptions = options.runner === undefined ? {} : { runner: options.runner };

  function remember(sha256: string, directory: VerifiedOpeningDirectoryV1): void {
    verifiedDirectories.delete(sha256);
    verifiedDirectories.set(sha256, directory);
    if (verifiedDirectories.size > 2) {
      const oldest = verifiedDirectories.keys().next().value;
      if (oldest !== undefined) verifiedDirectories.delete(oldest);
    }
  }

  const unavailable = (cause: unknown) => new MaterializedOpeningDirectoryReadError('unavailable', { cause });

  const requireFresh = (snapshot: MaterializedRegistrySnapshot) => Effect.try({
    try: () => assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now()),
    catch: unavailable,
  });

  const verifyDirectory = Effect.fn('registry.materialized.verify-opening-directory')(function* (
    directoryUrl: string,
    locator: Readonly<{ sha256: string; byteLength: number }>,
  ): Effect.fn.Return<VerifiedOpeningDirectoryV1, MaterializedOpeningDirectoryReadError> {
    const bytes = yield* Effect.tryPromise({
      try: () => options.fetchBytes(directoryUrl, {
        cache: 'force-cache', expectedByteLength: locator.byteLength,
      }),
      catch: unavailable,
    });
    return yield* Effect.tryPromise({
      try: () => authenticateOpeningDirectoryCanonicalBytes(bytes, locator),
      catch: (cause) => cause,
    }).pipe(
      Effect.flatMap((authenticated) => Effect.try({ try: () => {
        // The digest was the last await: reuse a directory another request
        // settled meanwhile, or decode and remember it in one synchronous run.
        const settled = verifiedDirectories.get(locator.sha256);
        if (settled) return settled;
        const verified = authenticated.decode();
        remember(locator.sha256, verified);
        return verified;
      }, catch: (cause) => cause })),
      Effect.mapError((error) => new MaterializedOpeningDirectoryReadError(
        error instanceof UnsupportedRegistryWireSchemaVersionError
          ? 'incompatible' : 'invalid-directory',
        { cause: error },
      )),
    );
  });

  const read = Effect.fn('registry.materialized.read-opening-directory')(function* (): Effect.fn.Return<
    string,
    MaterializedOpeningDirectoryReadError
  > {
    const snapshot = yield* Effect.tryPromise({ try: () => options.loadSnapshot(), catch: unavailable });
    yield* requireFresh(snapshot);
    if (snapshot.index.openingDirectory === null) {
      return yield* Effect.fail(new MaterializedOpeningDirectoryReadError('incompatible'));
    }
    const { locator, directoryUrl } = yield* Effect.try({
      try: () => {
        const parsed = registryOpeningDirectoryLocatorSchemaV1.parse(snapshot.index.openingDirectory);
        const base = registryContentBaseUrlSchema.parse(snapshot.descriptor.contentBaseUrl);
        const url = registryContentUrl(base, parsed.pathname);
        if (url === null) throw new TypeError('Invalid locator');
        return { locator: parsed, directoryUrl: url };
      },
      catch: (cause) => new MaterializedOpeningDirectoryReadError('invalid-directory', { cause }),
    });

    const { sha256 } = locator;
    const directory = yield* coldReads.read(
      sha256,
      () => verifiedDirectories.get(sha256),
      verifyDirectory(directoryUrl, locator),
    );
    // Every read, cached or not, checks the directory against its own snapshot.
    if (directory.identity.byteLength !== locator.byteLength) {
      return yield* Effect.fail(new MaterializedOpeningDirectoryReadError('invalid-directory'));
    }
    // The signed Index identifies the complete current source set; no ReleaseDocument reads are needed.
    if (!openingDirectoryMatchesReleases(directory.wire, selectOpeningDirectoryReleases(snapshot.index))) {
      return yield* Effect.fail(new MaterializedOpeningDirectoryReadError('invalid-directory'));
    }
    yield* requireFresh(snapshot);
    remember(sha256, directory);
    return directory.identity.canonicalJson;
  });

  return () => runPromise(read(), runOptions);
}
