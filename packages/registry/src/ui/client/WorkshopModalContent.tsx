'use client';

import type { WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import {
  postEmbedClose,
} from '@daoyuan/modal/embed/ui/modal-bridge';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

type WorkshopModalContentProps = Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  detailHref?: string;
}>;

/** Workshop-only projection over the shared entry layout and embed close path. */
export function WorkshopModalContent({
  asset,
  detailHref,
}: WorkshopModalContentProps) {
  return (
    <WorkshopEntryModalContent
      asset={asset}
      detailHref={detailHref}
      onRequestClose={postEmbedClose}
    />
  );
}
