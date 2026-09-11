'use client';

import type { ReactNode } from 'react';

import { Checkbox } from '@daoyuan/ui/checkbox';

import {
  WORKSHOP_PACKAGE_TAG_DEFINITIONS,
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  orderWorkshopPackageTags,
  type WorkshopPackageTagId,
} from '@/modules/content/domain/package-tags';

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
  const selected = new Set(value);
  const atLimit = value.length >= WORKSHOP_PACKAGE_TAG_MAX_COUNT;

  return (
    <fieldset className="c-basic-tags" disabled={disabled}>
      <legend><span className="c-basic-tags__heading">主题标签{feedback}</span></legend>
      <p className="c-basic-tags__description">
        最多选择 {WORKSHOP_PACKAGE_TAG_MAX_COUNT} 个主题，用于公开目录分类与筛选。已选择{' '}
        {value.length} / {WORKSHOP_PACKAGE_TAG_MAX_COUNT}。
      </p>
      <div className="c-basic-tags__options">
        {WORKSHOP_PACKAGE_TAG_DEFINITIONS.map(({ id, label }) => {
          const checked = selected.has(id);
          return (
            <label className="c-basic-tags__option" key={id}>
              <Checkbox
                id={id === WORKSHOP_PACKAGE_TAG_DEFINITIONS[0].id ? 'draft-tags' : undefined}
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
