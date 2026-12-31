import { markdownImageUrls } from '@daoyuan/domain/readme-preview';
import { readsAsMarkdown } from '@daoyuan/release-presentation/domain/entry-text';
import type { WorkshopModalAssetDataV4 } from '@daoyuan/domain/modal-asset';
import type { ReleaseDocument, ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import type { WorkshopAddedEntry, WorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';
import { releaseImageIndex } from '@daoyuan/domain/registry/release-managed-images';

/** The same measured images and Markdown allowlist for an embed or a historical in-page preview. */
export function projectWorkshopModalAsset(
  contentBaseUrl: string,
  document: ReleaseDocument,
  entry: WorkshopEntityEntry<WorkshopAddedEntry<ReleaseDocumentEntry>>,
  entryId: string,
  source?: WorkshopModalAssetDataV4['source'],
): WorkshopModalAssetDataV4 {
  const { lookup } = releaseImageIndex(contentBaseUrl, document);
  const images = entry.content.images.map((image) => {
    const measured = lookup(image.url);
    if (!measured) return image;
    return { ...image, width: measured.width, height: measured.height };
  });
  const used = new Set(images.map(({ url }) => url));
  const { content } = entry.content.worldbook;
  const textImages = readsAsMarkdown(content) ? markdownImageUrls(content).flatMap((url) => {
    const asset = !used.has(url) && lookup(url);
    return asset ? [{ url, width: asset.width, height: asset.height }] : [];
  }) : [];
  return {
    type: 'workshop',
    packageId: document.package.id,
    version: document.package.version,
    entryId,
    entryType: entry.type,
    document: { displayName: entry.content.displayName, worldbook: entry.content.worldbook, images },
    ...(source ? { source } : {}),
    textImages,
  };
}
