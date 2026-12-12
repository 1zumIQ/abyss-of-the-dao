'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { ListPager } from '@daoyuan/workshop-client/shell/ListPager';

export function ConsumerReleaseInventoryPager({
  currentEnd,
  nextOffset,
  onNext,
  onPrevious,
  pending,
  previousAvailable,
  totalCount,
}: Readonly<{
  currentEnd: number;
  nextOffset: number | null;
  onNext(): void;
  onPrevious(): void;
  pending: boolean;
  previousAvailable: boolean;
  totalCount: number;
}>) {
  const t = useTranslations(releasePresentationMessages);
  if (!previousAvailable && nextOffset === null) return null;
  return (
    <ListPager
      ariaLabel={t("inventory_pages")}
      caption={t("showing_through_value_value", { value1: currentEnd, value2: totalCount })}
      nextAvailable={nextOffset !== null}
      onNext={onNext}
      onPrevious={onPrevious}
      pending={pending}
      previousAvailable={previousAvailable}
      variant="ghost"
    />
  );
}
