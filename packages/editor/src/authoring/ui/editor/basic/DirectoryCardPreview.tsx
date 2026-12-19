'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { useMemo } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import type { WorkshopAuthoringBasicValueV1 } from '@daoyuan/editor/domain/basic-value';
import { PackageCard, type PackageCardItem } from '@daoyuan/registry/ui/client/PackageCard';
import { createImageAdapter, ImageAdapterProvider } from '@daoyuan/ui/image/client';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { useDraftAssets } from '../use-draft-assets';
import { findCover, type CoverAsset } from './PackageCoverControl';

import '@daoyuan/registry/ui/registry.css';

/** Draft previews are private: the browser reads them with the session, never through an image optimizer. */
const draftImageAdapter = createImageAdapter();

/** The card shows the cover sharp at once; a transparent pixel stands in for the published blur. */
const EMPTY_BLUR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** What the card names beyond the edited values; the form reads it once and hands it down. */
type DirectoryCardIdentity = Readonly<{
  packageId: string;
  packageType: PackageCardItem['type'];
  /** The version the card shows: the edited one when it is valid, otherwise the published one. */
  version: string;
}>;

type DirectoryCardValues = Readonly<{
  identity: DirectoryCardIdentity;
  value: WorkshopAuthoringBasicValueV1;
  updatedAt: string;
}>;

/**
 * The directory card readers will see, drawn by the directory's own PackageCard from the values being edited.
 * The publisher identity and download count are not part of a Draft, so the card leaves them out.
 */
export function DirectoryCardPreview({
  editable,
  initialAssets,
  ...card
}: DirectoryCardValues & Readonly<{
  editable: boolean;
  initialAssets: WorkshopAuthoringAssetsReadModelV1;
}>) {
  return editable
    ? <EditableDirectoryCard initialAssets={initialAssets} {...card} />
    : <DirectoryCard cover={findCover(initialAssets.assets)} {...card} />;
}

function EditableDirectoryCard({
  initialAssets,
  ...card
}: DirectoryCardValues & Readonly<{ initialAssets: WorkshopAuthoringAssetsReadModelV1 }>) {
  const controller = useDraftAssets(initialAssets);
  return <DirectoryCard cover={findCover(controller.snapshot.value)} {...card} />;
}

function DirectoryCard({
  cover,
  identity,
  value,
  updatedAt,
}: DirectoryCardValues & Readonly<{ cover: CoverAsset | null }>) {
  const translateCopy = useTranslations(messages);
  const displayName = value.displayName.trim() || translateCopy("basicinformationform.untitledWork");
  const summary = value.summary.trim() || translateCopy("basicinformationform.noSummary");
  const thumbnailUrl = cover ? draftAssetPreviewPath(cover.previewTarget) : null;
  const thumbnail = useMemo(() => (cover && thumbnailUrl ? {
    url: thumbnailUrl,
    width: cover.width,
    height: cover.height,
    blurDataURL: EMPTY_BLUR,
  } : null), [cover, thumbnailUrl]);
  // The publisher and its seal are not known to a Draft.
  const item: PackageCardItem = {
    packageId: identity.packageId,
    type: identity.packageType,
    publisher: null,
    thumbnail,
    latestRelease: {
      version: identity.version,
      displayName,
      summary,
      tags: value.tags,
      publishedAt: updatedAt,
    },
  };

  return (
    <div
      className="c-basic-dircard"
      // The preview stays on this page: its title link names the public page the card will open.
      onClickCapture={(event) => {
        if ((event.target as Element).closest('a')) event.preventDefault();
      }}
    >
      <ImageAdapterProvider adapter={draftImageAdapter}>
        <PackageCard item={item} downloadCount={null} showPublisher={false} />
      </ImageAdapterProvider>
    </div>
  );
}
