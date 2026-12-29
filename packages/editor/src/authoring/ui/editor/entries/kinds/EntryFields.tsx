'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { translate, DEFAULT_LOCALE, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '../messages';

import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { LineDiff } from '@daoyuan/ui/line-diff';
import { diffTextLines, lineDiffRows, revertLineBlock } from '@daoyuan/ui/line-diff/model';
import { Check, ChevronRight, Undo2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type {
  EditorTextPosition,
  WorkshopAuthoringAssetDescriptorV1,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';

import { WORKSHOP_CONTENT_LIMITS, WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';
import {
  timedEffectSchemaV1,
  worldbookCardPosition,
  worldbookEntrySchemaV1,
  worldbookTriggerSchemaV1,
  type WorldbookTriggerV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { TAVERN_WORLDBOOK_POSITIONS } from '@daoyuan/domain/tavern/worldbook';
import { worldbookPositionLabels } from '@daoyuan/release-presentation/domain/worldbook-positions';
import type { z } from 'zod';

import { MarkdownViewTabs } from '@daoyuan/ui/markdown-view-tabs';
import { isIntegerText, normalizeRecursionDelay, type DraftWorldbookEntityV1 } from '@daoyuan/domain/entry-content/draft-content';
import { blankWorldbookExtensions } from '@daoyuan/editor/domain/kinds';
import { LazyMarkdownEditor, type LazyMarkdownEditorHandle } from './LazyMarkdownEditor';
import { worldbookExtensionFieldId, worldbookTriggerFieldId } from './field-ids';
import {
  ChangedMark,
  CheckField,
  FieldLabel,
  LineBlockRevert,
  Section,
  Segmented,
  SettingRow,
  SettingsGroup,
  TagsInput,
  Tip,
  TipText,
  ValueMenu,
} from './field-ui';

type WorldbookDraft = DraftWorldbookEntityV1['worldbook'];
type WorldbookExtensionsDraft = WorldbookDraft['extensions'];
type Translate = (key: keyof typeof messages.en, parameters?: MessageParameters) => string;

function EntryMarkdownPreviewLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-code__preview" aria-label={translateCopy('loading.entryPreview')}>
      <p className="c-hint">{translateCopy('loading.preparePreview')}</p>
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

export function draftNumberInputError(
  value: number | string | null,
  bounds: Readonly<{ max?: number; min?: number }>, locale: Locale = DEFAULT_LOCALE,
): string | null {
  if (value === null) return null;
  if (typeof value === 'string' && !isIntegerText(value)) {
    return translate(messages, locale, 'fields.errorInteger');
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) return translate(messages, locale, 'fields.errorSafe');
  if (bounds.min !== undefined && parsed < bounds.min) {
    return translate(messages, locale, 'fields.errorMin', { value1: String(bounds.min) });
  }
  if (bounds.max !== undefined && parsed > bounds.max) {
    return translate(messages, locale, 'fields.errorMax', { value1: String(bounds.max) });
  }
  return null;
}

/**
 * Numeric authoring fields are text controls by design: their exact string is
 * Draft data and may be empty, partial, or invalid while editing. Only touched
 * and derived error state stay local to the control. An error shows at the end
 * of the label row once the field is left.
 */
function NumberField({
  className,
  description,
  disabled,
  help,
  id,
  label,
  inputClassName,
  leading,
  mark,
  max,
  min,
  onChange,
  onClear,
  placeholder,
  row = false,
  unit,
  value,
}: Readonly<{
  className?: string;
  /** In a row: the description line under the label. */
  description?: ReactNode;
  disabled: boolean;
  help?: ReactNode;
  id: string;
  label: string;
  /** Classes of the number input itself. */
  inputClassName?: string;
  /** In a row: a control before the number, such as the checkbox that turns it on. */
  leading?: ReactNode;
  /** A mark after the label, such as a replacement's Changed mark. */
  mark?: ReactNode;
  max?: number;
  min?: number;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder?: string;
  /** An Advanced setting row: the label beside the number, not over it. */
  row?: boolean;
  unit?: string;
  value: number | string | null;
}>) {
  const { locale } = useLocale();
  const errorId = `${id}-error`;
  const [touched, setTouched] = useState(false);
  const error = touched ? draftNumberInputError(value, { min, max }, locale) : null;
  const input = (
    <Input
      id={id}
      type="text"
      inputMode={min !== undefined && min < 0 ? 'text' : 'numeric'}
      aria-describedby={error ? errorId : undefined}
      aria-invalid={error ? true : undefined}
      placeholder={placeholder}
      className={inputClassName}
      value={value === null ? '' : String(value)}
      disabled={disabled}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (next === '' && onClear) onClear();
        else onChange(next);
      }}
      onBlur={() => setTouched(true)}
    />
  );
  const fieldLabel = (
    <FieldLabel
      label={label}
      htmlFor={id}
      help={help}
      aside={error ? <span className="c-label__error" id={errorId} role="alert">{error}</span> : undefined}
    >
      {mark}
    </FieldLabel>
  );
  const control = unit ? <div className="c-unit">{input}<span>{unit}</span></div> : input;
  if (row) {
    return (
      <SettingRow label={fieldLabel} description={description} invalid={error !== null}>
        {leading ? <span className="c-set__pair">{leading}{control}</span> : control}
      </SettingRow>
    );
  }
  return (
    <div className={className ? `c-field ${className}` : 'c-field'} data-invalid={error ? true : undefined}>
      {fieldLabel}
      {control}
    </div>
  );
}

function sameDraftValue(value: unknown, fallback: unknown): boolean {
  if (typeof fallback === 'number' && (typeof value === 'number' || typeof value === 'string')) {
    return String(value) === String(fallback);
  }
  return value === fallback;
}

const TRIGGER_LABELS = {
  normal: 'fields.triggerNormal',
  continue: 'fields.triggerContinue',
  impersonate: 'fields.triggerImpersonate',
  swipe: 'fields.triggerSwipe',
  regenerate: 'fields.triggerRegenerate',
  quiet: 'fields.triggerQuiet',
} as const satisfies Record<WorldbookTriggerV1, keyof typeof messages.en>;

const MATCH_SOURCES = [
  ['match_persona_description', 'fields.matchPersona'],
  ['match_character_description', 'fields.matchDescription'],
  ['match_character_personality', 'fields.matchPersonality'],
  ['match_character_depth_prompt', 'fields.matchDepthPrompt'],
  ['match_scenario', 'fields.matchScenario'],
  ['match_creator_notes', 'fields.matchCreatorNotes'],
] as const satisfies readonly (readonly [keyof WorldbookExtensionsDraft, keyof typeof messages.en])[];

/** The range publication admits, shown while the Draft still accepts any text. */
function publishedRange({ minValue, maxValue }: z.ZodNumber) {
  return { min: minValue ?? undefined, max: maxValue ?? undefined };
}
const PUBLISHED = worldbookEntrySchemaV1.shape;
const PUBLISHED_EXTENSIONS = PUBLISHED.extensions.shape;
const RANGES = {
  insertion_order: publishedRange(PUBLISHED.insertion_order),
  display_index: publishedRange(PUBLISHED_EXTENSIONS.display_index),
  group_weight: publishedRange(PUBLISHED_EXTENSIONS.group_weight),
  depth: publishedRange(PUBLISHED_EXTENSIONS.depth),
  probability: publishedRange(PUBLISHED_EXTENSIONS.probability),
  scan_depth: publishedRange(PUBLISHED_EXTENSIONS.scan_depth.unwrap()),
  timed: publishedRange(timedEffectSchemaV1.unwrap()),
  /** Levels above "any level", which `true` states. */
  recursionLevel: publishedRange(PUBLISHED_EXTENSIONS.delay_until_recursion.options[1]),
};

/** The settings of the Advanced panel, in panel order. */
const ADVANCED_KEYS = [
  'role',
  'depth',
  'outlet_name',
  'useProbability',
  'probability',
  'scan_depth',
  'selectiveLogic',
  'case_sensitive',
  'match_whole_words',
  'match_persona_description',
  'match_character_description',
  'match_character_personality',
  'match_character_depth_prompt',
  'match_scenario',
  'match_creator_notes',
  'exclude_recursion',
  'prevent_recursion',
  'delay_until_recursion',
  'sticky',
  'cooldown',
  'delay',
  'triggers',
  'ignore_budget',
  'vectorized',
  'automation_id',
] as const satisfies readonly (keyof WorldbookExtensionsDraft)[];

type AdvancedSettings = Pick<WorldbookExtensionsDraft, typeof ADVANCED_KEYS[number]>;

/** The settings of a new entry. */
const NEW_EXTENSIONS = blankWorldbookExtensions();

/** The Advanced settings of a new entry: what Reset restores and what counts as changed. */
function advancedDefaults(): AdvancedSettings {
  return Object.fromEntries(ADVANCED_KEYS.map((key) => [key, NEW_EXTENSIONS[key]])) as unknown as AdvancedSettings;
}

const ADVANCED_DEFAULTS = advancedDefaults();

function advancedChanged(extension: WorldbookExtensionsDraft, key: keyof typeof ADVANCED_DEFAULTS): boolean {
  return key === 'triggers'
    ? extension.triggers.length > 0
    : !sameDraftValue(extension[key], ADVANCED_DEFAULTS[key]);
}

const ROLE_KEYS = ['fields.roleSystem', 'fields.roleUser', 'fields.roleAssistant'] as const;
const LOGIC_KEYS = ['fields.logicAndAny', 'fields.logicNotAll', 'fields.logicNotAny', 'fields.logicAndAll'] as const;

/** Short descriptions of the Advanced settings that differ from their defaults, in panel order. */
function advancedChanges(extension: WorldbookExtensionsDraft, t: Translate): readonly string[] {
  const changes: string[] = [];
  const add = (changed: keyof typeof ADVANCED_DEFAULTS | boolean, text: () => string) => {
    if (typeof changed === 'boolean' ? changed : advancedChanged(extension, changed)) changes.push(text());
  };
  const onOff = (value: boolean | null) => (value ? t('fields.summaryOnLower') : t('fields.summaryOffLower'));
  const role = Number(extension.role);
  add('role', () => t('fields.summaryRole', {
    value1: ROLE_KEYS[role] ? t(ROLE_KEYS[role]) : String(extension.role),
  }));
  add('depth', () => t('fields.summaryDepth', { value1: String(extension.depth) }));
  add('outlet_name', () => t('fields.summaryOutlet', { value1: extension.outlet_name }));
  add('useProbability', () => t('fields.summaryProbabilityOff'));
  add('probability', () => t('fields.summaryProbability', { value1: String(extension.probability) }));
  add('scan_depth', () => t('fields.summaryScanDepth', { value1: String(extension.scan_depth) }));
  const logic = Number(extension.selectiveLogic);
  add('selectiveLogic', () => (LOGIC_KEYS[logic] ? t(LOGIC_KEYS[logic]) : String(extension.selectiveLogic)));
  add('case_sensitive', () => t('fields.summaryCaseSensitive', { value1: onOff(extension.case_sensitive) }));
  add('match_whole_words', () => t('fields.summaryWholeWords', { value1: onOff(extension.match_whole_words) }));
  const matched = MATCH_SOURCES.filter(([key]) => advancedChanged(extension, key)).length;
  add(matched > 0, () => (matched === 1
    ? t('fields.summaryMatchOne')
    : t('fields.summaryMatchMany', { value1: String(matched) })));
  add('exclude_recursion', () => t('fields.summaryExcludeRecursionOff'));
  add('prevent_recursion', () => t('fields.summaryPreventRecursionOff'));
  add('delay_until_recursion', () => t('fields.summaryDelayRecursion'));
  add(typeof extension.delay_until_recursion !== 'boolean', () => t('fields.summaryDelayLevel', {
    value1: String(extension.delay_until_recursion),
  }));
  add('sticky', () => t('fields.summarySticky', { value1: String(extension.sticky) }));
  add('cooldown', () => t('fields.summaryCooldown', { value1: String(extension.cooldown) }));
  add('delay', () => t('fields.summaryDelay', { value1: String(extension.delay) }));
  add('triggers', () => t('fields.summaryTriggers', { value1: String(extension.triggers.length) }));
  add('ignore_budget', () => t('fields.summaryIgnoreBudget'));
  add('vectorized', () => t('fields.summaryVectorized'));
  add('automation_id', () => t('fields.summaryAutomation', { value1: extension.automation_id }));
  return changes;
}

export interface WorldbookFieldsProps {
  assets?: readonly WorkshopAuthoringAssetDescriptorV1[];
  character?: boolean;
  /** Extra switch cells after Enabled in the Behavior strip. */
  injectionSwitches?: ReactNode;
  mvuScopeField?: ReactNode;
  /** The entity's Name field, the first cell of the content grid. */
  nameField?: ReactNode;
  content: WorldbookDraft;
  variant?: WorkshopAuthoringMode;
  disabled: boolean;
  /** The lookup comment identifies a replaced entry, so it stays the original's. */
  commentLocked?: boolean;
  idPrefix: string;
  onChange: (content: WorldbookDraft) => void;
  /**
   * The Worldbook of the original a replacement edits: changed fields carry a
   * mark naming the original value, and the content editor marks its changes
   * and adds a Full diff view, each block with a Revert.
   */
  original?: WorldbookDraft;
}

/** Views of the content: a change to an original also reads as its full line diff. */
type ContentView = 'source' | 'diff' | 'preview';

export interface WorldbookFieldsHandle {
  focusContent: (position?: EditorTextPosition | null) => void;
}

const AT_DEPTH_POSITION = TAVERN_WORLDBOOK_POSITIONS.indexOf('at_depth');

type TriState = 'global' | 'on' | 'off';
const triState = (value: boolean | null): TriState => (value === null ? 'global' : value ? 'on' : 'off');
const fromTriState = (value: TriState): boolean | null => (value === 'global' ? null : value === 'on');

export const WorldbookFields = forwardRef<
  WorldbookFieldsHandle,
  WorldbookFieldsProps
>(function WorldbookFields({
  assets = [],
  character = false,
  injectionSwitches,
  mvuScopeField,
  nameField,
  variant = 'full',
  content,
  disabled,
  commentLocked = false,
  idPrefix,
  onChange,
  original,
}, ref) {
  const t = useTranslations(messages);
  const contentEditorRef = useRef<LazyMarkdownEditorHandle>(null);
  const [chosenView, setContentView] = useState<ContentView>('source');
  const originalContent = original?.content;
  const contentChanged = originalContent !== undefined && originalContent !== content.content;
  // Full diff is offered only while the content differs from the original.
  const contentView = chosenView === 'diff' && !contentChanged ? 'source' : chosenView;
  const contentDiff = useMemo(
    () => (contentView === 'diff' && originalContent !== undefined ? diffTextLines(originalContent, content.content) : null),
    [content.content, contentView, originalContent],
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const focusContent = useCallback((position: EditorTextPosition | null = null) => {
    setContentView('source');
    window.requestAnimationFrame(() => {
      contentEditorRef.current?.focus(position);
    });
  }, []);
  useImperativeHandle(ref, () => ({ focusContent }), [focusContent]);
  const extension = content.extensions;
  const setExtension = <Key extends keyof typeof extension>(key: Key, value: (typeof extension)[Key]) => {
    onChange({ ...content, extensions: { ...extension, [key]: value } });
  };
  const id = (suffix: string) => `${idPrefix}-${suffix}`;
  const settingId = (field: Parameters<typeof worldbookExtensionFieldId>[1]) => worldbookExtensionFieldId(idPrefix, field);
  const full = variant === 'full';
  const single = variant === 'single_character';
  const lines = content.content.split('\n').length;
  const characters = content.content.length;
  const atDepth = Number(extension.position) === AT_DEPTH_POSITION;
  const group = extension.group;
  const noGroup = group.trim() === '';
  const changes = advancedChanges(extension, t);
  const delayRecursion = extension.delay_until_recursion !== false;
  const keywordCount = (count: number) => (count === 1
    ? t('fields.keywordCountOne', { value1: String(count) })
    : t('fields.keywordCountMany', { value1: String(count) }));

  const { locale } = useLocale();
  const positionLabels = worldbookPositionLabels(locale);
  const positionLabel = (position: number) => positionLabels[position] ?? String(position);
  /** The Changed mark of a field that differs from the original, naming the original value. */
  const changedMark = (changed: boolean, value: string) => (original && changed ? (
    <ChangedMark
      label={t('fields.changed')}
      tip={value === '' ? t('fields.changedOriginalNone') : t('fields.changedOriginal', { value1: value })}
    />
  ) : null);
  const keysChanged = !!original && original.keys.join('\u0000') !== content.keys.join('\u0000');
  const orderChanged = !!original && String(original.insertion_order) !== String(content.insertion_order);

  const contentTitle = single ? t('fields.characterSettings') : t('fields.worldbookContent');
  const contentHelp = single ? t('fields.characterSettingsHelp') : t('fields.worldbookContentHelp');

  const membersLabel = noGroup ? t('fields.membersNone') : t('fields.membersUnknown');
  const membersTip = noGroup ? t('fields.membersTipNone') : t('fields.membersTipUnknown', { value1: group });

  const resetAdvanced = () => onChange({
    ...content,
    extensions: { ...extension, ...advancedDefaults() },
  });

  const enabledCell = full ? (
    <Tip content={<TipText title={t('fields.enabled')}><span>{t('fields.enabledTip')}</span></TipText>}>
      <div className="c-switch-cell">
        <SettingsToggleRow
          id={id('enabled')}
          label={t('fields.enabled')}
          checked={content.enabled}
          disabled={disabled}
          onCheckedChange={(enabled) => onChange({ ...content, enabled })}
        />
      </div>
    </Tip>
  ) : null;

  return (
    <>
      <Section title={contentTitle} help={contentHelp}>
        <div className="c-grid-2">
          {nameField}
          {full ? (
            <div className="c-field">
              <FieldLabel label={t('fields.nameNote')} htmlFor={id('comment')}>
                {changedMark(!!original && original.comment !== content.comment, original?.comment ?? '')}
              </FieldLabel>
              <Input
                id={id('comment')}
                value={content.comment}
                {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                disabled={disabled || commentLocked}
                onChange={(event) => onChange({ ...content, comment: event.currentTarget.value })}
              />
            </div>
          ) : null}
          <div className="c-field">
            <FieldLabel
              label={t('fields.primaryKeywords')}
              htmlFor={id('keys')}
              help={t('fields.primaryKeywordsHelp')}
              aside={keywordCount(content.keys.length)}
            >
              {changedMark(keysChanged, original?.keys.join(', ') ?? '')}
            </FieldLabel>
            <TagsInput
              id={id('keys')}
              values={content.keys}
              disabled={disabled}
              maxLength={WORKSHOP_CONTENT_LIMITS.keyword}
              placeholder={t('fields.addKeyword')}
              inputLabel={t('fields.addPrimaryKeyword')}
              removeLabel={(value) => t('fields.removeKeyword', { value1: value })}
              onChange={(keys) => onChange({ ...content, keys: [...keys] })}
            />
          </div>
          {full ? (
            <div className="c-field">
              <div className="c-label">
                {t('fields.secondaryKeywords')}
                <HelpHint label={t('fields.secondaryKeywords')} size="compact">
                  {character
                    ? t('worldbookfields.secondaryConditionsAlsoApplyToRandomAppearances')
                    : t('fields.secondaryKeywordsHelp')}
                </HelpHint>
                <label className="c-label__aside c-inline-check" htmlFor={id('selective')}>
                  <Checkbox
                    id={id('selective')}
                    checked={content.selective}
                    disabled={disabled}
                    onCheckedChange={(value) => onChange({ ...content, selective: value === true })}
                  />
                  {t('fields.selectiveMatching')}
                </label>
              </div>
              <TagsInput
                id={id('secondary-keys')}
                values={content.secondary_keys}
                disabled={disabled}
                maxLength={WORKSHOP_CONTENT_LIMITS.keyword}
                placeholder={t('fields.addKeyword')}
                inputLabel={t('fields.addSecondaryKeyword')}
                removeLabel={(value) => t('fields.removeKeyword', { value1: value })}
                onChange={(secondaryKeys) => onChange({ ...content, secondary_keys: [...secondaryKeys] })}
              />
            </div>
          ) : null}
        </div>
        <div className="c-field">
          <div className="c-label">
            <span id={id('content-label')}>{t('fields.content')}</span>
            {changedMark(contentChanged, originalContent ?? '')}
            <span className="c-label__aside">
              {contentChanged ? (
                <Segmented
                  label={t('fields.contentView')}
                  value={contentView}
                  options={[
                    ['source', t('fields.contentViewSource')],
                    ['diff', t('fields.contentViewDiff')],
                    ['preview', t('fields.contentViewPreview')],
                  ]}
                  onChange={setContentView}
                />
              ) : (
                <MarkdownViewTabs
                  label={t('fields.contentView')}
                  value={contentView === 'preview' ? 'preview' : 'source'}
                  onChange={(view) => setContentView(view === 'preview' ? 'preview' : 'source')}
                />
              )}
            </span>
          </div>
          <div className="c-code">
            {contentView === 'preview' ? (
              <AuthoringMarkdownPreview
                assets={assets}
                className="c-code__preview"
                emptyClassName="c-hint"
                emptyMessage={t('fields.contentEmpty')}
                label={t('fields.contentPreview')}
                value={content.content}
              />
            ) : contentDiff ? (
              <div className="c-code__diff">
                <LineDiff
                  rows={lineDiffRows(contentDiff.lines, Infinity)}
                  blocks={contentDiff.blocks}
                  revert={(block) => (
                    <LineBlockRevert
                      disabled={disabled}
                      label={t('diff.revert')}
                      tip={t('diff.revertBlockTip')}
                      onRevert={() => onChange({ ...content, content: revertLineBlock(content.content, block) })}
                    />
                  )}
                />
              </div>
            ) : (
              <LazyMarkdownEditor
                ref={contentEditorRef}
                id={id('content')}
                className="c-code__editor"
                value={content.content}
                disabled={disabled}
                aria-labelledby={id('content-label')}
                diffBase={originalContent}
                onChange={(value) => onChange({ ...content, content: value })}
              />
            )}
            <div className="c-code__foot">
              <span>{lines === 1
                ? t('fields.contentStatsOne', { value1: String(characters) })
                : t('fields.contentStats', { value1: String(lines), value2: String(characters) })}</span>
              <span>{original ? (contentChanged ? t('fields.contentEdited') : t('fields.contentSame')) : null}</span>
            </div>
          </div>
        </div>
      </Section>

      {enabledCell || injectionSwitches || mvuScopeField || full ? (
        <Section title={t('fields.behavior')}>
          {enabledCell || injectionSwitches ? (
            <div className="c-switches">
              {enabledCell}
              {injectionSwitches}
            </div>
          ) : null}
          {mvuScopeField}
          {full ? (
            <div className="c-grid-4">
              <div className="c-field">
                <FieldLabel as="div" label={t('fields.activation')} help={t('fields.activationHelp')} />
                <Segmented
                  fill
                  label={t('fields.activation')}
                  value={content.constant ? 'always' : 'keywords'}
                  disabled={disabled}
                  options={[
                    ['keywords', t('fields.activationKeywords')],
                    ['always', t('fields.activationAlways')],
                  ]}
                  pressedId={id('constant')}
                  onChange={(value) => {
                    const constant = value === 'always';
                    onChange({
                      ...content,
                      constant,
                      extensions: constant ? { ...extension, vectorized: false } : extension,
                    });
                  }}
                />
              </div>
              <div className="c-field">
                <FieldLabel label={t('fields.position')} htmlFor={id('position')} help={t('fields.positionHelp')}>
                  {changedMark(
                    !!original && Number(original.extensions.position) !== Number(extension.position),
                    original ? positionLabel(Number(original.extensions.position)) : '',
                  )}
                </FieldLabel>
                <NativeSelect
                  id={id('position')}
                  value={String(extension.position)}
                  disabled={disabled}
                  title={positionLabels[Number(extension.position)]}
                  onChange={(event) => {
                    const position = Number(event.currentTarget.value);
                    onChange({
                      ...content,
                      position: worldbookCardPosition(position),
                      extensions: { ...extension, position },
                    });
                  }}
                >
                  {positionLabels.map((label, index) => (
                    <NativeSelectOption key={index} value={String(index)}>{label}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <NumberField
                id={id('order')}
                label={t('fields.order')}
                help={t('fields.orderHelp')}
                mark={changedMark(orderChanged, original ? String(original.insertion_order) : '')}
                inputClassName={orderChanged ? 'c-input-changed' : undefined}
                {...RANGES.insertion_order}
                value={content.insertion_order}
                disabled={disabled}
                onChange={(value) => onChange({ ...content, insertion_order: value })}
              />
              <NumberField
                id={id('display-index')}
                label={t('fields.displayOrder')}
                help={t('fields.displayOrderHelp')}
                {...RANGES.display_index}
                value={extension.display_index}
                disabled={disabled}
                onChange={(value) => setExtension('display_index', value)}
              />
            </div>
          ) : null}
        </Section>
      ) : null}

      {full ? (
        <Section title={t('fields.inclusionGroup')} help={t('fields.inclusionGroupHelp')}>
          <div className="c-grid-4 c-group-fields">
            <div className="c-field c-span-2">
              <FieldLabel label={t('fields.group')} htmlFor={settingId('group')} />
              <div className="c-combo">
                <Input
                  id={settingId('group')}
                  value={group}
                  placeholder={t('fields.noGroup')}
                  title={group || undefined}
                  {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                  disabled={disabled}
                  onChange={(event) => setExtension('group', event.currentTarget.value)}
                />
                <ValueMenu
                  label={t('fields.chooseGroup')}
                  title={t('fields.groupsInMod')}
                  value={group}
                  disabled={disabled}
                  options={[
                    { value: '', label: t('fields.noGroup') },
                    ...(noGroup ? [] : [{ value: group, label: group }]),
                  ]}
                  onChange={(value) => setExtension('group', value)}
                />
              </div>
            </div>
            <NumberField
              id={settingId('group_weight')}
              label={t('fields.weight')}
              help={t('fields.weightHelp')}
              {...RANGES.group_weight}
              placeholder={String(NEW_EXTENSIONS.group_weight)}
              value={extension.group_weight}
              disabled={disabled || noGroup}
              onChange={(value) => setExtension('group_weight', value)}
            />
            <div className="c-field">
              <FieldLabel as="div" label={t('fields.members')} />
              <Tip content={membersTip}>
                <Button
                  type="button"
                  variant="outline"
                  className="c-members"
                  disabled
                >
                  <span className="c-btn-text">{membersLabel}</span>
                  <ChevronRight aria-hidden="true" />
                </Button>
              </Tip>
            </div>
            <div className="c-span-2">
              <CheckField
                id={settingId('group_override')}
                label={t('fields.prioritize')}
                help={t('fields.prioritizeHelp')}
                checked={extension.group_override}
                disabled={disabled || noGroup}
                onChange={(value) => setExtension('group_override', value)}
              />
            </div>
            <div className="c-span-2">
              <CheckField
                id={settingId('use_group_scoring')}
                label={t('fields.groupScoring')}
                help={t('fields.groupScoringHelp')}
                checked={extension.use_group_scoring}
                disabled={disabled || noGroup}
                onChange={(value) => setExtension('use_group_scoring', value)}
              />
            </div>
          </div>
        </Section>
      ) : null}

      {full ? (
        <section className="c-sec c-sec--advanced">
          <details
            className="c-advanced c-advanced--flat"
            onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          >
            <summary className="c-ed-disclosure" data-state={advancedOpen ? 'open' : 'closed'}>
              <ChevronRight aria-hidden="true" />
              <b>{t('fields.advanced')}</b>
              <Tip
                align="start"
                content={changes.length > 0 ? changes.join(' · ') : t('fields.allDefaults')}
              >
                <span className="c-ed-disclosure__summary">
                  {changes.length > 0 ? changes.join(' · ') : t('fields.allDefaults')}
                </span>
              </Tip>
              {changes.length > 0 ? (
                <small className="c-ed-disclosure__count">{t('fields.changedCount', { value1: String(changes.length) })}</small>
              ) : null}
            </summary>
            <div className="c-advanced__body">
              <div className="c-adv">
                <SettingsGroup title={t('fields.insertion')}>
                  <SettingRow label={<FieldLabel label={t('fields.role')} htmlFor={settingId('role')} help={t('fields.roleHelp')} />}>
                    <NativeSelect
                      id={settingId('role')}
                      value={String(extension.role)}
                      disabled={disabled || !atDepth}
                      onChange={(event) => setExtension('role', Number(event.currentTarget.value))}
                    >
                      {ROLE_KEYS.map((key, index) => (
                        <NativeSelectOption key={key} value={String(index)}>{t(key)}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </SettingRow>
                  <NumberField
                    row
                    id={settingId('depth')}
                    label={t('fields.depth')}
                    help={t('fields.depthHelp')}
                    {...RANGES.depth}
                    placeholder={String(NEW_EXTENSIONS.depth)}
                    unit={t('fields.messagesUnit')}
                    value={extension.depth}
                    disabled={disabled || !atDepth}
                    onChange={(value) => setExtension('depth', value)}
                  />
                  <SettingRow
                    stack
                    label={<FieldLabel label={t('fields.outlet')} htmlFor={settingId('outlet_name')} help={t('fields.outletHelp')} />}
                  >
                    <Input
                      id={settingId('outlet_name')}
                      value={extension.outlet_name}
                      placeholder={t('fields.none')}
                      {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                      disabled={disabled}
                      onChange={(event) => setExtension('outlet_name', event.currentTarget.value)}
                    />
                  </SettingRow>
                </SettingsGroup>
                <SettingsGroup title={t('fields.probability')}>
                  <NumberField
                    row
                    id={settingId('probability')}
                    label={t('fields.chance')}
                    description={!extension.useProbability
                      ? t('fields.probabilityOff')
                      : Number(extension.probability) >= 100
                        ? t('fields.probabilityAlways')
                        : t('fields.probabilitySome', { value1: String(extension.probability) })}
                    leading={(
                      <Checkbox
                        id={settingId('useProbability')}
                        aria-label={t('fields.useProbability')}
                        checked={extension.useProbability}
                        disabled={disabled}
                        onCheckedChange={(value) => setExtension('useProbability', value === true)}
                      />
                    )}
                    {...RANGES.probability}
                    placeholder={String(NEW_EXTENSIONS.probability)}
                    unit="%"
                    value={extension.probability}
                    disabled={disabled || !extension.useProbability}
                    onChange={(value) => setExtension('probability', value)}
                  />
                </SettingsGroup>
                <SettingsGroup title={t('fields.matching')}>
                  <NumberField
                    row
                    id={settingId('scan_depth')}
                    label={t('fields.scanDepth')}
                    help={t('fields.scanDepthHelp')}
                    {...RANGES.scan_depth}
                    placeholder={t('fields.global')}
                    unit={t('fields.messagesUnit')}
                    value={extension.scan_depth}
                    disabled={disabled}
                    onChange={(value) => setExtension('scan_depth', value)}
                    onClear={() => setExtension('scan_depth', null)}
                  />
                  <SettingRow
                    label={(
                      <FieldLabel
                        label={t('fields.secondaryLogic')}
                        htmlFor={settingId('selectiveLogic')}
                        help={t('fields.secondaryLogicHelp')}
                      />
                    )}
                  >
                    <NativeSelect
                      id={settingId('selectiveLogic')}
                      aria-label={t('fields.secondaryLogicLabel')}
                      value={String(extension.selectiveLogic)}
                      disabled={disabled}
                      onChange={(event) => setExtension('selectiveLogic', Number(event.currentTarget.value))}
                    >
                      {LOGIC_KEYS.map((key, index) => (
                        <NativeSelectOption key={key} value={String(index)}>{t(key)}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </SettingRow>
                  {([
                    ['case_sensitive', 'fields.caseSensitive'],
                    ['match_whole_words', 'fields.wholeWords'],
                  ] as const).map(([key, label]) => (
                    <SettingRow key={key} label={<FieldLabel as="div" label={t(label)} />}>
                      <Segmented
                        fill
                        label={t(label)}
                        value={triState(extension[key])}
                        disabled={disabled}
                        pressedId={settingId(key)}
                        options={[['global', t('fields.global')], ['on', t('fields.on')], ['off', t('fields.off')]]}
                        onChange={(value) => setExtension(key, fromTriState(value))}
                      />
                    </SettingRow>
                  ))}
                </SettingsGroup>
                <SettingsGroup title={t('fields.alsoMatchIn')} help={t('fields.alsoMatchInHelp')}>
                  <div className="c-adv-checks">
                    {MATCH_SOURCES.map(([key, label]) => (
                      <CheckField
                        key={key}
                        id={settingId(key)}
                        label={t(label)}
                        checked={extension[key]}
                        disabled={disabled}
                        onChange={(value) => setExtension(key, value)}
                      />
                    ))}
                  </div>
                </SettingsGroup>
                <SettingsGroup title={t('fields.recursion')}>
                  <CheckField
                    id={settingId('exclude_recursion')}
                    label={t('fields.excludeRecursion')}
                    help={t('fields.excludeRecursionHelp')}
                    checked={extension.exclude_recursion}
                    disabled={disabled}
                    onChange={(value) => setExtension('exclude_recursion', value)}
                  />
                  <CheckField
                    id={settingId('prevent_recursion')}
                    label={t('fields.preventRecursion')}
                    help={t('fields.preventRecursionHelp')}
                    checked={extension.prevent_recursion}
                    disabled={disabled}
                    onChange={(value) => setExtension('prevent_recursion', value)}
                  />
                  <SettingRow
                    label={(
                      <CheckField
                        id={settingId('delay_until_recursion')}
                        label={t('fields.delayRecursion')}
                        help={t('fields.delayRecursionHelp')}
                        checked={delayRecursion}
                        disabled={disabled}
                        onChange={(value) => setExtension('delay_until_recursion', value)}
                      />
                    )}
                  >
                    <DelayLevelInput
                      id={`${settingId('delay_until_recursion')}-count`}
                      label={t('fields.recursionLevel')}
                      unit={t('fields.levelUnit')}
                      value={typeof extension.delay_until_recursion === 'boolean' ? null : extension.delay_until_recursion}
                      disabled={disabled || !delayRecursion}
                      onChange={(value) => setExtension('delay_until_recursion', value)}
                    />
                  </SettingRow>
                </SettingsGroup>
                <SettingsGroup title={t('fields.timedEffects')}>
                  {([
                    ['sticky', 'fields.sticky', 'fields.stickyHelp'],
                    ['cooldown', 'fields.cooldown', 'fields.cooldownHelp'],
                    ['delay', 'fields.delay', 'fields.delayHelp'],
                  ] as const).map(([key, label, help]) => (
                    <NumberField
                      key={key}
                      row
                      id={settingId(key)}
                      label={t(label)}
                      help={t(help)}
                      {...RANGES.timed}
                      placeholder={t('fields.off')}
                      unit={t('fields.messagesUnit')}
                      value={extension[key]}
                      disabled={disabled}
                      onChange={(value) => setExtension(key, value)}
                      onClear={() => setExtension(key, null)}
                    />
                  ))}
                </SettingsGroup>
                <SettingsGroup title={t('fields.generationTypes')} help={t('fields.generationTypesHelp')}>
                  <div className="c-chips" role="group" aria-label={t('fields.generationTypes')}>
                    {worldbookTriggerSchemaV1.options.map((trigger) => {
                      const pressed = extension.triggers.includes(trigger);
                      return (
                        <button
                          key={trigger}
                          id={worldbookTriggerFieldId(idPrefix, trigger)}
                          type="button"
                          className="c-chip-toggle"
                          aria-pressed={pressed}
                          disabled={disabled}
                          onClick={() => setExtension('triggers', pressed
                            ? extension.triggers.filter((candidate) => candidate !== trigger)
                            : [...extension.triggers, trigger])}
                        >
                          <Check aria-hidden="true" />
                          {t(TRIGGER_LABELS[trigger])}
                        </button>
                      );
                    })}
                  </div>
                  <p className="c-hint">
                    {extension.triggers.length > 0
                      ? t('fields.triggersSome', { value1: String(extension.triggers.length) })
                      : t('fields.triggersNone')}
                  </p>
                </SettingsGroup>
                <SettingsGroup title={t('fields.other')}>
                  <CheckField
                    id={settingId('ignore_budget')}
                    label={t('fields.ignoreBudget')}
                    help={t('fields.ignoreBudgetHelp')}
                    checked={extension.ignore_budget}
                    disabled={disabled}
                    onChange={(value) => setExtension('ignore_budget', value)}
                  />
                  <CheckField
                    id={settingId('vectorized')}
                    label={t('fields.vectorized')}
                    help={t('fields.vectorizedHelp')}
                    checked={extension.vectorized}
                    disabled={disabled}
                    onChange={(vectorized) => onChange({
                      ...content,
                      constant: vectorized ? false : content.constant,
                      extensions: { ...extension, vectorized },
                    })}
                  />
                  <SettingRow
                    stack
                    label={(
                      <FieldLabel
                        label={t('fields.automationId')}
                        htmlFor={settingId('automation_id')}
                        help={t('fields.automationIdHelp')}
                      />
                    )}
                  >
                    <Input
                      id={settingId('automation_id')}
                      value={extension.automation_id}
                      placeholder={t('fields.none')}
                      {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                      disabled={disabled}
                      onChange={(event) => setExtension('automation_id', event.currentTarget.value)}
                    />
                  </SettingRow>
                </SettingsGroup>
              </div>
              <div className="c-advanced__foot">
                {changes.length > 0 ? (
                  <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={resetAdvanced}>
                    <Undo2 aria-hidden="true" />
                    {t('fields.resetAdvanced')}
                  </Button>
                ) : null}
              </div>
            </div>
          </details>
        </section>
      ) : null}
    </>
  );
});

/**
 * The recursion level after Delay until recursion: empty, like 1, means any
 * level, and 0 turns the delay off, as a submission reads them. The text stays
 * as typed while the field has focus, so the first digit of a level decides
 * nothing yet.
 */
function DelayLevelInput({ disabled, id, label, onChange, unit, value }: Readonly<{
  disabled: boolean;
  id: string;
  label: string;
  onChange: (value: string | boolean) => void;
  unit: string;
  value: number | string | null;
}>) {
  const { locale } = useLocale();
  const [touched, setTouched] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const meaning = value === null ? true : normalizeRecursionDelay(value);
  const error = touched && typeof meaning !== 'boolean'
    ? draftNumberInputError(value, RANGES.recursionLevel, locale)
    : null;
  return (
    <div className="c-unit">
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        title={error ?? undefined}
        placeholder="1"
        value={typed ?? (value === null ? '' : String(value))}
        disabled={disabled}
        onChange={(event) => {
          const text = event.currentTarget.value;
          setTyped(text);
          const next = text === '' ? true : normalizeRecursionDelay(text);
          // Off would disable the field before the author finished typing.
          if (next !== false) onChange(typeof next === 'boolean' ? next : text);
        }}
        onBlur={() => {
          setTouched(true);
          setTyped(null);
          if (typed !== null && normalizeRecursionDelay(typed) === false) onChange(false);
        }}
      />
      <span>{unit}</span>
    </div>
  );
}
