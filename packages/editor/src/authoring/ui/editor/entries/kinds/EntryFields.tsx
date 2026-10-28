'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@daoyuan/ui/select';
import { Textarea } from '@daoyuan/ui/textarea';
import dynamic from 'next/dynamic';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type {
  EditorTextPosition,
  WorkshopAuthoringAssetDescriptorV1,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';
import { HelpHint } from '@daoyuan/ui/help-hint';

import { WORKSHOP_ENTRY_TEXT_MAX_LENGTH } from '@daoyuan/domain/mod-content';
import { workshopScriptDataSchemaV1, type WorldbookTriggerV1 } from '@daoyuan/domain/entry-content/kind-content';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';

import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '@daoyuan/ui/text-code-editor';
import { MarkdownCodeEditor } from '@daoyuan/ui/text-code-editor/markdown';
import {
  MarkdownViewTabs,
  type MarkdownView,
} from '@daoyuan/ui/markdown-view-tabs';
import {
  getWorldbookAdvancedFieldMetadata,
  worldbookAdvancedControlId,
  type WorldbookAdvancedFieldKey,
} from './advanced-field-metadata';
import { KeywordChips } from '@daoyuan/editor/ui/components/keyword-chips';
import type {
  DraftRegexEntryV1,
  DraftScriptEntryV1,
  DraftWorldbookEntityV1,
} from '@daoyuan/domain/entry-content/draft-content';


type WorldbookDraft = DraftWorldbookEntityV1['worldbook'];
type WorldbookExtensionsDraft = WorldbookDraft['extensions'];
type RegexDraft = DraftRegexEntryV1;
type ScriptDraft = DraftScriptEntryV1;

function EntryMarkdownPreviewLoading() {
  const translateCopy = useTranslations(messages);
  return (
      <div className="c-entries-markdown__preview" aria-label={translateCopy('loading.entryPreview')}>
        <p className="c-entries-markdown__empty">{translateCopy('loading.preparePreview')}</p>
      </div>
    );
}

const AuthoringMarkdownPreview = dynamic(
  () => import('@daoyuan/editor/authoring/ui/components/markdown-view/AuthoringMarkdownPreview')
    .then((module) => module.AuthoringMarkdownPreview),
  {
    ssr: false,
    loading: EntryMarkdownPreviewLoading,
  },
);

function AdvancedFieldCopy({ controlId, field, label }: Readonly<{
  controlId: string;
  field: WorldbookAdvancedFieldKey;
  label: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const metadata = getWorldbookAdvancedFieldMetadata(field, locale);

  return (
    <div className="c-entries-advanced-field__copy">
      <div className="c-entries-field-label-row">
        <FieldLabel htmlFor={controlId}>{label}</FieldLabel>
        <HelpHint label={label} size="compact">
          <span className="c-entries-field-meta">{metadata.meaning}</span>
          <span className="c-entries-field-meta__range">{metadata.validRange}</span>
          <span className="c-entries-field-meta__range">{translateCopy("advancedfieldcopy.default", { value1: metadata.defaultValue })}</span>
        </HelpHint>
      </div>
    </div>
  );
}

function AdvancedFieldControl({
  boolean = false,
  children,
}: Readonly<{
  boolean?: boolean;
  children: ReactNode;
}>) {
  return (
    <div
      className={`c-entries-advanced-field__control${boolean
        ? ' c-entries-advanced-field__control--boolean'
        : ''}`}
    >
      {children}
    </div>
  );
}

function BooleanField({ advancedField, checked, disabled, label, name, onChange }: Readonly<{
  advancedField?: WorldbookAdvancedFieldKey;
  checked: boolean;
  disabled: boolean;
  label: string;
  name: string;
  onChange: (checked: boolean) => void;
}>) {
  if (advancedField) {
    return (
      <Field className="c-entries-advanced-field">
        <AdvancedFieldCopy controlId={name} field={advancedField} label={label} />
        <AdvancedFieldControl boolean>
          <Checkbox
            id={name}
            checked={checked}
            disabled={disabled}
            onCheckedChange={(value) => onChange(value === true)}
          />
        </AdvancedFieldControl>
      </Field>
    );
  }

  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Checkbox id={name} checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(value === true)} />
    </Field>
  );
}

export function draftNumberInputError(
  value: number | string | null,
  bounds: Readonly<{ max?: number; min?: number }>, locale: Locale = DEFAULT_LOCALE,
): string | null {
  if (value === null) return null;
  if (typeof value === 'string' && !/^-?(?:0|[1-9]\d*)$/u.test(value)) {
    return translate(messages, locale, "draftnumberinputerror.enterAnInteger");
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) return translate(messages, locale, "draftnumberinputerror.enterAnIntegerWithinTheSafeRange");
  if (bounds.min !== undefined && parsed < bounds.min) {
    return translate(messages, locale, "draftnumberinputerror.enterAnIntegerOfAtLeast", { value1: String(bounds.min) });
  }
  if (bounds.max !== undefined && parsed > bounds.max) {
    return translate(messages, locale, "draftnumberinputerror.enterAnIntegerNoGreaterThan", { value1: String(bounds.max) });
  }
  return null;
}

/**
 * Numeric authoring fields are text controls by design: their exact string is
 * Draft data and may be empty, partial, or invalid while editing. Only touched
 * and derived error state stay local to the control.
 */
function NumberField({ advancedField, className, disabled, label, max, min, name, onChange, onClear, value }: Readonly<{
  advancedField?: WorldbookAdvancedFieldKey;
  className?: string;
  disabled: boolean;
  label: string;
  max?: number;
  min?: number;
  name: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  value: number | string | null;
}>) {
  const { locale } = useLocale();
  const errorId = `${name}-error`;
  const [touched, setTouched] = useState(false);
  const error = touched ? draftNumberInputError(value, { min, max }, locale) : null;

  const input = (
    <InputFeedback label={label} message={error} descriptionId={errorId}>
      <InputGroupInput
        id={name}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? true : undefined}
        type="text"
        inputMode={min !== undefined && min < 0 ? 'text' : 'numeric'}
        value={value === null ? '' : String(value)}
        disabled={disabled}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === '' && onClear) onClear();
          else onChange(next);
        }}
        onBlur={() => setTouched(true)}
      />
    </InputFeedback>
  );

  if (advancedField) {
    return (
      <Field className="c-entries-advanced-field" data-invalid={error ? true : undefined}>
        <AdvancedFieldCopy controlId={name} field={advancedField} label={label} />
        <AdvancedFieldControl>
          {input}
        </AdvancedFieldControl>
      </Field>
    );
  }

  return (
    <Field className={className} data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      {input}
    </Field>
  );
}

