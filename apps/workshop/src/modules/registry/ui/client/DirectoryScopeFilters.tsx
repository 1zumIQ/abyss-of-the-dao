'use client';

import { useCallback, useMemo, useState } from 'react';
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

export function DirectoryScopeFilters({ scope, onScopeChange }: DirectoryScopeControls) {
  return <ToggleGroup className="c-directory-scope" type="single" value={scope} aria-label="目录范围"
    onValueChange={(value) => { if (value === 'all' || value === 'installed') onScopeChange(value); }}>
    <ToggleGroupItem value="all"><Boxes aria-hidden="true" />全部类型</ToggleGroupItem>
    <ToggleGroupItem value="installed"><CircleCheck aria-hidden="true" />已安装</ToggleGroupItem>
    <ToggleGroupItem value="favorites" disabled title="收藏功能暂未开放"><Star aria-hidden="true" />已收藏</ToggleGroupItem>
  </ToggleGroup>;
}
