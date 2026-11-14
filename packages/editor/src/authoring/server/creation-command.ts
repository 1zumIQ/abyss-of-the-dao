import 'server-only';

import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

type WorkshopCreationCommandIdentity =
  | Readonly<{
      kind: 'quick_character';
      characterName: string;
    }>
  | Readonly<{
      kind: 'initial_package';
      packageType: WorkshopPackageType;
      displayName: string;
      slug: string;
    }>
  | Readonly<{
      kind: 'next_version';
      packageRecordId: string;
    }>;

export function workshopCreationCommandHash(
  identity: WorkshopCreationCommandIdentity,
): string {
  return canonicalJsonSha256(identity);
}
