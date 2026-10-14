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
    const manifest = version === null
      ? [...index.current.cardManifests].reverse().find(({ components }) => (
          components.some(({ id }) => id === ownerId)
        ))
      : index.current.cardManifests.find(({ coreVersion }) => (
          coreVersion === version
        ));
    return manifest?.components.find(({ id }) => id === ownerId)?.displayName
      ?? ownerId;
  }
  const pkg = index.current.packages.find(({ packageId }) => packageId === ownerId);
  if (!pkg || pkg.availability !== 'available') return ownerId;
  const release = version === null
    ? pkg.releases[0]
    : pkg.releases.find(({ version: releaseVersion }) => releaseVersion === version);
  return release
    ?.displayName ?? ownerId;
}

export function localPreviewViewModelAccessibleNodeTitle(
  kind: LocalPreviewViewModelNodeKindV1,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): string {
  const title = localPreviewViewModelNodeTitle(kind, ownerId, version, index);
  if (title !== ownerId) return title;
  if (kind === 'package') {
    const pkg = index?.current.packages.find(({ packageId }) => packageId === ownerId);
    return pkg?.availability === 'withdrawn' ? "Withdrawn extension" : "Unrecognized extension";
  }
  return "Unrecognized character card component";
}

export function uniqueSortedViewModelText(
  values: Iterable<string>,
): readonly string[] {
  return Object.freeze([...new Set(values)].sort(compareViewModelText));
}

export function localPreviewEnabledLabel(value: boolean | null): string {
  return value === true ? "Enable" : value === false ? "Deactivate" : "Status unconfirmed";
}

export function freezeLocalPreviewViewModel<Value>(value: Value): Readonly<Value> {
  return deepFreezeLocalPreviewValue(value);
}
