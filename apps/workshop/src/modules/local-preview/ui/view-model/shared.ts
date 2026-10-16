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

/** Why a node has no Registry display name; the UI owns the wording. */
export type LocalPreviewViewModelUnrecognizedNodeV1 =
  | 'withdrawn-package'
  | 'package'
  | 'component';

/** A node's Registry display name, or the reason it is shown as unrecognized. */
export type LocalPreviewViewModelNodeLabelV1 =
  | Readonly<{ kind: 'named'; name: string }>
  | Readonly<{ kind: 'unrecognized'; subject: LocalPreviewViewModelUnrecognizedNodeV1 }>;

export function localPreviewViewModelNodeLabel(
  kind: LocalPreviewViewModelNodeKindV1,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): LocalPreviewViewModelNodeLabelV1 {
  const name = localPreviewViewModelNodeTitle(kind, ownerId, version, index);
  if (name !== ownerId) return { kind: 'named', name };
  if (kind === 'component') return { kind: 'unrecognized', subject: 'component' };
  const pkg = index?.current.packages.find(({ packageId }) => packageId === ownerId);
  return {
    kind: 'unrecognized',
    subject: pkg?.availability === 'withdrawn' ? 'withdrawn-package' : 'package',
  };
}

const unrecognizedNodeTitles = {
  'withdrawn-package': "Withdrawn extension",
  package: "Unrecognized extension",
  component: "Unrecognized character card component",
} as const satisfies Readonly<Record<LocalPreviewViewModelUnrecognizedNodeV1, string>>;

export function localPreviewViewModelAccessibleNodeTitle(
  kind: LocalPreviewViewModelNodeKindV1,
  ownerId: string,
  version: string | null,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): string {
  const label = localPreviewViewModelNodeLabel(kind, ownerId, version, index);
  return label.kind === 'named' ? label.name : unrecognizedNodeTitles[label.subject];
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
