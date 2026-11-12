import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from "../messages";
import { VersionSelect } from '@/shared/shell/VersionSelect';
import type { VersionKey } from '@daoyuan/content/versioning';

interface ModalVersionSelectProps {
  /** The character's version; null for a Workshop character, whose menu names the Workshop gallery beside the versions. */
  version: VersionKey | null;
  onVersionChange: (value: VersionKey) => void;
  availableVersions?: readonly VersionKey[];
  label?: string;
}

export function ModalVersionSelect({
  version,
  onVersionChange,
  availableVersions,
  label: providedLabel,
}: ModalVersionSelectProps) {
  const t = useTranslations(messages);
  const label = providedLabel ?? t('detailVersion');

  return (
    <VersionSelect
      version={version}
      onVersionChange={onVersionChange}
      availableVersions={availableVersions}
      label={label}
      className="c-character-modal__version-tag"
      offersWorkshop={version === null}
    />
  );
}
