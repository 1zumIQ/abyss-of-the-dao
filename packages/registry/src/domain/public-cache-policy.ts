import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';

/** Public mutable projections are refreshed by the existing content-change events. */
export const WORKSHOP_REGISTRY_PUBLIC_CACHE_SECONDS = 31_536_000;

/** Dependencies of mutable public reads; the unscoped tag remains the force-flush boundary. */
export type RegistryPublicCacheScope =
  | Readonly<{ kind: 'directory' | 'targets' | 'opening-directory' }>
  | Readonly<{ kind: 'package' | 'package-summary' | 'package-history'; packageId: string }>
  | Readonly<{ kind: 'release-availability'; packageId: string; version: string }>
  | Readonly<{ kind: 'publisher-profile' | 'publisher-packages'; publisherId: string }>;

export function workshopRegistryPublicCacheTag(
  environment: PackageReleaseEnvironment,
  scope?: RegistryPublicCacheScope,
): string {
  const prefix = `workshop-registry-public:v1:${environment}`;
  if (scope === undefined) return prefix;
  switch (scope.kind) {
    case 'directory':
    case 'targets':
    case 'opening-directory':
      return `${prefix}:${scope.kind}`;
    case 'package':
    case 'package-summary':
    case 'package-history':
      return `${prefix}:${scope.kind}:${scope.packageId}`;
    case 'release-availability':
      return `${prefix}:${scope.kind}:${scope.packageId}:${scope.version}`;
    case 'publisher-profile':
    case 'publisher-packages':
      return `${prefix}:${scope.kind}:${scope.publisherId}`;
  }
}
