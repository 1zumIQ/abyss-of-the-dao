import 'server-only';

import { getVersionDataset } from '@/modules/catalog/character/query';
import type { VersionKey } from '@daoyuan/catalog/versioning';

export async function loadVersionGalleryData(version: VersionKey) {
  return getVersionDataset(version);
}
