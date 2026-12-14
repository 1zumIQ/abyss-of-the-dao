'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Field, FieldLabel } from '@daoyuan/ui/field';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput, InputGroupTextarea } from '@daoyuan/ui/input-group';
import { useEffect, useMemo, useState } from 'react';

import {
  WORKSHOP_EDITOR_BASIC_MAX_BYTES,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringEditorBasicV1,
  type WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';
import {
  type WorkshopAuthoringBasicValueV1,
} from '@daoyuan/editor/domain/basic-value';
import {
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  packageSummarySchema,
  packageTitleSchema,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@daoyuan/domain/mod-content/primitives';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { getBasicSection, saveBasicSection } from '../../api/basic';
import { presentDraftSaveMessage } from '../../failures';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { basicFieldIdForPointer, focusEditorElement } from '../navigation';
import { PackageCoverControl } from './PackageCoverControl';
import { PackageTagSelector } from './PackageTagSelector';


function byteLength(value: WorkshopAuthoringBasicValueV1): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

export interface BasicInformationFormProps {
  initial: WorkshopAuthoringEditorBasicV1;
  initialAssets: WorkshopAuthoringAssetsReadModelV1;
  editable: boolean;
  variant?: WorkshopAuthoringMode;
  focusPointer?: string | null;
}

export function BasicInformationForm({
  editable,
  variant = 'full',
  focusPointer = null,
  initial,
  initialAssets,
}: BasicInformationFormProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [touched, setTouched] = useState<
    ReadonlySet<keyof WorkshopAuthoringBasicValueV1>
  >(new Set());
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getBasicSection(initial.draftId));
      return {
        revision: loaded.revision,
        value: {
          version: loaded.version,
          displayName: loaded.displayName,
          summary: loaded.summary,
          tags: loaded.tags,
        },
      };
    })),
    save: (value: WorkshopAuthoringBasicValueV1, expectedRevision: number) => (
      saveBasicSection(initial.draftId, expectedRevision, value)
    ),
  }), [initial.draftId]);
  const controller = useDraftSection<WorkshopAuthoringBasicValueV1>('basic', {
    revision: initial.revision,
    value: {
      version: initial.version,
      displayName: initial.displayName,
      summary: initial.summary,
      tags: initial.tags,
    },
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'basic',
    target: { kind: 'basic', label: translateCopy("basicinformationform.basicInformation") },
    valueSchema: workshopDraftWebMcpValueSchemas.basic,
    editable,
  });
  const value = controller.snapshot.value;
  const versionResult = packageVersionSchema.safeParse(value.version);
  const displayNameResult = packageTitleSchema.safeParse(value.displayName);
  const summaryResult = packageSummarySchema.safeParse(value.summary);
  const tagsResult = workshopPackageTagsSchema.safeParse(value.tags);
  const bytes = byteLength(value);
  const bytesExceeded = bytes > WORKSHOP_EDITOR_BASIC_MAX_BYTES;
  const versionIssues = useAuthoringFieldIssues({
    area: ['package', 'version'],
    pointer: '/version',
  });
  const displayNameIssues = useAuthoringFieldIssues({
    area: 'package',
    pointer: '/displayName',
  });
  const summaryIssues = useAuthoringFieldIssues({
    area: 'package',
    pointer: '/summary',
  });
  const tagIssues = useAuthoringFieldIssues({
    area: 'package',
    pointer: '/tags',
  });
  // Show validation errors on blur while allowing autosave to continue.
  const versionError = versionIssues[0]?.message
    ?? (touched.has('version') && !versionResult.success ? translateCopy("basicinformationform.enterAThreePartVersionNumberWithoutAPrefix") : null);
  const displayNameError = displayNameIssues[0]?.message
    ?? (touched.has('displayName') && !displayNameResult.success
      ? translateCopy("basicinformationform.theTitleMustNotBeEmptyHaveLeadingOr", { value1: String(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH) })
      : null);
  const summaryError = summaryIssues[0]?.message
    ?? (touched.has('summary') && !summaryResult.success
      ? translateCopy("basicinformationform.theDescriptionMustNotBeEmptyHaveLeadingOr", { value1: String(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH) })
      : null);
  const tagsError = tagIssues[0]?.message
    ?? (!tagsResult.success
      ? translateCopy("basicinformationform.selectUpToSupportedTopicTags", { value1: String(WORKSHOP_PACKAGE_TAG_MAX_COUNT) })
      : null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      focusEditorElement(basicFieldIdForPointer(focusPointer));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusPointer]);

  function change<Key extends keyof WorkshopAuthoringBasicValueV1>(
    key: Key,
    next: WorkshopAuthoringBasicValueV1[Key],
  ) {
    controller.update({ ...value, [key]: next });
  }

  function blur(key: keyof WorkshopAuthoringBasicValueV1) {
    setTouched((current) => new Set(current).add(key));
  }

  return (
    <section className="c-ed-section c-basic" aria-labelledby="basic-title">
      <SectionHead
        headingId="basic-title"
        title={translateCopy("basicinformationform.basicInformation")}
        titleExtras={(
          <HelpHint label={translateCopy("basicinformationform.basicInformation")}>
            {translateCopy("basicinformationform.enterAWorkNameVersionAndDescriptionForReaders")}</HelpHint>
        )}
        actions={<FeedbackHint label={translateCopy("basicinformationform.basicInformationSave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />}
      />
      <div className="c-panel c-basic__panel">
        {variant === 'full' ? (
          <div className="c-basic__usage c-meter" data-state={bytesExceeded ? 'critical' : undefined}>
            <div className="c-meter__head">
              <span className="c-meter__label">{translateCopy("basicinformationform.basicInformationSize")}</span>
              <span className="c-meter__value c-basic__usage-value">
                {bytes.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US')} / {WORKSHOP_EDITOR_BASIC_MAX_BYTES.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US')} {translateCopy("basicinformationform.bytes")}<FeedbackHint label={translateCopy("basicinformationform.basicInformationSize")} message={bytesExceeded ? translateCopy("basicinformationform.theSizeLimitHasBeenExceededShortenTheContent") : null} />
              </span>
            </div>
            <div className="c-meter__track">
              <div
                className="c-meter__fill"
                style={{ width: `${Math.min(100, (bytes / WORKSHOP_EDITOR_BASIC_MAX_BYTES) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}
        <div className="c-basic__grid">
          <Field data-invalid={versionError !== null}>
            <div className="c-basic__label-group">
              <FieldLabel htmlFor="draft-version">{translateCopy("basicinformationform.version")}</FieldLabel>
              <HelpHint label={translateCopy("basicinformationform.version")} size="compact">
                {translateCopy("basicinformationform.useThreeNumericPartsSuchAs120")}</HelpHint>
            </div>
            <InputFeedback label={translateCopy("basicinformationform.version")} message={versionError} descriptionId="draft-version-error">
              <InputGroupInput
                id="draft-version"
                value={value.version}
                disabled={!editable}
                placeholder="1.2.0"
                inputMode="text"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={versionError ? 'draft-version-error' : undefined}
                aria-invalid={versionError !== null}
                onChange={(event) => change('version', event.currentTarget.value)}
                onBlur={() => blur('version')}
              />
            </InputFeedback>
          </Field>
          {variant === 'full' ? (
            <Field data-invalid={displayNameError !== null}>
              <div className="c-basic__label-row">
                <div className="c-basic__label-group">
                  <FieldLabel htmlFor="draft-display-name">{translateCopy("basicinformationform.workName")}</FieldLabel>
                  <HelpHint label={translateCopy("basicinformationform.workName")} size="compact">
                    {translateCopy("basicinformationform.shownInTheDirectoryAndWorkDetailsYouCan")}</HelpHint>
                </div>
                <span className="c-basic__count">{Array.from(value.displayName).length} / {WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}</span>
              </div>
              <InputFeedback label={translateCopy("basicinformationform.workName")} message={displayNameError} descriptionId="draft-display-name-error">
                <InputGroupInput
                  id="draft-display-name"
                  value={value.displayName}
                  disabled={!editable}
                  aria-describedby={displayNameError ? 'draft-display-name-error' : undefined}
                  aria-invalid={displayNameError !== null}
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    if (Array.from(next).length <= WORKSHOP_PACKAGE_TITLE_MAX_LENGTH) change('displayName', next);
                  }}
                  onBlur={() => blur('displayName')}
                />
              </InputFeedback>
            </Field>
          ) : null}
          <Field data-invalid={summaryError !== null} className="c-basic__field--full">
            <div className="c-basic__label-row">
              <div className="c-basic__label-group">
                <FieldLabel htmlFor="draft-summary">{translateCopy("basicinformationform.shortDescription")}</FieldLabel>
                <HelpHint label={translateCopy("basicinformationform.shortDescription")} size="compact">
                  {variant === 'full' ? translateCopy("basicinformationform.brieflyDescribeTheWorkForDirectoryCardsAddA") : translateCopy("basicinformationform.introduceThisCharacterInOneSentence")}
                </HelpHint>
              </div>
              <span className="c-basic__count">{Array.from(value.summary).length} / {WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH}</span>
            </div>
            <InputFeedback label={translateCopy("basicinformationform.shortDescription")} message={summaryError} descriptionId="draft-summary-error">
              <InputGroupTextarea
                id="draft-summary"
                className="c-basic__summary"
                value={value.summary}
                disabled={!editable}
                aria-describedby={summaryError ? 'draft-summary-error' : undefined}
                aria-invalid={summaryError !== null}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (Array.from(next).length <= WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH) change('summary', next);
                }}
                onBlur={() => blur('summary')}
              />
            </InputFeedback>
          </Field>
          {variant === 'full' ? (
            <Field data-invalid={tagsError !== null} className="c-basic__field--full">
              <PackageTagSelector
                feedback={<FeedbackHint label={translateCopy("basicinformationform.topicTags")} message={tagsError} />}
                disabled={!editable}
                value={value.tags}
                onChange={(tags) => change('tags', tags)}
              />
            </Field>
          ) : null}
        </div>
        {variant === 'full' ? <PackageCoverControl editable={editable} initial={initialAssets} /> : null}
      </div>
    </section>
  );
}
