import type { VerifiedRegistryIndex } from '@daoyuan/domain/registry/snapshot';

/** Descriptor-bound Registry Index owned by one pinned preview session. */
export type VerifiedPinnedRegistryIndexV1 = VerifiedRegistryIndex;

type RegistryIndexCurrent = VerifiedRegistryIndex['current'];
type RegistryPackage = RegistryIndexCurrent['packages'][number];
type RegistryRelease = RegistryPackage['releases'][number];
type RegistryCardManifest = RegistryIndexCurrent['cardManifests'][number];
type RegistryComponent = Extract<RegistryCardManifest, { components: unknown }>['components'][number];

/**
 * Keyed lookups over one verified Registry Index. Each answers exactly what
 * the first matching `find` over the index lists would.
 */
export type PinnedRegistryLookupV1 = Readonly<{
  registryPackage(packageId: string): RegistryPackage | undefined;
  release<Package extends RegistryPackage>(
    registryPackage: Package,
    version: string,
  ): Package['releases'][number] | undefined;
  manifest(coreVersion: string): RegistryCardManifest | undefined;
  /** The last manifest that lists the component. */
  latestManifestWithComponent(componentId: string): RegistryCardManifest | undefined;
  component(manifest: RegistryCardManifest, componentId: string): RegistryComponent | undefined;
}>;

function firstBy<Item>(
  items: readonly Item[],
  key: (item: Item) => string,
): Map<string, Item> {
  const byKey = new Map<string, Item>();
  for (const item of items) {
    const itemKey = key(item);
    if (!byKey.has(itemKey)) byKey.set(itemKey, item);
  }
  return byKey;
}

const pinnedRegistryLookups = new WeakMap<RegistryIndexCurrent, PinnedRegistryLookupV1>();

/** The lookups of a verified index, built once per index. */
export function pinnedRegistryLookupV1(
  index: VerifiedPinnedRegistryIndexV1,
): PinnedRegistryLookupV1 {
  const current = index.current;
  const cached = pinnedRegistryLookups.get(current);
  if (cached !== undefined) return cached;
  const packages = firstBy(current.packages, ({ packageId }) => packageId);
  const releases = new Map<RegistryPackage, Map<string, RegistryRelease>>();
  const manifests = firstBy(current.cardManifests, ({ coreVersion }) => coreVersion);
  const components = new Map<RegistryCardManifest, Map<string, RegistryComponent>>();
  const latestManifests = new Map<string, RegistryCardManifest>();
  for (const manifest of current.cardManifests) {
    if (!('components' in manifest)) continue;
    for (const { id } of manifest.components) latestManifests.set(id, manifest);
  }
  const lookup: PinnedRegistryLookupV1 = Object.freeze({
    registryPackage: (packageId: string) => packages.get(packageId),
    release<Package extends RegistryPackage>(registryPackage: Package, version: string) {
      let byVersion = releases.get(registryPackage);
      if (byVersion === undefined) {
        const releaseList: readonly RegistryRelease[] = registryPackage.releases;
        byVersion = firstBy(releaseList, (release) => release.version);
        releases.set(registryPackage, byVersion);
      }
      return byVersion.get(version) as Package['releases'][number] | undefined;
    },
    manifest: (coreVersion: string) => manifests.get(coreVersion),
    latestManifestWithComponent: (componentId: string) => latestManifests.get(componentId),
    component(manifest: RegistryCardManifest, componentId: string) {
      if (!('components' in manifest)) return undefined;
      let byId = components.get(manifest);
      if (byId === undefined) {
        byId = firstBy(manifest.components, ({ id }) => id);
        components.set(manifest, byId);
      }
      return byId.get(componentId);
    },
  });
  pinnedRegistryLookups.set(current, lookup);
  return lookup;
}
