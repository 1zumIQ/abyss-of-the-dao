'use client';

import { workshopExactReleasePagePath, workshopModalEntryEmbedPath, workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import type { WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import { EmbedModalBridge, postEmbedClose } from '@daoyuan/modal/embed/ui/modal-bridge';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

/** Both the public document and the authorized preview render the exact entry through this bridge. */
export function WorkshopModalContent({ asset }: Readonly<{ asset: WorkshopModalAssetEnvelopeV4 }>) {
  const { packageId, version, entryId } = asset.data;
  return (
    <EmbedModalBridge canonicalPath={workshopModalEntryEmbedPath(packageId, version, entryId)}>
      <WorkshopEntryModalContent
        asset={asset}
        detailHref={workshopExactReleasePagePath(packageId, version)}
        onRequestClose={postEmbedClose}
        work={{ packageId, version, name: workshopPackageLocalNameOf(packageId), cover: null }}
      />
    </EmbedModalBridge>
  );
}
