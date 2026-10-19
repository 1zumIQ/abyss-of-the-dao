'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@daoyuan/ui/field';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';
import { useState, type FormEvent } from 'react';

import { quickCharacterNameSchema, quickCharacterTitle } from '@/modules/authoring/domain/quick-character-contracts';
import { WORKSHOP_IMAGE_NAME_MAX_LENGTH } from '@/modules/content/domain';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';

import { createWorkshopCharacter } from '../api/create-character';
import { presentWorkshopAuthoringFailure } from '../api/request';
import { getWorkshopAuthoringFailureDetails, type WorkshopAuthoringFailureDetails } from '../failures';
import { useOpenCreatedDraft } from '../open-created-draft';

type FailureMessage = Readonly<{ error: unknown; fallbackKey: keyof typeof messages.en }>
  | Readonly<{ messageKey: keyof typeof messages.en }>;

export function CharacterCreateForm() {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = message === null
    ? null
    : 'messageKey' in message
      ? translateCopy(message.messageKey)
      : presentWorkshopAuthoringFailure(message.error, translateCopy(message.fallbackKey), locale);
  const [failure, setFailure] = useState<WorkshopAuthoringFailureDetails | null>(null);
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const result = quickCharacterNameSchema.safeParse(name.trim());
  const invalid = touched && !result.success;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setTouched(true);
    if (!result.success) return;
    setPending(true);
    setMessage(null);
    setFailure(null);
    try {
      await openReplayableCreatedDraft(
        JSON.stringify({ kind: 'quick-character', characterName: result.data }),
        (clientRequestId) => createWorkshopCharacter({ clientRequestId, characterName: result.data }),
      );
    } catch (error) {
      setMessage({ error, fallbackKey: "charactercreateform.aCharacterDraftCouldNotBeCreatedTryAgain" });
      setFailure(getWorkshopAuthoringFailureDetails(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="c-package-create-form" noValidate onSubmit={(event) => void submit(event)}>
      <FieldGroup>
        <Field data-invalid={invalid}>
          <div className="flex items-center gap-2">
            <FieldLabel htmlFor="quick-character-name">{translateCopy("charactercreateform.characterName")}</FieldLabel>
            <WorkshopHelpHint label={translateCopy("charactercreateform.characterWorkTitle")} size="compact">
              {result.success ? translateCopy("charactercreateform.workTitle", { value1: String(quickCharacterTitle(result.data)) }) : translateCopy("charactercreateform.theWorkTitleIsGeneratedFromTheCharacterName")}
            </WorkshopHelpHint>
          </div>
          <InputFeedback label={translateCopy("charactercreateform.characterName")} message={invalid ? translateCopy("charactercreateform.enterAValidCharacterNameWithoutColonsOrUnderscores") : null} descriptionId="quick-character-name-error">
            <InputGroupInput
              id="quick-character-name"
              value={name}
              autoFocus
              autoComplete="off"
              disabled={pending}
              maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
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
          <FeedbackHint label={translateCopy("charactercreateform.characterCreation")} message={renderedMessage}>{failure ? <WorkshopFailureDetails {...failure} operation="authoring_create_character" /> : null}</FeedbackHint>
        </div>
      </div>
    </form>
  );
}
