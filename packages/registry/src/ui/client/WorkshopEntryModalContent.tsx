'use client';

import type { WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ReleaseImagesByUrl } from '@daoyuan/registry/domain/modal-entry-presentation';
import { registryMessages } from '@daoyuan/registry/messages';
import { EntityEntryModal } from '@daoyuan/release-presentation/ui/client/entry-preview/EntityEntry';
import type { PreviewWork } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { ExternalLink } from 'lucide-react';
import { useMemo } from 'react';

function WorkshopDetailAction({ detailHref, className }: Readonly<{ detailHref: string; className: string }>) {
  const t = useTranslations(registryMessages);
  return (
    <DocumentLink
      className={`${className} c-workshop-modal__detail-action`}
      href={detailHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("view_this_version_in_workshop_opens_in_a_new_window")}
      title={t("view_this_version_in_workshop")}
    >
      <ExternalLink aria-hidden="true" />
    </DocumentLink>
  );
}

/** A released character or worldbook entry, as the package page and the embed both show it. */
export function WorkshopEntryModalContent({ asset, detailHref, imagesByUrl, onRequestClose, work }: Readonly<{
  /** Validated by whoever read it: the embed page from HTTP, the release session in the page. */
  asset: WorkshopModalAssetEnvelopeV4;
  /** The release's page, for a preview outside it. */
  detailHref?: string;
  /** Every image of the release; without them the entry's text shows its own images only. */
  imagesByUrl?: ReleaseImagesByUrl;
  onRequestClose(): void;
  work: PreviewWork;
}>) {
  const { document, entryId, entryType, packageId, version } = asset.data;
  const images = useMemo(() => (
    document.images.map((image) => ({ ...image, label: image.comment ?? image.theme }))
  ), [document.images]);
  const textImages = useMemo(
    () => imagesByUrl ?? new Map(images.map((image) => [image.url, image])),
    [imagesByUrl, images],
  );
  return (
    <EntityEntryModal
      kind={entryType}
      name={document.displayName}
      worldbook={document.worldbook}
      images={images}
      textImages={textImages}
      fragmentIdPrefix={`workshop-modal-${entryId}-`}
      resetKey={`${packageId}:${version}:${entryId}`}
      onClose={onRequestClose}
      source={{ work, entryId }}
      renderAction={detailHref === undefined ? undefined : (className) => (
        <WorkshopDetailAction className={className} detailHref={detailHref} />
      )}
    />
  );
}
