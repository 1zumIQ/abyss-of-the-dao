import 'server-only';

import { getVersionDataset } from '@/modules/catalog/character/query';
import type { VersionKey } from '@/modules/catalog/versioning';

export async function loadVersionGalleryData(version: VersionKey) {
  return getVersionDataset(version);
}
