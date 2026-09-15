'use client';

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
} from '@/modules/authoring/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  type DraftEntryV1,
  type WorldbookTriggerV1,
} from '@/modules/content/domain';

import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '../../components/text-code-editor/TextCodeEditor';
import { MarkdownCodeEditor } from '../../components/text-code-editor/MarkdownCodeEditor';
import {
  MarkdownViewTabs,
  type MarkdownView,
} from '../../components/markdown-view/MarkdownViewTabs';
import {
  WORLDBOOK_ADVANCED_FIELD_METADATA,
  worldbookAdvancedControlId,
  type WorldbookAdvancedFieldKey,
} from './advanced-field-metadata';
import { KeywordChips } from './KeywordChips';


type WorldbookDraft = Extract<
  DraftEntryV1,
  { type: 'worldbook' }
>['content']['worldbook'];
type WorldbookExtensionsDraft = WorldbookDraft['extensions'];
type RegexDraft = Extract<DraftEntryV1, { type: 'regex' }>['content'];

const AuthoringMarkdownPreview = dynamic(
  () => import('../../components/markdown-view/AuthoringMarkdownPreview')
    .then((module) => module.AuthoringMarkdownPreview),
  {
    ssr: false,
    loading: () => (
      <div className="c-entries-markdown__preview" aria-label="注入内容 Markdown 预览">
        <p className="c-entries-markdown__empty">正在准备预览…</p>
      </div>
    ),
  },
);

function advancedFieldDescribedBy(controlId: string): string {
  return `${controlId}-default`;
}

function AdvancedFieldCopy({ controlId, field, label }: Readonly<{
  controlId: string;
  field: WorldbookAdvancedFieldKey;
  label: string;
}>) {
  const metadata = WORLDBOOK_ADVANCED_FIELD_METADATA[field];

  return (
    <div className="c-entries-advanced-field__copy">
      <div className="c-entries-field-label-row">
        <FieldLabel htmlFor={controlId}>{label}</FieldLabel>
        <WorkshopHelpHint label={label} size="compact">
          <span className="c-entries-field-meta">{metadata.meaning}</span>
          <span className="c-entries-field-meta__range">{metadata.validRange}</span>
        </WorkshopHelpHint>
      </div>
    </div>
  );
}

