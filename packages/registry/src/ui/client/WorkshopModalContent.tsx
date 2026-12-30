'use client';

import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import type { WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import {
  postEmbedClose,
} from '@daoyuan/modal/embed/ui/modal-bridge';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

type WorkshopModalContentProps = Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  detailHref?: string;
}>;

/** The embed's entry: it closes through its host, and knows the work by its ID alone. */
export function WorkshopModalContent({
  asset,
  detailHref,
}: WorkshopModalContentProps) {
  const { packageId, version } = asset.data;
  return (
    <WorkshopEntryModalContent
      asset={asset}
      detailHref={detailHref}
      onRequestClose={postEmbedClose}
      work={{ packageId, version, name: workshopPackageLocalNameOf(packageId), cover: null }}
    />
  );
}
