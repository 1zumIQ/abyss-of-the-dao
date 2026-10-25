'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/opening-presets/messages';
import { openingPresetContentSchema, type Mode, type OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import {
  getOpeningAtomicValue,
  getOpeningDirectoryPreset,
  OPENING_DIRECT_FIELDS,
  OPENING_ITEM_FIELDS,
  type AtomicField,
  type DirectorySource,
} from '@daoyuan/domain/opening/directory';
import { openingSchemaIssueCode, type OpeningIssueCode } from '@daoyuan/domain/opening/messages';
import { applyOpeningPreset } from '@daoyuan/rules/opening';
import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { useMemo, useState } from 'react';

import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';

import { OPENING_MODE_LABELS, openingModeLabel, openingValueLabel } from '@/modules/content/domain/opening-preset-fields';
import { OpeningValuePreview } from '@/modules/registry/ui/OpeningPresetValues';
import { HelpHint } from '@/modules/shell/ui/HelpHint';

const PREVIEW_ISSUE_MESSAGE_KEYS: Partial<Record<OpeningIssueCode, keyof typeof messages.en>> = {
  spiritRootRollRequired: 'openingpresetpreview.spiritRootRollRequired',
  realmUnavailable: 'openingpresetpreview.realmUnavailable',
  manualFortunesUnavailable: 'openingpresetpreview.customFortunesUnavailable',
  addingCompanionsUnavailable: 'openingpresetpreview.addingCompanionsUnavailable',
  editingCompanionsUnavailable: 'openingpresetpreview.editingCompanionsUnavailable',
  companionSelectionRequired: 'openingpresetpreview.selectedCompanionRequired',
  malformedText: 'openingpresetpreview.reenterText',
  unsafeName: 'openingpresetpreview.chooseAnotherName',
  duplicateTechniqueName: 'openingpresetpreview.uniqueTechniqueNames',
  duplicateFortuneName: 'openingpresetpreview.uniqueFortuneNames',
  duplicateCompanionName: 'openingpresetpreview.uniqueCompanionNames',
  fixedOpeningFormat: 'openingpresetpreview.plainTextOpening',
  emptyPartialPreset: 'openingpresetpreview.selectContent',
  presetTooLarge: 'openingpresetpreview.presetTooLarge',
  contentTooLong: 'openingpresetpreview.contentExceedsALengthOrQuantityLimit',
  invalidContent: 'openingpresetpreview.checkTheContentFormat',
};

/** Workshop shows author-facing copy for the codes it can reach; other codes use the fallback. */
function previewIssueMessage(code: OpeningIssueCode, locale: Locale, fallback: keyof typeof messages.en): string {
  return translate(messages, locale, PREVIEW_ISSUE_MESSAGE_KEYS[code] ?? fallback);
}

function validationFieldLabel(field: PropertyKey | undefined, locale: Locale): string | undefined {
  if (typeof field !== 'string') return undefined;
  const labels: Readonly<Record<string, keyof typeof messages.en>> = {
    displayName: 'presetName',
    values: 'openingpresetpreview.presetContent',
    protagonist: 'characterDetails',
    companion: 'partialCurrentCompanionDetails',
    companions: 'travellingCompanions',
    techniques: 'field.techniques',
    fortunes: 'field.fortunes',
    opening: 'scenarioAndOpening',
    text: 'openingpresetform.openingContent',
    scene: 'openingpresetform.scenarioDescription',
    mode: 'openingMode',
    kind: 'openingMethod',
    scope: 'openingpresetpreview.presetType',
  };
  if (Object.hasOwn(labels, field)) return translate(messages, locale, labels[field]!);
  const label = openingValueLabel(field, locale);
  return label === field ? translate(messages, locale, 'openingpresetpreview.presetContent') : label;
}

function fieldLabel(field: AtomicField, locale: Locale): string {
  if (field === 'protagonist') return translate(messages, locale, 'field.protagonist');
  if (field === 'companion') return translate(messages, locale, 'field.companion');
  if (field === 'opening') return translate(messages, locale, 'field.opening');
  if (field === 'companions') return translate(messages, locale, 'field.companions');
  if (field === 'protagonist.fortunes') return translate(messages, locale, 'field.fortunes');
  if (field === 'protagonist.techniques') return translate(messages, locale, 'field.techniques');
  const [target, key = ''] = field.split('.');
  return `${target === 'protagonist' ? translate(messages, locale, 'field.character') : translate(messages, locale, 'field.daoCompanion')} · ${openingValueLabel(key, locale)}`;
}

export function OpeningPresetPreview({ entryId, value, source }: Readonly<{
  entryId: string;
  value: OpeningPresetContent;
  source: DirectorySource;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [previewMode, setPreviewMode] = useState<Mode>('simple');
  const preview = useMemo(() => {
    const parsed = openingPresetContentSchema.safeParse(value);
    if (!parsed.success) return { kind: 'invalid' as const, issues: parsed.error.issues };
    try {
      const directory = buildOpeningDirectory([{ ...source, openingPresets: { [entryId]: parsed.data }, openingPresetOrder: [entryId] }]);
      const preset = getOpeningDirectoryPreset(directory, 0);
      const result = applyOpeningPreset(createOpeningDraft(previewMode), preset);
      return { kind: 'ready' as const, directory, result };
    } catch {
      return { kind: 'unavailable' as const };
    }
  }, [entryId, previewMode, source, value]);

  return (
    <aside className="c-opening-preview c-panel" aria-label={translateCopy("openingpresetpreview.openingPresetPreview")}>
      <header className="c-opening-preview__head">
        <h3>{translateCopy("preview")}</h3>
        <HelpHint label={translateCopy("openingpresetpreview.openingPresetPreview")} size="compact">
          {translateCopy("viewTheEffectOfLoadingThePresetAndThe")}</HelpHint>
      </header>
      {value.scope === 'partial' ? (
        <Field>
          <FieldLabel htmlFor="opening-preview-mode">{translateCopy("previewPlayerMode")}</FieldLabel>
          <NativeSelect id="opening-preview-mode" value={previewMode} onChange={(event) => {
            const mode = event.currentTarget.value;
            if (mode === 'simple' || mode === 'normal' || mode === 'hard') setPreviewMode(mode);
          }}>
            {Object.keys(OPENING_MODE_LABELS).map((mode) => <NativeSelectOption key={mode} value={mode}>{openingModeLabel(mode as keyof typeof OPENING_MODE_LABELS, locale)}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
      ) : <p className="c-opening-note">{translateCopy("openingMode2", { value1: openingModeLabel(value.values.mode, locale) })}</p>}

      {preview.kind === 'invalid' ? (
        <div role="status" className="c-opening-preview__issues">
            <h4>{translateCopy("fixTheFollowingContent")}</h4>
          <ul>{preview.issues.map((issue, index) => {
            const field = issue.path.at(-1);
            const label = validationFieldLabel(field, locale);
            const message = issue.code === 'too_small' ? translateCopy("openingpresetpreview.enterANonEmptyNameOrAtLeastOne")
              : previewIssueMessage(openingSchemaIssueCode(issue), locale, 'openingpresetpreview.checkTheContentFormat');
            return <li key={index}>{label ? translateCopy('openingpresetpreview.fieldIssue', { value1: label, value2: message }) : message}</li>;
          })}</ul>
        </div>
      ) : preview.kind === 'unavailable' ? <p role="status">{translateCopy("completeTheWorkNameAndVersionBeforeViewingThe")}</p> : (
        <>
          <section className="c-opening-preview__section" aria-label={translateCopy("openingpresetpreview.loadedResult")}>
            <h4>{value.scope === 'complete' ? translateCopy("openingpresetpreview.completeLoadedResult") : translateCopy("openingpresetpreview.applyToBlankDraft")}</h4>
            <OpeningValuePreview value={preview.result.draft.protagonist} />
            <p className="c-opening-note">{translateCopy("openingpresetpreview.contentCounts", { value1: String(preview.result.draft.protagonist.techniques.length), value2: String(preview.result.draft.protagonist.fortunes.length), value3: String(preview.result.draft.companions.length) })}</p>
            {preview.result.draft.companions.length > 0 ? <OpeningValuePreview value={preview.result.draft.companions.map((companion) => companion.name).join('、')} /> : null}
            <OpeningValuePreview value={preview.result.draft.opening} />
          </section>
          {preview.result.skipped.length > 0 || (value.scope === 'complete' && value.values.mode !== 'simple') ? (
            <section className="c-opening-preview__section" aria-label={translateCopy("openingpresetpreview.itemsSkippedByMode")}>
              <h4>{translateCopy("applicationNotices")}</h4>
              {preview.result.skipped.length > 0 ? (
                <ul className="c-opening-preview__skipped">{preview.result.skipped.map((issue, index) => <li key={`${issue.field}-${index}`}>{translateCopy('openingpresetpreview.fieldIssue', { value1: fieldLabel(issue.field as AtomicField, locale), value2: previewIssueMessage(issue.code, locale, 'openingpresetpreview.settingSkipped') })}</li>)}</ul>
              ) : null}
              {value.scope === 'complete' && value.values.mode !== 'simple' ? <p className="c-opening-note">{translateCopy("thePlayerMustStillDrawSpiritualRootsAndFortunes")}</p> : null}
            </section>
          ) : null}
          <section className="c-opening-preview__section" aria-label={translateCopy("optionsAtEachStep")}>
            <h4>{translateCopy("optionsAtEachStep")}</h4>
            {Object.keys(preview.directory.data.atoms).length === 0 ? <p className="c-opening-note">{translateCopy("noContentAvailableToSelectSeparately")}</p> : (
              <div className="c-opening-preview__atoms">
                {OPENING_DIRECT_FIELDS.flatMap((field) => (preview.directory.data.atoms[field] ?? []).map((ref) => (
                  <details key={`${field}-${ref}`} className="c-ed-disclosure c-ed-disclosure--boxed c-opening-preview__atom" aria-label={fieldLabel(field, locale)}><summary>{fieldLabel(field, locale)}</summary><OpeningValuePreview value={getOpeningAtomicValue(preview.directory, field, ref)} /></details>
                )))}
                {OPENING_ITEM_FIELDS.flatMap((field) => (preview.directory.data.atoms[field] ?? []).map((ref) => (
                  <details key={`${field}-${ref.presetIndex}-${ref.itemIndex}`} className="c-ed-disclosure c-ed-disclosure--boxed c-opening-preview__atom" aria-label={`${fieldLabel(field, locale)} ${ref.itemIndex + 1}`}><summary>{fieldLabel(field, locale)} {ref.itemIndex + 1}</summary><OpeningValuePreview value={getOpeningAtomicValue(preview.directory, field, ref)} /></details>
                )))}
              </div>
            )}
          </section>
        </>
      )}
    </aside>
  );
}
