'use client';
import { characterInjectionSchema, mvuScopeSchema, participatesInPool } from '@daoyuan/domain/entry-content/kind-content';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { Input } from '@daoyuan/ui/input';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { Lock } from 'lucide-react';

import { EntryImagesEditor } from '@daoyuan/editor/authoring/ui/editor/entries/EntryImagesEditor';
import { WorldbookFields } from './EntryFields';
import { FieldLabel, Segmented, Tip, TipText } from './field-ui';
import { messages } from '../messages';
import type { EditorEntryFormProps, EditorFormEntry } from './behavior';

const INJECTION_SWITCHES = characterInjectionSchema.keyof().options;
const MVU_SCOPES = ['default', ...mvuScopeSchema.options] as const;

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
  identityLocked = false,
  originalWorldbook,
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
          <div className="c-field">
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
        mvuScopeField={!identityLocked && (
          <div className="c-field">
            <FieldLabel as="div" label={translateCopy('fields.mvuScope')} help={translateCopy('fields.mvuScopeHelp')} />
            <Segmented
              fill
              label={translateCopy('fields.mvuScope')}
              pressedId={`${idPrefix}-mvu-scope`}
              disabled={!editable}
              value={entry.content.mvuScope ?? 'default'}
              options={MVU_SCOPES.map(scope => [scope, translateCopy(`fields.mvuScope.${scope}`)] as const)}
              onChange={(scope) => {
                const { mvuScope: _previous, ...content } = entry.content;
                update({ ...entry, content: scope === 'default' ? content : { ...content, mvuScope: scope } });
              }}
            />
          </div>
        )}
        injectionSwitches={entry.type === 'character' && INJECTION_SWITCHES.map(key => (
          <Tip key={key} content={<TipText title={translateCopy(`fields.${key}`)}><span>{translateCopy(`fields.${key}Tip`)}</span></TipText>}>
            <div className="c-switch-cell">
              <SettingsToggleRow
                id={`${idPrefix}-${key}`}
                label={translateCopy(`fields.${key}`)}
                checked={participatesInPool(entry.content.injection, key)}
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
        variant={variant}
        assets={assets}
        idPrefix={`${idPrefix}-worldbook`}
        content={entry.content.worldbook}
        disabled={!editable}
        commentLocked={identityLocked}
        original={originalWorldbook}
        onChange={(worldbook) => update({ ...entry, content: { ...entry.content, worldbook } })}
      />
    </>
  );
}
