import 'server-only';

import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';
import { identifyOpeningDirectory, selectOpeningDirectoryReleases, type VerifiedOpeningDirectoryV1 } from '@/modules/registry/domain/opening-directory';
import type { RegistryIndex } from '@/modules/registry/domain/snapshot-index';
import { verifyReleaseDocumentBytesAgainstIndexReleaseV1 } from '@/modules/registry/domain/snapshot-verification';

/** Resolves only each package's currently visible release, under its pinned Index identity. */
export async function composeRegistryOpeningDirectory(input: Readonly<{
  index: RegistryIndex;
  readReleaseDocument(pathname: string): Promise<Uint8Array>;
  incoming?: Readonly<{ packageId: string; version: string; bytes: Uint8Array }>;
}>): Promise<VerifiedOpeningDirectoryV1> {
  const releases: Parameters<typeof buildOpeningDirectory>[0][number][] = [];
  for (const { pkg, release } of selectOpeningDirectoryReleases(input.index)) {
    const bytes = input.incoming?.packageId === pkg.packageId && input.incoming.version === release.version
      ? input.incoming.bytes
      : await input.readReleaseDocument(release.releaseDocument.pathname);
    const { wire: document } = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(pkg, release.version, bytes);
    releases.push({
      packageId: pkg.packageId,
      version: release.version,
      displayName: release.displayName,
      openingPresets: document.openingPresets,
      openingPresetOrder: document.ordering.openingPresetOrder,
    });
  }
  return identifyOpeningDirectory(buildOpeningDirectory(releases));
}
