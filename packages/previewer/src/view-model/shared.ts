import { z } from 'zod';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import {
  pinnedRegistryLookupV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@daoyuan/previewer/domain/pinned-registry';

export type LocalPreviewViewModelNodeKindV1 = 'component' | 'package';

export function compareViewModelText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function localPreviewViewModelNodeId(
  kind: LocalPreviewViewModelNodeKindV1,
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
  kind: LocalPreviewViewModelNodeKindV1,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): LocalPreviewViewModelNodeLabelV1 {
  if (kind === 'component') {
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
