import {
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopModalEntryEmbedPath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';

export type WorkshopModalEntryRouteParams = Readonly<{ packageId: string; version: string; entryId: string }>;

export function decodeWorkshopPreviewRouteParams(
  params: WorkshopModalEntryRouteParams,
): Readonly<{ packageId: string; version: string; entryId: string }> | null {
  const decodedPackageId = decodeCanonicalWorkshopRouteSegment(params.packageId);
  const decodedVersion = decodeCanonicalWorkshopRouteSegment(params.version);
  const decodedEntryId = decodeCanonicalWorkshopRouteSegment(params.entryId);
  if (decodedPackageId === null || decodedVersion === null || decodedEntryId === null) return null;

  const packageId = workshopDymodPackageIdSchemaV1.safeParse(decodedPackageId);
  const version = workshopDymodVersionSchemaV1.safeParse(decodedVersion);
  const entryId = workshopDymodEntryIdSchemaV1.safeParse(decodedEntryId);
  if (!packageId.success || !version.success || !entryId.success) return null;
  return { packageId: packageId.data, version: version.data, entryId: entryId.data };
}


export function workshopEntryPreviewApiPath(identity: WorkshopModalEntryRouteParams): string {
  return workshopModalEntryEmbedPath(identity.packageId, identity.version, identity.entryId)
    .replace('/workshop/embed/', '/workshop/api/registry/') + '/preview';
}
