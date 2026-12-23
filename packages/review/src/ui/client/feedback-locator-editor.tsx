'use client';
import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import { MAX_REVIEW_FEEDBACK_MESSAGE_CHARS } from '@daoyuan/review/domain';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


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
  const translateCopy = useTranslations(messages);
  const areaLabels = Object.freeze({
  package: translateCopy("arealabels.basicInformation"),
  entries: translateCopy("arealabels.contentEntries"),
  assets: translateCopy("arealabels.imageAsset"),
  styles: translateCopy("feedbacklocatoreditor.cssFile"),
  relations: translateCopy("arealabels.dependenciesAndConflicts"),
  readme: 'README',
  version: translateCopy("arealabels.versionsAndSubmission"),
} satisfies Record<FeedbackLocatorArea, string>);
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
        <h5 className="c-review-feedback__title">{translateCopy("feedbacklocatoreditor.locationIssue")}</h5>
        <Button
          aria-label={removeButtonLabel}
          onClick={onRemove}
          ref={removeButtonRef}
          size="sm"
          type="button"
          variant="destructive"
        >
          {translateCopy("feedbacklocatoreditor.remove")}</Button>
      </div>

      <div className="c-review-field-grid">
        <Field>
          <FieldLabel htmlFor={`${prefix}-area`}>{translateCopy("feedbacklocatoreditor.area")}</FieldLabel>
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
            <FieldLabel htmlFor={`${prefix}-relation`}>{translateCopy("feedbacklocatoreditor.relationType")}</FieldLabel>
            <NativeSelect
              className="c-review-full-width"
              id={`${prefix}-relation`}
              onChange={(event) => {
                const relation = event.currentTarget.value as WorkshopRelationKind;
                update({
                  relation,
                  targetId: options.relations[relation][0]?.id ?? '',
                });
              }}
              value={feedback.relation}
            >
              {options.relations.dependency.length > 0 ? (
                <NativeSelectOption value="dependency">{translateCopy("relationchangerow.dependency")}</NativeSelectOption>
              ) : null}
              {options.relations.conflict.length > 0 ? (
                <NativeSelectOption value="conflict">{translateCopy("relationchangerow.conflict")}</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </Field>
        ) : null}
      </div>

      {feedback.area === 'entries' ? (
        <Field>
          <FieldLabel htmlFor={`${prefix}-entry`}>{translateCopy("reviewsubmissionmodal.entry")}</FieldLabel>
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
          <FieldLabel htmlFor={`${prefix}-asset`}>{translateCopy("feedbacklocatoreditor.assets")}</FieldLabel>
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
          <FieldLabel htmlFor={`${prefix}-target`}>{translateCopy("feedbacklocatoreditor.submittedRelationTarget")}</FieldLabel>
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
          <FieldLabel htmlFor={`${prefix}-style`}>{translateCopy("feedbacklocatoreditor.cssFile")}</FieldLabel>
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
        <FieldLabel htmlFor={`${prefix}-message`}>{translateCopy("feedbacklocatoreditor.issueDescription")}</FieldLabel>
        <Textarea
          id={`${prefix}-message`}
          {...codePointLimit(MAX_REVIEW_FEEDBACK_MESSAGE_CHARS)}
          onChange={(event) => update({ message: event.currentTarget.value })}
          required
          value={feedback.message}
        />
      </Field>

      {hasPreciseLocation ? (
        <details className="c-disclosure c-review-locator-details">
          <summary>{translateCopy("feedbacklocatoreditor.preciseLocationOptional")}</summary>
          <div className="c-disclosure__body">
            {pointerAreas.has(feedback.area) ? (
              <Field>
                <FieldLabel htmlFor={`${prefix}-pointer`}>{translateCopy("feedbacklocatoreditor.fieldPath")}</FieldLabel>
                <Input
                  className="c-mono"
                  id={`${prefix}-pointer`}
                  onChange={(event) => update({ pointer: event.currentTarget.value })}
                  placeholder="/summary"
                  value={feedback.pointer}
                />
                <FieldDescription>{translateCopy("feedbacklocatoreditor.enterASpecificFieldStartingWithLeaveBlankFor")}</FieldDescription>
              </Field>
            ) : null}

            {textPositionAreas.has(feedback.area) ? (
              <fieldset>
                <legend>{translateCopy("feedbacklocatoreditor.textPositionCompleteAllFourFields")}</legend>
                <div className="c-review-field-grid">
                  {([
                    ['startLine', translateCopy("feedbacklocatoreditor.startLine")],
                    ['startColumn', translateCopy("feedbacklocatoreditor.startColumn")],
                    ['endLine', translateCopy("feedbacklocatoreditor.endLine")],
                    ['endColumn', translateCopy("feedbacklocatoreditor.endColumn")],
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
