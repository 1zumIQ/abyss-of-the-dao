import semver from 'semver';
import { z } from 'zod';

import { hasExplicitPrereleaseComparator } from '@/modules/content/domain';

import {
  packageIdSchemaV1,
  packageTypeSchemaV1,
  resolverRequestDataSchemaV1,
  trustedCatalogSnapshotDataSchemaV1,
  trustedPackageReleaseSchemaV1,
  type ResolverIssueV1,
  type TrustedCatalogSnapshotDataV1,
} from './contracts';
import { resolveWorkshopConfiguration } from './solver';

const CANDIDATE_ARTIFACT_PLACEHOLDER = '0'.repeat(64);

const unique = <Value>(
  values: readonly Value[],
  keyOf: (value: Value) => string,
  context: z.RefinementCtx,
  message: string,
) => {
  const keys = values.map(keyOf);
  if (new Set(keys).size !== keys.length) {
    context.addIssue({ code: 'custom', message });
  }
};

/**
 * Resolution projection of a release before archive bytes exist.
 *
 * Artifact identity and Blob inventory are deliberately absent: validation
 * establishes graph compatibility before the publication builder creates and
 * signs the immutable archive.
 */
export const prePublicationPackageCandidateSchemaV1 = z.strictObject({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: trustedPackageReleaseSchemaV1.shape.version,
  dependencies: trustedPackageReleaseSchemaV1.shape.dependencies,
  conflicts: trustedPackageReleaseSchemaV1.shape.conflicts,
  entries: trustedPackageReleaseSchemaV1.shape.entries,
}).superRefine((candidate, context) => {
  if (!candidate.id.startsWith(`${candidate.type}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its ID namespace',
    });
  }

  for (const [relationName, relations] of [
    ['dependencies', candidate.dependencies],
    ['conflicts', candidate.conflicts],
  ] as const) {
    for (const [targetId, range] of Object.entries(relations)) {
      if (targetId === candidate.id) {
        context.addIssue({
          code: 'custom',
          path: [relationName, targetId],
          message: 'A package cannot relate to itself',
        });
      }
      if (hasExplicitPrereleaseComparator(range)) {
        context.addIssue({
          code: 'custom',
          path: [relationName, targetId],
          message: 'Release relationships cannot contain prerelease comparators',
        });
      }
    }
  }

  for (const targetId of Object.keys(candidate.dependencies)) {
    if (targetId in candidate.conflicts) {
      context.addIssue({
        code: 'custom',
        path: ['dependencies', targetId],
        message: 'A target cannot be both a dependency and a conflict',
      });
    }
  }

  unique(
    candidate.entries,
    ({ entryId }) => entryId,
    context,
    'Candidate entry IDs must be unique',
  );
});

export type PrePublicationPackageCandidateV1 = z.infer<
  typeof prePublicationPackageCandidateSchemaV1
>;

export type PrePublicationCandidateResolutionAttemptV1 =
  | Readonly<{
      coreVersion: string;
      status: 'resolved';
    }>
  | Readonly<{
      coreVersion: string;
      status: 'failed';
      issues: readonly ResolverIssueV1[];
    }>;

export type PrePublicationCandidateResolutionV1 = Readonly<{
  resolvable: boolean;
  compatibleCoreVersions: readonly string[];
  attempts: readonly PrePublicationCandidateResolutionAttemptV1[];
}>;

function catalogWithCandidate(
  candidate: PrePublicationPackageCandidateV1,
  snapshot: TrustedCatalogSnapshotDataV1,
): TrustedCatalogSnapshotDataV1 {
  return trustedCatalogSnapshotDataSchemaV1.parse({
    cardManifests: snapshot.cardManifests,
    packages: [
      ...snapshot.packages.filter(({ id }) => id !== candidate.id),
      {
        availability: 'available',
        id: candidate.id,
        type: candidate.type,
        releases: [{
          version: candidate.version,
          artifactSha256: CANDIDATE_ARTIFACT_PLACEHOLDER,
          blobIds: [],
          dependencies: candidate.dependencies,
          conflicts: candidate.conflicts,
          entries: candidate.entries,
        }],
      },
    ],
  });
}

/**
 * Runs the real deterministic resolver for every trusted core manifest and
 * reports whether the candidate is compatible with at least one of them.
 * The candidate replaces all catalog releases with the same package ID so an
 * older published release can never make an invalid candidate appear valid.
 */
export function resolvePrePublicationCandidate(
  candidateValue: PrePublicationPackageCandidateV1,
  snapshot: TrustedCatalogSnapshotDataV1,
): PrePublicationCandidateResolutionV1 {
  const candidate = prePublicationPackageCandidateSchemaV1.parse(candidateValue);
  const catalog = catalogWithCandidate(candidate, snapshot);
  const attempts = [...catalog.cardManifests]
    .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion))
    .map((manifest): PrePublicationCandidateResolutionAttemptV1 => {
      const request = resolverRequestDataSchemaV1.parse({
        cardDataName: `《道渊》v${manifest.coreVersion}`,
        enabledComponentIds: [],
        packages: [{ id: candidate.id, selection: { kind: 'solve' } }],
        disabledPackages: [],
        entryPolicies: [{
          ownerId: candidate.id,
          policy: { kind: 'reset-to-defaults' },
        }],
      });
      const response = resolveWorkshopConfiguration(request, catalog);
      return response.status === 'resolved'
        ? { coreVersion: manifest.coreVersion, status: 'resolved' }
        : {
            coreVersion: manifest.coreVersion,
            status: 'failed',
            issues: response.issues,
          };
    });
  const compatibleCoreVersions = attempts.flatMap((attempt) => (
    attempt.status === 'resolved' ? [attempt.coreVersion] : []
  ));

  return {
    resolvable: compatibleCoreVersions.length > 0,
    compatibleCoreVersions,
    attempts,
  };
}
