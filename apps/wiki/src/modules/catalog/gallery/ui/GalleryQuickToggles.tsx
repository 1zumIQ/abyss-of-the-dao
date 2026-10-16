'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { Sparkles, Star } from 'lucide-react';
import type { ReactNode } from 'react';

import { PillButton } from '@/shared/ui/PillButton';
import { cn } from '@daoyuan/ui/cn';

export function FavoritesOnlyButton({
  id,
  favoritesOnly,
  onFavoritesOnlyChange,
  label: providedLabel,
}: {
  id: string;
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  label?: string;
}) {
  const t = useTranslations(messages);
  const label = providedLabel ?? t('favorites');
  return (
    <PillButton
      id={id}
      type="button"
      variant="ghost"
      size="icon-sm"
      className={`c-filter-panel__favorites ${favoritesOnly ? 'is-active' : ''}`}
      onClick={() => onFavoritesOnlyChange(!favoritesOnly)}
      aria-pressed={favoritesOnly}
      aria-label={label}
      title={t('favoritesOnly')}
    >
      <Star aria-hidden="true" fill={favoritesOnly ? 'currentColor' : 'none'} />
    </PillButton>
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
    <PillButton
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
    </PillButton>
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
  const t = useTranslations(messages);
  const label = disabled
    ? t('femalePortraitUnavailable')
    : active
      ? t('femalePortraitDefault')
      : t('switchToFemalePortrait');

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
  const t = useTranslations(messages);
  const label = disabled
    ? t('specialPortraitUnavailable')
    : active
      ? t('specialPortraitDefault')
      : t('switchToSpecialPortraitVariant');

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
