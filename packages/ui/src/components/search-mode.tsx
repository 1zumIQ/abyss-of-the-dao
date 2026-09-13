'use client';

import { Button } from '@daoyuan/ui/button';

export interface SearchModeOption<Value extends string> {
  value: Value;
  label: string;
  description: string;
}

export function SearchModeSwitch<Value extends string>({ value, onValueChange, options }: {
  value: Value;
  onValueChange(value: Value): void;
  options: readonly [SearchModeOption<Value>, SearchModeOption<Value>];
}) {
  const index = options[0].value === value ? 0 : 1;
  const selected = options[index];
  const next = options[index === 0 ? 1 : 0];
  return <Button type="button" variant="ghost" size="xs" className="c-search-mode"
    aria-label={`搜索模式：${selected.label}`}
    title={`${selected.description}；点击切换为${next.label}`}
    onClick={(event) => {
      onValueChange(next.value);
      if (event.detail > 0) {
        event.currentTarget.closest('[role="search"]')
          ?.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true });
      }
    }}>
    <span className="c-search-mode__labels" aria-hidden="true">
      {options.map((option) => <span key={option.value} data-active={option.value === value}>
        {option.label}
      </span>)}
    </span>
  </Button>;
}
