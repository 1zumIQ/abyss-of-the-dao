'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import {
  WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH,
  workshopDlcPackageId,
  workshopModPackageId,
  type WorkshopPackageType,
} from '@daoyuan/content/workshop-identity';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@daoyuan/ui/field';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { useRef, useState, type FormEvent } from 'react';

import { newPackageLocalNameSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  packageTitleSchema,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@daoyuan/domain/mod-content/primitives';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../failures';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { createWorkshopPackage } from '../api/create-package';
import {
  WorkshopAuthoringApiError,
} from '../api/request';
import { useOpenCreatedDraft } from '../open-created-draft';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

export interface PackageCreateFormProps {
  type: WorkshopPackageType;
}

export function PackageCreateForm({ type }: PackageCreateFormProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const slugInput = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [hasSlugConflict, setSlugConflict] = useState(false);
  const slugConflict = hasSlugConflict
    ? translateCopy("packagecreateform.thisPackageIdIsAlreadyInUseChooseAnother")
    : null;
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = presentAuthoringFailureNotice(message, messages, locale);
  const [failure, setFailure] = useState<WorkshopFailureDetailsData | null>(null);
  const displayNameResult = packageTitleSchema.safeParse(displayName);
  const slugResult = newPackageLocalNameSchema.safeParse(slug);
  // The created package's ID derives the same way. This format preview elides
  // the MOD's publisher ID, which only the server knows.
  const publicIdPreview = slugResult.success
    ? type === 'dlc'
      ? workshopDlcPackageId(slugResult.data)
      : workshopModPackageId('…', slugResult.data)
    : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    return runPromise(Effect.gen(function* () {
      event.preventDefault();
      setMessage(null);
      setFailure(null);
      setSlugConflict(false);
      if (!displayNameResult.success || !slugResult.success) {
        setMessage({ messageKey: "packagecreateform.fixTheFormIssuesFirst" });
        return;
      }
      setPending(true);
      yield* Effect.gen(function* () {
        const identity = JSON.stringify({
          kind: 'initial-package',
          type,
          displayName: displayNameResult.data,
          slug: slugResult.data,
        });
        yield* awaitPort(openReplayableCreatedDraft(
          identity,
          (clientRequestId) => createWorkshopPackage({
            type,
            clientRequestId,
            displayName: displayNameResult.data,
            slug: slugResult.data,
          }),
        ));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setFailure(workshopAuthoringFailureDetails(error, 'authoring_create_package'));
          if (
            error instanceof WorkshopAuthoringApiError
            && error.code === 'PACKAGE_SLUG_CONFLICT'
          ) {
            setSlugConflict(true);
            slugInput.current?.focus();
          } else {
            setMessage({ error, fallbackKey: "packagecreateform.creationIsTemporarilyUnavailableTryAgainLater" });
          }
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(false);
        })),
      );
    }));
  }

  const displayNameError = displayName.length > 0 && !displayNameResult.success
    ? translateCopy("packagecreateform.theDisplayNameMustNotBeEmptyHaveLeading", { value1: String(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH) })
    : null;
  const slugError = slugConflict ?? (slug.length > 0 && !slugResult.success
    ? translateCopy("packagecreateform.useLowercaseLettersNumbersAndUnderscoresStartingWithA")
    : null);

  return (
    <form className="c-package-create-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="c-package-create-form__identity">
        <span className="c-package-create-form__identity-mark">
          {type === 'dlc' ? 'DLC' : 'MOD'}
        </span>
        <p>{type === 'dlc' ? translateCopy("packagecreateform.officialContentPublishedByTheDaoyuanTeam") : translateCopy("packagecreateform.communityContentPublishedUnderYourPublisherIdentity")}</p>
      </div>
      <FieldGroup>
        <Field data-invalid={displayName.length > 0 && !displayNameResult.success}>
          <FieldLabel htmlFor="package-display-name">{translateCopy("packagecreateform.workName")}</FieldLabel>
          <InputFeedback label={translateCopy("packagecreateform.workName")} message={displayNameError} descriptionId="package-display-name-error">
            <InputGroupInput
              id="package-display-name"
              name="displayName"
              autoComplete="off"
              autoFocus
              value={displayName}
              onChange={(event) => setDisplayName(event.currentTarget.value)}
              aria-invalid={displayName.length > 0 && !displayNameResult.success}
              aria-describedby={displayNameError ? 'package-display-name-error' : undefined}
              placeholder={type === 'dlc' ? translateCopy("packagecreateform.forExampleWinterChapter") : translateCopy("packagecreateform.forExampleSnowSceneryEnhancement")}
              maxLength={WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}
              required
            />
          </InputFeedback>
          <FieldDescription>
            {translateCopy("packagecreateform.theTitleReadersSeeYouCanChangeItLater", { value1: String(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH) })}</FieldDescription>
        </Field>
        <Field data-invalid={slugConflict !== null || (slug.length > 0 && !slugResult.success)}>
          <div className="flex items-center gap-2">
            <FieldLabel htmlFor="package-slug">{translateCopy("packagecreateform.packageId")}</FieldLabel>
            <HelpHint label={translateCopy("packagecreateform.packageIdentifier")} size="compact">
              {publicIdPreview ? <>{translateCopy("packageIdentifier2")}<code className="c-mono">{publicIdPreview}</code></> : translateCopy("packagecreateform.enterAValidPackageIdToPreviewItsIdentifier")}
            </HelpHint>
          </div>
          <InputFeedback label={translateCopy("packagecreateform.packageId")} message={slugError} descriptionId="package-slug-conflict" details={slugConflict && failure ? <FailureDetails {...failure} /> : null}>
            <InputGroupInput
              ref={slugInput}
              id="package-slug"
              name="slug"
              inputMode="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={slug}
              onChange={(event) => {
                setSlug(event.currentTarget.value.toLowerCase());
                setSlugConflict(false);
                if (slugConflict) setFailure(null);
              }}
              aria-describedby={slugError ? 'package-slug-conflict' : undefined}
              aria-invalid={slugConflict !== null || (slug.length > 0 && !slugResult.success)}
              placeholder="snowpack"
              maxLength={WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH}
              required
            />
          </InputFeedback>
          <FieldDescription>
            {translateCopy("useLowercaseLettersNumbersAndUnderscoresStartingWithA2")}</FieldDescription>
        </Field>
      </FieldGroup>
      <div className="c-package-create-form__footer">
        <div className="c-package-create-form__actions">
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? translateCopy("charactercreateform.creating") : translateCopy(type === 'dlc' ? 'packagecreateform.createOfficialDlc' : 'packagecreateform.createMod')}
          </Button>
          <FeedbackHint label={translateCopy("packagecreateform.workCreation")} message={renderedMessage}>{failure ? <FailureDetails {...failure} /> : null}</FeedbackHint>
        </div>
      </div>
    </form>
  );
}