function NullableBooleanField({ advancedField, disabled, label, name, onChange, value }: Readonly<{
  advancedField: WorldbookAdvancedFieldKey;
  disabled: boolean;
  label: string;
  name: string;
  onChange: (value: boolean | null) => void;
  value: boolean | null;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <Field className="c-entries-advanced-field">
      <AdvancedFieldCopy controlId={name} field={advancedField} label={label} />
      <AdvancedFieldControl>
        <NativeSelect
          id={name}
          value={value === null ? 'default' : String(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value === 'default' ? null : event.currentTarget.value === 'true')}
        >
          <NativeSelectOption value="default">{translateCopy("nullablebooleanfield.followApplicationSettings")}</NativeSelectOption>
          <NativeSelectOption value="true">{translateCopy("nullablebooleanfield.on")}</NativeSelectOption>
          <NativeSelectOption value="false">{translateCopy("nullablebooleanfield.off")}</NativeSelectOption>
        </NativeSelect>
      </AdvancedFieldControl>
    </Field>
  );
}

function AdvancedSelectField({ children, disabled, field, idPrefix, label, onChange, value }: Readonly<{
  children: ReactNode;
  disabled: boolean;
  field: WorldbookAdvancedFieldKey;
  idPrefix: string;
  label: string;
  onChange: (value: string) => void;
  value: string;
}>) {
  const controlId = worldbookAdvancedControlId(idPrefix, field);

  return (
    <Field className="c-entries-advanced-field">
      <AdvancedFieldCopy controlId={controlId} field={field} label={label} />
      <AdvancedFieldControl>
        <NativeSelect
          id={controlId}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
        >
          {children}
        </NativeSelect>
      </AdvancedFieldControl>
    </Field>
  );
}

