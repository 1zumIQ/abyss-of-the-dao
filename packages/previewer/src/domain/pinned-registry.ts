import {
  registryPackageById,
  registryReleaseByVersion,
  type VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';

/** Descriptor-bound Registry Index owned by one pinned preview session. */
export type VerifiedPinnedRegistryIndexV1 = VerifiedRegistryIndex;

type RegistryIndexCurrent = VerifiedRegistryIndex['current'];
type RegistryPackage = RegistryIndexCurrent['packages'][number];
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
  entry(manifest: RegistryCardManifest, entryId: string): RegistryCardManifest['entries'][number] | undefined;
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

const manifestEntries = new WeakMap<RegistryCardManifest, ReadonlyMap<string, RegistryCardManifest['entries'][number]>>();

/** A card binding, its installation plan and entry details share the pinned manifest. */
export function cardManifestEntries(manifest: RegistryCardManifest) {
  let entries = manifestEntries.get(manifest);
  if (!entries) {
    entries = firstBy(manifest.entries, (entry) => entry.entryId);
    manifestEntries.set(manifest, entries);
  }
  return entries;
}

const pinnedRegistryLookups = new WeakMap<RegistryIndexCurrent, PinnedRegistryLookupV1>();

/** The lookups of a verified index, built once per index. */
export function pinnedRegistryLookupV1(
  current: RegistryIndexCurrent,
): PinnedRegistryLookupV1 {
  const cached = pinnedRegistryLookups.get(current);
  if (cached !== undefined) return cached;
  const manifests = firstBy(current.cardManifests, ({ coreVersion }) => coreVersion);
  const components = new Map<RegistryCardManifest, Map<string, RegistryComponent>>();
  const latestManifests = new Map<string, RegistryCardManifest>();
  for (const manifest of current.cardManifests) {
    if (!('components' in manifest)) continue;
    for (const { id } of manifest.components) latestManifests.set(id, manifest);
  }
  const lookup: PinnedRegistryLookupV1 = Object.freeze({
    registryPackage: (packageId: string) => registryPackageById(current, packageId),
    release: registryReleaseByVersion,
    manifest: (coreVersion: string) => manifests.get(coreVersion),
    latestManifestWithComponent: (componentId: string) => latestManifests.get(componentId),
    entry: (manifest, entryId) => cardManifestEntries(manifest).get(entryId),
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
