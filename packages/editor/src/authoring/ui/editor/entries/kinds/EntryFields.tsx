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
import { Check, ChevronRight, Undo2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import {
  forwardRef,
  useCallback,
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

import { WORKSHOP_CONTENT_LIMITS, WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';
import type { WorldbookTriggerV1 } from '@daoyuan/domain/entry-content/kind-content';

import type { TextCodeEditorHandle } from '@daoyuan/ui/text-code-editor';
import { MarkdownCodeEditor } from '@daoyuan/ui/text-code-editor/markdown';
import {
  MarkdownViewTabs,
  type MarkdownView,
} from '@daoyuan/ui/markdown-view-tabs';
import {
  worldbookAdvancedControlId,
  type WorldbookAdvancedFieldKey,
} from './advanced-field-metadata';
import type { DraftWorldbookEntityV1 } from '@daoyuan/domain/entry-content/draft-content';
import {
  CheckField,
  FieldLabel,
  Section,
  Segmented,
  SubGroup,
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
    <div className="v2-code__preview" aria-label={translateCopy('loading.entryPreview')}>
      <p className="v2-hint">{translateCopy('loading.preparePreview')}</p>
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
  if (typeof value === 'string' && !/^-?(?:0|[1-9]\d*)$/u.test(value)) {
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
  disabled,
  help,
  id,
  label,
  max,
  min,
  onChange,
  onClear,
  placeholder,
  unit,
  value,
}: Readonly<{
  className?: string;
  disabled: boolean;
  help?: ReactNode;
  id: string;
  label: string;
  max?: number;
  min?: number;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder?: string;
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
  return (
    <div className={className ? `v2-field ${className}` : 'v2-field'} data-invalid={error ? true : undefined}>
      <FieldLabel
        label={label}
        htmlFor={id}
        help={help}
        aside={error ? <span className="v2-label__error" id={errorId} role="alert">{error}</span> : undefined}
      />
      {unit ? <div className="v2-unit">{input}<span>{unit}</span></div> : input}
    </div>
  );
}

function sameDraftValue(value: unknown, fallback: unknown): boolean {
  if (typeof fallback === 'number' && (typeof value === 'number' || typeof value === 'string')) {
    return String(value) === String(fallback);
  }
  return value === fallback;
}

const TRIGGERS = [
  ['normal', 'triggerNormal', 'fields.triggerNormal'],
  ['continue', 'triggerContinue', 'fields.triggerContinue'],
  ['impersonate', 'triggerImpersonate', 'fields.triggerImpersonate'],
  ['swipe', 'triggerSwipe', 'fields.triggerSwipe'],
  ['regenerate', 'triggerRegenerate', 'fields.triggerRegenerate'],
  ['quiet', 'triggerQuiet', 'fields.triggerQuiet'],
] as const satisfies readonly (readonly [WorldbookTriggerV1, WorldbookAdvancedFieldKey, keyof typeof messages.en])[];

const MATCH_SOURCES = [
  ['match_persona_description', 'matchPersona', 'fields.matchPersona'],
  ['match_character_description', 'matchCharacterDescription', 'fields.matchDescription'],
  ['match_character_personality', 'matchCharacterPersonality', 'fields.matchPersonality'],
  ['match_character_depth_prompt', 'matchCharacterDepth', 'fields.matchDepthPrompt'],
  ['match_scenario', 'matchScenario', 'fields.matchScenario'],
  ['match_creator_notes', 'matchNotes', 'fields.matchCreatorNotes'],
] as const satisfies readonly (readonly [keyof WorldbookExtensionsDraft, WorldbookAdvancedFieldKey, keyof typeof messages.en])[];

/** The settings of the Advanced panel and their defaults, as a new entry has them. */
const ADVANCED_DEFAULTS = {
  role: 0,
  depth: 4,
  outlet_name: '',
  useProbability: true,
  probability: 100,
  scan_depth: null,
  selectiveLogic: 0,
  case_sensitive: null,
  match_whole_words: null,
  match_persona_description: false,
  match_character_description: false,
  match_character_personality: false,
  match_character_depth_prompt: false,
  match_scenario: false,
  match_creator_notes: false,
  exclude_recursion: true,
  prevent_recursion: true,
  delay_until_recursion: false,
  sticky: null,
  cooldown: null,
  delay: null,
  triggers: [],
  ignore_budget: false,
  vectorized: false,
  automation_id: '',
} as const satisfies Partial<WorldbookExtensionsDraft>;

const ROLE_KEYS = ['fields.roleSystem', 'fields.roleUser', 'fields.roleAssistant'] as const;
const LOGIC_KEYS = ['fields.logicAndAny', 'fields.logicNotAll', 'fields.logicNotAny', 'fields.logicAndAll'] as const;

/** Short descriptions of the Advanced settings that differ from their defaults, in panel order. */
function advancedChanges(extension: WorldbookExtensionsDraft, t: Translate): readonly string[] {
  const changes: string[] = [];
  const add = (changed: boolean, text: () => string) => {
    if (changed) changes.push(text());
  };
  const onOff = (value: boolean | null) => (value ? t('fields.summaryOnLower') : t('fields.summaryOffLower'));
  const role = Number(extension.role);
  add(!sameDraftValue(extension.role, 0), () => t('fields.summaryRole', {
    value1: ROLE_KEYS[role] ? t(ROLE_KEYS[role]) : String(extension.role),
  }));
  add(!sameDraftValue(extension.depth, 4), () => t('fields.summaryDepth', { value1: String(extension.depth) }));
  add(extension.outlet_name !== '', () => t('fields.summaryOutlet', { value1: extension.outlet_name }));
  add(!extension.useProbability, () => t('fields.summaryProbabilityOff'));
  add(!sameDraftValue(extension.probability, 100), () => t('fields.summaryProbability', { value1: String(extension.probability) }));
  add(extension.scan_depth !== null, () => t('fields.summaryScanDepth', { value1: String(extension.scan_depth) }));
  const logic = Number(extension.selectiveLogic);
  add(!sameDraftValue(extension.selectiveLogic, 0), () => (LOGIC_KEYS[logic] ? t(LOGIC_KEYS[logic]) : String(extension.selectiveLogic)));
  add(extension.case_sensitive !== null, () => t('fields.summaryCaseSensitive', { value1: onOff(extension.case_sensitive) }));
  add(extension.match_whole_words !== null, () => t('fields.summaryWholeWords', { value1: onOff(extension.match_whole_words) }));
  const matched = MATCH_SOURCES.filter(([key]) => extension[key] === true).length;
  add(matched > 0, () => (matched === 1
    ? t('fields.summaryMatchOne')
    : t('fields.summaryMatchMany', { value1: String(matched) })));
  add(!extension.exclude_recursion, () => t('fields.summaryExcludeRecursionOff'));
  add(!extension.prevent_recursion, () => t('fields.summaryPreventRecursionOff'));
  add(extension.delay_until_recursion !== false, () => t('fields.summaryDelayRecursion'));
  add(typeof extension.delay_until_recursion !== 'boolean', () => t('fields.summaryDelayLevel', {
    value1: String(extension.delay_until_recursion),
  }));
  add(extension.sticky !== null, () => t('fields.summarySticky', { value1: String(extension.sticky) }));
  add(extension.cooldown !== null, () => t('fields.summaryCooldown', { value1: String(extension.cooldown) }));
  add(extension.delay !== null, () => t('fields.summaryDelay', { value1: String(extension.delay) }));
  add(extension.triggers.length > 0, () => t('fields.summaryTriggers', { value1: String(extension.triggers.length) }));
  add(extension.ignore_budget, () => t('fields.summaryIgnoreBudget'));
  add(extension.vectorized, () => t('fields.summaryVectorized'));
  add(extension.automation_id !== '', () => t('fields.summaryAutomation', { value1: extension.automation_id }));
  return changes;
}

/** Inclusion groups of the other entries, which the Group menu and the member count read. */
export type InclusionGroups = Readonly<{
  /** Every group name used in the Draft, with its number of entries. */
  groups: readonly Readonly<{ name: string; count: number }>[];
  /** Shows the entries of a group in the list. */
  show?: (group: string) => void;
}>;

export interface WorldbookFieldsProps {
  assets?: readonly WorkshopAuthoringAssetDescriptorV1[];
  character?: boolean;
  /** Extra switch cells after Enabled in the Behavior strip. */
  injectionSwitches?: ReactNode;
  /** The entity's Name field, the first cell of the content grid. */
  nameField?: ReactNode;
  inclusionGroups?: InclusionGroups;
  content: WorldbookDraft;
  variant?: WorkshopAuthoringMode;
  disabled: boolean;
  /** The lookup comment identifies a replaced entry, so it stays the original's. */
  commentLocked?: boolean;
  idPrefix: string;
  onChange: (content: WorldbookDraft) => void;
}

export interface WorldbookFieldsHandle {
  focusContent: (position?: EditorTextPosition | null) => void;
}

const POSITION_KEYS = [
  'worldbookfields.beforeCharacterDefinition',
  'worldbookfields.afterCharacterDefinition',
  'worldbookfields.beforeAuthorSNote',
  'worldbookfields.afterAuthorSNote',
  'worldbookfields.atSpecifiedDepth',
  'worldbookfields.beforeExampleMessages',
  'worldbookfields.afterExampleMessages',
  'worldbookfields.atSpecifiedOutlet',
] as const;
const AT_DEPTH_POSITION = 4;

type TriState = 'global' | 'on' | 'off';
const triState = (value: boolean | null): TriState => (value === null ? 'global' : value ? 'on' : 'off');
const fromTriState = (value: TriState): boolean | null => (value === 'global' ? null : value === 'on');

export const WorldbookFields = forwardRef<
  WorldbookFieldsHandle,
  WorldbookFieldsProps
>(function WorldbookFields({
  assets = [],
  character = false,
  inclusionGroups,
  injectionSwitches,
  nameField,
  variant = 'full',
  content,
  disabled,
  commentLocked = false,
  idPrefix,
  onChange,
}, ref) {
  const t = useTranslations(messages);
  const contentEditorRef = useRef<TextCodeEditorHandle>(null);
  const [contentView, setContentView] = useState<MarkdownView>('source');
  const [advancedOpen, setAdvancedOpen] = useState(false);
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
  const id = (suffix: string) => `${idPrefix}-${suffix}`;
  const advancedId = (field: WorldbookAdvancedFieldKey) => worldbookAdvancedControlId(idPrefix, field);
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

  const contentTitle = single ? t('fields.characterSettings') : t('fields.worldbookContent');
  const contentHelp = single ? t('fields.characterSettingsHelp') : t('fields.worldbookContentHelp');

  const groupOptions = (() => {
    const known = new Map((inclusionGroups?.groups ?? []).map(({ name, count }) => [name, count]));
    if (!noGroup && !known.has(group)) known.set(group, 1);
    return [...known.entries()].sort((left, right) => right[1] - left[1]);
  })();
  const memberCount = inclusionGroups && !noGroup
    ? inclusionGroups.groups.find(({ name }) => name === group)?.count ?? 1
    : null;
  const membersLabel = noGroup
    ? t('fields.membersNone')
    : memberCount === null
      ? t('fields.membersUnknown')
      : memberCount === 1
        ? t('fields.membersOne', { value1: '1' })
        : t('fields.membersMany', { value1: String(memberCount) });
  const membersTip = noGroup
    ? t('fields.membersTipNone')
    : memberCount === null
      ? t('fields.membersTipUnknown', { value1: group })
      : memberCount <= 1
        ? t('fields.membersTipOnly', { value1: group })
        : t('fields.membersTipMany', { value1: String(memberCount), value2: group });

  const resetAdvanced = () => onChange({
    ...content,
    extensions: { ...extension, ...ADVANCED_DEFAULTS, triggers: [] },
  });

  const enabledCell = full ? (
    <Tip content={<TipText title={t('fields.enabled')}><span>{t('fields.enabledTip')}</span></TipText>}>
      <div className="v2-switch-cell">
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
        <div className="v2-grid-2">
          {nameField}
          {full ? (
            <div className="v2-field">
              <FieldLabel label={t('fields.nameNote')} htmlFor={id('comment')} />
              <Input
                id={id('comment')}
                value={content.comment}
                {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                disabled={disabled || commentLocked}
                onChange={(event) => onChange({ ...content, comment: event.currentTarget.value })}
              />
            </div>
          ) : null}
          <div className="v2-field">
            <FieldLabel
              label={t('fields.primaryKeywords')}
              htmlFor={id('keys')}
              help={t('fields.primaryKeywordsHelp')}
              aside={keywordCount(content.keys.length)}
            />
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
            <div className="v2-field">
              <div className="v2-label">
                {t('fields.secondaryKeywords')}
                <HelpHint label={t('fields.secondaryKeywords')} size="compact">
                  {character
                    ? t('worldbookfields.secondaryConditionsAlsoApplyToRandomAppearances')
                    : t('fields.secondaryKeywordsHelp')}
                </HelpHint>
                <label className="v2-label__aside v2-inline-check" htmlFor={id('selective')}>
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
        <div className="v2-field">
          <div className="v2-label">
            <span id={id('content-label')}>{t('fields.content')}</span>
            <span className="v2-label__aside">
              <MarkdownViewTabs label={t('fields.contentView')} value={contentView} onChange={setContentView} />
            </span>
          </div>
          <div className="v2-code">
            {contentView === 'preview' ? (
              <AuthoringMarkdownPreview
                assets={assets}
                className="v2-code__preview"
                emptyClassName="v2-hint"
                emptyMessage={t('fields.contentEmpty')}
                label={t('fields.contentPreview')}
                value={content.content}
              />
            ) : (
              <MarkdownCodeEditor
                ref={contentEditorRef}
                id={id('content')}
                className="v2-code__editor"
                value={content.content}
                disabled={disabled}
                aria-labelledby={id('content-label')}
                onChange={(value) => onChange({ ...content, content: value })}
              />
            )}
            <div className="v2-code__foot">
              <span>{lines === 1
                ? t('fields.contentStatsOne', { value1: String(characters) })
                : t('fields.contentStats', { value1: String(lines), value2: String(characters) })}</span>
              <span />
            </div>
          </div>
        </div>
      </Section>

      {enabledCell || injectionSwitches || full ? (
        <Section title={t('fields.behavior')}>
          {enabledCell || injectionSwitches ? (
            <div className="v2-switches">
              {enabledCell}
              {injectionSwitches}
            </div>
          ) : null}
          {full ? (
            <div className="v2-grid-4">
              <div className="v2-field">
                <FieldLabel as="div" label={t('fields.activation')} help={t('fields.activationHelp')} />
                <Segmented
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
              <div className="v2-field">
                <FieldLabel label={t('fields.position')} htmlFor={id('position')} help={t('fields.positionHelp')} />
                <NativeSelect
                  id={id('position')}
                  value={String(extension.position)}
                  disabled={disabled}
                  title={POSITION_KEYS[Number(extension.position)] ? t(POSITION_KEYS[Number(extension.position)]!) : undefined}
                  onChange={(event) => {
                    const position = Number(event.currentTarget.value);
                    onChange({
                      ...content,
                      position: position === 0 ? 'before_char' : 'after_char',
                      extensions: { ...extension, position },
                    });
                  }}
                >
                  {POSITION_KEYS.map((key, index) => (
                    <NativeSelectOption key={key} value={String(index)}>{t(key)}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <NumberField
                id={id('order')}
                label={t('fields.order')}
                help={t('fields.orderHelp')}
                min={0}
                max={9999}
                value={content.insertion_order}
                disabled={disabled}
                onChange={(value) => onChange({ ...content, insertion_order: value })}
              />
              <NumberField
                id={id('display-index')}
                label={t('fields.displayOrder')}
                help={t('fields.displayOrderHelp')}
                min={0}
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
          <div className="v2-grid-4 v2-group-fields">
            <div className="v2-field v2-span-2">
              <FieldLabel label={t('fields.group')} htmlFor={advancedId('group')} />
              <div className="v2-combo">
                <Input
                  id={advancedId('group')}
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
                    ...groupOptions.map(([name, count]) => ({
                      value: name,
                      label: name,
                      count: inclusionGroups ? count : undefined,
                    })),
                  ]}
                  onChange={(value) => setExtension('group', value)}
                />
              </div>
            </div>
            <NumberField
              id={advancedId('groupWeight')}
              label={t('fields.weight')}
              help={t('fields.weightHelp')}
              min={1}
              max={999999}
              placeholder="100"
              value={extension.group_weight}
              disabled={disabled || noGroup}
              onChange={(value) => setExtension('group_weight', value)}
            />
            <div className="v2-field">
              <FieldLabel as="div" label={t('fields.members')} />
              <Tip content={membersTip}>
                <Button
                  type="button"
                  variant="outline"
                  className="v2-members"
                  disabled={noGroup || !inclusionGroups?.show}
                  onClick={() => inclusionGroups?.show?.(group)}
                >
                  <span className="v2-btn-text">{membersLabel}</span>
                  <ChevronRight aria-hidden="true" />
                </Button>
              </Tip>
            </div>
            <div className="v2-span-2">
              <CheckField
                id={advancedId('groupOverride')}
                label={t('fields.prioritize')}
                help={t('fields.prioritizeHelp')}
                checked={extension.group_override}
                disabled={disabled || noGroup}
                onChange={(value) => setExtension('group_override', value)}
              />
            </div>
            <div className="v2-span-2">
              <CheckField
                id={advancedId('groupScoring')}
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
        <section className="v2-sec v2-sec--advanced">
          <details
            className="v2-advanced"
            onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          >
            <summary className="v2-disclosure" data-state={advancedOpen ? 'open' : 'closed'}>
              <ChevronRight aria-hidden="true" />
              <b>{t('fields.advanced')}</b>
              <Tip
                align="start"
                content={changes.length > 0 ? changes.join(' · ') : t('fields.allDefaults')}
              >
                <span className="v2-disclosure__summary">
                  {changes.length > 0 ? changes.join(' · ') : t('fields.allDefaults')}
                </span>
              </Tip>
              {changes.length > 0 ? (
                <small className="v2-disclosure__count">{t('fields.changedCount', { value1: String(changes.length) })}</small>
              ) : null}
            </summary>
            <div className="v2-advanced__body">
              <div className="v2-subs">
                <SubGroup title={t('fields.insertion')}>
                  <div className="v2-sub__row">
                    <div className="v2-field">
                      <FieldLabel label={t('fields.role')} htmlFor={advancedId('role')} help={t('fields.roleHelp')} />
                      <NativeSelect
                        id={advancedId('role')}
                        value={String(extension.role)}
                        disabled={disabled || !atDepth}
                        onChange={(event) => setExtension('role', Number(event.currentTarget.value))}
                      >
                        {ROLE_KEYS.map((key, index) => (
                          <NativeSelectOption key={key} value={String(index)}>{t(key)}</NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                    <NumberField
                      id={advancedId('depth')}
                      label={t('fields.depth')}
                      help={t('fields.depthHelp')}
                      min={0}
                      max={9999}
                      placeholder="4"
                      value={extension.depth}
                      disabled={disabled || !atDepth}
                      onChange={(value) => setExtension('depth', value)}
                    />
                  </div>
                  <div className="v2-field">
                    <FieldLabel label={t('fields.outlet')} htmlFor={advancedId('outlet')} help={t('fields.outletHelp')} />
                    <Input
                      id={advancedId('outlet')}
                      value={extension.outlet_name}
                      placeholder={t('fields.none')}
                      {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                      disabled={disabled}
                      onChange={(event) => setExtension('outlet_name', event.currentTarget.value)}
                    />
                  </div>
                </SubGroup>
                <SubGroup title={t('fields.probability')}>
                  <div className="v2-sub__row v2-sub__row--end">
                    <CheckField
                      id={advancedId('useProbability')}
                      label={t('fields.useProbability')}
                      checked={extension.useProbability}
                      disabled={disabled}
                      onChange={(value) => setExtension('useProbability', value)}
                    />
                    <NumberField
                      id={advancedId('probability')}
                      label={t('fields.chance')}
                      min={0}
                      max={100}
                      placeholder="100"
                      unit="%"
                      value={extension.probability}
                      disabled={disabled || !extension.useProbability}
                      onChange={(value) => setExtension('probability', value)}
                    />
                  </div>
                  <p className="v2-hint">
                    {!extension.useProbability
                      ? t('fields.probabilityOff')
                      : Number(extension.probability) >= 100
                        ? t('fields.probabilityAlways')
                        : t('fields.probabilitySome', { value1: String(extension.probability) })}
                  </p>
                </SubGroup>
                <SubGroup title={t('fields.matching')}>
                  <div className="v2-sub__row">
                    <NumberField
                      id={advancedId('scanDepth')}
                      label={t('fields.scanDepth')}
                      help={t('fields.scanDepthHelp')}
                      min={0}
                      max={1000}
                      placeholder={t('fields.global')}
                      unit={t('fields.messagesUnit')}
                      value={extension.scan_depth}
                      disabled={disabled}
                      onChange={(value) => setExtension('scan_depth', value)}
                      onClear={() => setExtension('scan_depth', null)}
                    />
                    <div className="v2-field">
                      <FieldLabel
                        label={t('fields.secondaryLogic')}
                        htmlFor={advancedId('selectiveLogic')}
                        help={t('fields.secondaryLogicHelp')}
                      />
                      <NativeSelect
                        id={advancedId('selectiveLogic')}
                        aria-label={t('fields.secondaryLogicLabel')}
                        value={String(extension.selectiveLogic)}
                        disabled={disabled}
                        onChange={(event) => setExtension('selectiveLogic', Number(event.currentTarget.value))}
                      >
                        {LOGIC_KEYS.map((key, index) => (
                          <NativeSelectOption key={key} value={String(index)}>{t(key)}</NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  </div>
                  <div className="v2-sub__row">
                    <div className="v2-field">
                      <FieldLabel as="div" label={t('fields.caseSensitive')} />
                      <Segmented
                        label={t('fields.caseSensitive')}
                        value={triState(extension.case_sensitive)}
                        disabled={disabled}
                        pressedId={advancedId('caseSensitive')}
                        options={[['global', t('fields.global')], ['on', t('fields.on')], ['off', t('fields.off')]]}
                        onChange={(value) => setExtension('case_sensitive', fromTriState(value))}
                      />
                    </div>
                    <div className="v2-field">
                      <FieldLabel as="div" label={t('fields.wholeWords')} />
                      <Segmented
                        label={t('fields.wholeWords')}
                        value={triState(extension.match_whole_words)}
                        disabled={disabled}
                        pressedId={advancedId('wholeWords')}
                        options={[['global', t('fields.global')], ['on', t('fields.on')], ['off', t('fields.off')]]}
                        onChange={(value) => setExtension('match_whole_words', fromTriState(value))}
                      />
                    </div>
                  </div>
                </SubGroup>
                <SubGroup title={t('fields.alsoMatchIn')} help={t('fields.alsoMatchInHelp')}>
                  <div className="v2-checks">
                    {MATCH_SOURCES.map(([key, field, label]) => (
                      <CheckField
                        key={key}
                        id={advancedId(field)}
                        label={t(label)}
                        checked={extension[key]}
                        disabled={disabled}
                        onChange={(value) => setExtension(key, value)}
                      />
                    ))}
                  </div>
                </SubGroup>
                <SubGroup title={t('fields.recursion')}>
                  <div className="v2-checks v2-checks--1">
                    <CheckField
                      id={advancedId('excludeRecursion')}
                      label={t('fields.excludeRecursion')}
                      help={t('fields.excludeRecursionHelp')}
                      checked={extension.exclude_recursion}
                      disabled={disabled}
                      onChange={(value) => setExtension('exclude_recursion', value)}
                    />
                    <CheckField
                      id={advancedId('preventRecursion')}
                      label={t('fields.preventRecursion')}
                      help={t('fields.preventRecursionHelp')}
                      checked={extension.prevent_recursion}
                      disabled={disabled}
                      onChange={(value) => setExtension('prevent_recursion', value)}
                    />
                    <div className="v2-sub__inline">
                      <CheckField
                        id={advancedId('delayUntilRecursion')}
                        label={t('fields.delayRecursion')}
                        help={t('fields.delayRecursionHelp')}
                        checked={delayRecursion}
                        disabled={disabled}
                        onChange={(value) => setExtension('delay_until_recursion', value)}
                      />
                      <DelayLevelInput
                        id={advancedId('delayRecursionCount')}
                        label={t('fields.recursionLevel')}
                        unit={t('fields.levelUnit')}
                        value={typeof extension.delay_until_recursion === 'boolean' ? null : extension.delay_until_recursion}
                        disabled={disabled || !delayRecursion}
                        onChange={(value) => setExtension('delay_until_recursion', value ?? true)}
                      />
                    </div>
                  </div>
                </SubGroup>
                <SubGroup title={t('fields.timedEffects')}>
                  <div className="v2-sub__row v2-sub__row--3">
                    {([
                      ['sticky', 'sticky', 'fields.sticky', 'fields.stickyHelp'],
                      ['cooldown', 'cooldown', 'fields.cooldown', 'fields.cooldownHelp'],
                      ['delay', 'delay', 'fields.delay', 'fields.delayHelp'],
                    ] as const).map(([key, field, label, help]) => (
                      <NumberField
                        key={key}
                        id={advancedId(field)}
                        label={t(label)}
                        help={t(help)}
                        min={0}
                        max={999999}
                        placeholder={t('fields.off')}
                        unit={t('fields.messagesUnit')}
                        value={extension[key]}
                        disabled={disabled}
                        onChange={(value) => setExtension(key, value)}
                        onClear={() => setExtension(key, null)}
                      />
                    ))}
                  </div>
                </SubGroup>
                <SubGroup title={t('fields.generationTypes')} help={t('fields.generationTypesHelp')}>
                  <div className="v2-chips" role="group" aria-label={t('fields.generationTypes')}>
                    {TRIGGERS.map(([trigger, field, label]) => {
                      const pressed = extension.triggers.includes(trigger);
                      return (
                        <button
                          key={trigger}
                          id={advancedId(field)}
                          type="button"
                          className="v2-chip-toggle"
                          aria-pressed={pressed}
                          disabled={disabled}
                          onClick={() => setExtension('triggers', pressed
                            ? extension.triggers.filter((candidate) => candidate !== trigger)
                            : [...extension.triggers, trigger])}
                        >
                          <Check aria-hidden="true" />
                          {t(label)}
                        </button>
                      );
                    })}
                  </div>
                  <p className="v2-hint">
                    {extension.triggers.length > 0
                      ? t('fields.triggersSome', { value1: String(extension.triggers.length) })
                      : t('fields.triggersNone')}
                  </p>
                </SubGroup>
                <SubGroup title={t('fields.other')}>
                  <div className="v2-checks v2-checks--1">
                    <CheckField
                      id={advancedId('ignoreBudget')}
                      label={t('fields.ignoreBudget')}
                      help={t('fields.ignoreBudgetHelp')}
                      checked={extension.ignore_budget}
                      disabled={disabled}
                      onChange={(value) => setExtension('ignore_budget', value)}
                    />
                    <CheckField
                      id={advancedId('vectorized')}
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
                  </div>
                  <div className="v2-field">
                    <FieldLabel
                      label={t('fields.automationId')}
                      htmlFor={advancedId('automation')}
                      help={t('fields.automationIdHelp')}
                    />
                    <Input
                      id={advancedId('automation')}
                      value={extension.automation_id}
                      placeholder={t('fields.none')}
                      {...codePointLimit(WORKSHOP_CONTENT_NAME_MAX_LENGTH)}
                      disabled={disabled}
                      onChange={(event) => setExtension('automation_id', event.currentTarget.value)}
                    />
                  </div>
                </SubGroup>
              </div>
              <div className="v2-advanced__foot">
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

/** The recursion level after Delay until recursion: empty means any level. */
function DelayLevelInput({ disabled, id, label, onChange, unit, value }: Readonly<{
  disabled: boolean;
  id: string;
  label: string;
  onChange: (value: string | null) => void;
  unit: string;
  value: number | string | null;
}>) {
  const { locale } = useLocale();
  const [touched, setTouched] = useState(false);
  const error = touched ? draftNumberInputError(value, { min: 2 }, locale) : null;
  return (
    <div className="v2-unit v2-unit--sm">
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        title={error ?? undefined}
        placeholder="1"
        value={value === null ? '' : String(value)}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value === '' ? null : event.currentTarget.value)}
        onBlur={() => setTouched(true)}
      />
      <span>{unit}</span>
    </div>
  );
}
