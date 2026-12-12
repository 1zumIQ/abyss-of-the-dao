'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { ChevronRight } from 'lucide-react';

import {
  CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
  type ConsumerReleaseStylePageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import { formatBytes } from '@daoyuan/release-presentation/domain/format-bytes';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';

export function StylesSection({
  onDetailShow,
  onPage,
  page,
  pendingDetail,
  pendingPage,
  regionId,
}: Readonly<{
  onDetailShow(path: string): void;
  onPage(offset: number): void;
  page: ConsumerReleaseStylePageV1;
  pendingDetail: boolean;
  pendingPage: boolean;
  regionId: string;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <section
      className="c-pub-showcase__section"
      id={`${regionId}-styles`}
      aria-labelledby={`${regionId}-styles-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-styles-title`}>{t("styles")}</h2>
        <span className="c-pub-showcase__count">{t("total")} {page.totalCount} {t("items")}</span>
      </div>
      <ol className="c-pub-entry-list" aria-busy={pendingDetail}>
        {page.items.map((style) => (
          <li className="c-pub-entry" key={style.path}>
              <button
                className="c-pub-entry__trigger"
                type="button"
                aria-haspopup="dialog"
                aria-disabled={pendingDetail || undefined}
                onClick={() => {
                  if (!pendingDetail) onDetailShow(style.path);
                }}
              >
              <span className="c-pub-entry__label">{style.path}</span>
              <small className="c-pub-entry__size">
                {formatBytes(style.byteLength, locale)}
              </small>
              <ChevronRight
                aria-hidden="true"
                className="c-pub-entry__chevron"
              />
            </button>
          </li>
        ))}
      </ol>
      <ConsumerReleaseInventoryPager
        currentEnd={page.offset + page.items.length}
        nextOffset={page.nextOffset}
        pending={pendingPage}
        previousAvailable={page.offset > 0}
        totalCount={page.totalCount}
        onPrevious={() => onPage(Math.max(
          0,
          page.offset - CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
        ))}
        onNext={() => {
          if (page.nextOffset !== null) onPage(page.nextOffset);
        }}
      />
    </section>
  );
}
