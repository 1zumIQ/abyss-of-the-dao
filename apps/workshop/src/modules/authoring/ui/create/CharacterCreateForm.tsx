'use client';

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

export function CharacterCreateForm() {
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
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
      setMessage(presentWorkshopAuthoringFailure(error, '暂时无法创建角色草稿，请稍后重试。'));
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
            <FieldLabel htmlFor="quick-character-name">角色名称</FieldLabel>
            <WorkshopHelpHint label="角色作品标题" size="compact">
              {result.success ? `作品标题：${quickCharacterTitle(result.data)}` : '作品标题会根据角色名称自动生成，之后可以修改。'}
            </WorkshopHelpHint>
          </div>
          <InputFeedback label="角色名称" message={invalid ? '请输入有效的角色姓名，不使用冒号或下划线，名称不要过长。' : null} descriptionId="quick-character-name-error">
            <InputGroupInput
              id="quick-character-name"
              value={name}
              autoFocus
              autoComplete="off"
              disabled={pending}
              maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
              aria-invalid={invalid}
              aria-describedby={invalid ? 'quick-character-name-error' : undefined}
              placeholder="填写角色姓名"
              onBlur={() => setTouched(true)}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </InputFeedback>
          <FieldDescription>直接填写姓名，不使用冒号或下划线。之后可以继续修改。</FieldDescription>
        </Field>
      </FieldGroup>
      <div className="c-package-create-form__footer">
        <p>接下来填写角色内容、简介和图片，完成后提交审核。</p>
        <div className="c-package-create-form__actions">
          <Button type="submit" size="lg" disabled={pending}>{pending ? '正在创建…' : '开始创作'}</Button>
          <FeedbackHint label="角色创建" message={message}>{failure ? <WorkshopFailureDetails {...failure} operation="authoring_create_character" /> : null}</FeedbackHint>
        </div>
      </div>
    </form>
  );
}
