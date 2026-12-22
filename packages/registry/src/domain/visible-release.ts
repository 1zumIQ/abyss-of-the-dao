import { packageIdSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  registryPackageById,
  registryReleaseByVersion,
  type RegistryAvailablePackageReleaseV6,
  type RegistryAvailablePackageV6,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';

/** The package an untrusted ID names, unless the Index withdrew it or never had it. */
export function findVisiblePackage(
  index: RegistryIndex,
  rawPackageId: string,
): RegistryAvailablePackageV6 | null {
  const packageId = packageIdSchemaV1.safeParse(rawPackageId);
  const workshopPackage = packageId.success ? registryPackageById(index, packageId.data) : undefined;
  return workshopPackage?.availability === 'available' ? workshopPackage : null;
}

/** The release an untrusted version names. `available` also leaves out a yanked one. */
export function findVisibleRelease(
  workshopPackage: RegistryAvailablePackageV6,
  rawVersion: string,
  admission: 'listed' | 'available',
): RegistryAvailablePackageReleaseV6 | null {
  const version = packageVersionSchema.safeParse(rawVersion);
  const release = version.success ? registryReleaseByVersion(workshopPackage, version.data) : undefined;
  return release && (admission === 'listed' || release.availability === 'available') ? release : null;
}
