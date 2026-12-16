'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { Input } from '@daoyuan/ui/input';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { withDerivedEntryFields } from '@daoyuan/editor/domain/entry-mutations';

import { EntryImagesEditor } from '@daoyuan/editor/authoring/ui/editor/entries/EntryImagesEditor';
import { WorldbookFields } from './EntryFields';
import { messages } from '../messages';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type { EditorEntryFormProps } from './behavior';

/** Worldbook and character entries share the entity form: name, images and Worldbook fields. */
export function EntityFields({
  entry,
  character,
  update,
  editable,
  idPrefix,
  entryId,
  variant,
  assets,
  onUploadImage,
  flush,
  worldbookFieldsRef,
  identityLocked = false,
}: EditorEntryFormProps<WorkshopEntityEntryKind> & Readonly<{ character: boolean }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-entries-entity">
      <Field>
        <div className="c-entries-field-label-row">
          <FieldLabel htmlFor={`${idPrefix}-display-name`}>
            {character ? translateCopy("entryeditor.characterName") : translateCopy("entryeditor.worldbookName")}
          </FieldLabel>
          {character ? (
            <HelpHint label={translateCopy("entryeditor.characterName")} size="compact">
              {translateCopy("entryeditor.enterTheCharacterNameDirectlyWithoutColonsOrOr")}</HelpHint>
          ) : null}
        </div>
        <Input
          id={`${idPrefix}-display-name`}
          value={entry.content.displayName}
          {...codePointLimit(IMAGE_NAME_MAX_LENGTH)}
          disabled={!editable || identityLocked}
          onBlur={() => {
            if (!editable || identityLocked) return;
            const next = withDerivedEntryFields(entry);
            if (next !== entry) update(next);
          }}
          onChange={(event) => update({ ...entry, content: { ...entry.content, displayName: event.currentTarget.value } })}
        />
      </Field>
      <EntryImagesEditor
        assets={assets}
        disabled={!editable}
        idPrefix={idPrefix}
        images={entry.content.images}
        onQuickUpload={onUploadImage}
        onChange={(images) => update({
          ...entry,
          content: { ...entry.content, images: [...images] },
        })}
        onDirectUploadChange={flush}
      />
      <section aria-labelledby={`entry-${entryId}-worldbook`}>
        <div className="c-entries-subheading">
          <div className="c-entries-field-label-row">
            <h4 id={`entry-${entryId}-worldbook`}>{variant === 'single_character' ? translateCopy("entryeditor.characterSettings") : translateCopy("entryeditor.worldbookContent")}</h4>
            <HelpHint label={variant === 'single_character' ? translateCopy("entryeditor.characterSettings") : translateCopy("entryeditor.worldbookContent")} size="compact">{variant === 'single_character' ? translateCopy("entryeditor.describeTheCharacterSIdentityPersonalityHistoryAndOther") : translateCopy("entryeditor.thisContentMatchesKeywordsAndIsInjectedIntoConversations")}</HelpHint>
          </div>
        </div>
        <WorldbookFields
          ref={worldbookFieldsRef}
          character={character}
          injectionSwitches={entry.type === 'character' && (['beautyRankings', 'automaticEncounters'] as const).map((key) => (
            <div key={key} className="c-entries-enable">
              <SettingsToggleRow
                id={`${idPrefix}-${key}`}
                label={translateCopy(`worldbookfields.${key}`)}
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
          ))}
          variant={variant}
          assets={assets}
          idPrefix={`${idPrefix}-worldbook`}
          content={entry.content.worldbook}
          disabled={!editable}
          commentLocked={identityLocked}
          onChange={(worldbook) => update({ ...entry, content: { ...entry.content, worldbook } })}
        />
      </section>
    </div>
  );
}
