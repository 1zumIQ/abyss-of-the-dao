import 'server-only';

import {
  WorkshopRegistryProtocolSchemaVersion,
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
  type PackageListQueryV1,
  type PublisherPackageListQueryV1,
  type RegistryTargetsQueryV1,
} from '@daoyuan/registry/domain/contracts';
import { parseWorkshopList } from '@/app/workshop/api/_lib/query';

export function parseWorkshopRegistryPackageListQuery(
  request: Request,
): PackageListQueryV1 | null {
  return parseWorkshopList(request, packageListQueryCodec.currentSchema, ['query', 'type', 'tag'],
    { version: WorkshopRegistryProtocolSchemaVersion });
}

export function parseWorkshopRegistryPublisherPackageListQuery(
  request: Request,
): PublisherPackageListQueryV1 | null {
  return parseWorkshopList(request, publisherPackageListQueryCodec.currentSchema, ['query'],
    { version: WorkshopRegistryProtocolSchemaVersion });
}

export function parseWorkshopRegistryTargetsQuery(
  request: Request,
): RegistryTargetsQueryV1 | null {
  return parseWorkshopList(request, registryTargetsQueryCodec.currentSchema, ['query'],
    { version: WorkshopRegistryProtocolSchemaVersion });
}
