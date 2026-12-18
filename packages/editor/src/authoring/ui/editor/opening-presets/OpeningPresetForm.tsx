'use client';
import { jsonPointerSegments } from '@daoyuan/schema/json-pointer';
import { codePointLength } from '@daoyuan/schema/text';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import {
  OPENING_TEXT_MAX_LENGTH,
  type Companion,
  type Mode,
  type Opening,
  type OpeningPresetContent,
  type ProtagonistFields,
} from '@daoyuan/domain/opening/contracts';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { openingModeRules } from '@daoyuan/rules/opening';
import { OPENING_MODE_LABELS, openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import { useEffect, useState } from 'react';

import { focusEditorElement } from '../navigation';

import { OpeningCompanionDialog } from './OpeningCompanionDialog';
import {
  OpeningCompanionList,
  OpeningFortuneFields,
  OpeningTechniqueFields,
  type CompanionSource,
} from './OpeningListFields';
import { OpeningCharacterFields, OpeningCurrentCompanionFields } from './OpeningTextFields';
import { messages } from './messages';
import { IncludeBox, insertAfter, moveItem, nextOpeningItemName } from './opening-ui';

const MODES = Object.keys(OPENING_MODE_LABELS) as Mode[];

function pointerPath(pointer: string): readonly string[] {
  const path = jsonPointerSegments(pointer);
  const content = path[0] === 'openingPresets' ? path.slice(2) : path;
  return content[0] === 'values' ? content.slice(1) : content;
}

/** The element a validation pointer into this preset focuses. */
function openingFieldId(entryId: string, pointer: string | null): string | null {
  if (!pointer) return null;
  const prefix = `opening-${entryId}`;
  const fields = pointerPath(pointer);
  if (fields[0] === 'displayName') return `${prefix}-title`;
  if (fields[0] === 'mode') return `${prefix}-mode`;
  if (fields[0] === 'opening') return `${prefix}-opening-${fields[1] === 'kind' ? 'kind' : 'text'}`;
  if (fields[0] === 'protagonist' && (fields[1] === 'techniques' || fields[1] === 'fortunes')) {
    return fields[2] === undefined ? `${prefix}-${fields[1]}-heading` : `${prefix}-${fields[1]}-${fields[2]}-${fields[3] ?? 'name'}`;
  }
  if (fields[0] === 'companions') return fields[1] === undefined ? `${prefix}-companions-heading` : `${prefix}-companions-${fields[1]}-${fields[2] ?? 'name'}`;
  if (fields[0] === 'protagonist' || fields[0] === 'companion') return `${prefix}-${fields[0]}-${fields[1]}`;
  return null;
}

/** A pointer into one traveling companion opens that companion's dialog. */
function companionIndex(pointer: string | null): number | null {
  if (!pointer) return null;
  const fields = pointerPath(pointer);
  const index = fields[0] === 'companions' ? Number(fields[1]) : Number.NaN;
  return Number.isSafeInteger(index) && index >= 0 ? index : null;
}

function Segmented<Value extends string>({ id, label, options, value, disabled, onChange }: Readonly<{
  id: string;
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  disabled: boolean;
  onChange: (value: Value) => void;
}>) {
  return (
    <div id={id} tabIndex={-1} className="c-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" className="c-segmented__item" aria-pressed={option.value === value} disabled={disabled} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

export function OpeningPresetForm({ entryId, value, disabled, onChange, focusPointer = null, previewMode, onPreviewMode, entryNames, otherCompanions, onLoadEntries }: Readonly<{
  entryId: string;
  value: OpeningPresetContent;
  disabled: boolean;
  onChange: (value: OpeningPresetContent) => void;
  focusPointer?: string | null;
  /** A partial combination has no mode of its own; this mode drives its preview. */
  previewMode: Mode;
  onPreviewMode: (mode: Mode) => void;
  entryNames: readonly string[] | null;
  otherCompanions: readonly CompanionSource[];
  onLoadEntries: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const partial = value.scope === 'partial';
  const mode = value.scope === 'complete' ? value.values.mode : previewMode;
  const modeLabel = openingModeLabel(mode, locale);
  const rules = openingModeRules(mode);
  const protagonist: ProtagonistFields = value.values.protagonist ?? {};
  const companions = value.values.companions ?? [];
  const opening = value.values.opening;
  const idPrefix = `opening-${entryId}`;
  const [editing, setEditing] = useState<number | null>(() => companionIndex(focusPointer));
  const editingCompanion = editing === null ? undefined : companions[editing];

  useEffect(() => {
    if (!focusPointer) return;
    const index = companionIndex(focusPointer);
    if (index !== null) setEditing(index);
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

  function includeProtagonistList(field: 'fortunes' | 'techniques', included: boolean) {
    const next = { ...protagonist };
    if (included) next[field] = [];
    else delete next[field];
    updateProtagonist(next);
  }

  function updateCompanions(next: Companion[] | undefined) {
    const values = { ...value.values };
    if (next === undefined) delete values.companions;
    else values.companions = next;
    onChange({ ...value, values } as OpeningPresetContent);
  }

  function updateOpening(next: Opening | undefined) {
    const values = { ...value.values };
    if (next === undefined) delete values.opening;
    else values.opening = next;
    onChange({ ...value, values } as OpeningPresetContent);
  }

  const kind = opening?.kind ?? 'generated';
  const openingText = opening === undefined ? '' : opening.kind === 'fixed' ? opening.text : opening.scene;
  const openingLocked = disabled || (partial && opening === undefined);

  return (
    <>
      <div className="c-opening-grid-2">
        <div className="c-opening-field">
          <div className="c-opening-label"><label htmlFor={`${idPrefix}-title`}>{translateCopy('presetName')}</label></div>
          <Input id={`${idPrefix}-title`} value={value.displayName} title={value.displayName} disabled={disabled} {...codePointLimit(IMAGE_NAME_MAX_LENGTH)} onChange={(event) => onChange({ ...value, displayName: event.currentTarget.value })} />
        </div>
        <div className="c-opening-field">
          <div className="c-opening-label">
            <span>{translateCopy('playerMode')}</span>
            <HelpHint label={translateCopy('playerMode')} size="compact">{partial ? translateCopy('playerModePartialHelp') : translateCopy('playerModeHelp')}</HelpHint>
          </div>
          <Segmented id={`${idPrefix}-mode`} label={translateCopy('playerMode')} value={mode} disabled={!partial && disabled}
            options={MODES.map((option) => ({ value: option, label: openingModeLabel(option, locale) }))}
            onChange={(next) => {
              if (value.scope === 'complete') onChange({ ...value, values: { ...value.values, mode: next } });
              else onPreviewMode(next);
            }} />
        </div>
      </div>

      <section className="c-opening-sec" aria-labelledby={`${idPrefix}-protagonist-heading`}>
        <div className="c-opening-sec__head">
          <h4 id={`${idPrefix}-protagonist-heading`}>{translateCopy('characterDetails')}</h4>
          {partial ? <span className="c-opening-sec__aside">{translateCopy('checkFieldsToShare')}</span> : null}
        </div>
        <OpeningCharacterFields value={protagonist} partial={partial} disabled={disabled} idPrefix={`${idPrefix}-protagonist`}
          rolledMode={!partial && rules.spiritRootRolls > 0 ? modeLabel : null} onChange={updateProtagonist} />
      </section>

      <OpeningTechniqueFields value={protagonist.techniques ?? []} included={!partial || protagonist.techniques !== undefined} partial={partial} disabled={disabled}
        idPrefix={`${idPrefix}-techniques`} onInclude={(included) => includeProtagonistList('techniques', included)}
        onChange={(techniques) => updateProtagonist({ ...protagonist, techniques })} />

      <OpeningFortuneFields value={protagonist.fortunes ?? []} included={!partial || protagonist.fortunes !== undefined} partial={partial} disabled={disabled}
        lockedMode={!partial && !rules.manualFortunes ? modeLabel : null}
        idPrefix={`${idPrefix}-fortunes`} onInclude={(included) => includeProtagonistList('fortunes', included)}
        onChange={(fortunes) => updateProtagonist({ ...protagonist, fortunes })} />

      <OpeningCompanionList value={companions} included={!partial || value.values.companions !== undefined} partial={partial} disabled={disabled}
        lockedMode={!partial && !rules.companions ? modeLabel : null}
        idPrefix={`${idPrefix}-companions`} entryNames={entryNames} otherCompanions={otherCompanions} onLoadEntries={onLoadEntries}
        onInclude={(included) => updateCompanions(included ? [] : undefined)}
        onChange={updateCompanions} onEdit={setEditing} />

      {value.scope === 'partial' ? (
        <OpeningCurrentCompanionFields value={value.values.companion ?? {}} disabled={disabled} idPrefix={`${idPrefix}-companion`} onChange={(companion) => {
          const values = { ...value.values };
          if (Object.keys(companion).length === 0) delete values.companion;
          else values.companion = companion;
          onChange({ ...value, values });
        }} />
      ) : null}

      <section className="c-opening-sec" aria-labelledby={`${idPrefix}-opening-heading`}>
        <div className="c-opening-sec__head">
          {partial ? <IncludeBox label={translateCopy('openinglistpresence.includes', { value1: translateCopy('openingpresetform.opening') })} checked={opening !== undefined} disabled={disabled} onChange={(included) => updateOpening(included ? { kind: 'generated', scene: '' } : undefined)} /> : null}
          <h4 id={`${idPrefix}-opening-heading`}>{translateCopy('scenarioAndOpening')}</h4>
          <HelpHint label={translateCopy('scenarioAndOpening')} size="compact">{translateCopy('scenarioAndOpeningHelp')}</HelpHint>
        </div>
        <div className="c-opening-field">
          <Segmented id={`${idPrefix}-opening-kind`} label={translateCopy('openingMethod')} value={kind} disabled={openingLocked}
            options={[{ value: 'generated', label: translateCopy('generated') }, { value: 'fixed', label: translateCopy('fixedText') }]}
            onChange={(next) => {
              if (next === kind) return;
              updateOpening(next === 'fixed' ? { kind: 'fixed', text: openingText } : { kind: 'generated', scene: openingText });
            }} />
        </div>
        <div className="c-opening-field">
          <div className="c-opening-label">
            <label htmlFor={`${idPrefix}-opening-text`}>{kind === 'fixed' ? translateCopy('openingpresetform.openingContent') : translateCopy('openingpresetform.scenarioDescription')}</label>
            <span className="c-opening-label__aside">{translateCopy('openingpresetform.textCount', { value1: codePointLength(openingText).toLocaleString(locale), value2: OPENING_TEXT_MAX_LENGTH.toLocaleString(locale) })}</span>
          </div>
          <Textarea id={`${idPrefix}-opening-text`} rows={4} value={openingText} disabled={openingLocked} {...codePointLimit(OPENING_TEXT_MAX_LENGTH)} onChange={(event) => {
            const text = event.currentTarget.value;
            updateOpening(kind === 'fixed' ? { kind: 'fixed', text } : { kind: 'generated', scene: text });
          }} />
        </div>
      </section>

      {editing !== null && editingCompanion ? (
        <OpeningCompanionDialog value={editingCompanion} index={editing} count={companions.length} disabled={disabled} idPrefix={`${idPrefix}-companions`}
          onChange={(companion) => updateCompanions(companions.map((candidate, index) => index === editing ? companion : candidate))}
          onMove={(direction) => {
            const destination = editing + direction;
            if (destination < 0 || destination >= companions.length) return;
            updateCompanions(moveItem(companions, editing, direction));
            setEditing(destination);
          }}
          onCopy={() => {
            updateCompanions(insertAfter(companions, editing, { ...editingCompanion, name: nextOpeningItemName(translateCopy('openingpresetsworkspace.copy', { value1: editingCompanion.name || translateCopy('companion.title') }), companions) }));
            setEditing(editing + 1);
          }}
          onDelete={() => {
            updateCompanions(companions.filter((_, index) => index !== editing));
            setEditing(null);
          }}
          onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}
