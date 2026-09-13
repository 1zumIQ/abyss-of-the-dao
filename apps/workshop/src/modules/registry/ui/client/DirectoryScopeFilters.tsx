'use client';

import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { Boxes, CircleCheck, Star } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';

export type DirectoryScope = 'all' | 'installed';

export interface DirectoryScopeControls {
  scope: DirectoryScope;
  onScopeChange(scope: DirectoryScope): void;
}

const EMPTY_INSTALLED_PACKAGES: ReadonlySet<string> = new Set();

export function useDirectoryScope<Item extends { packageId: string }>(
  items: readonly Item[],
  installedPackageIds: ReadonlySet<string> = EMPTY_INSTALLED_PACKAGES,
  resetCursor: (cursor: string | null) => void,
) {
  const [scope, setScope] = useState<DirectoryScope>('all');
  const onScopeChange = useCallback((next: DirectoryScope) => {
    setScope(next);
    resetCursor(null);
  }, [resetCursor]);
  const visibleItems = useMemo(() => scope === 'installed'
    ? items.filter((item) => installedPackageIds.has(item.packageId))
    : items, [installedPackageIds, items, scope]);
  return { scope, onScopeChange, visibleItems };
}

export function DirectoryScopeFilters({ scope, onScopeChange, compact = false }: DirectoryScopeControls & { compact?: boolean }) {
  const index = scope === 'installed' ? 1 : 0;
  return (
    <ToggleGroup
      className={`c-directory-scope c-directory-scope--${compact ? 'compact' : 'desktop'}`}
      type="single"
      value={scope}
      aria-label="目录范围"
      spacing={0}
      style={{
        '--scope-control-count': 3,
        '--scope-control-index': index,
      } as CSSProperties}
      onValueChange={(value) => { if (value === 'all' || value === 'installed') onScopeChange(value); }}
    >
      <ToggleGroupItem value="all" className="c-directory-scope__option" aria-label="全部类型">
        <Boxes aria-hidden="true" />
        <span>{compact ? '全部' : '全部类型'}</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="installed" className="c-directory-scope__option" aria-label="已安装">
        <CircleCheck aria-hidden="true" />
        <span>{compact ? '安装' : '已安装'}</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="favorites" className="c-directory-scope__option" aria-label="已收藏" disabled title="收藏功能暂未开放">
        <Star aria-hidden="true" />
        <span>{compact ? '收藏' : '已收藏'}</span>
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
