'use client';
import { codePointLength, truncateCodePoints } from '@daoyuan/schema/text';
import { OPENING_NAME_MAX_LENGTH, openingNameKey } from '@daoyuan/domain/opening/contracts';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import type { MessageParameters } from '@daoyuan/i18n/core';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import type { messages } from './messages';

export type Translate = (key: keyof typeof messages.en, parameters?: MessageParameters) => string;

/** A hover and focus label for an icon control, as the shipped tooltip. */
export function Tip({ label, children, side = 'top', align, className }: Readonly<{
  label: ReactNode;
  children: ReactElement;
  side?: ComponentProps<typeof TooltipContent>['side'];
  align?: ComponentProps<typeof TooltipContent>['align'];
  className?: string;
}>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align} className={className}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The include box a partial combination shows before each field it can share. */
export function IncludeBox({ label, checked, disabled, onChange }: Readonly<{
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <label className="c-opening-include">
      <Checkbox aria-label={label} checked={checked} disabled={disabled} onCheckedChange={(next) => onChange(next === true)} />
    </label>
  );
}

/** A name that no other item in the list uses, within the name length limit. */
export function nextOpeningItemName(label: string, existing: readonly { name: string }[]): string {
  const names = new Set(existing.map((item) => openingNameKey(item.name)));
  const base = truncateCodePoints(label, OPENING_NAME_MAX_LENGTH).trimEnd();
  let suffix = 1;
  let name = base;
  while (names.has(openingNameKey(name))) {
    const ending = ` ${++suffix}`;
    name = truncateCodePoints(base, OPENING_NAME_MAX_LENGTH - codePointLength(ending)).trimEnd() + ending;
  }
  return name;
}

export function moveItem<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const result = [...items];
  const destination = index + direction;
  if (destination < 0 || destination >= items.length) return result;
  [result[index], result[destination]] = [result[destination]!, result[index]!];
  return result;
}

/** Inserts an item right after the one it was copied from. */
export function insertAfter<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index + 1), item, ...items.slice(index + 1)];
}

/** The first character of a name, for the round avatar tile. */
export function initialOf(name: string | undefined): string {
  return Array.from(name?.trim() || '?')[0]!;
}
