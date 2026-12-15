'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import {
  OPENING_TEXT_MAX_LENGTH,
  type Opening,
  type OpeningPresetContent,
  type ProtagonistFields,
} from '@daoyuan/domain/opening/contracts';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { Badge } from '@daoyuan/ui/badge';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Textarea } from '@daoyuan/ui/textarea';
import { useEffect } from 'react';

import { HelpHint } from '@daoyuan/ui/help-hint';

import { focusEditorElement } from '../navigation';

import {
  OpeningCompanionList,
  OpeningFortuneFields,
  OpeningListPresence,
  OpeningTechniqueFields,
} from './OpeningListFields';
import { OpeningCompanionFields, OpeningProtagonistFields } from './OpeningTextFields';

import { OPENING_MODE_LABELS, openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';

function openingFieldId(entryId: string, pointer: string | null): string | null {
  if (!pointer) return null;
  const path = pointer.split('/').slice(1).map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  const content = path[0] === 'openingPresets' ? path.slice(2) : path;
  const prefix = `opening-${entryId}`;
  if (content[0] === 'displayName') return `${prefix}-title`;
  const fields = content[0] === 'values' ? content.slice(1) : content;
  if (fields[0] === 'mode') return `${prefix}-mode`;
  if (fields[0] === 'opening') return `${prefix}-opening-${fields[1] === 'kind' ? 'kind' : 'text'}`;
  if (fields[0] === 'protagonist' && (fields[1] === 'techniques' || fields[1] === 'fortunes')) {
    return `${prefix}-${fields[1]}-${fields[2]}-${fields[3]}`;
  }
  if (fields[0] === 'companions') return `${prefix}-companions-${fields[1]}-${fields[2]}`;
  if (fields[0] === 'protagonist' || fields[0] === 'companion') return `${prefix}-${fields[0]}-${fields[1]}`;
  return null;
}

export function OpeningPresetForm({ entryId, value, disabled, onChange, focusPointer = null }: Readonly<{
  entryId: string;
  value: OpeningPresetContent;
  disabled: boolean;
  onChange: (value: OpeningPresetContent) => void;
  focusPointer?: string | null;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const partial = value.scope === 'partial';
  const protagonist = value.values.protagonist ?? {};
  const opening = value.values.opening;
  const idPrefix = `opening-${entryId}`;

  useEffect(() => {
    if (!focusPointer) return;
    const frame = window.requestAnimationFrame(() => focusEditorElement(openingFieldId(entryId, focusPointer)));
    return () => window.cancelAnimationFrame(frame);
  }, [entryId, focusPointer]);

  function updateProtagonist(next: ProtagonistFields) {
    if (value.scope === 'complete') {
      onChange({ ...value, values: { ...value.values, protagonist: { ...next, name: next.name ?? '' } } });
    } else {
      const values = { ...value.values };
      if (Object.keys(next).length === 0) delete values.protagonist;
      else values.protagonist = next;
      onChange({ ...value, values });
    }
  }

  function toggleProtagonistList(field: 'fortunes' | 'techniques', included: boolean) {
    const next = { ...protagonist };
    if (included) next[field] = [];
    else delete next[field];
    updateProtagonist(next);
  }

  function updateOpening(next: Opening | undefined) {
    if (value.scope === 'complete') {
      const values = { ...value.values };
      if (next === undefined) delete values.opening;
      else values.opening = next;
      onChange({ ...value, values });
    } else {
      const values = { ...value.values };
      if (next === undefined) delete values.opening;
      else values.opening = next;
      onChange({ ...value, values });
    }
  }

  return (
    <article className="c-opening-form c-panel" aria-label={translateCopy("openingpresetform.editOpeningPreset")}>
      <header className="c-opening-form__head">
        <h3>{value.displayName || translateCopy("openingpresetsworkspace.untitledPreset")}</h3>
        <div className="c-opening-form__kind">
          <Badge variant="outline">{partial ? translateCopy("openingpresetsworkspace.partialCombination") : translateCopy("openingpresetsworkspace.completeOpening")}</Badge>
          {partial ? (
            <HelpHint label={translateCopy("openingpresetsworkspace.partialCombination")} size="compact">
              {translateCopy("unselectedFieldsKeepThePlayerSExistingValuesSelecting")}</HelpHint>
          ) : null}
        </div>
      </header>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-title`}>{translateCopy("presetName")}</FieldLabel>
        <Input id={`${idPrefix}-title`} value={value.displayName} disabled={disabled} {...codePointLimit(IMAGE_NAME_MAX_LENGTH)} onChange={(event) => onChange({ ...value, displayName: event.currentTarget.value })} />
      </Field>
      {value.scope === 'complete' ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-mode`}>{translateCopy("openingMode")}</FieldLabel>
          <NativeSelect id={`${idPrefix}-mode`} disabled={disabled} value={value.values.mode} onChange={(event) => {
            const mode = event.currentTarget.value;
            if (mode === 'simple' || mode === 'normal' || mode === 'hard') onChange({ ...value, values: { ...value.values, mode } });
          }}>
            {Object.keys(OPENING_MODE_LABELS).map((mode) => <NativeSelectOption value={mode} key={mode}>{openingModeLabel(mode as keyof typeof OPENING_MODE_LABELS, locale)}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
      ) : null}

      <details className="c-disclosure c-opening-group" aria-label={translateCopy("characterDetails")} open>
        <summary>{translateCopy("characterDetails")}</summary>
        <div className="c-opening-group__body">
          <OpeningProtagonistFields value={protagonist} partial={partial} disabled={disabled} idPrefix={`${idPrefix}-protagonist`} onChange={updateProtagonist} />
        </div>
      </details>

      <details className="c-disclosure c-opening-group">
        <summary>{translateCopy("techniquesAndFortunes")}<span>{(protagonist.techniques?.length ?? 0) + (protagonist.fortunes?.length ?? 0)} {translateCopy("entryworkspace.items")}</span></summary>
        <div className="c-opening-group__body">
          <section className="c-opening-subgroup" aria-label={translateCopy("openingpresetform.techniqueList")}>
            <div className="c-opening-subgroup__head"><h4>{translateCopy("technique")}</h4>{partial ? <OpeningListPresence title={translateCopy("technique")} included={protagonist.techniques !== undefined} disabled={disabled} onChange={(included) => toggleProtagonistList('techniques', included)} /> : null}</div>
            <OpeningTechniqueFields value={protagonist.techniques ?? []} disabled={disabled || (partial && protagonist.techniques === undefined)} idPrefix={`${idPrefix}-techniques`} onChange={(techniques) => updateProtagonist({ ...protagonist, techniques })} />
          </section>
          <section className="c-opening-subgroup" aria-label={translateCopy("openingpresetform.fortuneList")}>
            <div className="c-opening-subgroup__head"><h4>{translateCopy("fortune")}</h4>{partial ? <OpeningListPresence title={translateCopy("fortune")} included={protagonist.fortunes !== undefined} disabled={disabled} onChange={(included) => toggleProtagonistList('fortunes', included)} /> : null}</div>
            <OpeningFortuneFields value={protagonist.fortunes ?? []} disabled={disabled || (partial && protagonist.fortunes === undefined)} idPrefix={`${idPrefix}-fortunes`} onChange={(fortunes) => updateProtagonist({ ...protagonist, fortunes })} />
          </section>
        </div>
      </details>

      <details className="c-disclosure c-opening-group">
        <summary>{translateCopy("travellingCompanions")}<span>{value.values.companions?.length ?? 0} {translateCopy("people")}</span></summary>
        <div className="c-opening-group__body">
          {partial ? <OpeningListPresence title={translateCopy("openingpresetform.companionList")} included={value.values.companions !== undefined} disabled={disabled} onChange={(included) => {
            const values = { ...value.values };
            if (included) values.companions = [];
            else delete values.companions;
            onChange({ ...value, values });
          }} /> : null}
          <OpeningCompanionList value={value.values.companions ?? []} disabled={disabled || (partial && value.values.companions === undefined)} idPrefix={`${idPrefix}-companions`} onChange={(companions) => onChange(value.scope === 'complete'
            ? { ...value, values: { ...value.values, companions } }
            : { ...value, values: { ...value.values, companions } })} />
        </div>
      </details>

      {value.scope === 'partial' ? (
        <details className="c-disclosure c-opening-group" aria-label={translateCopy("partialCurrentCompanionDetails")}>
          <summary>{translateCopy("partialCurrentCompanionDetails")}</summary>
          <div className="c-opening-group__body">
            <OpeningCompanionFields value={value.values.companion ?? {}} disabled={disabled} partial idPrefix={`${idPrefix}-companion`} onChange={(companion) => {
              const values = { ...value.values };
              if (Object.keys(companion).length === 0) delete values.companion;
              else values.companion = companion;
              onChange({ ...value, values });
            }} />
          </div>
        </details>
      ) : null}

      <details className="c-disclosure c-opening-group">
        <summary>{translateCopy("scenarioAndOpening")}</summary>
        <div className="c-opening-group__body">
          <OpeningListPresence title={translateCopy("openingpresetform.opening")} included={opening !== undefined} disabled={disabled} onChange={(included) => {
            updateOpening(included ? { kind: 'generated', scene: '' } : undefined);
          }} />
          {opening ? (
            <>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-opening-kind`}>{translateCopy("openingMethod")}</FieldLabel>
                <NativeSelect id={`${idPrefix}-opening-kind`} disabled={disabled} value={opening.kind} onChange={(event) => {
                  const next = event.currentTarget.value === 'fixed'
                    ? { kind: 'fixed' as const, text: opening.kind === 'generated' ? opening.scene : opening.text }
                    : { kind: 'generated' as const, scene: opening.kind === 'fixed' ? opening.text : opening.scene };
                  updateOpening(next);
                }}>
                  <NativeSelectOption value="generated">{translateCopy("generateScenario")}</NativeSelectOption>
                  <NativeSelectOption value="fixed">{translateCopy("fixedOpening")}</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-opening-text`}>{opening.kind === 'fixed' ? translateCopy("openingpresetform.openingContent") : translateCopy("openingpresetform.scenarioDescription")}</FieldLabel>
                <Textarea id={`${idPrefix}-opening-text`} disabled={disabled} rows={6} {...codePointLimit(OPENING_TEXT_MAX_LENGTH)} value={opening.kind === 'fixed' ? opening.text : opening.scene} onChange={(event) => {
                  const next = opening.kind === 'fixed' ? { ...opening, text: event.currentTarget.value } : { ...opening, scene: event.currentTarget.value };
                  updateOpening(next);
                }} />
              </Field>
            </>
          ) : <p className="c-opening-note">{partial ? translateCopy("openingpresetform.keepThePlayerSCurrentOpening") : translateCopy("openingpresetform.generateAnOpeningFromCharacterSettingsByDefault")}</p>}
        </div>
      </details>
    </article>
  );
}
