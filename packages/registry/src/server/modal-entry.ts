import 'server-only';

import * as Effect from 'effect/Effect';

import { isWorkshopEntityAddition } from '@daoyuan/domain/entry-content/facts';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { projectWorkshopModalAsset } from '@daoyuan/registry/domain/modal-entry-presentation';
import type { WorkshopPreviewEntryIdentity } from '@daoyuan/registry/domain/preview-route';
import { publicThumbnail } from '@daoyuan/registry/domain/public-index-query';
import { readFreshMaterializedReleaseDocument, type MaterializedReleaseReader } from './materialized/release-document';

/** Reads the entry of a route identity its route already decoded and validated. */
export const readWorkshopModalEntry = Effect.fn('registry.modal-entry.read')(function* (
  params: WorkshopPreviewEntryIdentity,
  reader: MaterializedReleaseReader,
) {
  const verified = yield* readFreshMaterializedReleaseDocument(reader, params, 'available');
  if (!verified) return null;
  const { contentBaseUrl, document, release } = verified;
  const entry = document.entries[params.entryId];
  if (!entry || !isWorkshopEntityAddition(entry)) return null;
  return workshopModalAssetCodecV4.encode(projectWorkshopModalAsset(
    contentBaseUrl, document, entry, params.entryId,
    {
      name: release.displayName,
      documentSha256: release.releaseDocument.sha256,
      cover: publicThumbnail(release.thumbnail, contentBaseUrl),
    },
  ));
});
