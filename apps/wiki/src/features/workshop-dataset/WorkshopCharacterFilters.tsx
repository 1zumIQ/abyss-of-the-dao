'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { CharacterFilterSheet, CheckboxGroup, MobileChoices } from '@/features/gallery/components/FilterPanel';
import {
  CHARACTER_FILTER_UNKNOWN,
  selectedCharacterFilterOptions,
  type CharacterFilterGroup,
  type CharacterFilterSelections,
} from '@/shared/character/character-filters';
import { messages as characterMessages } from '@/shared/character/messages';

import { messages } from './messages';

type GroupControlsProps = Readonly<{
  groups: readonly CharacterFilterGroup[];
  selections: CharacterFilterSelections;
  onSelectionChange: (key: string, selected: ReadonlySet<string>) => void;
}>;

/** A group's title and its options' labels: a facet by its character label, an extra by its own name. */
function useGroupLabels() {
  const t = useTranslations(characterMessages);
  return {
    title: ({ source }: CharacterFilterGroup) => (source.kind === 'facet' ? t(source.field) : source.name),
    option: (value: string) => (value === CHARACTER_FILTER_UNKNOWN ? t('unknown') : value),
  };
}

/** Wide screens: the builtin gallery's checkbox groups above the cards. */
export function WorkshopCharacterFilterGroups({ groups, selections, onSelectionChange }: GroupControlsProps) {
  const t = useTranslations(messages);
  const labels = useGroupLabels();
  return (
    <section className="c-workshop-dataset__filters" aria-label={t('filters')}>
      {groups.map((group, index) => (
        <CheckboxGroup
          key={group.key}
          title={labels.title(group)}
          values={group.options}
          selected={selectedCharacterFilterOptions(group, selections)}
          onChange={(selected) => onSelectionChange(group.key, selected)}
          idPrefix={`workshop-filter-${index}`}
          optionLabel={labels.option}
        />
      ))}
    </section>
  );
}

/** Narrow screens: a toolbar button opening the builtin gallery's filter sheet. */
export function WorkshopCharacterFilterSheet({
  groups,
  selections,
  onSelectionChange,
  open,
  onOpenChange,
  activeCount,
  resultCount,
  totalCount,
  canReset,
  onReset,
}: GroupControlsProps & Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeCount: number;
  resultCount: number;
  totalCount: number;
  canReset: boolean;
  onReset: () => void;
}>) {
  const t = useTranslations(messages);
  const labels = useGroupLabels();
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="c-workshop-dataset__filters-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpenChange(true)}
      >
        <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
        {t('filters')}
        {activeCount > 0 ? <Badge variant="secondary">{activeCount}</Badge> : null}
      </Button>
      <CharacterFilterSheet
        open={open}
        onOpenChange={onOpenChange}
        resultCount={resultCount}
        totalCount={totalCount}
        canReset={canReset}
        onReset={onReset}
      >
        <div className="c-gallery-filter-controls__panel">
          {groups.map((group) => (
            <MobileChoices
              key={group.key}
              label={labels.title(group)}
              values={group.options}
              selected={selectedCharacterFilterOptions(group, selections)}
              onChange={(selected) => onSelectionChange(group.key, selected)}
              optionLabel={labels.option}
            />
          ))}
        </div>
      </CharacterFilterSheet>
    </>
  );
}
