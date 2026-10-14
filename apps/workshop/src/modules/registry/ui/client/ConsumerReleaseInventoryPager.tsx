'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { WorkshopListPager } from '@/modules/shell/ui/WorkshopListPager';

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
  const t = useTranslations(registryMessages);
  if (!previousAvailable && nextOffset === null) return null;
  return (
    <WorkshopListPager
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
