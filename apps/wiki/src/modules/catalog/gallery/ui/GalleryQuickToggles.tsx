'use client';

import { Star } from 'lucide-react';

import type { PortraitVariant } from '@daoyuan/catalog/character/domain';
import { Button } from '@daoyuan/ui/button';

export function FavoritesOnlyButton({
  id,
  favoritesOnly,
  onFavoritesOnlyChange,
  label = '收藏',
}: {
  id: string;
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  label?: string;
}) {
  return (
    <Button
      id={id}
      type="button"
      variant="ghost"
      size="icon-sm"
      className={`c-filter-panel__favorites ${favoritesOnly ? 'is-active' : ''}`}
      onClick={() => onFavoritesOnlyChange(!favoritesOnly)}
      aria-pressed={favoritesOnly}
      aria-label={label}
      title="只看收藏"
    >
      <Star aria-hidden="true" fill={favoritesOnly ? 'currentColor' : 'none'} />
    </Button>
  );
}

export function PortraitVariantButton({
  id,
  defaultPortraitVariant,
  onDefaultPortraitVariantChange,
  disabled,
}: {
  id: string;
  defaultPortraitVariant: PortraitVariant;
  onDefaultPortraitVariantChange: (value: PortraitVariant) => void;
  disabled: boolean;
}) {
  const prefersFemale = defaultPortraitVariant === 'female';
  const label = disabled
    ? '当前版本暂无女版立绘'
    : prefersFemale
      ? '立绘默认显示女版'
      : '立绘默认显示男版';

  return (
    <Button
      id={id}
      type="button"
      variant="ghost"
      size="icon-sm"
      className={`c-filter-panel__portrait-default ${prefersFemale ? 'is-active' : ''}`}
      onClick={() => onDefaultPortraitVariantChange(prefersFemale ? 'male' : 'female')}
      aria-pressed={prefersFemale}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      <span className="c-filter-panel__portrait-default-flip" aria-hidden="true">
        <span className="c-filter-panel__portrait-default-face c-filter-panel__portrait-default-face--male">
          ♂
        </span>
        <span className="c-filter-panel__portrait-default-face c-filter-panel__portrait-default-face--female">
          ♀
        </span>
      </span>
    </Button>
  );
}
