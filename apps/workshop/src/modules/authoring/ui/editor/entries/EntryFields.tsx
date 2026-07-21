'use client';

import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Textarea } from '@daoyuan/ui/textarea';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { EditorTextPosition } from '@/modules/authoring/domain';

import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  type DraftEntryV1,
  type WorldbookTriggerV1,
} from '@/modules/content/domain';

import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '../../components/text-code-editor';
import {
  WORLDBOOK_ADVANCED_FIELD_METADATA,
  worldbookAdvancedControlId,
  type WorldbookAdvancedFieldKey,
} from './advanced-field-metadata';
import { KeywordChips } from './KeywordChips';

import './entries.css';

type WorldbookDraft = Extract<DraftEntryV1, { type: 'worldbook' }>['content'];
type WorldbookExtensionsDraft = WorldbookDraft['extensions'];
type RegexDraft = Extract<DraftEntryV1, { type: 'regex' }>['content'];

function AdvancedFieldDescription({ controlId, field }: Readonly<{
  controlId: string;
  field: WorldbookAdvancedFieldKey;
}>) {
  const metadata = WORLDBOOK_ADVANCED_FIELD_METADATA[field];

  return (
    <FieldDescription id={`${controlId}-description`} className="c-entries-field-meta">
      <span>{metadata.meaning}</span>
      <span className="c-entries-field-meta__facts">
        <span><strong>默认：</strong>{metadata.defaultValue}</span>
        <span><strong>有效范围：</strong>{metadata.validRange}</span>
      </span>
    </FieldDescription>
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
        <div className="c-entries-advanced-field__control">
          <FieldLabel htmlFor={name}>{label}</FieldLabel>
          <Checkbox
            id={name}
            aria-describedby={`${name}-description`}
            checked={checked}
            disabled={disabled}
            onCheckedChange={(value) => onChange(value === true)}
          />
        </div>
        <AdvancedFieldDescription controlId={name} field={advancedField} />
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
function NumberField({ advancedField, description, disabled, label, max, min, name, onChange, onClear, value }: Readonly<{
  advancedField?: WorldbookAdvancedFieldKey;
  description?: string;
  disabled: boolean;
  label: string;
  max?: number;
  min?: number;
  name: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  value: number | string | null;
}>) {
  const baseDescriptionId = advancedField || description ? `${name}-description` : undefined;
  const errorId = `${name}-error`;
  const [touched, setTouched] = useState(false);
  const error = touched ? draftNumberInputError(value, { min, max }) : null;
  const describedBy = [baseDescriptionId, error ? errorId : null]
    .filter((candidate): candidate is string => candidate !== null && candidate !== undefined)
    .join(' ') || undefined;

  return (
    <Field
      className={advancedField ? 'c-entries-advanced-field' : undefined}
      data-invalid={error ? true : undefined}
    >
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input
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
      {advancedField ? <AdvancedFieldDescription controlId={name} field={advancedField} /> : null}
      {!advancedField && description ? <FieldDescription id={baseDescriptionId}>{description}</FieldDescription> : null}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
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
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <NativeSelect
        id={name}
        aria-describedby={`${name}-description`}
        value={value === null ? 'default' : String(value)}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value === 'default' ? null : event.currentTarget.value === 'true')}
      >
        <NativeSelectOption value="default">沿用运行时默认</NativeSelectOption>
        <NativeSelectOption value="true">是</NativeSelectOption>
        <NativeSelectOption value="false">否</NativeSelectOption>
      </NativeSelect>
      <AdvancedFieldDescription controlId={name} field={advancedField} />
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
      <FieldLabel htmlFor={controlId}>{label}</FieldLabel>
      <NativeSelect
        id={controlId}
        aria-describedby={`${controlId}-description`}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {children}
      </NativeSelect>
      <AdvancedFieldDescription controlId={controlId} field={field} />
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
      <FieldLabel htmlFor={controlId}>{label}</FieldLabel>
      <Input
        id={controlId}
        aria-describedby={`${controlId}-description`}
        value={value}
        maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <AdvancedFieldDescription controlId={controlId} field={field} />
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
  excludeRecursion: false,
  preventRecursion: false,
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

function AdvancedGroupHeading({ extension, fields, title }: Readonly<{
  extension: WorldbookExtensionsDraft;
  fields: readonly WorldbookAdvancedFieldKey[];
  title: string;
}>) {
  const modified = advancedModifiedCount(fields, extension);

  return (
    <h4 className="c-entries-advanced__heading">
      <span>{title}</span>
      {modified > 0 ? (
        <span className="c-entries-advanced__modified">已修改 {modified} 项</span>
      ) : null}
    </h4>
  );
}

export interface WorldbookFieldsProps {
  content: WorldbookDraft;
  disabled: boolean;
  focusTargetId?: string | null;
  idPrefix: string;
  onChange: (content: WorldbookDraft) => void;
  textPosition?: EditorTextPosition | null;
}

export function WorldbookFields({
  content,
  disabled,
  focusTargetId = null,
  idPrefix,
  onChange,
  textPosition = null,
}: WorldbookFieldsProps) {
  const contentEditorRef = useRef<TextCodeEditorHandle>(null);
  const extension = content.extensions;
  const setExtension = <Key extends keyof typeof extension>(key: Key, value: (typeof extension)[Key]) => {
    onChange({ ...content, extensions: { ...extension, [key]: value } });
  };
  const delayMode = typeof extension.delay_until_recursion === 'boolean'
    ? String(extension.delay_until_recursion)
    : 'count';
  const advancedId = (field: WorldbookAdvancedFieldKey) => (
    worldbookAdvancedControlId(idPrefix, field)
  );

  useEffect(() => {
    if (focusTargetId === `${idPrefix}-content` && textPosition) {
      contentEditorRef.current?.focusAt(textPosition);
    }
  }, [focusTargetId, idPrefix, textPosition]);

  return (
    <div className="c-entries-fields">
      <div className="c-entries-fields__grid">
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-keys`}>主要关键词</FieldLabel>
          <KeywordChips
            id={`${idPrefix}-keys`}
            values={content.keys}
            disabled={disabled}
            onChange={(keys) => onChange({ ...content, keys: [...keys] })}
          />
          <FieldDescription>命中任一主要关键词时激活。</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-secondary-keys`}>次要关键词</FieldLabel>
          <KeywordChips
            id={`${idPrefix}-secondary-keys`}
            values={content.secondary_keys}
            disabled={disabled}
            onChange={(secondary_keys) => onChange({ ...content, secondary_keys: [...secondary_keys] })}
          />
          <FieldDescription>“选择性”开启时参与组合判断。</FieldDescription>
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-comment`}>条目名称 / 备注</FieldLabel>
        <Input id={`${idPrefix}-comment`} value={content.comment} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={disabled} onChange={(event) => onChange({ ...content, comment: event.currentTarget.value })} />
      </Field>
      <Field>
        <FieldLabel id={`${idPrefix}-content-label`}>注入内容</FieldLabel>
        <TextCodeEditor
          ref={contentEditorRef}
          id={`${idPrefix}-content`}
          className="c-entries-fields__long-text"
          value={content.content}
          disabled={disabled}
          language="text"
          aria-labelledby={`${idPrefix}-content-label`}
          onChange={(value) => onChange({ ...content, content: value })}
        />
      </Field>
      <div className="c-entries-fields__grid c-entries-fields__grid--compact">
        <BooleanField name={`${idPrefix}-enabled`} label="启用条目" checked={content.enabled} disabled={disabled} onChange={(enabled) => onChange({ ...content, enabled })} />
        <BooleanField name={`${idPrefix}-constant`} label="始终激活" checked={content.constant} disabled={disabled} onChange={(constant) => onChange({ ...content, constant })} />
        <BooleanField name={`${idPrefix}-selective`} label="选择性匹配" checked={content.selective} disabled={disabled} onChange={(selective) => onChange({ ...content, selective })} />
        <NumberField name={`${idPrefix}-order`} label="插入顺序" min={0} max={9999} value={content.insertion_order} disabled={disabled} onChange={(value) => onChange({ ...content, insertion_order: value })} />
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-position`}>插入位置</FieldLabel>
          <NativeSelect
            id={`${idPrefix}-position`}
            value={String(extension.position)}
            disabled={disabled}
            onChange={(event) => {
              const position = Number(event.currentTarget.value);
              onChange({
                ...content,
                position: position === 0 ? 'before_char' : 'after_char',
                extensions: { ...extension, position },
              });
            }}
          >
            <NativeSelectOption value="0">角色定义之前</NativeSelectOption>
            <NativeSelectOption value="1">角色定义之后</NativeSelectOption>
            <NativeSelectOption value="2">作者注释之前</NativeSelectOption>
            <NativeSelectOption value="3">作者注释之后</NativeSelectOption>
            <NativeSelectOption value="4">指定深度</NativeSelectOption>
            <NativeSelectOption value="5">示例消息之前</NativeSelectOption>
            <NativeSelectOption value="6">示例消息之后</NativeSelectOption>
            <NativeSelectOption value="7">指定出口</NativeSelectOption>
          </NativeSelect>
          <FieldDescription>兼容字段 position 由此自动派生，不另设写入口。</FieldDescription>
        </Field>
        <NumberField name={`${idPrefix}-display-index`} label="显示序号" min={0} value={extension.display_index} disabled={disabled} onChange={(value) => setExtension('display_index', value)} />
      </div>

      <details className="c-entries-advanced">
        <summary>高级设置</summary>
        <div className="c-entries-advanced__body">
          <section>
            <AdvancedGroupHeading
              title="概率、扫描与递归"
              extension={extension}
              fields={['useProbability', 'probability', 'depth', 'scanDepth', 'excludeRecursion', 'preventRecursion', 'delayUntilRecursion', 'delayRecursionCount']}
            />
            <div className="c-entries-fields__grid c-entries-fields__grid--compact">
              <BooleanField
                advancedField="useProbability"
                name={advancedId('useProbability')}
                label="使用激活概率"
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
                label="插入深度"
                min={0}
                max={9999}
                value={extension.depth}
                disabled={disabled}
                onChange={(value) => setExtension('depth', value)}
              />
              <NumberField
                advancedField="scanDepth"
                name={advancedId('scanDepth')}
                label="扫描深度"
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
                label="排除递归扫描"
                checked={extension.exclude_recursion}
                disabled={disabled}
                onChange={(value) => setExtension('exclude_recursion', value)}
              />
              <BooleanField
                advancedField="preventRecursion"
                name={advancedId('preventRecursion')}
                label="阻止递归触发"
                checked={extension.prevent_recursion}
                disabled={disabled}
                onChange={(value) => setExtension('prevent_recursion', value)}
              />
              <AdvancedSelectField
                field="delayUntilRecursion"
                idPrefix={idPrefix}
                label="递归延迟"
                value={delayMode}
                disabled={disabled}
                onChange={(value) => setExtension(
                  'delay_until_recursion',
                  value === 'count' ? 2 : value === 'true',
                )}
              >
                <NativeSelectOption value="false">不延迟</NativeSelectOption>
                <NativeSelectOption value="true">延迟到递归</NativeSelectOption>
                <NativeSelectOption value="count">指定递归次数</NativeSelectOption>
              </AdvancedSelectField>
              {delayMode === 'count' ? (
                <NumberField
                  advancedField="delayRecursionCount"
                  name={advancedId('delayRecursionCount')}
                  label="递归次数"
                  min={2}
                  value={typeof extension.delay_until_recursion === 'boolean'
                    ? 2
                    : extension.delay_until_recursion}
                  disabled={disabled}
                  onChange={(value) => setExtension('delay_until_recursion', value)}
                />
              ) : null}
            </div>
          </section>
          <section>
            <AdvancedGroupHeading
              title="匹配逻辑与分组"
              extension={extension}
              fields={['selectiveLogic', 'wholeWords', 'caseSensitive', 'group', 'groupWeight', 'groupOverride', 'groupScoring', 'vectorized']}
            />
            <div className="c-entries-fields__grid c-entries-fields__grid--compact">
              <AdvancedSelectField
                field="selectiveLogic"
                idPrefix={idPrefix}
                label="选择性逻辑"
                value={String(extension.selectiveLogic)}
                disabled={disabled}
                onChange={(value) => setExtension('selectiveLogic', Number(value))}
              >
                <NativeSelectOption value="0">任一主要 + 任一次要</NativeSelectOption>
                <NativeSelectOption value="1">任一主要 + 全部次要</NativeSelectOption>
                <NativeSelectOption value="2">任一主要且排除次要</NativeSelectOption>
                <NativeSelectOption value="3">全部主要 + 任一次要</NativeSelectOption>
              </AdvancedSelectField>
              <NullableBooleanField
                advancedField="wholeWords"
                name={advancedId('wholeWords')}
                label="整词匹配"
                value={extension.match_whole_words}
                disabled={disabled}
                onChange={(value) => setExtension('match_whole_words', value)}
              />
              <NullableBooleanField
                advancedField="caseSensitive"
                name={advancedId('caseSensitive')}
                label="区分大小写"
                value={extension.case_sensitive}
                disabled={disabled}
                onChange={(value) => setExtension('case_sensitive', value)}
              />
              <AdvancedTextField
                field="group"
                idPrefix={idPrefix}
                label="分组名称"
                value={extension.group}
                disabled={disabled}
                onChange={(value) => setExtension('group', value)}
              />
              <NumberField
                advancedField="groupWeight"
                name={advancedId('groupWeight')}
                label="分组权重"
                min={1}
                max={999999}
                value={extension.group_weight}
                disabled={disabled}
                onChange={(value) => setExtension('group_weight', value)}
              />
              <BooleanField
                advancedField="groupOverride"
                name={advancedId('groupOverride')}
                label="覆盖分组"
                checked={extension.group_override}
                disabled={disabled}
                onChange={(value) => setExtension('group_override', value)}
              />
              <BooleanField
                advancedField="groupScoring"
                name={advancedId('groupScoring')}
                label="使用分组评分"
                checked={extension.use_group_scoring}
                disabled={disabled}
                onChange={(value) => setExtension('use_group_scoring', value)}
              />
              <BooleanField
                advancedField="vectorized"
                name={advancedId('vectorized')}
                label="向量匹配"
                checked={extension.vectorized}
                disabled={disabled}
                onChange={(value) => setExtension('vectorized', value)}
              />
            </div>
          </section>
          <section>
            <AdvancedGroupHeading
              title="时效、角色与出口"
              extension={extension}
              fields={['sticky', 'cooldown', 'delay', 'role', 'outlet', 'automation', 'ignoreBudget']}
            />
            <div className="c-entries-fields__grid c-entries-fields__grid--compact">
              <NumberField
                advancedField="sticky"
                name={advancedId('sticky')}
                label="粘滞轮数"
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
                label="冷却轮数"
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
                label="延迟轮数"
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
                label="注入角色"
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
                label="出口名称"
                value={extension.outlet_name}
                disabled={disabled}
                onChange={(value) => setExtension('outlet_name', value)}
              />
              <AdvancedTextField
                field="automation"
                idPrefix={idPrefix}
                label="自动化 ID"
                value={extension.automation_id}
                disabled={disabled}
                onChange={(value) => setExtension('automation_id', value)}
              />
              <BooleanField
                advancedField="ignoreBudget"
                name={advancedId('ignoreBudget')}
                label="忽略预算"
                checked={extension.ignore_budget}
                disabled={disabled}
                onChange={(value) => setExtension('ignore_budget', value)}
              />
            </div>
          </section>
          <section>
            <AdvancedGroupHeading
              title="匹配来源"
              extension={extension}
              fields={['matchPersona', 'matchCharacterDescription', 'matchCharacterPersonality', 'matchCharacterDepth', 'matchScenario', 'matchNotes']}
            />
            <div className="c-entries-fields__grid c-entries-fields__grid--compact">
              <BooleanField advancedField="matchPersona" name={advancedId('matchPersona')} label="用户人设" checked={extension.match_persona_description} disabled={disabled} onChange={(value) => setExtension('match_persona_description', value)} />
              <BooleanField advancedField="matchCharacterDescription" name={advancedId('matchCharacterDescription')} label="角色描述" checked={extension.match_character_description} disabled={disabled} onChange={(value) => setExtension('match_character_description', value)} />
              <BooleanField advancedField="matchCharacterPersonality" name={advancedId('matchCharacterPersonality')} label="角色性格" checked={extension.match_character_personality} disabled={disabled} onChange={(value) => setExtension('match_character_personality', value)} />
              <BooleanField advancedField="matchCharacterDepth" name={advancedId('matchCharacterDepth')} label="角色深度提示" checked={extension.match_character_depth_prompt} disabled={disabled} onChange={(value) => setExtension('match_character_depth_prompt', value)} />
              <BooleanField advancedField="matchScenario" name={advancedId('matchScenario')} label="场景" checked={extension.match_scenario} disabled={disabled} onChange={(value) => setExtension('match_scenario', value)} />
              <BooleanField advancedField="matchNotes" name={advancedId('matchNotes')} label="作者注释" checked={extension.match_creator_notes} disabled={disabled} onChange={(value) => setExtension('match_creator_notes', value)} />
            </div>
          </section>
          <section>
            <AdvancedGroupHeading
              title="触发事件"
              extension={extension}
              fields={['triggerNormal', 'triggerContinue', 'triggerImpersonate', 'triggerSwipe', 'triggerRegenerate', 'triggerQuiet']}
            />
            <div className="c-entries-trigger-grid">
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
          </section>
        </div>
      </details>
      <p className="c-entries-platform-field">平台本地序号：{content.id} · use_regex 固定开启</p>
    </div>
  );
}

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
      <p className="c-entries-platform-field">Regex UUID：<code>{content.id}</code>（平台生成，只读）</p>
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
