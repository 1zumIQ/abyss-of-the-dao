'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { ListPager } from '@daoyuan/workshop-client/shell/ListPager';

export function ConsumerReleaseTextPager({
  caption,
  nextOffset,
  onNext,
  onPrevious,
  pending,
  previousAvailable,
}: Readonly<{
  caption: string;
  nextOffset: number | null;
  onNext(): void;
  onPrevious(): void;
  pending: boolean;
  previousAvailable: boolean;
}>) {
  const t = useTranslations(releasePresentationMessages);
  return (
    <ListPager
      ariaLabel={t("source_pages")}
      caption={caption}
      labels="segment"
      nextAvailable={nextOffset !== null}
      onNext={onNext}
      onPrevious={onPrevious}
      pending={pending}
      previousAvailable={previousAvailable}
      variant="ghost"
    />
  );
}

export function ConsumerReleaseTextFragment({
  caption,
  nextOffset,
  onNext,
  onPrevious,
  pending,
  previousAvailable,
  source,
}: Readonly<{
  caption: string;
  nextOffset: number | null;
  onNext(): void;
  onPrevious(): void;
  pending: boolean;
  previousAvailable: boolean;
  source: string;
}>) {
  return (
    <>
      <pre className="c-pub-content__source">{source}</pre>
      <ConsumerReleaseTextPager
        caption={caption}
        nextOffset={nextOffset}
        pending={pending}
        previousAvailable={previousAvailable}
        onPrevious={onPrevious}
        onNext={onNext}
      />
    </>
  );
}
