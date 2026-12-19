import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import {
  registryPackageById,
  registryReleaseByVersion,
  type VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';

/** Descriptor-bound Registry Index owned by one pinned preview session. */
export type VerifiedPinnedRegistryIndexV1 = VerifiedRegistryIndex;

type RegistryIndexCurrent = VerifiedRegistryIndex['current'];
type RegistryPackage = RegistryIndexCurrent['packages'][number];
type AvailablePackage = Extract<RegistryPackage, { availability: 'available' }>;

/** Every selected version binds to the exact artifact in this session's Index. */
export function releaseSelection(
  pkg: AvailablePackage,
  release: AvailablePackage['releases'][number],
) {
  return { packageId: pkg.packageId, packageType: pkg.type, version: release.version, artifactSha256: release.artifact.sha256 };
}

type RegistryCardManifest = RegistryIndexCurrent['cardManifests'][number];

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
  /** Historical relations alone can name a component. Null selects its last published name. */
  historicalComponentName(componentId: string, version: string | null): string | undefined;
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

const pinnedRegistryLookups = new WeakMap<RegistryIndexCurrent, PinnedRegistryLookupV1>();

/** The lookups of a verified index, built once per index. */
export function pinnedRegistryLookupV1(
  current: RegistryIndexCurrent,
): PinnedRegistryLookupV1 {
  const cached = pinnedRegistryLookups.get(current);
  if (cached !== undefined) return cached;
  const manifests = firstBy(current.cardManifests, ({ coreVersion }) => coreVersion);
  let latestNames: Map<string, string> | undefined;
  const lookup: PinnedRegistryLookupV1 = Object.freeze({
    registryPackage: (packageId: string) => registryPackageById(current, packageId),
    release: registryReleaseByVersion,
    manifest: (coreVersion: string) => manifests.get(coreVersion),
    entry: (manifest, entryId) => workshopEntriesById(manifest.entries).get(entryId),
    historicalComponentName(id: string, version: string | null) {
      if (version !== null) {
        const manifest = manifests.get(version);
        return manifest && 'components' in manifest
          ? manifest.components.find(component => component.id === id)?.displayName : undefined;
      }
      if (!latestNames) {
        latestNames = new Map();
        for (const manifest of current.cardManifests) {
          if (!('components' in manifest)) continue;
          for (const component of manifest.components) latestNames.set(component.id, component.displayName);
        }
      }
      return latestNames.get(id);
    },
  });
  pinnedRegistryLookups.set(current, lookup);
  return lookup;
}
