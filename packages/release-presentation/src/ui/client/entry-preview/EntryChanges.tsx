'use client';

import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  WORKSHOP_TEXT_POINTER,
  type WorkshopEntryEdits,
  type WorkshopEntryPatchOperation,
  type WorkshopTextPatch,
} from '@daoyuan/domain/entry-patch';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { entryFieldLabel, entryFieldValue } from '@daoyuan/release-presentation/domain/entry-fields';
import { writtenTextPatchDiff } from '@daoyuan/release-presentation/domain/text-patch-diff';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { useMemo, type ReactNode } from 'react';

import { ChangedSource, ChangeList, ChangeRow, TextChangeRow } from './change-rows';
import { EntryModalFrame, type PreviewFrameProps } from './EntryModalFrame';
import { EntryBadge, Fact, FactsPanel, Section } from './entry-parts';

const TONES: Readonly<Partial<Record<WorkshopEntryPatchOperation['op'], string>>> = { add: 'added', remove: 'removed' };

function OperationRow({ operation }: Readonly<{ operation: WorkshopEntryPatchOperation }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  // A member added to a list or map belongs to its field; a whole field reads by its own path.
  const value = 'value' in operation ? entryFieldValue(operation.path, operation.value, locale) : null;
  return (
    <ChangeRow
      pointer={operation.path}
      value={(
        <>
          <span data-tone={TONES[operation.op]}>{t(`change_${operation.op}`)}</span>
          {'from' in operation ? <> {entryFieldLabel(operation.from, locale)} <code>{operation.from}</code></> : null}
          {value?.phrase ? <> {value.phrase}</> : null}
        </>
      )}
    >
      {value?.phrase === null ? <ChangedSource name={t('changed_value')} value={value} /> : null}
    </ChangeRow>
  );
}

/** A signed change as its author wrote it: the text edit, then the field edits in the order they apply. */
function WrittenChanges({ patch = [], textPatch }: WorkshopEntryEdits) {
  const diff = useMemo(() => (textPatch ? writtenTextPatchDiff(textPatch.diff) : null), [textPatch]);
  return (
    <ChangeList>
      {diff ? <TextChangeRow diff={diff} pointer={WORKSHOP_TEXT_POINTER} /> : null}
      {patch.map((operation, index) => <OperationRow key={index} operation={operation} />)}
    </ChangeList>
  );
}

/** The frame of a change to an existing entry. It has the target's name when the page knows it. */
export function EntryChangeFrame({ targetName, ...frame }: PreviewFrameProps & Readonly<{
  kind: WorkshopEntryKind;
  targetName: string | null;
  children: ReactNode;
}>) {
  const t = useTranslations(releasePresentationMessages);
  const change = t('changes_an_existing_entry');
  return (
    <EntryModalFrame
      {...frame}
      title={targetName ?? change}
      badges={targetName === null ? null : <EntryBadge>{change}</EntryBadge>}
    />
  );
}

/** The version whose text an author's text edit was written against. */
export function BaseVersionFact({ textPatch }: Readonly<{ textPatch: WorkshopTextPatch }>) {
  const t = useTranslations(releasePresentationMessages);
  return <Fact label={t('base_version')}>{textPatch.baseVersion}</Fact>;
}

/** The work a change is made to: its name when it is known, and its ID. */
function TargetWork({ name, packageId }: Readonly<{ name: string | null; packageId: string }>) {
  return name === null ? packageId : <>{name} <small>{packageId}</small></>;
}

/** A published change to an existing entry, which holds what it changes and not the entry itself. */
export function EntryChangeModal({ edits, targetWork, ...frame }: Omit<PreviewFrameProps, 'footer'> & Readonly<{
  kind: WorkshopEntryKind;
  targetName: string | null;
  edits: WorkshopEntryEdits;
  targetWork: Readonly<{ name: string | null; packageId: string }>;
}>) {
  const t = useTranslations(releasePresentationMessages);
  // A test only states what must hold before the change applies.
  const count = (edits.textPatch ? 1 : 0) + (edits.patch?.filter(({ op }) => op !== 'test').length ?? 0);
  return (
    <EntryChangeFrame {...frame}>
      <FactsPanel columns={edits.textPatch ? 3 : 2}>
        <Fact label={t('target_package')}><TargetWork {...targetWork} /></Fact>
        {edits.textPatch ? <BaseVersionFact textPatch={edits.textPatch} /> : null}
        <Fact label={t('entry_changes')}>{count === 1 ? t('entry_change') : t('entry_change_count', { value1: String(count) })}</Fact>
      </FactsPanel>
      <Section title={t('changed_content')}><WrittenChanges {...edits} /></Section>
    </EntryChangeFrame>
  );
}
