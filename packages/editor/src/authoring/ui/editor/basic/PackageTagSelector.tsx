'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Check } from 'lucide-react';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';

import {
  getWorkshopPackageTagDefinitions,
  orderWorkshopPackageTags,
} from '@daoyuan/release-presentation/domain/package-tags';
import {
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  type WorkshopPackageTagId,
} from '@daoyuan/domain/dymod/package-tags';

/**
 * Theme tags as toggle chips. Each chip keeps its width when pressed (the check is always laid out), and its
 * tooltip says what the tag covers. Unselected chips disable at the tag limit.
 */
export function PackageTagSelector({
  disabled,
  onChange,
  value,
  labelledBy,
}: Readonly<{
  disabled: boolean;
  onChange: (tags: WorkshopPackageTagId[]) => void;
  value: readonly WorkshopPackageTagId[];
  /** The id of the visible label that names the group. */
  labelledBy?: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const tagDefinitions = getWorkshopPackageTagDefinitions(locale);
  const selected = new Set(value);
  const atLimit = value.length >= WORKSHOP_PACKAGE_TAG_MAX_COUNT;

  return (
    <TooltipProvider delayDuration={250}>
      <div
        className="c-basic-chips"
        role="group"
        aria-label={labelledBy ? undefined : translateCopy("basicinformationform.topicTags")}
        aria-labelledby={labelledBy}
      >
        {tagDefinitions.map(({ id, label }, index) => {
          const pressed = selected.has(id);
          return (
            <Tooltip key={id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  id={index === 0 ? 'draft-tags' : undefined}
                  className="c-basic-chip"
                  aria-pressed={pressed}
                  disabled={disabled || (atLimit && !pressed)}
                  onClick={() => {
                    const next = pressed
                      ? value.filter((tag) => tag !== id)
                      : [...value, id];
                    onChange(orderWorkshopPackageTags(next));
                  }}
                >
                  <Check aria-hidden="true" />
                  {label}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">{translateCopy(`packagetagselector.hint.${id}`)}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}
