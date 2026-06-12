import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { VERSION_LABELS, VERSION_SELECTOR_ORDER, type VersionKey } from '../../shared/version';

interface ModalVersionSelectProps {
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  label?: string;
}

export function ModalVersionSelect({
  version,
  onVersionChange,
  label = '详情版本',
}: ModalVersionSelectProps) {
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
      <SelectContent className="c-character-modal__version-dropdown">
        <SelectGroup>
          {VERSION_SELECTOR_ORDER.map((item) => (
            <SelectItem key={item} value={item} className="c-character-modal__version-option">
              {VERSION_LABELS[item]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
