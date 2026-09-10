import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

export type WorkshopCreationCommandIdentity =
  | Readonly<{
      kind: 'quick_character';
      characterName: string;
    }>
  | Readonly<{
      kind: 'initial_package';
      packageType: 'dlc' | 'mod';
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
  return createHash('sha256')
    .update(requireCanonicalJson(identity), 'utf8')
    .digest('hex');
}
