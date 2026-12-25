'use client';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { RadioGroup } from 'radix-ui';
import { lazyPart } from '@daoyuan/ui/lazy-part';
import type { FilterSheetProps } from './filter-sheet-surface';

/** Without its drawer an open sheet would leave the filter state open and nothing on screen. */
function UnavailableFilterSheet({ open, onOpenChange }: FilterSheetProps) {
  useEffect(() => {
    if (open) onOpenChange(false);
  }, [open, onOpenChange]);
  return null;
}

const FilterSheetSurface = lazyPart(() => import('./filter-sheet-surface'), UnavailableFilterSheet);

/**
 * Shared mobile filter chrome; each feature owns its controls and selection
 * state. Desktop pages mount it too, so its drawer library loads on the first
 * open; the sheet then stays mounted to play its exit.
 */
export function FilterSheet(props: FilterSheetProps) {
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  return opened ? <Suspense fallback={null}><FilterSheetSurface {...props} /></Suspense> : null;
}

export function FilterChoiceGroup({ label, options, value, onValueChange, layout = 'grid' }: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onValueChange: (value: string) => void;
  layout?: 'segments' | 'grid';
}) {
  return (
    <RadioGroup.Root aria-label={label} value={value} onValueChange={onValueChange} className={layout === 'segments' ? 'c-segmented c-segmented--fill' : 'c-filter-choices'}>
      {options.map((option) => (
        <RadioGroup.Item key={option.value} value={option.value} className={layout === 'segments' ? 'c-segmented__item' : 'c-filter-choices__item'}>{option.label}</RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}

export function FilterSheetSection({ label, icon, actions, children }: {
  label: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset className="c-filter-section" aria-label={label}>
      <legend className="c-filter-section__heading">
        <span className="c-filter-section__label">{icon}{label}</span>
        {actions ? <span className="c-filter-section__actions">{actions}</span> : null}
      </legend>
      {children}
    </fieldset>
  );
}
