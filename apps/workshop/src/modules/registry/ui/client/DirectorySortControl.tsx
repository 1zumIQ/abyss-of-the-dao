'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import type { CSSProperties } from 'react';
import { Clock3, Download, Shuffle, type LucideIcon } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';

import {
  needsCompleteDirectory,
  publicDirectorySorts,
  type PublicDirectorySort,
} from '@/modules/registry/domain/directory-sort';

type DirectorySortOption = Readonly<{ label: keyof typeof registryMessages.en; hint: keyof typeof registryMessages.en; Icon: LucideIcon }>;

/**
 * Icon-only sort controls retain accessible labels and hints. publicDirectorySorts determines order and count,
 * while the keyed Record catches missing labels at compile time.
 */
const DIRECTORY_SORT_OPTIONS = {
  latest: { label: "sort_by_publication_date", hint: "newest_releases_first", Icon: Clock3 },
  random: { label: "random_sort", hint: "shuffle_directory_order", Icon: Shuffle },
  downloads: { label: "sort_by_downloads", hint: "highest_download_counts_first", Icon: Download },
} satisfies Record<PublicDirectorySort, DirectorySortOption>;

export function DirectorySortControl({
  sort,
  onSortChange,
  downloadsDisabled = false,
  downloadsHint,
  mobile = false,
}: Readonly<{
  sort: PublicDirectorySort;
  onSortChange: (sort: PublicDirectorySort) => void;
  downloadsDisabled?: boolean;
  /** Alternative hint while download counts are loading, such as full-directory readiness. */
  downloadsHint?: string;
  mobile?: boolean;
}>) {
  const t = useTranslations(registryMessages);
  const activeIndex = Math.max(0, publicDirectorySorts.indexOf(sort));

  return (
    <ToggleGroup
      type="single"
      value={sort}
      aria-label={t("directory_sort")}
      className={`c-icon-segment c-directory-sort c-directory-sort--${mobile ? 'mobile' : 'desktop'} c-app-entrance__segments`}
      style={{
        '--sort-control-count': publicDirectorySorts.length,
        '--sort-control-index': activeIndex,
        /* Follows the scope capsule when both share the list-controls entrance. */
        '--app-entrance-segment-index': 1,
      } as CSSProperties}
      onValueChange={(value) => {
        const next = publicDirectorySorts.find((candidate) => candidate === value);
        if (next) onSortChange(next);
      }}
    >
      {publicDirectorySorts.map((value) => {
        const { label, hint, Icon } = DIRECTORY_SORT_OPTIONS[value];
        // Only the complete-directory sort can be unavailable.
        const disabled = needsCompleteDirectory(value) && downloadsDisabled;
        return (
          <ToggleGroupItem
            key={value}
            value={value}
            className="c-icon-segment__option"
            aria-label={t(label)}
            title={disabled ? downloadsHint ?? t(hint) : t(hint)}
            disabled={disabled}
          >
            <Icon aria-hidden="true" />
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
