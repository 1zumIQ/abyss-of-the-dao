'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { Button } from '@daoyuan/ui/button';

import styles from './local-preview-visuals.module.css';

/** Shared baseline page capacity for the node inspector and unified diff. */
export const LOCAL_PREVIEW_ENTRY_PAGE_SIZE = 6;

export interface LocalPreviewEntryPagerProps {
  /** Accessible pagination name, such as package entry pages. */
  label: string;
  /** Zero-based page index; out-of-range values clamp to the last page. */
  page: number;
  /** Current capacity: viewport-dependent in the inspector, baseline-sized in the diff. */
  pageSize: number;
  /** Total entry count. */
  totalEntries: number;
  onPageChange(page: number): void;
}

/**
 * Three-part pagination with live count announcements. Follow the public inventory count convention and omit
 * controls when there is at most one page.
 */
export function LocalPreviewEntryPager({
  label,
  onPageChange,
  page,
  pageSize,
  totalEntries,
}: Readonly<LocalPreviewEntryPagerProps>) {
  const t = useTranslations(localPreviewExplorerMessages);
  const pageCount = Math.max(1, Math.ceil(totalEntries / pageSize));
  if (pageCount <= 1) return null;
  const currentPage = Math.min(Math.max(page, 0), pageCount - 1);
  const shownEntries = Math.min(totalEntries, (currentPage + 1) * pageSize);
  return (
    <nav aria-label={label} className={styles.entryPager}>
      <Button
        disabled={currentPage === 0}
        onClick={() => onPageChange(currentPage - 1)}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("previous_page")}</Button>
      <span aria-live="polite" className={styles.entryPager__meta}>
        {t("showing_through")} <strong>{shownEntries}</strong> / {totalEntries}
      </span>
      <Button
        disabled={currentPage === pageCount - 1}
        onClick={() => onPageChange(currentPage + 1)}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("next_page")}</Button>
    </nav>
  );
}
