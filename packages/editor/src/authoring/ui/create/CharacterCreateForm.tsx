'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@daoyuan/ui/field';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { useState, type FormEvent } from 'react';

import { QUICK_CHARACTER_NAME_MAX_LENGTH, quickCharacterNameSchema, quickCharacterTitle } from '@daoyuan/editor/domain/quick-character-contracts';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';

import { createWorkshopCharacter } from '../api/create-character';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../failures';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useOpenCreatedDraft } from '../open-created-draft';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

export function CharacterCreateForm() {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = presentAuthoringFailureNotice(message, messages, locale);
  const [failure, setFailure] = useState<WorkshopFailureDetailsData | null>(null);
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const result = quickCharacterNameSchema.safeParse(name.trim());
  const invalid = touched && !result.success;

  function submit(event: FormEvent<HTMLFormElement>) {
    return runPromise(Effect.gen(function* () {
      event.preventDefault();
      if (pending) return;
      setTouched(true);
      if (!result.success) return;
      setPending(true);
      setMessage(null);
      setFailure(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(openReplayableCreatedDraft(
          JSON.stringify({ kind: 'quick-character', characterName: result.data }),
          (clientRequestId) => createWorkshopCharacter({ clientRequestId, characterName: result.data }),
        ));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "charactercreateform.aCharacterDraftCouldNotBeCreatedTryAgain" });
          setFailure(workshopAuthoringFailureDetails(error, 'authoring_create_character'));
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(false);
        })),
      );
    }));
  }

  return (
    <form className="c-package-create-form" noValidate onSubmit={(event) => void submit(event)}>
      <FieldGroup>
        <Field data-invalid={invalid}>
          <div className="flex items-center gap-2">
            <FieldLabel htmlFor="quick-character-name">{translateCopy("charactercreateform.characterName")}</FieldLabel>
            <HelpHint label={translateCopy("charactercreateform.characterWorkTitle")} size="compact">
              {result.success ? translateCopy("charactercreateform.workTitle", { value1: String(quickCharacterTitle(result.data)) }) : translateCopy("charactercreateform.theWorkTitleIsGeneratedFromTheCharacterName")}
            </HelpHint>
          </div>
          <InputFeedback label={translateCopy("charactercreateform.characterName")} message={invalid ? translateCopy("charactercreateform.enterAValidCharacterNameWithoutColonsOrUnderscores") : null} descriptionId="quick-character-name-error">
            <InputGroupInput
              id="quick-character-name"
              value={name}
              autoFocus
              autoComplete="off"
              disabled={pending}
              maxLength={QUICK_CHARACTER_NAME_MAX_LENGTH}
              aria-invalid={invalid}
              aria-describedby={invalid ? 'quick-character-name-error' : undefined}
              placeholder={translateCopy("charactercreateform.enterACharacterName")}
              onBlur={() => setTouched(true)}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </InputFeedback>
          <FieldDescription>{translateCopy("charactercreateform.enterTheNameDirectlyWithoutColonsOrUnderscoresYou")}</FieldDescription>
        </Field>
      </FieldGroup>
      <div className="c-package-create-form__footer">
        <p>{translateCopy("charactercreateform.nextAddCharacterContentADescriptionAndImagesThen")}</p>
        <div className="c-package-create-form__actions">
          <Button type="submit" size="lg" disabled={pending}>{pending ? translateCopy("charactercreateform.creating") : translateCopy("charactercreateform.startCreating")}</Button>
          <FeedbackHint label={translateCopy("charactercreateform.characterCreation")} message={renderedMessage}>{failure ? <FailureDetails {...failure} /> : null}</FeedbackHint>
        </div>
      </div>
    </form>
  );
}
