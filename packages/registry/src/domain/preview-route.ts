import { workshopDymodVersionSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { packageIdSchemaV1, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { decodeCanonicalWorkshopRouteSegment } from '@daoyuan/content/workshop-identity';

import { registryReleaseHistoryApiPath } from './routes';

export type WorkshopModalEntryRouteParams = Readonly<{ packageId: string; version: string; entryId: string }>;

export function decodeWorkshopPreviewRouteParams(
  params: WorkshopModalEntryRouteParams,
): Readonly<{ packageId: string; version: string; entryId: string }> | null {
  const decodedPackageId = decodeCanonicalWorkshopRouteSegment(params.packageId);
  const decodedVersion = decodeCanonicalWorkshopRouteSegment(params.version);
  const decodedEntryId = decodeCanonicalWorkshopRouteSegment(params.entryId);
  if (decodedPackageId === null || decodedVersion === null || decodedEntryId === null) return null;

  const packageId = packageIdSchemaV1.safeParse(decodedPackageId);
  const version = workshopDymodVersionSchemaV1.safeParse(decodedVersion);
  const entryId = entryIdSchema.safeParse(decodedEntryId);
  if (!packageId.success || !version.success || !entryId.success) return null;
  return { packageId: packageId.data, version: version.data, entryId: entryId.data };
}


export function workshopEntryPreviewApiPath(identity: WorkshopModalEntryRouteParams): string {
  return `${registryReleaseHistoryApiPath(identity.packageId)}/${encodeURIComponent(identity.version)}`
    + `/entries/${encodeURIComponent(identity.entryId)}/preview`;
}
