'use client';

import {
  postEmbedClose,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

export type WorkshopModalContentProps = Readonly<{
  asset: unknown;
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
