'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import type { ConsumerReleaseAssetItemV1 } from '@daoyuan/registry/domain/release-browse';
import { ReleaseImageGallery } from '@daoyuan/release-presentation/ui/client/ReleaseImageGallery';

export function AssetsSection({
  images,
  onEnsure,
  regionId,
}: Readonly<{
  /** Slot in full inventory order; null means its page has not loaded. */
  images: readonly (ConsumerReleaseAssetItemV1 | null)[];
  onEnsure?(index: number): void;
  regionId: string;
}>) {
  const t = useTranslations(registryMessages);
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
      <ReleaseImageGallery images={images} onNeedImage={onEnsure} />
    </section>
  );
}
