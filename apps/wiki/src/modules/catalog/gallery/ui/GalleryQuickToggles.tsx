'use client';

import { Sparkles, Star } from 'lucide-react';
import type { ReactNode } from 'react';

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
  active,
  onActiveChange,
  disabled,
}: {
  id: string;
  active: boolean;
  onActiveChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const label = disabled
    ? '当前版本暂无女版立绘'
    : active
      ? '立绘默认显示女版'
      : '切换到女版立绘';

  return (
    <PortraitPreferenceButton
      id={id}
      className="c-filter-panel__portrait-default"
      active={active}
      disabled={disabled}
      label={label}
      onClick={() => onActiveChange(!active)}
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
  active,
  onActiveChange,
  disabled,
}: {
  id: string;
  active: boolean;
  onActiveChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const label = disabled
    ? '当前版本暂无特殊立绘'
    : active
      ? '立绘默认显示特殊版'
      : '切换到特殊版立绘';

  return (
    <PortraitPreferenceButton
      id={id}
      className="c-filter-panel__portrait-special"
      active={active}
      disabled={disabled}
      label={label}
      onClick={() => onActiveChange(!active)}
    >
      <Sparkles aria-hidden="true" />
    </PortraitPreferenceButton>
  );
}
