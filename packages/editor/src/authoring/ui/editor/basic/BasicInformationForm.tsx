'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import { useEffect, useMemo, useState } from 'react';
import semver from 'semver';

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
import { useAutosave, useDraftSection, useOptionalDraftEditor } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { basicFieldIdForPointer, focusEditorElement } from '../navigation';
import { DirectoryCardPreview } from './DirectoryCardPreview';
import { PackageCoverControl } from './PackageCoverControl';
import { PackageTagSelector } from './PackageTagSelector';


const VERSION_BUMPS = [
  { kind: 'patch', labelKey: 'basicinformationform.bumpPatch' },
  { kind: 'minor', labelKey: 'basicinformationform.bumpMinor' },
  { kind: 'major', labelKey: 'basicinformationform.bumpMajor' },
] as const;

/** A field's error in its label row, named by the field through aria-describedby. */
function FieldError({ id, message }: Readonly<{ id: string; message: string | null }>) {
  return message ? (
    <span id={id} className="c-basic-label__error" role="alert">{message}</span>
  ) : null;
}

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
  const editor = useOptionalDraftEditor();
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

  const published = editor?.latestRelease?.version ?? null;
  // A release version is valid semver (packageVersionSchema), so every bump has a next version.
  const bumps = published === null ? [] : VERSION_BUMPS.map(({ kind, labelKey }) => ({
    kind,
    label: translateCopy(labelKey),
    version: semver.inc(published, kind)!,
  }));
  const cardIdentity = {
    packageId: editor?.package.packageId ?? initial.draftId,
    packageType: editor?.package.packageType ?? 'mod',
    version: versionResult.success ? value.version : published ?? value.version,
  } as const;
  const versionHint = versionError
    ?? (published === null
      ? translateCopy("basicinformationform.notPublished")
      : translateCopy("basicinformationform.publishedVersion", { version: published }));
  const numberLocale = locale === 'zh' ? 'zh-CN' : 'en-US';

  const listing = (
    <section className="c-panel c-basic-card" aria-labelledby="basic-listing-title">
      <div className="c-basic-card__head">
        <h4 id="basic-listing-title">{translateCopy("basicinformationform.directoryListing")}</h4>
      </div>
      <div className="c-basic-grid">
        {variant === 'full' ? (
          <div className="c-basic-field">
            <div className="c-basic-label">
              <label htmlFor="draft-display-name">{translateCopy("basicinformationform.workName")}</label>
              <HelpHint label={translateCopy("basicinformationform.workName")} size="compact">
                {translateCopy("basicinformationform.shownInTheDirectoryAndWorkDetailsYouCan")}
              </HelpHint>
              <span className="c-basic-label__aside">
                <FieldError id="draft-display-name-error" message={displayNameError} />
                <span>{codePointLength(value.displayName)} / {WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}</span>
              </span>
            </div>
            <Input
              id="draft-display-name"
              value={value.displayName}
              disabled={!editable}
              aria-describedby={displayNameError ? 'draft-display-name-error' : undefined}
              aria-invalid={displayNameError !== null}
              {...codePointLimit(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH)}
              onChange={(event) => change('displayName', event.currentTarget.value)}
              onBlur={() => blur('displayName')}
            />
          </div>
        ) : null}
        <div className="c-basic-field">
          <div className="c-basic-label">
            <label htmlFor="draft-version">{translateCopy("basicinformationform.version")}</label>
            <HelpHint label={translateCopy("basicinformationform.version")} size="compact">
              {translateCopy("basicinformationform.useThreeNumericPartsSuchAs120")}
            </HelpHint>
          </div>
          <div className="c-basic-version">
            <Input
              id="draft-version"
              value={value.version}
              disabled={!editable}
              placeholder="1.2.0"
              inputMode="text"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="draft-version-hint"
              aria-invalid={versionError !== null}
              onChange={(event) => change('version', event.currentTarget.value)}
              onBlur={() => blur('version')}
            />
            {bumps.length > 0 ? (
              <div className="c-segmented" role="group" aria-label={translateCopy("basicinformationform.versionBump")}>
                {bumps.map((bump) => (
                  <button
                    key={bump.kind}
                    type="button"
                    className="c-segmented__item"
                    aria-pressed={value.version === bump.version}
                    disabled={!editable}
                    onClick={() => change('version', bump.version)}
                  >
                    {translateCopy("basicinformationform.bumpOption", { label: bump.label, version: bump.version })}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <p
            id="draft-version-hint"
            className="c-basic-hint"
            data-error={versionError !== null || undefined}
            role={versionError ? 'alert' : undefined}
          >
            {versionHint}
          </p>
        </div>
      </div>
      <div className="c-basic-field">
        <div className="c-basic-label">
          <label htmlFor="draft-summary">{translateCopy("basicinformationform.shortDescription")}</label>
          <HelpHint label={translateCopy("basicinformationform.shortDescription")} size="compact">
            {variant === 'full' ? translateCopy("basicinformationform.brieflyDescribeTheWorkForDirectoryCardsAddA") : translateCopy("basicinformationform.introduceThisCharacterInOneSentence")}
          </HelpHint>
          <span className="c-basic-label__aside">
            <FieldError id="draft-summary-error" message={summaryError} />
            <span>{codePointLength(value.summary)} / {WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH}</span>
          </span>
        </div>
        <Textarea
          id="draft-summary"
          className="c-basic-summary"
          rows={2}
          value={value.summary}
          disabled={!editable}
          aria-describedby={summaryError ? 'draft-summary-error' : undefined}
          aria-invalid={summaryError !== null}
          {...codePointLimit(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH)}
          onChange={(event) => change('summary', event.currentTarget.value)}
          onBlur={() => blur('summary')}
        />
      </div>
      {variant === 'full' ? (
        <div className="c-basic-field">
          <div className="c-basic-label">
            <span id="draft-tags-label">{translateCopy("basicinformationform.topicTags")}</span>
            <HelpHint label={translateCopy("basicinformationform.topicTags")} size="compact">
              {translateCopy("basicinformationform.tagsHelp", { value1: String(WORKSHOP_PACKAGE_TAG_MAX_COUNT) })}
            </HelpHint>
            <span className="c-basic-label__aside">
              <FieldError id="draft-tags-error" message={tagsError} />
              <span>{value.tags.length} / {WORKSHOP_PACKAGE_TAG_MAX_COUNT}</span>
            </span>
          </div>
          <PackageTagSelector
            labelledBy="draft-tags-label"
            disabled={!editable}
            value={value.tags}
            onChange={(tags) => change('tags', tags)}
          />
        </div>
      ) : null}
    </section>
  );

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
      {variant === 'full' ? (
        <div className="c-basic-page">
          <div className="c-basic-page__main">
            {listing}
            <PackageCoverControl editable={editable} initial={initialAssets} />
          </div>
          <aside className="c-basic-page__aside">
            <section className="c-panel c-basic-card" aria-labelledby="basic-card-title">
              <div className="c-basic-card__head">
                <h4 id="basic-card-title">{translateCopy("basicinformationform.directoryCard")}</h4>
                <HelpHint label={translateCopy("basicinformationform.directoryCard")} size="compact">
                  {translateCopy("basicinformationform.directoryCardHelp")}
                </HelpHint>
              </div>
              <DirectoryCardPreview
                editable={editable}
                identity={cardIdentity}
                initialAssets={initialAssets}
                value={value}
                updatedAt={initial.updatedAt}
              />
            </section>
            <section className="c-panel c-basic-card" aria-labelledby="basic-size-title">
              <div className="c-basic-card__head">
                <h4 id="basic-size-title">{translateCopy("basicinformationform.basicInformationSize")}</h4>
                <FeedbackHint
                  label={translateCopy("basicinformationform.basicInformationSize")}
                  message={bytesExceeded ? translateCopy("basicinformationform.theSizeLimitHasBeenExceededShortenTheContent") : null}
                />
              </div>
              <div className="c-basic-meter" data-state={bytesExceeded ? 'critical' : undefined}>
                <span style={{ width: `${Math.max(1, Math.min(100, (bytes / WORKSHOP_EDITOR_BASIC_MAX_BYTES) * 100)).toFixed(1)}%` }} />
              </div>
              <p className="c-basic-hint">
                {translateCopy("basicinformationform.sizeUsage", {
                  used: bytes.toLocaleString(numberLocale),
                  max: `${WORKSHOP_EDITOR_BASIC_MAX_BYTES / 1_024} KiB`,
                })}
              </p>
            </section>
          </aside>
        </div>
      ) : listing}
    </section>
  );
}
