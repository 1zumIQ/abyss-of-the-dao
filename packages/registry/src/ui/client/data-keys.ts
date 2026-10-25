/**
 * Registry SWR keys describe resource identity only. Authentication
 * state is isolated by the Workshop data provider's cache scope and must
 * never be added to these tuples.
 */
export const registryDataKeys = Object.freeze({
  downloadCounts: (packageIds: readonly string[]) => (
    ['workshop-data', 'registry', 'download-counts', ...packageIds] as const
  ),
  packageDownloadCount: (packageId: string) => (
    ['workshop-data', 'registry', 'package-download-count', packageId] as const
  ),
});
