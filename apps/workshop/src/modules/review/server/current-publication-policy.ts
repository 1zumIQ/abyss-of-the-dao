import 'server-only';

import {
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
  type TrustedCatalogSnapshotDataV1,
} from '@daoyuan/domain/resolution';
import type { SubmissionContentDataV1 } from '@daoyuan/domain/submission/content';

import type {
  FrozenWorkshopValidationCatalog,
} from '@/modules/validation/server';

export function resolveSubmissionPublicationCandidate(
  content: SubmissionContentDataV1,
  catalog: TrustedCatalogSnapshotDataV1,
) {
  const candidate = prePublicationPackageCandidateSchemaV1.parse({
    id: content.package.id,
    type: content.package.type,
    version: content.package.version,
    dependencies: content.dependencies,
    conflicts: content.conflicts,
    entries: Object.entries(content.entries).map(([entryId, entry]) => ({
      entryId,
      kind: entry.type,
        defaultEnabled: entry.type === 'regex'
          ? !entry.content.disabled
          : entry.content.worldbook.enabled,
    })),
  });
  return resolvePrePublicationCandidate(candidate, catalog);
}

/**
 * Rechecks only mutable publication facts. The immutable ValidationRun and its
 * findings remain frozen; this uses the same production resolver semantics as
 * M9 against the transaction-local current catalog.
 */
export function isSubmissionCurrentlyPublishable(
  content: SubmissionContentDataV1,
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
