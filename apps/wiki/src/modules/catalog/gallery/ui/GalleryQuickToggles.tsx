'use client';

import { Sparkles, Star } from 'lucide-react';
import type { ReactNode } from 'react';

import type { PortraitVariant } from '@daoyuan/catalog/character/domain';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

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

function PortraitPreferenceButton({
  id,
  active,
  disabled,
  label,
  className,
  onClick,
  children,
}: {
  id: string;
  active: boolean;
  disabled: boolean;
  label: string;
  className: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      id={id}
      type="button"
      variant="ghost"
      size="icon-sm"
      className={cn('c-filter-panel__portrait-option', className, active && 'is-active')}
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      {children}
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
      : defaultPortraitVariant === 'special'
        ? '切换到女版立绘'
        : '立绘默认显示男版';

  return (
    <PortraitPreferenceButton
      id={id}
      className="c-filter-panel__portrait-default"
      active={prefersFemale}
      disabled={disabled}
      label={label}
      onClick={() => onDefaultPortraitVariantChange(prefersFemale ? 'male' : 'female')}
    >
      <span className="c-filter-panel__portrait-default-flip" aria-hidden="true">
        <span className="c-filter-panel__portrait-default-face c-filter-panel__portrait-default-face--male">
          ♂
        </span>
        <span className="c-filter-panel__portrait-default-face c-filter-panel__portrait-default-face--female">
          ♀
        </span>
      </span>
    </PortraitPreferenceButton>
  );
}

export function SpecialPortraitButton({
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
  const prefersSpecial = defaultPortraitVariant === 'special';
  const label = disabled
    ? '当前版本暂无特殊立绘'
    : prefersSpecial
      ? '立绘默认显示特殊版'
      : '切换到特殊版立绘';

  return (
    <PortraitPreferenceButton
      id={id}
      className="c-filter-panel__portrait-special"
      active={prefersSpecial}
      disabled={disabled}
      label={label}
      onClick={() => onDefaultPortraitVariantChange(prefersSpecial ? 'male' : 'special')}
    >
      <Sparkles aria-hidden="true" />
    </PortraitPreferenceButton>
  );
}
