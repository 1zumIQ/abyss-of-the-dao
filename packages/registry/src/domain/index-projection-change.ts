import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import { selectOpeningDirectoryRelease } from '@daoyuan/domain/registry/opening-directory';
import {
  releaseDocumentLinkageUnchangedV1,
  type RegistryIndex,
  type RegistryPackageV6,
} from '@daoyuan/domain/registry/snapshot';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';

/**
 * What one Index composition changed, for each projection that reuses its
 * unchanged output: the Opening Directory and the publisher-family cache
 * scope. Each fact comes from the owning selector applied to the packages
 * that changed, so a consumer neither diffs two Indexes nor restates the
 * selection rule. Add a fact together with its consumer.
 */
export type RegistryIndexProjectionChange = Readonly<{
  /** The Opening Directory's source set, or a source's ReleaseDocument linkage. */
  openingSources: boolean;
  /** MOD publishers whose name or avatar differs on a package available in both Indexes, sorted. */
  publisherIds: readonly string[];
}>;

export const unchangedRegistryIndexProjections: RegistryIndexProjectionChange = Object.freeze({
  openingSources: false,
  publisherIds: Object.freeze([]),
});

function openingSourceChanged(before: RegistryPackageV6 | undefined, after: RegistryPackageV6 | undefined): boolean {
  const previous = before === undefined ? null : selectOpeningDirectoryRelease(before);
  const next = after === undefined ? null : selectOpeningDirectoryRelease(after);
  if (previous === null || next === null) return previous !== next;
  return !releaseDocumentLinkageUnchangedV1(previous, next);
}

function publisherOf(pkg: RegistryPackageV6 | undefined) {
  return pkg?.availability === 'available' && pkg.type === 'mod' ? pkg.publisher : null;
}

/**
 * Compares the packages of two Indexes, both in Index order. Overlays keep
 * every untouched package object, so identity settles almost every pair and
 * only the touched packages are compared by value.
 */
export function diffRegistryIndexProjections(
  previous: RegistryIndex,
  next: RegistryIndex,
): RegistryIndexProjectionChange {
  const publisherIds = new Set<string>();
  let openingSources = false;
  const compare = (before: RegistryPackageV6 | undefined, after: RegistryPackageV6 | undefined) => {
    if (before === after || (before !== undefined && after !== undefined && canonicalJsonEquals(before, after))) return;
    openingSources ||= openingSourceChanged(before, after);
    // A package that appears or leaves changes its own pages, not how its
    // siblings present their publisher.
    const beforePublisher = publisherOf(before);
    const afterPublisher = publisherOf(after);
    if (beforePublisher !== null && afterPublisher !== null && !canonicalJsonEquals(beforePublisher, afterPublisher)) {
      publisherIds.add(afterPublisher.publisherId);
    }
  };
  let left = 0;
  let right = 0;
  while (left < previous.packages.length || right < next.packages.length) {
    const before = previous.packages[left];
    const after = next.packages[right];
    const order = before === undefined ? 1 : after === undefined ? -1 : compareBinaryText(before.packageId, after.packageId);
    if (order === 0) {
      compare(before, after);
      left += 1;
      right += 1;
    } else if (order < 0) {
      compare(before, undefined);
      left += 1;
    } else {
      compare(undefined, after);
      right += 1;
    }
  }
  return Object.freeze({
    openingSources,
    publisherIds: Object.freeze([...publisherIds].sort(compareBinaryText)),
  });
}
