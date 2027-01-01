import semver from 'semver';
import * as z from 'zod';

import { isCardOwner } from '@daoyuan/content/workshop-identity';
import { resolverNodeIdSchema } from '@daoyuan/domain/card-manifest';
import { replacementOwnerIssue } from '@daoyuan/domain/entry-content';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';
import { packageVersionSchema, replacementOwnerVersion } from '@daoyuan/domain/mod-content/manifest';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';

import {
  trustedCardEntryOwnerId,
  trustedCardOwnerEntries,
  trustedCardOwnerIds,
  type TrustedCatalogSnapshotDataV2,
} from './contracts';
import { isActiveRelationTargetId } from './historical-relations';
import type { ParsedPrePublicationCandidate } from './pre-publication-candidate';
import { replacementTargetIssue, type ReplacementOwnerEntry } from './replacement-targets';

type ReplacementIssueReason =
  | NonNullable<ReturnType<typeof replacementOwnerIssue>>
  | NonNullable<ReturnType<typeof replacementTargetIssue>>;

/** The exact owner versions a candidate's replacements meet, and which of its replacements fail there. */
export const candidateReplacementsSchema = z.strictObject({
  /** One row per direct dependency, since only a direct dependency's entries can be replaced. */
  owners: z.array(z.strictObject({
    ownerId: resolverNodeIdSchema,
    range: z.string(),
    /** What validation and review evaluate, or null when no available version matches the range. */
    reviewVersion: packageVersionSchema.nullable(),
    /** What the resolved cores select, newest first. */
    selectedVersions: z.array(packageVersionSchema),
  })),
  issues: z.array(z.strictObject({
    entryId: entryIdSchema,
    target: workshopEntryPatchTargetSchema,
    reason: z.enum([
      'self-target', 'dependency-missing', 'target-missing', 'target-is-replacement', 'target-kind-mismatch',
    ] satisfies ReplacementIssueReason[]),
    /** Empty when the owner itself cannot be used. */
    ownerVersions: z.array(packageVersionSchema),
    /** The owner that holds a missing built-in entry on these card versions. */
    currentOwnerId: resolverNodeIdSchema.optional(),
  })),
});

type CandidateReplacements = z.infer<typeof candidateReplacementsSchema>;

/** One exact version of a replacement owner. Its entries are projected only when read. */
type ReplacementOwner = Readonly<{
  version: string;
  entries(): ReadonlyMap<string, ReplacementOwnerEntry>;
  /** Who holds a built-in entry on this card. A release holds only its own entries. */
  currentOwnerId(entryId: string): string | undefined;
}>;

/** Every available exact version of an owner: the cards that offer it, or its releases. */
function availableReplacementOwners(
  catalog: TrustedCatalogSnapshotDataV2,
  ownerId: string,
): readonly ReplacementOwner[] {
  if (isCardOwner(ownerId)) {
    return catalog.cardManifests
      .filter((card) => trustedCardOwnerIds(card).includes(ownerId))
      .map((card) => ({
        version: card.coreVersion,
        entries: () => workshopEntriesById(trustedCardOwnerEntries(card, ownerId)),
        currentOwnerId: (entryId) => trustedCardEntryOwnerId(card, entryId),
      }));
  }
  const owner = catalog.packages.find(({ id }) => id === ownerId);
  if (owner?.availability !== 'available') return [];
  return owner.releases
    .filter(({ availability }) => availability === 'available')
    .map((release) => ({
      version: release.version,
      entries: () => workshopEntriesById(release.entries),
      currentOwnerId: () => undefined,
    }));
}

function ownerContent({ version, entries, currentOwnerId }: ReplacementOwner) {
  return { version, entries: entries(), currentOwnerId };
}

function reviewVersionOf(owners: readonly ReplacementOwner[], range: string): string | null {
  return replacementOwnerVersion(owners.map(({ version }) => version), range);
}

/** Review and validation use the highest available match in the same frozen catalog. */
export function replacementOwnerBaseline(catalog: TrustedCatalogSnapshotDataV2, ownerId: string, range: string) {
  const owners = availableReplacementOwners(catalog, ownerId);
  const version = reviewVersionOf(owners, range);
  const owner = owners.find((candidate) => candidate.version === version);
  return owner && ownerContent(owner);
}

/**
 * Relates a candidate's replacements to exact owner versions: the one that
 * validation and review evaluate, and every one its resolution selects. A
 * built-in entry can belong to another owner on another card.
 */
export function inspectCandidateReplacements(
  candidate: ParsedPrePublicationCandidate,
  catalog: TrustedCatalogSnapshotDataV2,
  selectedVersions: ReadonlyMap<string, readonly string[]>,
): CandidateReplacements {
  const replacements = candidate.entries.flatMap((entry) => (entry.operation === 'replace' ? [entry] : []));
  const checkedOwners = new Map<string, readonly (ReturnType<typeof ownerContent>)[]>();
  const owners = Object.entries(candidate.dependencies)
    .filter(([ownerId]) => isActiveRelationTargetId(ownerId))
    .map(([ownerId, range]) => {
      const available = availableReplacementOwners(catalog, ownerId);
      const owner = {
        ownerId,
        range,
        reviewVersion: reviewVersionOf(available, range),
        selectedVersions: [...selectedVersions.get(ownerId) ?? []],
      };
      if (replacements.some(({ target }) => target.packageId === ownerId)) {
        checkedOwners.set(ownerId, available
          .filter(({ version }) => version === owner.reviewVersion || owner.selectedVersions.includes(version))
          .sort((left, right) => semver.rcompare(left.version, right.version))
          .map(ownerContent));
      }
      return owner;
    });

  const issues = replacements.flatMap(({ entryId, kind, target }): CandidateReplacements['issues'] => {
    const checked = checkedOwners.get(target.packageId);
    const ownerIssue = replacementOwnerIssue(candidate.id, target.packageId, checked !== undefined);
    if (ownerIssue) return [{ entryId, target, reason: ownerIssue, ownerVersions: [] }];
    const failed = new Map<string, CandidateReplacements['issues'][number]>();
    for (const owner of checked ?? []) {
      const reason = replacementTargetIssue(owner.entries.get(target.entryId), kind);
      if (!reason) continue;
      const currentOwnerId = reason === 'target-missing' ? owner.currentOwnerId(target.entryId) : undefined;
      const known = failed.get(`${reason} ${currentOwnerId}`);
      if (known) known.ownerVersions.push(owner.version);
      else failed.set(`${reason} ${currentOwnerId}`, {
        entryId, target, reason, ownerVersions: [owner.version], ...(currentOwnerId && { currentOwnerId }),
      });
    }
    return [...failed.values()];
  });
  return { owners, issues };
}
