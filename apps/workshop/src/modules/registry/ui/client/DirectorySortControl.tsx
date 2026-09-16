'use client';

import type { CSSProperties } from 'react';
import { Clock3, Download, Shuffle, type LucideIcon } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';

import {
  publicDirectorySorts,
  type PublicDirectorySort,
} from '@/modules/registry/domain/directory-sort';

/** 段控只显示图标,所以每一项自带可访问名称和悬停说明。 */
const DIRECTORY_SORT_OPTIONS = [
  { value: 'latest', label: '按发布时间排序', hint: '最新发布在前', Icon: Clock3 },
  { value: 'random', label: '随机排序', hint: '随机打散目录顺序', Icon: Shuffle },
  { value: 'downloads', label: '按下载量排序', hint: '按下载量从高到低', Icon: Download },
] as const satisfies readonly {
  value: PublicDirectorySort;
  label: string;
  hint: string;
  Icon: LucideIcon;
}[];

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
  /** 下载量读取中的替代说明,例如「完整目录加载后可排序」。 */
  downloadsHint?: string;
  mobile?: boolean;
}>) {
  const activeIndex = Math.max(
    0,
    DIRECTORY_SORT_OPTIONS.findIndex(({ value }) => value === sort),
  );

  return (
    <ToggleGroup
      type="single"
      value={sort}
      aria-label="目录排序"
      className={`c-icon-segment c-directory-sort c-directory-sort--${mobile ? 'mobile' : 'desktop'}`}
      style={{
        '--sort-control-count': publicDirectorySorts.length,
        '--sort-control-index': activeIndex,
      } as CSSProperties}
      onValueChange={(value) => {
        const next = publicDirectorySorts.find((candidate) => candidate === value);
        if (next) onSortChange(next);
      }}
    >
      {DIRECTORY_SORT_OPTIONS.map(({ value, label, hint, Icon }) => {
        const disabled = value === 'downloads' && downloadsDisabled;
        return (
          <ToggleGroupItem
            key={value}
            value={value}
            className="c-icon-segment__option"
            aria-label={label}
            title={disabled ? downloadsHint ?? hint : hint}
            disabled={disabled}
          >
            <Icon aria-hidden="true" />
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
