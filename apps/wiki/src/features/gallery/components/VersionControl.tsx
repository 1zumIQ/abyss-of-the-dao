'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from "./messages";

import { useId } from 'react';
import { VersionSelect } from '@/shared/shell/VersionSelect';
import { ImageIcon } from 'lucide-react';
import type { VersionKey } from '@daoyuan/content/versioning/policy';

export function VersionControl({
  version,
  onVersionChange,
  label: providedLabel,
}: {
  /** Null while the Workshop gallery is shown. */
  version: VersionKey | null;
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
      <VersionSelect version={version} onVersionChange={onVersionChange} label={label} id={selectId} labelledBy={labelId} className="c-image-version-control__select" offersWorkshop />
      {version === null ? null : <input type="hidden" name="gallery-version" value={version} />}
    </div>
  );
}
