import 'server-only';

import {
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
  trustedCatalogSnapshotDataSchemaV1,
} from '@/modules/resolution/domain';
import type { SubmissionContentDataV1 } from '@/modules/validation/domain';

import type {
  FrozenWorkshopValidationCatalog,
} from '@/modules/validation/server';

export function resolveSubmissionPublicationCandidate(
  content: SubmissionContentDataV1,
  catalog: FrozenWorkshopValidationCatalog['envelope']['data'],
) {
  const currentCatalog = trustedCatalogSnapshotDataSchemaV1.parse(catalog);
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
        : entry.type === 'character'
          ? entry.content.worldbook.enabled
          : entry.content.enabled,
    })),
  });
  return resolvePrePublicationCandidate(candidate, currentCatalog);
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
    const currentCatalog = trustedCatalogSnapshotDataSchemaV1.parse(catalog.envelope.data);
    const currentPackage = currentCatalog.packages.find(({ id }) => id === content.package.id);
    if (currentPackage?.releases.some(({ version }) => version === content.package.version)) {
      return false;
    }
    return resolveSubmissionPublicationCandidate(content, currentCatalog).resolvable;
  } catch {
    return false;
  }
}
