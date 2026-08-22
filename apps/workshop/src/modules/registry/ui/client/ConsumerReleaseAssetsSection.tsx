'use client';

import { useEffect, useRef } from 'react';

import type { ConsumerReleaseAssetItemV1 } from '@/modules/registry/domain/release-document-presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import {
  ReleaseImageGallery,
  type ReleaseGalleryImage,
} from './ReleaseImageGallery';

export function ConsumerReleaseAssetsSection({
  images,
  onEnsure,
  regionId,
}: Readonly<{
  /** 全集顺序槽位;null 表示对应页尚未读取。 */
  images: readonly (ConsumerReleaseAssetItemV1 | null)[];
  onEnsure(): void;
  regionId: string;
}>) {
  const ensuredRef = useRef(false);
  useEffect(() => {
    if (ensuredRef.current) return;
    ensuredRef.current = true;
    onEnsure();
  }, [onEnsure]);

  return (
    <section
      className="c-pub-showcase__section"
      id={`${regionId}-assets`}
      aria-labelledby={`${regionId}-assets-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-assets-title`}>图片资源</h2>
        <RegistryBadge tone="outline">{images.length} 项</RegistryBadge>
      </div>
      <ReleaseImageGallery
        images={images.map((asset): ReleaseGalleryImage | null => (asset === null
          ? null
          : {
            url: asset.url,
            label: asset.label,
            width: asset.width,
            height: asset.height,
          }))}
      />
    </section>
  );
}
