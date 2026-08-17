import {
  deepFreezeLocalPreviewValue,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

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

export function localPreviewViewModelNodeTitle(
  kind: LocalPreviewViewModelNodeKindV1,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): string {
  if (!index) return ownerId;
  if (kind === 'component') {
    return index.current.cardManifests
      .find(({ coreVersion }) => coreVersion === version)
      ?.components.find(({ id }) => id === ownerId)
      ?.displayName ?? ownerId;
  }
  const pkg = index.current.packages.find(({ packageId }) => packageId === ownerId);
  if (!pkg || pkg.availability !== 'available') return ownerId;
  return pkg.releases.find(({ version: releaseVersion }) => releaseVersion === version)
    ?.displayName ?? ownerId;
}

export function uniqueSortedViewModelText(
  values: Iterable<string>,
): readonly string[] {
  return Object.freeze([...new Set(values)].sort(compareViewModelText));
}

export function localPreviewEnabledLabel(value: boolean | null): string {
  return value === true ? '启用' : value === false ? '停用' : '状态待确认';
}

export function freezeLocalPreviewViewModel<Value>(value: Value): Readonly<Value> {
  return deepFreezeLocalPreviewValue(value);
}
