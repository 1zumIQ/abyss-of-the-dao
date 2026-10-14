import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@daoyuan/ui/select';
import { VERSION_LABELS, VERSION_SELECTOR_ORDER, type VersionKey } from '@daoyuan/catalog/versioning';

interface ModalVersionSelectProps {
  version: VersionKey;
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
  const availableVersionSet = availableVersions ? new Set(availableVersions) : null;

  return (
    <Select
      value={version}
      onValueChange={(value) => {
        onVersionChange(value as VersionKey);
      }}
    >
      <SelectTrigger aria-label={label} className="c-character-modal__version-tag" size="sm">
        <SelectValue>{VERSION_LABELS[version]}</SelectValue>
      </SelectTrigger>
      <SelectContent position="item-aligned" className="c-character-modal__version-dropdown">
        <SelectGroup>
          {VERSION_SELECTOR_ORDER.map((item) => (
            <SelectItem
              key={item}
              value={item}
              className="c-character-modal__version-option"
              disabled={availableVersionSet ? !availableVersionSet.has(item) : false}
            >
              {VERSION_LABELS[item]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
