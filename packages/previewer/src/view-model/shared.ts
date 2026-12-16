import { z } from 'zod';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import {
  pinnedRegistryLookupV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@daoyuan/previewer/domain/pinned-registry';

/** The owner ID of the card's one core, which owns every built-in entry. */
export const LOCAL_PREVIEW_CORE_OWNER_ID = DAOYUAN_CORE_ID;

/** The card's one core, `daoyuan.core`, and the installed packages. */
export type LocalPreviewViewModelNodeKindV1 = 'core' | 'package';

/**
 * What a relation can name: a node, or the card component a release
 * published before the single core conflicts with. A component is never a
 * node; it only appears as the missing target of such a conflict.
 */
export type LocalPreviewViewModelRelationTargetKindV1 = LocalPreviewViewModelNodeKindV1 | 'component';

/** The node kind of a resolution or relation ID: the core, a package, or a historical component. */
export function localPreviewViewModelRelationTargetKind(id: string): LocalPreviewViewModelRelationTargetKindV1 {
  if (id === DAOYUAN_CORE_ID) return 'core';
  return workshopPackageTypeOf(id) !== undefined ? 'package' : 'component';
}

export function compareViewModelText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function localPreviewViewModelNodeId(
  kind: LocalPreviewViewModelRelationTargetKindV1,
  id: string,
): string {
  return `${kind}:${id}`;
}

export function localPreviewViewModelNodeKey(
  kind: LocalPreviewViewModelNodeKindV1,
  id: string,
): string {
  return `${kind}\u0000${id}`;
}

export const localPreviewViewModelNodeLabelSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('named'), name: z.string().min(1).max(512) }),
  // The card's core: the UI names it in the active locale.
  z.object({ kind: z.literal('core') }),
  z.object({
    kind: z.literal('unrecognized'),
    subject: z.enum(['withdrawn-package', 'package', 'component']),
  }),
]);

/** A Registry display name, or a missing-name reason for the UI to translate. */
export type LocalPreviewViewModelNodeLabelV1 = Readonly<z.infer<
  typeof localPreviewViewModelNodeLabelSchemaV1
>>;

export function localPreviewViewModelNodeLabel(
  kind: LocalPreviewViewModelRelationTargetKindV1,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): LocalPreviewViewModelNodeLabelV1 {
  if (kind === 'core') return { kind: 'core' };
  if (kind === 'component') {
    // Only a historical relation names a component: it keeps the name the
    // card manifest it was published against gave it.
    const lookup = index ? pinnedRegistryLookupV1(index.current) : null;
    const manifest = version === null
      ? lookup?.latestManifestWithComponent(ownerId)
      : lookup?.manifest(version);
    const name = manifest && lookup?.component(manifest, ownerId)?.displayName;
    return name === undefined
      ? { kind: 'unrecognized', subject: 'component' }
      : { kind: 'named', name };
  }
  const lookup = index ? pinnedRegistryLookupV1(index.current) : null;
  const pkg = lookup?.registryPackage(ownerId);
  const release = pkg?.availability === 'available'
    ? version === null
      ? pkg.releases[0]
      : lookup?.release(pkg, version)
    : undefined;
  return release
    ? { kind: 'named', name: release.displayName }
    : {
        kind: 'unrecognized',
        subject: pkg?.availability === 'withdrawn' ? 'withdrawn-package' : 'package',
      };
}

export function uniqueSortedViewModelText(
  values: Iterable<string>,
): readonly string[] {
  return Object.freeze([...new Set(values)].sort(compareViewModelText));
}

export function freezeLocalPreviewViewModel<Value>(value: Value): Readonly<Value> {
  return deepFreezeLocalPreviewValue(value);
}
