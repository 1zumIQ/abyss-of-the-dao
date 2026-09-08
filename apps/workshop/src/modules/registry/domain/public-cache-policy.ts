/** Public mutable projections are refreshed by the existing content-change events. */
export const WORKSHOP_REGISTRY_PUBLIC_CACHE_SECONDS = 31_536_000;

export function workshopRegistryPublicCacheTag(environment: 'preview' | 'production'): string {
  return `workshop-registry-public:v1:${environment}`;
}
