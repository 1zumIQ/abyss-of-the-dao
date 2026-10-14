'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import dynamic from 'next/dynamic';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { ChevronDown } from 'lucide-react';

import {
  type ConsumerReleaseContentV1,
  type ConsumerReleaseReadmePageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { formatBytes } from '@/modules/registry/domain/presentation';
import { ConsumerReleaseTextPager } from './ConsumerReleaseTextFragment';

const SafeReadme = dynamic(() => (
  import('@/modules/registry/ui/SafeReadme').then((module) => (
    module.SafeReadme
  ))
));

export function ConsumerReleaseReadmeSection({
  onContinue,
  onNext,
  onPrevious,
  page,
  pending,
  readme,
  regionId,
  visitedOffsetCount,
}: Readonly<{
  onContinue(offset: number): void;
  onNext(): void;
  onPrevious(): void;
  page: ConsumerReleaseReadmePageV1 | null;
  pending: boolean;
  readme: ConsumerReleaseContentV1['readme'];
  regionId: string;
  visitedOffsetCount: number;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  // ConsumerReleaseShowcase renders this section only when its preview is nonempty.
  if (readme.preview === null) return null;
  const preview = readme.preview;
  return (
    <section
      className="c-pub-showcase__section"
      aria-labelledby={`${regionId}-readme-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-readme-title`}>{t("release_notes")}</h2>
      </div>
      {page?.page ? (
        <div className="c-pub-readme">
          <SafeReadme
            source={page.page.source}
            allowedImageUrls={readme.allowedImageUrls}
          />
          <ConsumerReleaseTextPager
            caption={t("release_notes_value", { value1: formatBytes(page.page.totalByteLength, locale) })}
            nextOffset={page.page.nextOffset}
            pending={pending}
            previousAvailable={visitedOffsetCount > 0}
            onPrevious={onPrevious}
            onNext={onNext}
          />
        </div>
      ) : (
        <div className="c-pub-readme">
          <SafeReadme
            source={preview}
            allowedImageUrls={readme.allowedImageUrls}
          />
          {readme.truncated ? (
            <button
              className="c-button c-button--ghost c-button--sm"
              type="button"
              disabled={pending}
              onClick={() => onContinue(preview.length)}
            >
              {pending ? (
                <LoadingIcon
                  className="c-button__glyph"
                  data-icon="inline-start"
                />
              ) : (
                <ChevronDown
                  aria-hidden="true"
                  className="c-button__glyph"
                  data-icon="inline-start"
                />
              )}
              {pending ? t("reading") : t("continue_viewing")}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
