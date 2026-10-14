'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { useId } from 'react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@daoyuan/ui/select';
import { ImageIcon } from 'lucide-react';
import { VERSION_LABELS } from '@daoyuan/catalog/versioning/registry';
import { VERSION_SELECTOR_ORDER, type VersionKey } from '@daoyuan/catalog/versioning/policy';

export function VersionControl({
  version,
  onVersionChange,
  label: providedLabel,
}: {
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  label?: string;
}) {
  const t = useTranslations(messages);
  const label = providedLabel ?? t('version');
  const labelId = useId();
  const selectId = useId();

  return (
    <div className="c-image-version-control">
      <label className="c-image-version-control__heading" htmlFor={selectId} id={labelId}>
        <ImageIcon aria-hidden="true" />
        <span>{label}</span>
      </label>
      <Select
        name="gallery-version"
        value={version}
        onValueChange={(value) => {
          onVersionChange(value as VersionKey);
        }}
      >
        <SelectTrigger id={selectId} aria-labelledby={labelId} className="c-image-version-control__select" size="sm">
          <SelectValue>{VERSION_LABELS[version]}</SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" className="min-w-0 w-(--radix-select-trigger-width)">
          <SelectGroup>
            {VERSION_SELECTOR_ORDER.map((item) => (
              <SelectItem key={item} value={item}>
                {VERSION_LABELS[item]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
