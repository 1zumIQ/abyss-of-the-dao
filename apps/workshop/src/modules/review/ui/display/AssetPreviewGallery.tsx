import { ReviewBadge as Badge } from './ReviewBadge';
import Image from 'next/image';

import type { ReviewSubmissionContentTransportDataV1 } from '@/modules/review/domain';

import { formatByteLength } from './format';
import { StructuredData } from './StructuredData';
import styles from './display.module.css';

export interface AssetPreviewGalleryProps {
  submissionId: string;
  assets: ReviewSubmissionContentTransportDataV1['assets'];
}

function previewUrl(submissionId: string, assetId: string): string {
  return `/workshop/api/review/submissions/${encodeURIComponent(submissionId)}/assets/${encodeURIComponent(assetId)}/preview`;
}

export function AssetPreviewGallery({
  submissionId,
  assets,
}: AssetPreviewGalleryProps) {
  const orderedAssets = Object.entries(assets)
    .sort(([left], [right]) => left.localeCompare(right, 'en'));

  return (
    <section className={styles.subsection} aria-labelledby="review-assets-title">
      <div className={styles.subsectionHeading}>
        <h3 id="review-assets-title">图片资源</h3>
        <Badge variant="outline">{orderedAssets.length} 项</Badge>
      </div>
      {orderedAssets.length === 0 ? (
        <p className={styles.empty}>此提交没有图片资源。</p>
      ) : (
        <div className={styles.assetGrid}>
          {orderedAssets.map(([assetId, asset]) => (
            <figure
              className={styles.assetCard}
              id={`review-asset-${assetId}`}
              key={assetId}
            >
              <div className={styles.assetImageFrame}>
                <Image
                  className={styles.assetImage}
                  src={previewUrl(submissionId, assetId)}
                  alt={asset.label}
                  width={asset.preview.width}
                  height={asset.preview.height}
                  sizes="(max-width: 48rem) 100vw, 24rem"
                  unoptimized
                />
              </div>
              <figcaption>
                <strong>{asset.label}</strong>
                <code className={styles.breakableCode}>{asset.path}</code>
                <span>
                  {asset.preview.width} × {asset.preview.height} ·{' '}
                  {formatByteLength(asset.preview.byteLength)}
                </span>
                <StructuredData
                  label={`${asset.label} 的冻结图片元数据`}
                  value={{
                    source: asset.preview.origin === 'draft_private'
                      ? '提交冻结的私有资源'
                      : '继承自上一正式版本',
                    mimeType: asset.preview.mimeType,
                    width: asset.preview.width,
                    height: asset.preview.height,
                    byteLength: asset.preview.byteLength,
                  }}
                />
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
