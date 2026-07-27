'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldDescription,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import { Textarea } from '@daoyuan/ui/textarea';
import type { Ref } from 'react';

import type {
  FeedbackDraft,
  FeedbackLocatorArea,
  ReviewLocatorOptions,
} from './commands';

type FeedbackLocatorEditorProps = Readonly<{
  feedback: FeedbackDraft;
  options: ReviewLocatorOptions;
  onChange: (feedback: FeedbackDraft) => void;
  onRemove: () => void;
  removeButtonLabel: string;
  removeButtonRef: Ref<HTMLButtonElement>;
}>;

const areaLabels = Object.freeze({
  package: '基本信息',
  entries: '内容条目',
  assets: '图片资源',
  styles: 'CSS 文件',
  relations: '依赖与冲突',
  readme: 'README',
  version: '版本与提交',
} satisfies Record<FeedbackLocatorArea, string>);

const textPositionAreas = new Set<FeedbackLocatorArea>([
  'entries',
  'styles',
  'readme',
]);
const pointerAreas = new Set<FeedbackLocatorArea>([
  'package',
  'version',
  'relations',
  'entries',
  'assets',
]);

export function FeedbackLocatorEditor({
  feedback,
  options,
  onChange,
  onRemove,
  removeButtonLabel,
  removeButtonRef,
}: FeedbackLocatorEditorProps) {
  const prefix = `review-feedback-${feedback.key}`;
  const relationTargets = options.relations[feedback.relation];
  const selectableAreas = (Object.keys(areaLabels) as FeedbackLocatorArea[])
    .filter((area) => (
      (area !== 'assets' || options.assets.length > 0)
      && (area !== 'styles' || options.styles.length > 0)
    ));
  const hasPreciseLocation = pointerAreas.has(feedback.area)
    || textPositionAreas.has(feedback.area);

  function update(patch: Partial<FeedbackDraft>): void {
    onChange(Object.freeze({ ...feedback, ...patch }));
  }

  function changeArea(area: FeedbackLocatorArea): void {
    const relation = options.relations.dependency.length > 0
      ? 'dependency' as const
      : 'conflict' as const;
    const targetId = area === 'entries'
      ? options.entries[0]?.id ?? ''
      : area === 'assets'
        ? options.assets[0]?.id ?? ''
        : area === 'relations'
          ? options.relations[relation][0]?.id ?? ''
        : '';
    update({
      area,
      relation,
      targetId,
      path: area === 'styles' ? options.styles[0] ?? '' : '',
      pointer: '',
      startLine: '',
      startColumn: '',
      endLine: '',
      endColumn: '',
    });
  }

  return (
    <li className="c-review-feedback">
      <div className="c-review-feedback__head">
        <h5 className="c-review-feedback__title">定位问题</h5>
        <Button
          aria-label={removeButtonLabel}
          onClick={onRemove}
          ref={removeButtonRef}
          size="sm"
          type="button"
          variant="destructive"
        >
          移除
        </Button>
      </div>

      <div className="c-review-field-grid">
        <Field>
          <FieldLabel htmlFor={`${prefix}-area`}>区域</FieldLabel>
          <NativeSelect
            className="c-review-full-width"
            id={`${prefix}-area`}
            onChange={(event) => changeArea(event.currentTarget.value as FeedbackLocatorArea)}
            value={feedback.area}
          >
            {selectableAreas.map((area) => (
              <NativeSelectOption key={area} value={area}>{areaLabels[area]}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>

        {feedback.area === 'relations' ? (
          <Field>
            <FieldLabel htmlFor={`${prefix}-relation`}>关系类型</FieldLabel>
            <NativeSelect
              className="c-review-full-width"
              id={`${prefix}-relation`}
              onChange={(event) => {
                const relation = event.currentTarget.value as 'dependency' | 'conflict';
                update({
                  relation,
                  targetId: options.relations[relation][0]?.id ?? '',
                });
              }}
              value={feedback.relation}
            >
              {options.relations.dependency.length > 0 ? (
                <NativeSelectOption value="dependency">依赖</NativeSelectOption>
              ) : null}
              {options.relations.conflict.length > 0 ? (
                <NativeSelectOption value="conflict">冲突</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </Field>
        ) : null}
      </div>

      {feedback.area === 'entries' ? (
        <Field>
          <FieldLabel htmlFor={`${prefix}-entry`}>条目</FieldLabel>
          <NativeSelect
            className="c-review-full-width"
            id={`${prefix}-entry`}
            onChange={(event) => update({ targetId: event.currentTarget.value })}
            required
            value={feedback.targetId}
          >
            {options.entries.map((entry) => (
              <NativeSelectOption key={entry.id} value={entry.id}>{entry.label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : null}

      {feedback.area === 'assets' ? (
        <Field>
          <FieldLabel htmlFor={`${prefix}-asset`}>资源</FieldLabel>
          <NativeSelect
            className="c-review-full-width"
            id={`${prefix}-asset`}
            onChange={(event) => update({ targetId: event.currentTarget.value })}
            required
            value={feedback.targetId}
          >
            {options.assets.map((asset) => (
              <NativeSelectOption key={asset.id} value={asset.id}>{asset.label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : null}

      {feedback.area === 'relations' ? (
        <Field>
          <FieldLabel htmlFor={`${prefix}-target`}>提交中的关系目标</FieldLabel>
          <NativeSelect
            className="c-review-full-width"
            id={`${prefix}-target`}
            onChange={(event) => update({ targetId: event.currentTarget.value })}
            required
            value={feedback.targetId}
          >
            {relationTargets.map((target) => (
              <NativeSelectOption key={target.id} value={target.id}>
                {target.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : null}

      {feedback.area === 'styles' ? (
        <Field>
          <FieldLabel htmlFor={`${prefix}-style`}>CSS 文件</FieldLabel>
          <NativeSelect
            className="c-review-full-width"
            id={`${prefix}-style`}
            onChange={(event) => update({ path: event.currentTarget.value })}
            required
            value={feedback.path}
          >
            {options.styles.map((path) => (
              <NativeSelectOption key={path} value={path}>{path}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : null}

      <Field>
        <FieldLabel htmlFor={`${prefix}-message`}>问题说明</FieldLabel>
        <Textarea
          id={`${prefix}-message`}
          maxLength={1_000}
          onChange={(event) => update({ message: event.currentTarget.value })}
          required
          value={feedback.message}
        />
      </Field>

      {hasPreciseLocation ? (
        <details className="c-review-details">
          <summary>精确定位(可选)</summary>
          <div className="c-review-details__body">
            {pointerAreas.has(feedback.area) ? (
              <Field>
                <FieldLabel htmlFor={`${prefix}-pointer`}>字段 JSON Pointer</FieldLabel>
                <Input
                  className="c-mono"
                  id={`${prefix}-pointer`}
                  onChange={(event) => update({ pointer: event.currentTarget.value })}
                  placeholder="/summary"
                  value={feedback.pointer}
                />
                <FieldDescription>使用 / 开头的字段路径;留空表示整个目标。</FieldDescription>
              </Field>
            ) : null}

            {textPositionAreas.has(feedback.area) ? (
              <fieldset>
                <legend>文本位置(填写时四项必须完整)</legend>
                <div className="c-review-field-grid">
                  {([
                    ['startLine', '起始行'],
                    ['startColumn', '起始列'],
                    ['endLine', '结束行'],
                    ['endColumn', '结束列'],
                  ] as const).map(([field, label]) => (
                    <Field key={field}>
                      <FieldLabel htmlFor={`${prefix}-${field}`}>{label}</FieldLabel>
                      <Input
                        id={`${prefix}-${field}`}
                        inputMode="numeric"
                        min={1}
                        onChange={(event) => update({ [field]: event.currentTarget.value })}
                        pattern="[1-9][0-9]*"
                        type="number"
                        value={feedback[field]}
                      />
                    </Field>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
        </details>
      ) : null}
    </li>
  );
}