function AdvancedTextField({ disabled, field, idPrefix, label, onChange, value }: Readonly<{
  disabled: boolean;
  field: WorldbookAdvancedFieldKey;
  idPrefix: string;
  label: string;
  onChange: (value: string) => void;
  value: string;
}>) {
  const controlId = worldbookAdvancedControlId(idPrefix, field);

  return (
    <Field className="c-entries-advanced-field">
      <AdvancedFieldCopy controlId={controlId} field={field} label={label} />
      <AdvancedFieldControl>
        <Input
          id={controlId}
          value={value}
          maxLength={WORKSHOP_ENTRY_TEXT_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </AdvancedFieldControl>
    </Field>
  );
}



const TRIGGER_ADVANCED_FIELDS: Readonly<Record<WorldbookTriggerV1, WorldbookAdvancedFieldKey>> = {
  normal: 'triggerNormal',
  continue: 'triggerContinue',
  impersonate: 'triggerImpersonate',
  swipe: 'triggerSwipe',
  regenerate: 'triggerRegenerate',
  quiet: 'triggerQuiet',
};

const TRIGGER_FIELD_TO_TRIGGER = Object.fromEntries(
  (Object.entries(TRIGGER_ADVANCED_FIELDS) as [WorldbookTriggerV1, WorldbookAdvancedFieldKey][])
    .map(([trigger, field]) => [field, trigger]),
) as Readonly<Partial<Record<WorldbookAdvancedFieldKey, WorldbookTriggerV1>>>;

/** Advanced runtime defaults match the displayed advanced-field metadata. */
const ADVANCED_DEFAULT_VALUES = {
  useProbability: true,
  probability: 100,
  depth: 4,
  scanDepth: null,
  excludeRecursion: true,
  preventRecursion: true,
  selectiveLogic: 0,
  wholeWords: null,
  caseSensitive: null,
  group: '',
  groupWeight: 100,
  groupOverride: false,
  groupScoring: false,
  vectorized: false,
  sticky: null,
  cooldown: null,
  delay: null,
  role: 0,
  outlet: '',
  automation: '',
  ignoreBudget: false,
  matchPersona: false,
  matchCharacterDescription: false,
  matchCharacterPersonality: false,
  matchCharacterDepth: false,
  matchScenario: false,
  matchNotes: false,
} as const;

const ADVANCED_EXTENSION_KEYS: Readonly<Record<keyof typeof ADVANCED_DEFAULT_VALUES, keyof WorldbookExtensionsDraft>> = {
  useProbability: 'useProbability',
  probability: 'probability',
  depth: 'depth',
  scanDepth: 'scan_depth',
  excludeRecursion: 'exclude_recursion',
  preventRecursion: 'prevent_recursion',
  selectiveLogic: 'selectiveLogic',
  wholeWords: 'match_whole_words',
  caseSensitive: 'case_sensitive',
  group: 'group',
  groupWeight: 'group_weight',
  groupOverride: 'group_override',
  groupScoring: 'use_group_scoring',
  vectorized: 'vectorized',
  sticky: 'sticky',
  cooldown: 'cooldown',
  delay: 'delay',
  role: 'role',
  outlet: 'outlet_name',
  automation: 'automation_id',
  ignoreBudget: 'ignore_budget',
  matchPersona: 'match_persona_description',
  matchCharacterDescription: 'match_character_description',
  matchCharacterPersonality: 'match_character_personality',
  matchCharacterDepth: 'match_character_depth_prompt',
  matchScenario: 'match_scenario',
  matchNotes: 'match_creator_notes',
};

function worldbookAdvancedFieldIsDefault(
  field: WorldbookAdvancedFieldKey,
  extension: WorldbookExtensionsDraft,
): boolean {
  if (field === 'delayUntilRecursion') return extension.delay_until_recursion === false;
  if (field === 'delayRecursionCount') {
    return typeof extension.delay_until_recursion !== 'number'
      || extension.delay_until_recursion === 2;
  }
  const trigger = TRIGGER_FIELD_TO_TRIGGER[field];
  if (trigger) return !extension.triggers.includes(trigger);
  if (field in ADVANCED_DEFAULT_VALUES) {
    const key = field as keyof typeof ADVANCED_DEFAULT_VALUES;
    return extension[ADVANCED_EXTENSION_KEYS[key]] === ADVANCED_DEFAULT_VALUES[key];
  }
  return true;
}

function advancedModifiedCount(
  fields: readonly WorldbookAdvancedFieldKey[],
  extension: WorldbookExtensionsDraft,
): number {
  return fields.reduce(
    (count, field) => count + (worldbookAdvancedFieldIsDefault(field, extension) ? 0 : 1),
    0,
  );
}

const ACTIVATION_ADVANCED_FIELDS = [
  'useProbability',
  'probability',
  'depth',
  'scanDepth',
  'excludeRecursion',
  'preventRecursion',
  'delayUntilRecursion',
  'delayRecursionCount',
] as const satisfies readonly WorldbookAdvancedFieldKey[];

const MATCHING_ADVANCED_FIELDS = [
  'selectiveLogic',
  'wholeWords',
  'caseSensitive',
  'group',
  'groupWeight',
  'groupOverride',
  'groupScoring',
  'vectorized',
] as const satisfies readonly WorldbookAdvancedFieldKey[];

const TIMING_ADVANCED_FIELDS = [
  'sticky',
  'cooldown',
  'delay',
  'role',
  'outlet',
  'automation',
  'ignoreBudget',
] as const satisfies readonly WorldbookAdvancedFieldKey[];

const SOURCE_ADVANCED_FIELDS = [
  'matchPersona',
  'matchCharacterDescription',
  'matchCharacterPersonality',
  'matchCharacterDepth',
  'matchScenario',
  'matchNotes',
] as const satisfies readonly WorldbookAdvancedFieldKey[];

const TRIGGER_ADVANCED_FIELD_KEYS = [
  'triggerNormal',
  'triggerContinue',
  'triggerImpersonate',
  'triggerSwipe',
  'triggerRegenerate',
  'triggerQuiet',
] as const satisfies readonly WorldbookAdvancedFieldKey[];

const ALL_ADVANCED_FIELDS = [
  ...ACTIVATION_ADVANCED_FIELDS,
  ...MATCHING_ADVANCED_FIELDS,
  ...TIMING_ADVANCED_FIELDS,
  ...SOURCE_ADVANCED_FIELDS,
  ...TRIGGER_ADVANCED_FIELD_KEYS,
] as const;

function AdvancedSettingsGroup({ children, description, extension, fields, title }: Readonly<{
  children: ReactNode;
  description?: string;
  extension: WorldbookExtensionsDraft;
  fields: readonly WorldbookAdvancedFieldKey[];
  title: string;
}>) {
  const translateCopy = useTranslations(messages);
  const modified = advancedModifiedCount(fields, extension);

  return (
    <details className="c-ed-disclosure c-entries-advanced-group">
      <summary>
        <span className="c-entries-advanced-group__copy">
          <span className="c-entries-advanced-group__title">{title}</span>
        </span>
        <span className={`c-entries-advanced__status${modified > 0 ? ' is-modified' : ''}`}>
          {modified > 0 ? translateCopy("advancedsettingsgroup.settingsChanged", { value1: String(modified) }) : translateCopy("advancedsettingsgroup.default")}
        </span>
      </summary>
      <div className="c-entries-advanced-group__body">
        {description ? <p>{description}</p> : null}
        {children}
      </div>
    </details>
  );
}

export interface WorldbookFieldsProps {
  assets?: readonly WorkshopAuthoringAssetDescriptorV1[];
  content: WorldbookDraft;
  variant?: WorkshopAuthoringMode;
  disabled: boolean;
  idPrefix: string;
  onChange: (content: WorldbookDraft) => void;
}

export interface WorldbookFieldsHandle {
  focusContent: (position?: EditorTextPosition | null) => void;
}

export const WorldbookFields = forwardRef<
  WorldbookFieldsHandle,
  WorldbookFieldsProps
>(function WorldbookFields({
  assets = [],
  variant = 'full',
  content,
  disabled,
  idPrefix,
  onChange,
}, ref) {
  const translateCopy = useTranslations(messages);
  const TRIGGER_LABELS: Readonly<Record<WorldbookTriggerV1, string>> = {
  normal: translateCopy("triggerLabels.normalGeneration"),
  continue: translateCopy("triggerLabels.continue"),
  impersonate: translateCopy("triggerLabels.impersonate"),
  swipe: translateCopy("triggerLabels.swipeRetry"),
  regenerate: translateCopy("triggerLabels.regenerate"),
  quiet: translateCopy("triggerLabels.silentGeneration"),
};
  const contentEditorRef = useRef<TextCodeEditorHandle>(null);
  const [contentView, setContentView] = useState<MarkdownView>('source');
  const focusContent = useCallback((position: EditorTextPosition | null = null) => {
    setContentView('source');
    window.requestAnimationFrame(() => {
      if (position) contentEditorRef.current?.focusAt(position);
      else contentEditorRef.current?.focus();
    });
  }, []);
  useImperativeHandle(ref, () => ({ focusContent }), [focusContent]);
  const extension = content.extensions;
  const setExtension = <Key extends keyof typeof extension>(key: Key, value: (typeof extension)[Key]) => {
    onChange({ ...content, extensions: { ...extension, [key]: value } });
  };
  const delayMode = typeof extension.delay_until_recursion === 'boolean'
    ? String(extension.delay_until_recursion)
    : 'count';
  const advancedModified = advancedModifiedCount(ALL_ADVANCED_FIELDS, extension);
  const advancedId = (field: WorldbookAdvancedFieldKey) => (
    worldbookAdvancedControlId(idPrefix, field)
  );
  return (
    <div className="c-entries-fields">
      <div className="c-entries-fields__grid">
        <Field>
          <div className="c-entries-field-label-row">
            <FieldLabel htmlFor={`${idPrefix}-keys`}>{translateCopy("worldbookfields.primaryKeywords")}</FieldLabel>
            <HelpHint label={translateCopy("worldbookfields.primaryKeywords")} size="compact">{translateCopy("worldbookfields.activateWhenAnyPrimaryKeywordMatches")}</HelpHint>
          </div>
          <KeywordChips
            id={`${idPrefix}-keys`}
            values={content.keys}
            disabled={disabled}
            onChange={(keys) => onChange({ ...content, keys: [...keys] })}
          />
        </Field>
        {variant === 'full' ? <Field>
          <div className="c-entries-field-label-row">
            <FieldLabel htmlFor={`${idPrefix}-secondary-keys`}>{translateCopy("worldbookfields.secondaryKeywords")}</FieldLabel>
            <HelpHint label={translateCopy("worldbookfields.secondaryKeywords")} size="compact">{translateCopy("worldbookfields.participateInCombinedMatchingWhenSelectiveMatchingIsEnabled")}</HelpHint>
          </div>
          <KeywordChips
            id={`${idPrefix}-secondary-keys`}
            values={content.secondary_keys}
            disabled={disabled}
            onChange={(secondary_keys) => onChange({ ...content, secondary_keys: [...secondary_keys] })}
          />
        </Field> : null}
      </div>
      {variant === 'full' ? <Field>
        <FieldLabel htmlFor={`${idPrefix}-comment`}>{translateCopy("worldbookfields.entryNameNote")}</FieldLabel>
        <Input id={`${idPrefix}-comment`} value={content.comment} maxLength={WORKSHOP_ENTRY_TEXT_MAX_LENGTH} disabled={disabled} onChange={(event) => onChange({ ...content, comment: event.currentTarget.value })} />
      </Field> : null}
      <Field>
        <div className="c-entries-field-label-row c-entries-markdown__head">
          <FieldLabel id={`${idPrefix}-content-label`}>{translateCopy("worldbookfields.injectedContent")}</FieldLabel>
          <MarkdownViewTabs
            label={translateCopy("worldbookfields.injectedContentView")}
            value={contentView}
            onChange={setContentView}
          />
        </div>
        {contentView === 'preview' ? (
          <AuthoringMarkdownPreview
            assets={assets}
            className="c-entries-markdown__preview"
            emptyClassName="c-entries-markdown__empty"
            emptyMessage={translateCopy("worldbookfields.injectedContentIsEmpty")}
            label={translateCopy("worldbookfields.injectedContentMarkdownPreview")}
            value={content.content}
          />
        ) : (
          <MarkdownCodeEditor
            ref={contentEditorRef}
            id={`${idPrefix}-content`}
            className="c-entries-fields__long-text"
            value={content.content}
            disabled={disabled}
            aria-labelledby={`${idPrefix}-content-label`}
            onChange={(value) => onChange({ ...content, content: value })}
          />
        )}
      </Field>
      {variant === 'full' ? <>
      <div className="c-entries-fields__grid c-entries-fields__grid--compact">
        <BooleanField name={`${idPrefix}-enabled`} label={translateCopy("worldbookfields.enableEntry")} checked={content.enabled} disabled={disabled} onChange={(enabled) => onChange({ ...content, enabled })} />
        <BooleanField
          name={`${idPrefix}-constant`}
          label={translateCopy("worldbookfields.alwaysActive")}
          checked={content.constant}
          disabled={disabled}
          onChange={(constant) => onChange({
            ...content,
            constant,
            extensions: constant
              ? { ...extension, vectorized: false }
              : extension,
          })}
        />
        <BooleanField name={`${idPrefix}-selective`} label={translateCopy("worldbookfields.selectiveMatching")} checked={content.selective} disabled={disabled} onChange={(selective) => onChange({ ...content, selective })} />
        <NumberField className="c-entries-fields__number" name={`${idPrefix}-order`} label={translateCopy("worldbookfields.insertionOrder")} min={0} max={9999} value={content.insertion_order} disabled={disabled} onChange={(value) => onChange({ ...content, insertion_order: value })} />
        <NumberField className="c-entries-fields__number" name={`${idPrefix}-display-index`} label={translateCopy("worldbookfields.displayOrder")} min={0} value={extension.display_index} disabled={disabled} onChange={(value) => setExtension('display_index', value)} />
        <Field className="c-entries-fields__position">
          <div className="c-entries-field-label-row">
            <FieldLabel htmlFor={`${idPrefix}-position`}>{translateCopy("worldbookfields.insertionPosition")}</FieldLabel>
            <HelpHint label={translateCopy("worldbookfields.insertionPosition")} size="compact">{translateCopy("worldbookfields.chooseWhereToInsertThisContentInTheConversation")}</HelpHint>
          </div>
          <Select
            value={String(extension.position)}
            disabled={disabled}
            onValueChange={(value) => {
              const position = Number(value);
              onChange({
                ...content,
                position: position === 0 ? 'before_char' : 'after_char',
                extensions: { ...extension, position },
              });
            }}
          >
            <SelectTrigger id={`${idPrefix}-position`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              position="popper"
              align="start"
              className="min-w-0 w-(--radix-select-trigger-width)"
            >
              <SelectGroup>
                <SelectItem value="0">{translateCopy("worldbookfields.beforeCharacterDefinition")}</SelectItem>
                <SelectItem value="1">{translateCopy("worldbookfields.afterCharacterDefinition")}</SelectItem>
                <SelectItem value="2">{translateCopy("worldbookfields.beforeAuthorSNote")}</SelectItem>
                <SelectItem value="3">{translateCopy("worldbookfields.afterAuthorSNote")}</SelectItem>
                <SelectItem value="4">{translateCopy("worldbookfields.atSpecifiedDepth")}</SelectItem>
                <SelectItem value="5">{translateCopy("worldbookfields.beforeExampleMessages")}</SelectItem>
                <SelectItem value="6">{translateCopy("worldbookfields.afterExampleMessages")}</SelectItem>
                <SelectItem value="7">{translateCopy("worldbookfields.atSpecifiedOutlet")}</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>

      <details className="c-ed-disclosure c-ed-disclosure--boxed c-entries-advanced">
        <summary>
          <span className="c-entries-advanced__summary-copy">
            <span className="c-entries-advanced__title">{translateCopy("worldbookfields.advancedSettings")}</span>
          </span>
          {advancedModified > 0 ? (
            <span className="c-entries-advanced__status is-modified">{translateCopy("advancedsettingsgroup.settingsChanged", { value1: String(advancedModified) })}</span>
          ) : null}
        </summary>
        <div className="c-entries-advanced__body">
          <AdvancedSettingsGroup
            title={translateCopy("worldbookfields.activationAndRecursion")}
            extension={extension}
            fields={ACTIVATION_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <BooleanField
                advancedField="useProbability"
                name={advancedId('useProbability')}
                label={translateCopy("worldbookfields.randomActivation")}
                checked={extension.useProbability}
                disabled={disabled}
                onChange={(value) => setExtension('useProbability', value)}
              />
              <NumberField
                advancedField="probability"
                name={advancedId('probability')}
                label={translateCopy("worldbookfields.activationProbability")}
                min={0}
                max={100}
                value={extension.probability}
                disabled={disabled}
                onChange={(value) => setExtension('probability', value)}
              />
              <NumberField
                advancedField="depth"
                name={advancedId('depth')}
                label={translateCopy("worldbookfields.depthAtSpecifiedPosition")}
                min={0}
                max={9999}
                value={extension.depth}
                disabled={disabled}
                onChange={(value) => setExtension('depth', value)}
              />
              <NumberField
                advancedField="scanDepth"
                name={advancedId('scanDepth')}
                label={translateCopy("worldbookfields.recentMessagesToScan")}
                min={0}
                max={1000}
                value={extension.scan_depth}
                disabled={disabled}
                onChange={(value) => setExtension('scan_depth', value)}
                onClear={() => setExtension('scan_depth', null)}
              />
              <BooleanField
                advancedField="excludeRecursion"
                name={advancedId('excludeRecursion')}
                label={translateCopy("worldbookfields.doNotScanThisEntrySContent")}
                checked={extension.exclude_recursion}
                disabled={disabled}
                onChange={(value) => setExtension('exclude_recursion', value)}
              />
              <BooleanField
                advancedField="preventRecursion"
                name={advancedId('preventRecursion')}
                label={translateCopy("worldbookfields.stopScanningAfterActivation")}
                checked={extension.prevent_recursion}
                disabled={disabled}
                onChange={(value) => setExtension('prevent_recursion', value)}
              />
              <AdvancedSelectField
                field="delayUntilRecursion"
                idPrefix={idPrefix}
                label={translateCopy("worldbookfields.whenToParticipateInRecursion")}
                value={delayMode}
                disabled={disabled}
                onChange={(value) => setExtension(
                  'delay_until_recursion',
                  value === 'count' ? 2 : value === 'true',
                )}
              >
                <NativeSelectOption value="false">{translateCopy("worldbookfields.participateImmediately")}</NativeSelectOption>
                <NativeSelectOption value="true">{translateCopy("worldbookfields.participateAfterEnteringRecursion")}</NativeSelectOption>
                <NativeSelectOption value="count">{translateCopy("worldbookfields.specifyRecursionRound")}</NativeSelectOption>
              </AdvancedSelectField>
              {delayMode === 'count' ? (
                <NumberField
                  advancedField="delayRecursionCount"
                  name={advancedId('delayRecursionCount')}
                  label={translateCopy("worldbookfields.firstRecursionRound")}
                  min={2}
                  value={typeof extension.delay_until_recursion === 'boolean'
                    ? 2
                    : extension.delay_until_recursion}
                  disabled={disabled}
                  onChange={(value) => setExtension('delay_until_recursion', value)}
                />
              ) : null}
            </div>
          </AdvancedSettingsGroup>
          <AdvancedSettingsGroup
            title={translateCopy("worldbookfields.keywordMatching")}
            extension={extension}
            fields={MATCHING_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <AdvancedSelectField
                field="selectiveLogic"
                idPrefix={idPrefix}
                label={translateCopy("worldbookfields.keywordCombination")}
                value={String(extension.selectiveLogic)}
                disabled={disabled}
                onChange={(value) => setExtension('selectiveLogic', Number(value))}
              >
                <NativeSelectOption value="0">{translateCopy("worldbookfields.anyPrimaryAnySecondary")}</NativeSelectOption>
                <NativeSelectOption value="1">{translateCopy("worldbookfields.anyPrimaryUnlessAllSecondaryKeywordsMatch")}</NativeSelectOption>
                <NativeSelectOption value="2">{translateCopy("worldbookfields.anyPrimaryUnlessAnySecondaryKeywordMatches")}</NativeSelectOption>
                <NativeSelectOption value="3">{translateCopy("worldbookfields.anyPrimaryAllSecondary")}</NativeSelectOption>
              </AdvancedSelectField>
              <NullableBooleanField
                advancedField="wholeWords"
                name={advancedId('wholeWords')}
                label={translateCopy("worldbookfields.matchWholeWordsOnly")}
                value={extension.match_whole_words}
                disabled={disabled}
                onChange={(value) => setExtension('match_whole_words', value)}
              />
              <NullableBooleanField
                advancedField="caseSensitive"
                name={advancedId('caseSensitive')}
                label={translateCopy("worldbookfields.caseSensitiveMatching")}
                value={extension.case_sensitive}
                disabled={disabled}
                onChange={(value) => setExtension('case_sensitive', value)}
              />
              <AdvancedTextField
                field="group"
                idPrefix={idPrefix}
                label={translateCopy("worldbookfields.entryGroups")}
                value={extension.group}
                disabled={disabled}
                onChange={(value) => setExtension('group', value)}
              />
              <NumberField
                advancedField="groupWeight"
                name={advancedId('groupWeight')}
                label={translateCopy("worldbookfields.priorityWeightInGroup")}
                min={1}
                max={999999}
                value={extension.group_weight}
                disabled={disabled}
                onChange={(value) => setExtension('group_weight', value)}
              />
              <BooleanField
                advancedField="groupOverride"
                name={advancedId('groupOverride')}
                label={translateCopy("worldbookfields.preferInsertionOrder")}
                checked={extension.group_override}
                disabled={disabled}
                onChange={(value) => setExtension('group_override', value)}
              />
              <BooleanField
                advancedField="groupScoring"
                name={advancedId('groupScoring')}
                label={translateCopy("worldbookfields.chooseByMatchStrength")}
                checked={extension.use_group_scoring}
                disabled={disabled}
                onChange={(value) => setExtension('use_group_scoring', value)}
              />
              <BooleanField
                advancedField="vectorized"
                name={advancedId('vectorized')}
                label={translateCopy("worldbookfields.enableSemanticMatching")}
                checked={extension.vectorized}
                disabled={disabled}
                onChange={(vectorized) => onChange({
                  ...content,
                  constant: vectorized ? false : content.constant,
                  extensions: { ...extension, vectorized },
                })}
              />
            </div>
          </AdvancedSettingsGroup>
          <AdvancedSettingsGroup
            title={translateCopy("worldbookfields.timingAndInjection")}
            extension={extension}
            fields={TIMING_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <NumberField
                advancedField="sticky"
                name={advancedId('sticky')}
                label={translateCopy("worldbookfields.messagesToRemainActive")}
                min={0}
                max={999999}
                value={extension.sticky}
                disabled={disabled}
                onChange={(value) => setExtension('sticky', value)}
                onClear={() => setExtension('sticky', null)}
              />
              <NumberField
                advancedField="cooldown"
                name={advancedId('cooldown')}
                label={translateCopy("worldbookfields.messagesToWaitBeforeReactivation")}
                min={0}
                max={999999}
                value={extension.cooldown}
                disabled={disabled}
                onChange={(value) => setExtension('cooldown', value)}
                onClear={() => setExtension('cooldown', null)}
              />
              <NumberField
                advancedField="delay"
                name={advancedId('delay')}
                label={translateCopy("worldbookfields.messagesRequiredBeforeFirstActivation")}
                min={0}
                max={999999}
                value={extension.delay}
                disabled={disabled}
                onChange={(value) => setExtension('delay', value)}
                onClear={() => setExtension('delay', null)}
              />
              <AdvancedSelectField
                field="role"
                idPrefix={idPrefix}
                label={translateCopy("worldbookfields.injectionRole")}
                value={String(extension.role)}
                disabled={disabled}
                onChange={(value) => setExtension('role', Number(value))}
              >
                <NativeSelectOption value="0">{translateCopy("worldbookfields.system")}</NativeSelectOption>
                <NativeSelectOption value="1">{translateCopy("worldbookfields.user")}</NativeSelectOption>
                <NativeSelectOption value="2">{translateCopy("worldbookfields.assistant")}</NativeSelectOption>
              </AdvancedSelectField>
              <AdvancedTextField
                field="outlet"
                idPrefix={idPrefix}
                label={translateCopy("worldbookfields.targetOutlet")}
                value={extension.outlet_name}
                disabled={disabled}
                onChange={(value) => setExtension('outlet_name', value)}
              />
              <AdvancedTextField
                field="automation"
                idPrefix={idPrefix}
                label={translateCopy("worldbookfields.linkedAutomationRule")}
                value={extension.automation_id}
                disabled={disabled}
                onChange={(value) => setExtension('automation_id', value)}
              />
              <BooleanField
                advancedField="ignoreBudget"
                name={advancedId('ignoreBudget')}
                label={translateCopy("worldbookfields.ignoreContextBudget")}
                checked={extension.ignore_budget}
                disabled={disabled}
                onChange={(value) => setExtension('ignore_budget', value)}
              />
            </div>
          </AdvancedSettingsGroup>
          <AdvancedSettingsGroup
            title={translateCopy("worldbookfields.additionalMatchContent")}
            extension={extension}
            fields={SOURCE_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <BooleanField advancedField="matchPersona" name={advancedId('matchPersona')} label={translateCopy("worldbookfields.userPersona")} checked={extension.match_persona_description} disabled={disabled} onChange={(value) => setExtension('match_persona_description', value)} />
              <BooleanField advancedField="matchCharacterDescription" name={advancedId('matchCharacterDescription')} label={translateCopy("worldbookfields.characterDescription")} checked={extension.match_character_description} disabled={disabled} onChange={(value) => setExtension('match_character_description', value)} />
              <BooleanField advancedField="matchCharacterPersonality" name={advancedId('matchCharacterPersonality')} label={translateCopy("worldbookfields.characterPersonality")} checked={extension.match_character_personality} disabled={disabled} onChange={(value) => setExtension('match_character_personality', value)} />
              <BooleanField advancedField="matchCharacterDepth" name={advancedId('matchCharacterDepth')} label={translateCopy("worldbookfields.characterDepthPrompt")} checked={extension.match_character_depth_prompt} disabled={disabled} onChange={(value) => setExtension('match_character_depth_prompt', value)} />
              <BooleanField advancedField="matchScenario" name={advancedId('matchScenario')} label={translateCopy("worldbookfields.scenario")} checked={extension.match_scenario} disabled={disabled} onChange={(value) => setExtension('match_scenario', value)} />
              <BooleanField advancedField="matchNotes" name={advancedId('matchNotes')} label={translateCopy("worldbookfields.authorSNote")} checked={extension.match_creator_notes} disabled={disabled} onChange={(value) => setExtension('match_creator_notes', value)} />
            </div>
          </AdvancedSettingsGroup>
          <AdvancedSettingsGroup
            title={translateCopy("worldbookfields.triggerRestrictions")}
            description={translateCopy("worldbookfields.withoutSelectionsAllTriggersAreAllowedSelectActionsTo")}
            extension={extension}
            fields={TRIGGER_ADVANCED_FIELD_KEYS}
          >
            <div className="c-entries-advanced-group__fields">
              {(Object.keys(TRIGGER_LABELS) as WorldbookTriggerV1[]).map((trigger) => (
                <BooleanField
                  key={trigger}
                  advancedField={TRIGGER_ADVANCED_FIELDS[trigger]}
                  name={advancedId(TRIGGER_ADVANCED_FIELDS[trigger])}
                  label={TRIGGER_LABELS[trigger]}
                  checked={extension.triggers.includes(trigger)}
                  disabled={disabled}
                  onChange={(checked) => setExtension('triggers', checked
                    ? [...extension.triggers, trigger]
                    : extension.triggers.filter((candidate) => candidate !== trigger))}
                />
              ))}
            </div>
          </AdvancedSettingsGroup>
        </div>
      </details>
      </> : null}
    </div>
  );
});



export interface RegexFieldsProps {
  content: RegexDraft;
  disabled: boolean;
  focusTargetId?: string | null;
  idPrefix: string;
  onChange: (content: RegexDraft) => void;
  textPosition?: EditorTextPosition | null;
}

export function RegexFields({
  content,
  disabled,
  focusTargetId = null,
  idPrefix,
  onChange,
  textPosition = null,
}: RegexFieldsProps) {
  const translateCopy = useTranslations(messages);
  const REGEX_PLACEMENTS = [
  [1, translateCopy("regexPlacements.userInput")],
  [2, translateCopy("regexPlacements.aiOutput")],
  [3, translateCopy("regexPlacements.quickCommand")],
  [5, translateCopy("entryworkspace.worldbook")],
  [6, translateCopy("regexPlacements.reasoningContent")],
] as const;
  const findEditorRef = useRef<TextCodeEditorHandle>(null);
  const replaceEditorRef = useRef<TextCodeEditorHandle>(null);

  useEffect(() => {
    if (!textPosition) return;
    if (focusTargetId === `${idPrefix}-find`) findEditorRef.current?.focusAt(textPosition);
    if (focusTargetId === `${idPrefix}-replace`) replaceEditorRef.current?.focusAt(textPosition);
  }, [focusTargetId, idPrefix, textPosition]);

  return (
    <div className="c-entries-fields">
      <Field><FieldLabel htmlFor={`${idPrefix}-name`}>{translateCopy("regexfields.scriptName")}</FieldLabel><Input id={`${idPrefix}-name`} value={content.scriptName} maxLength={WORKSHOP_ENTRY_TEXT_MAX_LENGTH} disabled={disabled} onChange={(event) => onChange({ ...content, scriptName: event.currentTarget.value })} /></Field>
      <Field>
        <FieldLabel id={`${idPrefix}-find-label`}>{translateCopy("regexfields.matchExpression")}</FieldLabel>
        <TextCodeEditor
          ref={findEditorRef}
          id={`${idPrefix}-find`}
          className="c-entries-fields__long-text"
          value={content.findRegex}
          disabled={disabled}
          language="regex"
          aria-labelledby={`${idPrefix}-find-label`}
          onChange={(findRegex) => onChange({ ...content, findRegex })}
        />
      </Field>
      <Field>
        <FieldLabel id={`${idPrefix}-replace-label`}>{translateCopy("regexfields.replacementText")}</FieldLabel>
        <TextCodeEditor
          ref={replaceEditorRef}
          id={`${idPrefix}-replace`}
          className="c-entries-fields__long-text"
          value={content.replaceString}
          disabled={disabled}
          language="text"
          aria-labelledby={`${idPrefix}-replace-label`}
          onChange={(replaceString) => onChange({ ...content, replaceString })}
        />
      </Field>
      <div className="c-entries-fields__grid c-entries-fields__grid--compact">
        <BooleanField name={`${idPrefix}-disabled`} label={translateCopy("regexfields.disableScript")} checked={content.disabled} disabled={disabled} onChange={(value) => onChange({ ...content, disabled: value })} />
        <BooleanField name={`${idPrefix}-run-edit`} label={translateCopy("regexfields.runWhileEditing")} checked={content.runOnEdit} disabled={disabled} onChange={(value) => onChange({ ...content, runOnEdit: value })} />
        <BooleanField name={`${idPrefix}-markdown`} label={translateCopy("regexfields.markdownOnly")} checked={content.markdownOnly} disabled={disabled} onChange={(value) => onChange({ ...content, markdownOnly: value })} />
        <BooleanField name={`${idPrefix}-prompt`} label={translateCopy("regexfields.promptOnly")} checked={content.promptOnly} disabled={disabled} onChange={(value) => onChange({ ...content, promptOnly: value })} />
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-substitute`}>{translateCopy("regexfields.macroSubstitutionMode")}</FieldLabel>
          <NativeSelect id={`${idPrefix}-substitute`} value={String(content.substituteRegex)} disabled={disabled} onChange={(event) => onChange({ ...content, substituteRegex: Number(event.currentTarget.value) })}>
            <NativeSelectOption value="0">{translateCopy("regexfields.noSubstitution")}</NativeSelectOption><NativeSelectOption value="1">{translateCopy("regexfields.substituteRawText")}</NativeSelectOption><NativeSelectOption value="2">{translateCopy("regexfields.substituteMatchResult")}</NativeSelectOption>
          </NativeSelect>
        </Field>
        <NumberField name={`${idPrefix}-min-depth`} label={translateCopy("regexfields.minimumDepth")} min={-1} max={9999} value={content.minDepth} disabled={disabled} onChange={(value) => onChange({ ...content, minDepth: value })} onClear={() => onChange({ ...content, minDepth: null })} />
        <NumberField name={`${idPrefix}-max-depth`} label={translateCopy("regexfields.maximumDepth")} min={0} max={9999} value={content.maxDepth} disabled={disabled} onChange={(value) => onChange({ ...content, maxDepth: value })} onClear={() => onChange({ ...content, maxDepth: null })} />
      </div>
      <Field>
        <FieldLabel>{translateCopy("regexfields.applicationPositions")}</FieldLabel>
        <div className="c-entries-trigger-grid">
          {REGEX_PLACEMENTS.map(([placement, label]) => (
            <BooleanField
              key={placement}
              name={`${idPrefix}-placement-${placement}`}
              label={label}
              checked={content.placement.includes(placement)}
              disabled={disabled}
              onChange={(checked) => onChange({ ...content, placement: checked
                ? [...content.placement, placement].sort((left, right) => left - right)
                : content.placement.filter((candidate) => candidate !== placement) })}
            />
          ))}
        </div>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-trim`}>{translateCopy("regexfields.trimStrings")}</FieldLabel>
        <Textarea id={`${idPrefix}-trim`} value={content.trimStrings.join('\n')} disabled={disabled} placeholder={translateCopy("regexfields.oneStringPerLine")} onChange={(event) => onChange({ ...content, trimStrings: event.currentTarget.value.split('\n') })} />
      </Field>
    </div>
  );
}

function formatScriptData(data: ScriptDraft['data']): string {
  return JSON.stringify(data, null, 2);
}

/**
 * JSON text editor for script `data`. Only a value that is a valid script data
 * object reaches the Draft; other input stays local with a visible error.
 */
function ScriptDataField({ disabled, id, onChange, value }: Readonly<{
  disabled: boolean;
  id: string;
  onChange: (data: ScriptDraft['data']) => void;
  value: ScriptDraft['data'];
}>) {
  const translateCopy = useTranslations(messages);
  const [text, setText] = useState(() => formatScriptData(value));
  const [invalid, setInvalid] = useState(false);
  const emitted = useRef(value);
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    setText(formatScriptData(value));
    setInvalid(false);
  }, [value]);
  const errorId = `${id}-error`;
  return (
    <Field>
      <div className="c-entries-field-label-row">
        <FieldLabel id={`${id}-label`}>{translateCopy("scriptfields.data")}</FieldLabel>
        <HelpHint label={translateCopy("scriptfields.data")} size="compact">{translateCopy("scriptfields.dataHint")}</HelpHint>
      </div>
      <InputFeedback label={translateCopy("scriptfields.data")} message={invalid ? translateCopy("scriptfields.dataInvalid") : null} descriptionId={errorId}>
        <TextCodeEditor
          id={id}
          className="c-entries-fields__long-text"
          value={text}
          disabled={disabled}
          language="text"
          lineWrapping={false}
          aria-labelledby={`${id}-label`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(next) => {
            setText(next);
            let parsed: unknown;
            try {
              parsed = JSON.parse(next);
            } catch {
              setInvalid(true);
              return;
            }
            const data = workshopScriptDataSchemaV1.safeParse(parsed);
            setInvalid(!data.success);
            if (!data.success) return;
            emitted.current = data.data;
            onChange(data.data);
          }}
        />
      </InputFeedback>
    </Field>
  );
}

export interface ScriptFieldsProps {
  content: ScriptDraft;
  disabled: boolean;
  focusTargetId?: string | null;
  idPrefix: string;
  onChange: (content: ScriptDraft) => void;
  textPosition?: EditorTextPosition | null;
}

/** Native Tavern Helper script fields. Code, notes and data are edited as inert text. */
export function ScriptFields({
  content,
  disabled,
  focusTargetId = null,
  idPrefix,
  onChange,
  textPosition = null,
}: ScriptFieldsProps) {
  const translateCopy = useTranslations(messages);
  const codeEditorRef = useRef<TextCodeEditorHandle>(null);
  const [infoView, setInfoView] = useState<MarkdownView>('source');
  useEffect(() => {
    if (textPosition && focusTargetId === `${idPrefix}-code`) {
      codeEditorRef.current?.focusAt(textPosition);
    }
  }, [focusTargetId, idPrefix, textPosition]);
  const buttons = content.button.buttons;
  const setButtons = (next: ScriptDraft['button']['buttons']) => onChange({
    ...content,
    button: { ...content.button, buttons: next },
  });
  const moveButton = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= buttons.length) return;
    const next = [...buttons];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setButtons(next);
  };

  return (
    <div className="c-entries-fields">
      <p className="c-entries-hint" role="note">{translateCopy("scriptfields.codeIsText")}</p>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-name`}>{translateCopy("regexfields.scriptName")}</FieldLabel>
        <Input id={`${idPrefix}-name`} value={content.name} maxLength={WORKSHOP_ENTRY_TEXT_MAX_LENGTH} disabled={disabled} onChange={(event) => onChange({ ...content, name: event.currentTarget.value })} />
      </Field>
      <BooleanField name={`${idPrefix}-enabled`} label={translateCopy("scriptfields.enabledByDefault")} checked={content.enabled} disabled={disabled} onChange={(enabled) => onChange({ ...content, enabled })} />
      <Field>
        <div className="c-entries-field-label-row">
          <FieldLabel id={`${idPrefix}-code-label`}>{translateCopy("scriptfields.code")}</FieldLabel>
          <HelpHint label={translateCopy("scriptfields.code")} size="compact">{translateCopy("scriptfields.codeHint")}</HelpHint>
        </div>
        <TextCodeEditor
          ref={codeEditorRef}
          id={`${idPrefix}-code`}
          className="c-entries-fields__long-text"
          value={content.content}
          disabled={disabled}
          language="text"
          lineWrapping={false}
          aria-labelledby={`${idPrefix}-code-label`}
          onChange={(code) => onChange({ ...content, content: code })}
        />
      </Field>
      <Field>
        <div className="c-entries-field-label-row c-entries-markdown__head">
          <FieldLabel id={`${idPrefix}-info-label`}>{translateCopy("scriptfields.info")}</FieldLabel>
          <MarkdownViewTabs
            label={translateCopy("scriptfields.infoView")}
            value={infoView}
            onChange={setInfoView}
          />
        </div>
        {infoView === 'preview' ? (
          <AuthoringMarkdownPreview
            assets={[]}
            className="c-entries-markdown__preview"
            emptyClassName="c-entries-markdown__empty"
            emptyMessage={translateCopy("scriptfields.infoEmpty")}
            label={translateCopy("scriptfields.infoPreview")}
            value={content.info}
          />
        ) : (
          <MarkdownCodeEditor
            id={`${idPrefix}-info`}
            className="c-entries-fields__long-text"
            value={content.info}
            disabled={disabled}
            aria-labelledby={`${idPrefix}-info-label`}
            onChange={(info) => onChange({ ...content, info })}
          />
        )}
      </Field>
      <fieldset className="c-entries-fields" id={`${idPrefix}-buttons`} aria-label={translateCopy("scriptfields.buttons")}>
        <BooleanField
          name={`${idPrefix}-buttons-enabled`}
          label={translateCopy("scriptfields.showButtons")}
          checked={content.button.enabled}
          disabled={disabled}
          onChange={(enabled) => onChange({ ...content, button: { ...content.button, enabled } })}
        />
        {buttons.length === 0 ? <p className="c-entries-hint">{translateCopy("scriptfields.noButtons")}</p> : (
          <ol className="c-entries-fields">
            {buttons.map((button, index) => {
              const position = String(index + 1);
              return (
                <li key={index} className="c-entries-fields__grid c-entries-fields__grid--compact">
                  <Input
                    id={`${idPrefix}-button-${index}-name`}
                    aria-label={translateCopy("scriptfields.buttonName", { value1: position })}
                    value={button.name}
                    maxLength={WORKSHOP_ENTRY_TEXT_MAX_LENGTH}
                    disabled={disabled}
                    onChange={(event) => setButtons(buttons.map((item, itemIndex) => (
                      itemIndex === index ? { ...item, name: event.currentTarget.value } : item
                    )))}
                  />
                  <Checkbox
                    id={`${idPrefix}-button-${index}-visible`}
                    aria-label={translateCopy("scriptfields.buttonVisible", { value1: position })}
                    checked={button.visible}
                    disabled={disabled}
                    onCheckedChange={(visible) => setButtons(buttons.map((item, itemIndex) => (
                      itemIndex === index ? { ...item, visible: visible === true } : item
                    )))}
                  />
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("scriptfields.moveButtonUp", { value1: position })} disabled={disabled || index === 0} onClick={() => moveButton(index, -1)}><ArrowUp aria-hidden="true" /></Button>
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("scriptfields.moveButtonDown", { value1: position })} disabled={disabled || index === buttons.length - 1} onClick={() => moveButton(index, 1)}><ArrowDown aria-hidden="true" /></Button>
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("scriptfields.removeButton", { value1: position })} disabled={disabled} onClick={() => setButtons(buttons.filter((_, itemIndex) => itemIndex !== index))}><Trash2 aria-hidden="true" /></Button>
                </li>
              );
            })}
          </ol>
        )}
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setButtons([...buttons, { name: '', visible: true }])}>{translateCopy("scriptfields.addButton")}</Button>
      </fieldset>
      <ScriptDataField
        id={`${idPrefix}-data`}
        value={content.data}
        disabled={disabled}
        onChange={(data) => onChange({ ...content, data })}
      />
      <div className="c-entries-fields__grid c-entries-fields__grid--compact">
        <BooleanField name={`${idPrefix}-export-data`} label={translateCopy("scriptfields.exportData")} checked={content.export_with.data} disabled={disabled} onChange={(value) => onChange({ ...content, export_with: { ...content.export_with, data: value } })} />
        <BooleanField name={`${idPrefix}-export-button`} label={translateCopy("scriptfields.exportButtons")} checked={content.export_with.button} disabled={disabled} onChange={(value) => onChange({ ...content, export_with: { ...content.export_with, button: value } })} />
      </div>
    </div>
  );
}
