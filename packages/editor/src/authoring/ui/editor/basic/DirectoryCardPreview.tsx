'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { useMemo } from 'react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import type { WorkshopAuthoringBasicValueV1 } from '@daoyuan/editor/domain/basic-value';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { PackageCard } from '@daoyuan/registry/ui/client/PackageCard';
import { createImageAdapter, ImageAdapterProvider } from '@daoyuan/ui/image/client';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { useOptionalDraftEditor } from '../../state';
import { useDraftAssets } from '../use-draft-assets';
import { findCover, type CoverAsset } from './PackageCoverControl';

import '@daoyuan/registry/ui/registry.css';

/** Draft previews are private: the browser reads them with the session, never through an image optimizer. */
const draftImageAdapter = createImageAdapter();

/** The card shows the cover sharp at once; a transparent pixel stands in for the published blur. */
const EMPTY_BLUR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * The directory card readers will see, drawn by the directory's own PackageCard from the values being edited.
 * The publisher identity and download count are not part of a Draft, so the card leaves them out.
 */
export function DirectoryCardPreview({
  editable,
  initialAssets,
  value,
  updatedAt,
}: Readonly<{
  editable: boolean;
  initialAssets: WorkshopAuthoringAssetsReadModelV1;
  value: WorkshopAuthoringBasicValueV1;
  updatedAt: string;
}>) {
  return editable
    ? <EditableDirectoryCard initialAssets={initialAssets} value={value} updatedAt={updatedAt} />
    : <DirectoryCard cover={findCover(initialAssets.assets)} draftId={initialAssets.draftId} value={value} updatedAt={updatedAt} />;
}

function EditableDirectoryCard({
  initialAssets,
  value,
  updatedAt,
}: Readonly<{
  initialAssets: WorkshopAuthoringAssetsReadModelV1;
  value: WorkshopAuthoringBasicValueV1;
  updatedAt: string;
}>) {
  const controller = useDraftAssets(initialAssets);
  return (
    <DirectoryCard
      cover={findCover(controller.snapshot.value)}
      draftId={initialAssets.draftId}
      value={value}
      updatedAt={updatedAt}
    />
  );
}

function DirectoryCard({
  cover,
  draftId,
  value,
  updatedAt,
}: Readonly<{
  cover: CoverAsset | null;
  draftId: string;
  value: WorkshopAuthoringBasicValueV1;
  updatedAt: string;
}>) {
  const translateCopy = useTranslations(messages);
  const editor = useOptionalDraftEditor();
  const published = editor?.latestRelease?.version ?? null;
  const packageId = editor?.package.packageId ?? draftId;
  const packageType = editor?.package.packageType ?? 'mod';
  const version = packageVersionSchema.safeParse(value.version).success
    ? value.version
    : published ?? value.version;
  const displayName = value.displayName.trim() || translateCopy("basicinformationform.untitledWork");
  const summary = value.summary.trim() || translateCopy("basicinformationform.noSummary");
  const thumbnailUrl = cover ? draftAssetPreviewPath(cover.previewTarget) : null;
  const thumbnail = useMemo(() => (cover && thumbnailUrl ? {
    url: thumbnailUrl,
    width: cover.width,
    height: cover.height,
    blurDataURL: EMPTY_BLUR,
  } : null), [cover, thumbnailUrl]);
  // The card's shape is the directory's; the publisher and its seal are not known to a Draft.
  const item = {
    packageId,
    type: packageType,
    publisher: null,
    thumbnail,
    latestRelease: {
      version,
      displayName,
      summary,
      tags: [...value.tags],
      publishedAt: updatedAt,
    },
  } as unknown as PublicPackageListItemV1;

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
