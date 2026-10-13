import 'server-only';


import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';
import { identifyOpeningDirectory, selectOpeningDirectoryReleases, type VerifiedOpeningDirectoryV1 } from '@/modules/registry/domain/opening-directory';
import type { RegistryIndex } from '@/modules/registry/domain/snapshot-index';
import { verifyReleaseDocumentBytesAgainstIndexReleaseV1 } from '@/modules/registry/domain/snapshot-verification';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@/modules/registry/domain/snapshot-common';

/** Resolves only each package's currently visible release, under its pinned Index identity. */
export async function composeRegistryOpeningDirectory(input: Readonly<{
  index: RegistryIndex;
  readReleaseDocument(pathname: string): Promise<Uint8Array>;
  incoming?: Readonly<{ packageId: string; version: string; bytes: Uint8Array }>;
  beforeBatch?(): Promise<void>;
}>): Promise<VerifiedOpeningDirectoryV1> {
  const releases: Parameters<typeof buildOpeningDirectory>[0][number][] = [];
  const selected = selectOpeningDirectoryReleases(input.index);
  // Bound both document count and bytes, and renew once per batch, rather than
  // serializing every GET behind a separate claim transaction.
  const batchSize = 4;
  for (let offset = 0; offset < selected.length;) {
    let end = offset;
    let byteLength = 0;
    while (end < selected.length && end - offset < batchSize) {
      const nextByteLength = selected[end]!.release.releaseDocument.byteLength;
      if (end > offset && byteLength + nextByteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES) break;
      byteLength += nextByteLength;
      end += 1;
    }
    await input.beforeBatch?.();
    const batch = await Promise.allSettled(selected.slice(offset, end).map(async ({ pkg, release }) => {
      const bytes = input.incoming?.packageId === pkg.packageId && input.incoming.version === release.version
        ? input.incoming.bytes
        : await input.readReleaseDocument(release.releaseDocument.pathname);
      const { wire: document } = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(pkg, release.version, bytes);
      return {
        packageId: pkg.packageId,
        version: release.version,
        displayName: release.displayName,
        openingPresets: document.openingPresets,
        openingPresetOrder: document.ordering.openingPresetOrder,
      };
    }));
    // Finish all reads before propagating a failure; never emit a partial directory.
    for (const result of batch) {
      if (result.status === 'rejected') throw result.reason;
      releases.push(result.value);
    }
    offset = end;
  }
  return identifyOpeningDirectory(buildOpeningDirectory(releases));
}
