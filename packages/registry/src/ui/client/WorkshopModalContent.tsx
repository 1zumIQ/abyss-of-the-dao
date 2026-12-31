'use client';

import { workshopExactReleasePagePath, workshopModalEntryEmbedPath, workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { workshopModalAssetCodecV4, type WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import { EmbedModalBridge, postEmbedClose } from '@daoyuan/modal/embed/ui/modal-bridge';
import type { PreviewWork } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

export type InlinePreviewHost = Readonly<{ work: PreviewWork; onClose(): void }>;

/** Only a standalone document communicates with a parent embed host. */
export function WorkshopModalContent(props: Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  inline?: InlinePreviewHost;
} | { initialAsset: unknown }>) {
  // The preview client already decoded HTTP. The other input arrives over Flight.
  const asset = 'asset' in props ? props.asset.data : workshopModalAssetCodecV4.decode(props.initialAsset).data;
  if ('inline' in props && props.inline) {
    return <WorkshopEntryModalContent asset={asset} work={props.inline.work} onRequestClose={props.inline.onClose} />;
  }
  const { packageId, version, entryId, source } = asset;
  return (
    <EmbedModalBridge canonicalPath={workshopModalEntryEmbedPath(packageId, version, entryId)}>
      <WorkshopEntryModalContent
        asset={asset}
        detailHref={workshopExactReleasePagePath(packageId, version)}
        onRequestClose={postEmbedClose}
        work={{ packageId, version, name: source?.name ?? workshopPackageLocalNameOf(packageId), cover: source?.cover ?? null }}
      />
    </EmbedModalBridge>
  );
}
