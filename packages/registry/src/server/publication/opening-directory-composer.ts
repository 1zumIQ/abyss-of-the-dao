import 'server-only';

import {
  buildOpeningDirectory,
  openingDirectoryReleasesOf,
  type OpeningDirectoryRelease,
} from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, selectOpeningDirectoryReleases, type VerifiedOpeningDirectoryV1 } from '@daoyuan/domain/registry/opening-directory';
import type { RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import type { RegistryIndexProjectionChange } from '@daoyuan/registry/domain/index-projection-change';
import { releaseDocumentLinkageUnchangedV1, verifyReleaseDocumentBytesAgainstIndexReleaseV1 } from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { awaitPort } from '@daoyuan/effect-kit/ports';

type OpeningDirectoryLocator = NonNullable<RegistryIndex['openingDirectory']>;
type SelectedOpeningRelease = ReturnType<typeof selectOpeningDirectoryReleases>[number];

type OpeningDirectoryCompositionInput = Readonly<{
  index: RegistryIndex;
  readReleaseDocument(pathname: string): Promise<Uint8Array>;
  incoming?: Readonly<{ packageId: string; version: string; bytes: Uint8Array }>;
  previous?: Readonly<{
    /** The verified Index this composition overlays. */
    index: RegistryIndex;
    /** What the overlay changed in `index`'s projections. */
    change: RegistryIndexProjectionChange;
    /** The writer-version directory at `locator`; null when it is absent or not authentic. Storage transport failures throw. */
    readOpeningDirectory(locator: OpeningDirectoryLocator): Promise<VerifiedOpeningDirectoryV1 | null>;
  }>;
}>;

/**
 * Sources the directory the previous Index pins can supply in place of their
 * ReleaseDocuments: those whose Index release facts are unchanged.
 */
const reusableSources = Effect.fn('registry.publication.reusable-sources')(function* (
  input: OpeningDirectoryCompositionInput,
  selected: readonly SelectedOpeningRelease[],
): Effect.fn.Return<ReadonlyMap<string, OpeningDirectoryRelease>, unknown> {
  const reused = new Map<string, OpeningDirectoryRelease>();
  const previous = input.previous;
  if (previous === undefined) return reused;
  // A historical v1 Index pins no directory.
  const locator = previous.index.openingDirectory;
  if (locator === null) return reused;
  const prior = new Map(selectOpeningDirectoryReleases(previous.index).map((entry) => [entry.pkg.packageId, entry]));
  const candidates = selected.filter((entry) => {
    // Incoming bytes are always verified against the target Index.
    if (input.incoming?.packageId === entry.pkg.packageId && input.incoming.version === entry.release.version) return false;
    const before = prior.get(entry.pkg.packageId);
    return before !== undefined && releaseDocumentLinkageUnchangedV1(before, entry);
  });
  // Bytes are a cost proxy: read the directory only when the unchanged
  // sources' documents outweigh it. A composition with no unchanged sources,
  // or with only small unchanged sources beside a large changed one, reads
  // nothing extra.
  const candidateBytes = candidates.reduce((total, { release }) => total + release.releaseDocument.byteLength, 0);
  if (candidates.length === 0 || candidateBytes <= locator.byteLength) return reused;
  const directory = yield* awaitPort(previous.readOpeningDirectory(locator));
  if (directory === null) return reused;
  // Slices are trusted because the signed current Index pins this exact
  // directory, the writer-version reader decoded it, and every Index fact the
  // ReleaseDocument cross-check reads is unchanged for this source. A
  // projection change that alters output for already-published ReleaseDocuments
  // must bump the directory writer version, which makes this read return null.
  const slices = openingDirectoryReleasesOf(directory.wire);
  for (const { pkg, release } of candidates) {
    const slice = slices.get(pkg.packageId);
    if (
      slice?.version === release.version
      && slice.displayName === release.displayName
      && slice.openingPresetOrder.length === release.counts.openingPresets
    ) reused.set(pkg.packageId, slice);
  }
  return reused;
});

/** True when every selected source has exactly its slice in `directory`, and nothing else does. */
function directoryMatchesSources(directory: VerifiedOpeningDirectoryV1, selected: readonly SelectedOpeningRelease[]): boolean {
  const slices = openingDirectoryReleasesOf(directory.wire);
  return slices.size === selected.length && selected.every(({ pkg, release }) => {
    const slice = slices.get(pkg.packageId);
    return slice?.version === release.version
      && slice.displayName === release.displayName
      && slice.openingPresetOrder.length === release.counts.openingPresets;
  });
}

/**
 * The directory the previous Index pins, when the overlay changed no source,
 * no source's linkage and so no input of the writer. Its bytes are then the
 * directory of the new Index too, so it is neither rebuilt nor rewritten.
 */
const unchangedDirectory = Effect.fn('registry.publication.unchanged-opening-directory')(function* (
  input: OpeningDirectoryCompositionInput,
  selected: readonly SelectedOpeningRelease[],
): Effect.fn.Return<VerifiedOpeningDirectoryV1 | null, unknown> {
  const previous = input.previous;
  if (previous === undefined || previous.change.openingSources) return null;
  // A historical v1 Index pins no directory.
  const locator = previous.index.openingDirectory;
  if (locator === null) return null;
  // Incoming bytes are always verified against the target Index.
  if (selected.some(({ pkg, release }) => input.incoming?.packageId === pkg.packageId && input.incoming.version === release.version)) return null;
  // Null for a missing, damaged or other-version directory: the writer
  // format may have changed, so it is rebuilt below.
  const directory = yield* awaitPort(previous.readOpeningDirectory(locator));
  return directory !== null && directoryMatchesSources(directory, selected) ? directory : null;
});

/** Resolves only each package's currently visible release, under its pinned Index identity. */
export const composeRegistryOpeningDirectory = Effect.fn('registry.publication.compose-registry-opening-directory')(function* (
  input: OpeningDirectoryCompositionInput,
): Effect.fn.Return<VerifiedOpeningDirectoryV1, unknown> {
  const selected = selectOpeningDirectoryReleases(input.index);
  let previousDirectory: Promise<VerifiedOpeningDirectoryV1 | null> | undefined;
  const withOnePreviousRead: OpeningDirectoryCompositionInput = input.previous === undefined ? input : {
    ...input,
    // Both reuse paths read the one directory the previous Index pins.
    previous: { ...input.previous, readOpeningDirectory: (locator) => previousDirectory ??= input.previous!.readOpeningDirectory(locator) },
  };
  const unchanged = yield* unchangedDirectory(withOnePreviousRead, selected);
  if (unchanged !== null) return unchanged;
  const reused = yield* reusableSources(withOnePreviousRead, selected);
  const releases: OpeningDirectoryRelease[] = [...reused.values()];
  const pending = selected.filter(({ pkg }) => !reused.has(pkg.packageId));
  // Bound both document count and bytes per batch.
  const batchSize = 4;
  for (let offset = 0; offset < pending.length;) {
    let end = offset;
    let byteLength = 0;
    while (end < pending.length && end - offset < batchSize) {
      const nextByteLength = pending[end]!.release.releaseDocument.byteLength;
      if (end > offset && byteLength + nextByteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES) break;
      byteLength += nextByteLength;
      end += 1;
    }
    // Finish all reads before propagating a failure; never emit a partial directory.
    const batch = yield* Effect.forEach(
      pending.slice(offset, end),
      ({ pkg, release }) => Effect.result(Effect.gen(function* () {
        const bytes = input.incoming?.packageId === pkg.packageId && input.incoming.version === release.version
          ? input.incoming.bytes
          : yield* awaitPort(input.readReleaseDocument(release.releaseDocument.pathname));
        const { wire: document } = yield* awaitPort(
          verifyReleaseDocumentBytesAgainstIndexReleaseV1(pkg, release.version, bytes),
        );
        return {
          packageId: pkg.packageId,
          version: release.version,
          displayName: release.displayName,
          openingPresets: document.openingPresets,
          openingPresetOrder: document.ordering.openingPresetOrder,
        };
      }).pipe(Effect.catchDefect(Effect.fail))),
      { concurrency: 'unbounded' },
    );
    for (const result of batch) {
      if (Result.isFailure(result)) return yield* Effect.fail(result.failure);
      releases.push(result.success);
    }
    offset = end;
  }
  // Always rebuild, so reused and read sources yield self-consistent bytes.
  return yield* awaitPort(identifyOpeningDirectory(buildOpeningDirectory(releases)));
});
