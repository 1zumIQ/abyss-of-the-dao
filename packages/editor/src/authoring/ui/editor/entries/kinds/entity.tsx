'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { Input } from '@daoyuan/ui/input';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { Lock } from 'lucide-react';

import { EntryImagesEditor } from '@daoyuan/editor/authoring/ui/editor/entries/EntryImagesEditor';
import { WorldbookFields } from './EntryFields';
import { FieldLabel, Tip, TipText } from './field-ui';
import { messages } from '../messages';
import type { EditorEntryFormProps, EditorFormEntry } from './behavior';

const INJECTION_SWITCHES = [
  ['beautyRankings', 'fields.beautyRankings', 'fields.beautyRankingsTip'],
  ['automaticEncounters', 'fields.automaticEncounters', 'fields.automaticEncountersTip'],
] as const;

/** Worldbook and character entries share the entity form: images, then the Worldbook sections with the name. */
export function EntityFields<Entry extends EditorFormEntry>({
  entry,
  character,
  update,
  onNameBlur,
  editable,
  idPrefix,
  variant,
  assets,
  onUploadImage,
  flush,
  worldbookFieldsRef,
  inclusionGroups,
  identityLocked = false,
}: EditorEntryFormProps<Entry> & Readonly<{ character: boolean }>) {
  const translateCopy = useTranslations(messages);
  const nameLabel = translateCopy('fields.name');
  return (
    <>
      <EntryImagesEditor
        assets={assets}
        disabled={!editable}
        entryName={entry.content.displayName}
        idPrefix={idPrefix}
        images={entry.content.images}
        onQuickUpload={onUploadImage}
        onChange={(images) => update({
          ...entry,
          content: { ...entry.content, images: [...images] },
        })}
        onDirectUploadChange={flush}
      />
      <WorldbookFields
        ref={worldbookFieldsRef}
        character={character}
        nameField={(
          <div className="v2-field">
            <FieldLabel
              label={nameLabel}
              htmlFor={`${idPrefix}-display-name`}
              aside={identityLocked
                ? <><Lock aria-hidden="true" />{translateCopy('fields.fromTheOriginal')}</>
                : undefined}
            />
            <Input
              id={`${idPrefix}-display-name`}
              value={entry.content.displayName}
              title={entry.content.displayName || undefined}
              {...codePointLimit(IMAGE_NAME_MAX_LENGTH)}
              disabled={!editable || identityLocked}
              onBlur={editable && !identityLocked ? onNameBlur : undefined}
              onChange={(event) => update({ ...entry, content: { ...entry.content, displayName: event.currentTarget.value } })}
            />
          </div>
        )}
        injectionSwitches={entry.type === 'character' && INJECTION_SWITCHES.map(([key, label, tip]) => (
          <Tip key={key} content={<TipText title={translateCopy(label)}><span>{translateCopy(tip)}</span></TipText>}>
            <div className="v2-switch-cell">
              <SettingsToggleRow
                id={`${idPrefix}-${key}`}
                label={translateCopy(label)}
                checked={entry.content.injection?.[key] !== false}
                disabled={!editable || !entry.content.worldbook.enabled}
                onCheckedChange={(enabled) => {
                  const { injection, ...content } = entry.content;
                  const next = { ...injection, [key]: enabled };
                  if (enabled) delete next[key];
                  update({ ...entry, content: Object.keys(next).length ? { ...content, injection: next } : content });
                }}
              />
            </div>
          </Tip>
        ))}
        inclusionGroups={inclusionGroups}
        variant={variant}
        assets={assets}
        idPrefix={`${idPrefix}-worldbook`}
        content={entry.content.worldbook}
        disabled={!editable}
        commentLocked={identityLocked}
        onChange={(worldbook) => update({ ...entry, content: { ...entry.content, worldbook } })}
      />
    </>
  );
}
