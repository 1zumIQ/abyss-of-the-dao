'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/basic/messages';


import type { ReactNode } from 'react';

import { Checkbox } from '@daoyuan/ui/checkbox';

import {
  getWorkshopPackageTagDefinitions,
  orderWorkshopPackageTags,
} from '@/modules/content/domain/package-tags';
import {
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  type WorkshopPackageTagId,
} from '@daoyuan/domain/dymod/package-tags';

export function PackageTagSelector({
  disabled,
  feedback,
  onChange,
  value,
}: Readonly<{
  disabled: boolean;
  feedback?: ReactNode;
  onChange: (tags: WorkshopPackageTagId[]) => void;
  value: readonly WorkshopPackageTagId[];
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const tagDefinitions = getWorkshopPackageTagDefinitions(locale);
  const selected = new Set(value);
  const atLimit = value.length >= WORKSHOP_PACKAGE_TAG_MAX_COUNT;

  return (
    <fieldset className="c-basic-tags" disabled={disabled}>
      <legend><span className="c-basic-tags__heading">{translateCopy("basicinformationform.topicTags")}{feedback}</span></legend>
      <p className="c-basic-tags__description">
        {translateCopy("packagetagselector.selected")}{value.length} / {WORKSHOP_PACKAGE_TAG_MAX_COUNT}
      </p>
      <div className="c-basic-tags__options">
        {tagDefinitions.map(({ id, label }) => {
          const checked = selected.has(id);
          return (
            <label className="c-basic-tags__option" key={id}>
              <Checkbox
                id={id === tagDefinitions[0].id ? 'draft-tags' : undefined}
                checked={checked}
                disabled={disabled || (atLimit && !checked)}
                onCheckedChange={(nextChecked) => {
                  const next = nextChecked === true
                    ? [...value, id]
                    : value.filter((tag) => tag !== id);
                  onChange(orderWorkshopPackageTags(next));
                }}
              />
              <span>{label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
