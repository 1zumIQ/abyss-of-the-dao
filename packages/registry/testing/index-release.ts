import type { ReleaseDocumentWireV1 } from '@daoyuan/domain/registry/release-document';
import type { RegistryAvailablePackageReleaseV1 } from '@daoyuan/domain/registry/snapshot';

/** The two consumer fixtures publish V1 documents with regex entries and optional assets. */
export function regexIndexRelease(
  document: Pick<ReleaseDocumentWireV1, 'package' | 'summary' | 'tags' | 'dependencies' | 'conflicts' | 'artifact' | 'ordering' | 'assets'>,
  availability: RegistryAvailablePackageReleaseV1['availability'],
  publishedAt: string,
  locator: Pick<RegistryAvailablePackageReleaseV1['releaseDocument'], 'pathname' | 'sha256' | 'byteLength'>,
): RegistryAvailablePackageReleaseV1 {
  return {
    version: document.package.version, availability, publishedAt,
    displayName: document.package.displayName, summary: document.summary, tags: document.tags,
    dependencies: document.dependencies, conflicts: document.conflicts, artifact: document.artifact,
    counts: {
      dependencies: Object.keys(document.dependencies).length, conflicts: Object.keys(document.conflicts).length,
      worldbookEntries: 0, characterEntries: 0, regexEntries: document.ordering.regexOrder.length,
      styles: 0, assets: Object.keys(document.assets).length,
    },
    releaseDocument: { ...locator, mediaType: 'application/json' }, thumbnail: null,
  };
}
