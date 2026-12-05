'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useEffect, useRef } from 'react';

import type { ConsumerReleaseAssetItemV1 } from '@daoyuan/registry/domain/release-document-presentation';
import {
  ReleaseImageGallery,
  type ReleaseGalleryImage,
} from '@daoyuan/release-presentation/ui/client/ReleaseImageGallery';

export function AssetsSection({
  images,
  onEnsure,
  regionId,
}: Readonly<{
  /** Slot in full inventory order; null means its page has not loaded. */
  images: readonly (ConsumerReleaseAssetItemV1 | null)[];
  onEnsure(): void;
  regionId: string;
}>) {
  const t = useTranslations(registryMessages);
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
        <h2 id={`${regionId}-assets-title`}>{t("image_assets")}</h2>
        <span className="c-pub-showcase__count">{t("total")} {images.length} {t("items")}</span>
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
