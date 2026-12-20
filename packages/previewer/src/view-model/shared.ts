import {
  builtinDlcDefinitions,
  cardDlcs,
  DAOYUAN_CORE_ID,
  injectionId,
  isBuiltinDlc,
  workshopPackageTypeOf,
} from '@daoyuan/content/workshop-identity';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import { z } from 'zod';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import {
  pinnedRegistryLookupV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@daoyuan/previewer/domain/pinned-registry';

/**
 * What a relation can name: a node, or the card component a release
 * published before the single core conflicts with. A component is never a
 * node; it only appears as the missing target of such a conflict.
 */
export type LocalPreviewViewModelRelationTargetKindV1 = 'core' | 'package' | 'component';

/** The node kind of a resolution or relation ID: the core, a package, or a historical component. */
export function localPreviewViewModelRelationTargetKind(id: string): LocalPreviewViewModelRelationTargetKindV1 {
  if (id === DAOYUAN_CORE_ID) return 'core';
  return workshopPackageTypeOf(id) !== undefined ? 'package' : 'component';
}

export function localPreviewViewModelNodeId(
  kind: LocalPreviewViewModelRelationTargetKindV1,
  id: string,
): string {
  return `${kind}:${id}`;
}

/** A node label whose authored name is bounded by `name`. */
export function localPreviewNodeLabelSchema(name: z.ZodString) {
  return z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('named'), name }),
    // The card's core and Workshop Injection: the UI names them in the active locale.
    z.object({ kind: z.literal('core') }),
    z.object({ kind: z.literal('injection') }),
    z.object({
      kind: z.literal('unrecognized'),
      subject: z.enum(['withdrawn-package', 'package', 'component']),
    }),
  ]);
}

export const localPreviewViewModelNodeLabelSchemaV1 = localPreviewNodeLabelSchema(z.string().min(1).max(512));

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
    const name = lookup?.historicalComponentName(ownerId, version);
    return name === undefined
      ? { kind: 'unrecognized', subject: 'component' }
      : { kind: 'named', name };
  }
  const lookup = index ? pinnedRegistryLookupV1(index.current) : null;
  const card = index?.current.cardManifests.find(item => item.coreVersion === version);
  const builtin = card && cardDlcs(card.coreVersion).find(item => item.packageId === ownerId);
  if (builtin) return builtin.packageId === injectionId ? { kind: 'injection' } : { kind: 'named', name: builtin.displayName };
  if (version === null && isBuiltinDlc(ownerId)) {
    if (ownerId === injectionId) return { kind: 'injection' };
    const definition = builtinDlcDefinitions.find(item => item.packageId === ownerId);
    return definition
      ? { kind: 'named', name: definition.displayName }
      : { kind: 'unrecognized', subject: 'package' };
  }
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
  return Object.freeze([...new Set(values)].sort(compareUtf16CodeUnits));
}

export function freezeLocalPreviewViewModel<Value>(value: Value): Readonly<Value> {
  return deepFreezeLocalPreviewValue(value);
}
