import 'server-only';

import {
  freezePrePublicationCandidateCatalog,
  prePublicationPackageCandidateSchemaV1,
  resolveParsedPrePublicationCandidate,
} from '@daoyuan/domain/resolution';
import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import { workshopCandidateEntries } from '@daoyuan/domain/entry-content/facts';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';

import type { FrozenWorkshopValidationCatalog } from '@daoyuan/validation/server/catalog';

function submissionPublicationCandidate(content: StoredSubmissionContentData) {
  return prePublicationPackageCandidateSchemaV1.parse({
    id: content.package.id,
    type: content.package.type,
    version: content.package.version,
    dependencies: content.dependencies,
    conflicts: content.conflicts,
    entries: workshopCandidateEntries(content.entries),
  });
}

export function resolveSubmissionPublicationCandidate(
  content: StoredSubmissionContentData,
  catalog: TrustedCatalogSnapshotDataV2,
) {
  return resolveParsedPrePublicationCandidate(submissionPublicationCandidate(content), catalog);
}

/**
 * Rechecks only mutable publication facts. The immutable ValidationRun and its
 * findings remain frozen; this uses the same production resolver semantics as
 * M9 against the transaction-local current catalog. A publishable submission
 * gets the part of that catalog its approval freezes; otherwise null.
 */
export function submissionApprovalCatalog(
  content: StoredSubmissionContentData,
  catalog: FrozenWorkshopValidationCatalog,
): TrustedCatalogSnapshotDataV2 | null {
  try {
    const currentCatalog = catalog.envelope.data;
    const currentPackage = currentCatalog.packages.find(({ id }) => id === content.package.id);
    if (currentPackage?.releases.some(({ version }) => version === content.package.version)) {
      return null;
    }
    const candidate = submissionPublicationCandidate(content);
    const resolution = resolveParsedPrePublicationCandidate(candidate, currentCatalog);
    return resolution.resolvable
      ? freezePrePublicationCandidateCatalog(candidate, currentCatalog, resolution)
      : null;
  } catch {
    return null;
  }
}
