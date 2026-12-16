import 'server-only';

import {
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
} from '@daoyuan/domain/resolution';
import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import { isWorkshopReplacementEntry, workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';

import type { FrozenWorkshopValidationCatalog } from '@daoyuan/validation/server/catalog';

export function resolveSubmissionPublicationCandidate(
  content: StoredSubmissionContentData,
  catalog: TrustedCatalogSnapshotDataV2,
) {
  const candidate = prePublicationPackageCandidateSchemaV1.parse({
    id: content.package.id,
    type: content.package.type,
    version: content.package.version,
    dependencies: content.dependencies,
    conflicts: content.conflicts,
    // Both operations count for eligibility; a replacement names its target.
    entries: Object.entries(content.entries).map(([entryId, entry]) => (isWorkshopReplacementEntry(entry)
      ? { entryId, kind: entry.type, operation: 'replace', target: entry.target }
      : { entryId, kind: entry.type, operation: 'add', defaultEnabled: workshopEntryDefaultEnabled(entry) })),
  });
  return resolvePrePublicationCandidate(candidate, catalog);
}

/**
 * Rechecks only mutable publication facts. The immutable ValidationRun and its
 * findings remain frozen; this uses the same production resolver semantics as
 * M9 against the transaction-local current catalog.
 */
export function isSubmissionCurrentlyPublishable(
  content: StoredSubmissionContentData,
  catalog: FrozenWorkshopValidationCatalog,
): boolean {
  try {
    const currentCatalog = catalog.envelope.data;
    const currentPackage = currentCatalog.packages.find(({ id }) => id === content.package.id);
    if (currentPackage?.releases.some(({ version }) => version === content.package.version)) {
      return false;
    }
    return resolveSubmissionPublicationCandidate(content, currentCatalog).resolvable;
  } catch {
    return false;
  }
}
