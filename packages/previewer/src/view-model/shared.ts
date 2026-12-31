import {
  builtinDlcDefinitions,
  cardDlcs,
  injectionId,
  isBuiltinDlc,
} from '@daoyuan/content/workshop-identity';
import { codeUnitCut, compareUtf16CodeUnits } from '@daoyuan/schema/text';
import * as z from 'zod';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import type { LocalPreviewRelationTargetKind } from '@daoyuan/previewer/domain';
import {
  pinnedRegistryLookupV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@daoyuan/previewer/domain/pinned-registry';

export function localPreviewViewModelNodeId(
  kind: LocalPreviewRelationTargetKind,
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
  kind: LocalPreviewRelationTargetKind,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): LocalPreviewViewModelNodeLabelV1 {
  if (kind === 'core') return { kind: 'core' };
  const lookup = index ? pinnedRegistryLookupV1(index.current) : null;
  if (kind === 'component') {
    // Only a historical relation names a component: it keeps the name the
    // card manifest it was published against gave it.
    const name = lookup?.historicalComponentName(ownerId, version);
    return name === undefined
      ? { kind: 'unrecognized', subject: 'component' }
      : { kind: 'named', name };
  }
  const card = version === null ? undefined : lookup?.manifest(version);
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

/** Cuts display text to a maximum of UTF-16 units, the ellipsis included, without splitting a character. */
export function compactText(value: string, maximum: number): string {
  if (maximum <= 0) return '';
  if (value.length <= maximum) return value;
  return `${value.slice(0, codeUnitCut(value, maximum - 1))}…`;
}

export function uniqueSortedViewModelText(
  values: Iterable<string>,
): readonly string[] {
  return Object.freeze([...new Set(values)].sort(compareUtf16CodeUnits));
}

export function freezeLocalPreviewViewModel<Value>(value: Value): Readonly<Value> {
  return deepFreezeLocalPreviewValue(value);
}