function AdvancedFieldControl({
  boolean = false,
  children,
  controlId,
  field,
}: Readonly<{
  boolean?: boolean;
  children: ReactNode;
  controlId: string;
  field: WorldbookAdvancedFieldKey;
}>) {
  return (
    <div
      className={`c-entries-advanced-field__control${boolean
        ? ' c-entries-advanced-field__control--boolean'
        : ''}`}
    >
      {children}
      <span
        className="c-entries-advanced-field__default"
        id={`${controlId}-default`}
      >
        默认：{WORLDBOOK_ADVANCED_FIELD_METADATA[field].defaultValue}
      </span>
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
        <AdvancedFieldControl boolean controlId={name} field={advancedField}>
          <Checkbox
            id={name}
            aria-describedby={advancedFieldDescribedBy(name)}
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
  bounds: Readonly<{ max?: number; min?: number }>,
): string | null {
  if (value === null) return null;
  if (typeof value === 'string' && !/^-?(?:0|[1-9]\d*)$/u.test(value)) {
    return '请输入整数。';
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) return '请输入安全范围内的整数。';
  if (bounds.min !== undefined && parsed < bounds.min) {
    return `请输入不小于 ${bounds.min} 的整数。`;
  }
  if (bounds.max !== undefined && parsed > bounds.max) {
    return `请输入不大于 ${bounds.max} 的整数。`;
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
  const baseDescriptionId = advancedField ? advancedFieldDescribedBy(name) : undefined;
  const errorId = `${name}-error`;
  const [touched, setTouched] = useState(false);
  const error = touched ? draftNumberInputError(value, { min, max }) : null;
  const describedBy = [baseDescriptionId, error ? errorId : null]
    .filter((candidate): candidate is string => candidate !== null && candidate !== undefined)
    .join(' ') || undefined;

  const input = (
    <InputFeedback label={label} message={error} descriptionId={errorId}>
      <InputGroupInput
        id={name}
        aria-describedby={describedBy}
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
        <AdvancedFieldControl
          controlId={name}
          field={advancedField}
        >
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
  return (
    <Field className="c-entries-advanced-field">
      <AdvancedFieldCopy controlId={name} field={advancedField} label={label} />
      <AdvancedFieldControl controlId={name} field={advancedField}>
        <NativeSelect
          id={name}
          aria-describedby={advancedFieldDescribedBy(name)}
          value={value === null ? 'default' : String(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value === 'default' ? null : event.currentTarget.value === 'true')}
        >
          <NativeSelectOption value="default">跟随应用设置</NativeSelectOption>
          <NativeSelectOption value="true">开启</NativeSelectOption>
          <NativeSelectOption value="false">关闭</NativeSelectOption>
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
      <AdvancedFieldControl controlId={controlId} field={field}>
        <NativeSelect
          id={controlId}
          aria-describedby={advancedFieldDescribedBy(controlId)}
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
      <AdvancedFieldControl controlId={controlId} field={field}>
        <Input
          id={controlId}
          aria-describedby={advancedFieldDescribedBy(controlId)}
          value={value}
          maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </AdvancedFieldControl>
    </Field>
  );
}

const TRIGGER_LABELS: Readonly<Record<WorldbookTriggerV1, string>> = {
  normal: '普通生成',
  continue: '继续',
  impersonate: '扮演',
  swipe: '滑动重试',
  regenerate: '重新生成',
  quiet: '静默生成',
};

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

/** 各高级字段的运行时默认值(与 advanced-field-metadata 的展示文案保持一致)。 */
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
  description: string;
  extension: WorldbookExtensionsDraft;
  fields: readonly WorldbookAdvancedFieldKey[];
  title: string;
}>) {
  const modified = advancedModifiedCount(fields, extension);

  return (
    <details className="c-entries-advanced-group">
      <summary>
        <span className="c-entries-advanced-group__copy">
          <span className="c-entries-advanced-group__title">{title}</span>
          <span className="c-entries-advanced-group__description">{description}</span>
        </span>
        <span className={`c-entries-advanced__status${modified > 0 ? ' is-modified' : ''}`}>
          {modified > 0 ? `${modified} 项已调整` : '默认'}
        </span>
      </summary>
      <div className="c-entries-advanced-group__body">{children}</div>
    </details>
  );
}

export interface WorldbookFieldsProps {
  assets?: readonly WorkshopAuthoringAssetDescriptorV1[];
  content: WorldbookDraft;
  variant?: 'full' | 'single_character';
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
            <FieldLabel htmlFor={`${idPrefix}-keys`}>主要关键词</FieldLabel>
            <WorkshopHelpHint label="主要关键词" size="compact">命中任一主要关键词时激活。</WorkshopHelpHint>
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
            <FieldLabel htmlFor={`${idPrefix}-secondary-keys`}>次要关键词</FieldLabel>
            <WorkshopHelpHint label="次要关键词" size="compact">“选择性”开启时参与组合判断。</WorkshopHelpHint>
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
        <FieldLabel htmlFor={`${idPrefix}-comment`}>条目名称 / 备注</FieldLabel>
        <Input id={`${idPrefix}-comment`} value={content.comment} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={disabled} onChange={(event) => onChange({ ...content, comment: event.currentTarget.value })} />
      </Field> : null}
      <Field>
        <div className="c-entries-field-label-row c-entries-markdown__head">
          <FieldLabel id={`${idPrefix}-content-label`}>注入内容</FieldLabel>
          <MarkdownViewTabs
            label="注入内容视图"
            value={contentView}
            onChange={setContentView}
          />
        </div>
        {contentView === 'preview' ? (
          <AuthoringMarkdownPreview
            assets={assets}
            className="c-entries-markdown__preview"
            emptyClassName="c-entries-markdown__empty"
            emptyMessage="注入内容尚为空。"
            label="注入内容 Markdown 预览"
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
        <BooleanField name={`${idPrefix}-enabled`} label="启用条目" checked={content.enabled} disabled={disabled} onChange={(enabled) => onChange({ ...content, enabled })} />
        <BooleanField
          name={`${idPrefix}-constant`}
          label="始终激活"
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
        <BooleanField name={`${idPrefix}-selective`} label="选择性匹配" checked={content.selective} disabled={disabled} onChange={(selective) => onChange({ ...content, selective })} />
        <NumberField className="c-entries-fields__number" name={`${idPrefix}-order`} label="插入顺序" min={0} max={9999} value={content.insertion_order} disabled={disabled} onChange={(value) => onChange({ ...content, insertion_order: value })} />
        <NumberField className="c-entries-fields__number" name={`${idPrefix}-display-index`} label="显示序号" min={0} value={extension.display_index} disabled={disabled} onChange={(value) => setExtension('display_index', value)} />
        <Field className="c-entries-fields__position">
          <div className="c-entries-field-label-row">
            <FieldLabel htmlFor={`${idPrefix}-position`}>插入位置</FieldLabel>
            <WorkshopHelpHint label="插入位置" size="compact">选择这段内容在对话上下文中的插入位置。</WorkshopHelpHint>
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
                <SelectItem value="0">角色定义之前</SelectItem>
                <SelectItem value="1">角色定义之后</SelectItem>
                <SelectItem value="2">作者注释之前</SelectItem>
                <SelectItem value="3">作者注释之后</SelectItem>
                <SelectItem value="4">指定深度</SelectItem>
                <SelectItem value="5">示例消息之前</SelectItem>
                <SelectItem value="6">示例消息之后</SelectItem>
                <SelectItem value="7">指定出口</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>

      <details className="c-entries-advanced">
        <summary>
          <span className="c-entries-advanced__summary-copy">
            <span className="c-entries-advanced__title">高级设置</span>
            <span className="c-entries-advanced__description">大多数条目保持默认即可，需要精细控制时再调整。</span>
          </span>
          {advancedModified > 0 ? (
            <span className="c-entries-advanced__status is-modified">{advancedModified} 项已调整</span>
          ) : null}
        </summary>
        <div className="c-entries-advanced__body">
          <AdvancedSettingsGroup
            title="激活与递归"
            description="控制条目被发现、激活以及继续扫描的方式。"
            extension={extension}
            fields={ACTIVATION_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <BooleanField
                advancedField="useProbability"
                name={advancedId('useProbability')}
                label="随机激活"
                checked={extension.useProbability}
                disabled={disabled}
                onChange={(value) => setExtension('useProbability', value)}
              />
              <NumberField
                advancedField="probability"
                name={advancedId('probability')}
                label="激活概率（%）"
                min={0}
                max={100}
                value={extension.probability}
                disabled={disabled}
                onChange={(value) => setExtension('probability', value)}
              />
              <NumberField
                advancedField="depth"
                name={advancedId('depth')}
                label="指定位置的深度"
                min={0}
                max={9999}
                value={extension.depth}
                disabled={disabled}
                onChange={(value) => setExtension('depth', value)}
              />
              <NumberField
                advancedField="scanDepth"
                name={advancedId('scanDepth')}
                label="检查最近几条消息"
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
                label="不扫描本条目的内容"
                checked={extension.exclude_recursion}
                disabled={disabled}
                onChange={(value) => setExtension('exclude_recursion', value)}
              />
              <BooleanField
                advancedField="preventRecursion"
                name={advancedId('preventRecursion')}
                label="激活后停止继续扫描"
                checked={extension.prevent_recursion}
                disabled={disabled}
                onChange={(value) => setExtension('prevent_recursion', value)}
              />
              <AdvancedSelectField
                field="delayUntilRecursion"
                idPrefix={idPrefix}
                label="何时参与递归"
                value={delayMode}
                disabled={disabled}
                onChange={(value) => setExtension(
                  'delay_until_recursion',
                  value === 'count' ? 2 : value === 'true',
                )}
              >
                <NativeSelectOption value="false">立即参与</NativeSelectOption>
                <NativeSelectOption value="true">进入递归后参与</NativeSelectOption>
                <NativeSelectOption value="count">指定递归轮次</NativeSelectOption>
              </AdvancedSelectField>
              {delayMode === 'count' ? (
                <NumberField
                  advancedField="delayRecursionCount"
                  name={advancedId('delayRecursionCount')}
                  label="从第几轮递归开始"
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
            title="关键词匹配"
            description="调整关键词组合、文字匹配方式和条目分组。"
            extension={extension}
            fields={MATCHING_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <AdvancedSelectField
                field="selectiveLogic"
                idPrefix={idPrefix}
                label="关键词组合方式"
                value={String(extension.selectiveLogic)}
                disabled={disabled}
                onChange={(value) => setExtension('selectiveLogic', Number(value))}
              >
                <NativeSelectOption value="0">任一主要 + 任一次要</NativeSelectOption>
                <NativeSelectOption value="1">任一主要，且不同时命中全部次要</NativeSelectOption>
                <NativeSelectOption value="2">任一主要，且不命中任一次要</NativeSelectOption>
                <NativeSelectOption value="3">任一主要 + 全部次要</NativeSelectOption>
              </AdvancedSelectField>
              <NullableBooleanField
                advancedField="wholeWords"
                name={advancedId('wholeWords')}
                label="只匹配完整词语"
                value={extension.match_whole_words}
                disabled={disabled}
                onChange={(value) => setExtension('match_whole_words', value)}
              />
              <NullableBooleanField
                advancedField="caseSensitive"
                name={advancedId('caseSensitive')}
                label="区分英文大小写"
                value={extension.case_sensitive}
                disabled={disabled}
                onChange={(value) => setExtension('case_sensitive', value)}
              />
              <AdvancedTextField
                field="group"
                idPrefix={idPrefix}
                label="条目分组"
                value={extension.group}
                disabled={disabled}
                onChange={(value) => setExtension('group', value)}
              />
              <NumberField
                advancedField="groupWeight"
                name={advancedId('groupWeight')}
                label="组内优先权重"
                min={1}
                max={999999}
                value={extension.group_weight}
                disabled={disabled}
                onChange={(value) => setExtension('group_weight', value)}
              />
              <BooleanField
                advancedField="groupOverride"
                name={advancedId('groupOverride')}
                label="优先按顺序选择"
                checked={extension.group_override}
                disabled={disabled}
                onChange={(value) => setExtension('group_override', value)}
              />
              <BooleanField
                advancedField="groupScoring"
                name={advancedId('groupScoring')}
                label="按匹配程度选择"
                checked={extension.use_group_scoring}
                disabled={disabled}
                onChange={(value) => setExtension('use_group_scoring', value)}
              />
              <BooleanField
                advancedField="vectorized"
                name={advancedId('vectorized')}
                label="启用语义匹配"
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
            title="生效时机与注入方式"
            description="控制条目何时生效，以及以什么角色注入到哪里。"
            extension={extension}
            fields={TIMING_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <NumberField
                advancedField="sticky"
                name={advancedId('sticky')}
                label="激活后持续消息数"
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
                label="再次激活需等待的消息数"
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
                label="首次激活前需有消息数"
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
                label="以什么角色注入"
                value={String(extension.role)}
                disabled={disabled}
                onChange={(value) => setExtension('role', Number(value))}
              >
                <NativeSelectOption value="0">系统</NativeSelectOption>
                <NativeSelectOption value="1">用户</NativeSelectOption>
                <NativeSelectOption value="2">助手</NativeSelectOption>
              </AdvancedSelectField>
              <AdvancedTextField
                field="outlet"
                idPrefix={idPrefix}
                label="目标出口"
                value={extension.outlet_name}
                disabled={disabled}
                onChange={(value) => setExtension('outlet_name', value)}
              />
              <AdvancedTextField
                field="automation"
                idPrefix={idPrefix}
                label="关联的自动化规则"
                value={extension.automation_id}
                disabled={disabled}
                onChange={(value) => setExtension('automation_id', value)}
              />
              <BooleanField
                advancedField="ignoreBudget"
                name={advancedId('ignoreBudget')}
                label="不受上下文预算限制"
                checked={extension.ignore_budget}
                disabled={disabled}
                onChange={(value) => setExtension('ignore_budget', value)}
              />
            </div>
          </AdvancedSettingsGroup>
          <AdvancedSettingsGroup
            title="额外匹配内容"
            description="除对话消息外，还可以从角色卡的这些内容中查找关键词。"
            extension={extension}
            fields={SOURCE_ADVANCED_FIELDS}
          >
            <div className="c-entries-advanced-group__fields">
              <BooleanField advancedField="matchPersona" name={advancedId('matchPersona')} label="用户人设" checked={extension.match_persona_description} disabled={disabled} onChange={(value) => setExtension('match_persona_description', value)} />
              <BooleanField advancedField="matchCharacterDescription" name={advancedId('matchCharacterDescription')} label="角色描述" checked={extension.match_character_description} disabled={disabled} onChange={(value) => setExtension('match_character_description', value)} />
              <BooleanField advancedField="matchCharacterPersonality" name={advancedId('matchCharacterPersonality')} label="角色性格" checked={extension.match_character_personality} disabled={disabled} onChange={(value) => setExtension('match_character_personality', value)} />
              <BooleanField advancedField="matchCharacterDepth" name={advancedId('matchCharacterDepth')} label="角色深度提示" checked={extension.match_character_depth_prompt} disabled={disabled} onChange={(value) => setExtension('match_character_depth_prompt', value)} />
              <BooleanField advancedField="matchScenario" name={advancedId('matchScenario')} label="场景" checked={extension.match_scenario} disabled={disabled} onChange={(value) => setExtension('match_scenario', value)} />
              <BooleanField advancedField="matchNotes" name={advancedId('matchNotes')} label="作者注释" checked={extension.match_creator_notes} disabled={disabled} onChange={(value) => setExtension('match_creator_notes', value)} />
            </div>
          </AdvancedSettingsGroup>
          <AdvancedSettingsGroup
            title="触发限制"
            description="不勾选表示所有生成操作都能触发；勾选任意类型后，条目仅在勾选的生成操作中触发。"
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

const REGEX_PLACEMENTS = [
  [1, '用户输入'],
  [2, 'AI 输出'],
  [3, '快捷指令'],
  [5, '世界书'],
  [6, '推理内容'],
] as const;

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
  const findEditorRef = useRef<TextCodeEditorHandle>(null);
  const replaceEditorRef = useRef<TextCodeEditorHandle>(null);

  useEffect(() => {
    if (!textPosition) return;
    if (focusTargetId === `${idPrefix}-find`) findEditorRef.current?.focusAt(textPosition);
    if (focusTargetId === `${idPrefix}-replace`) replaceEditorRef.current?.focusAt(textPosition);
  }, [focusTargetId, idPrefix, textPosition]);

  return (
    <div className="c-entries-fields">
      <Field><FieldLabel htmlFor={`${idPrefix}-name`}>脚本名称</FieldLabel><Input id={`${idPrefix}-name`} value={content.scriptName} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={disabled} onChange={(event) => onChange({ ...content, scriptName: event.currentTarget.value })} /></Field>
      <Field>
        <FieldLabel id={`${idPrefix}-find-label`}>匹配表达式</FieldLabel>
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
        <FieldLabel id={`${idPrefix}-replace-label`}>替换文本</FieldLabel>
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
        <BooleanField name={`${idPrefix}-disabled`} label="停用脚本" checked={content.disabled} disabled={disabled} onChange={(value) => onChange({ ...content, disabled: value })} />
        <BooleanField name={`${idPrefix}-run-edit`} label="编辑时执行" checked={content.runOnEdit} disabled={disabled} onChange={(value) => onChange({ ...content, runOnEdit: value })} />
        <BooleanField name={`${idPrefix}-markdown`} label="仅 Markdown" checked={content.markdownOnly} disabled={disabled} onChange={(value) => onChange({ ...content, markdownOnly: value })} />
        <BooleanField name={`${idPrefix}-prompt`} label="仅 Prompt" checked={content.promptOnly} disabled={disabled} onChange={(value) => onChange({ ...content, promptOnly: value })} />
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-substitute`}>宏替换模式</FieldLabel>
          <NativeSelect id={`${idPrefix}-substitute`} value={String(content.substituteRegex)} disabled={disabled} onChange={(event) => onChange({ ...content, substituteRegex: Number(event.currentTarget.value) })}>
            <NativeSelectOption value="0">不替换</NativeSelectOption><NativeSelectOption value="1">替换原始文本</NativeSelectOption><NativeSelectOption value="2">替换匹配结果</NativeSelectOption>
          </NativeSelect>
        </Field>
        <NumberField name={`${idPrefix}-min-depth`} label="最小深度" min={-1} max={9999} value={content.minDepth} disabled={disabled} onChange={(value) => onChange({ ...content, minDepth: value })} onClear={() => onChange({ ...content, minDepth: null })} />
        <NumberField name={`${idPrefix}-max-depth`} label="最大深度" min={0} max={9999} value={content.maxDepth} disabled={disabled} onChange={(value) => onChange({ ...content, maxDepth: value })} onClear={() => onChange({ ...content, maxDepth: null })} />
      </div>
      <Field>
        <FieldLabel>应用位置</FieldLabel>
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
        <FieldLabel htmlFor={`${idPrefix}-trim`}>移除字符串</FieldLabel>
        <Textarea id={`${idPrefix}-trim`} value={content.trimStrings.join('\n')} disabled={disabled} placeholder="每行一个字符串" onChange={(event) => onChange({ ...content, trimStrings: event.currentTarget.value.split('\n') })} />
      </Field>
    </div>
  );
}
