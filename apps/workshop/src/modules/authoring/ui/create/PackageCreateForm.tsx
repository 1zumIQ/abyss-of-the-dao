'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { useRef, useState, type FormEvent } from 'react';

import {
  packageTitleSchema,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain/primitives';
import {
  WORKSHOP_PACKAGE_SLUG_MAX_LENGTH,
  workshopPackageSlugSchema,
} from '@/modules/authoring/domain/contracts';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { getWorkshopAuthoringFailureDetails, type WorkshopAuthoringFailureDetails } from '../failures';
import { createWorkshopPackage } from '../api/create-package';
import {
  presentWorkshopAuthoringFailure,
  WorkshopAuthoringApiError,
} from '../api/request';
import { useOpenCreatedDraft } from '../open-created-draft';

export interface PackageCreateFormProps {
  type: 'mod' | 'dlc';
}

export function PackageCreateForm({ type }: PackageCreateFormProps) {
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const slugInput = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugConflict, setSlugConflict] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<WorkshopAuthoringFailureDetails | null>(null);
  const displayNameResult = packageTitleSchema.safeParse(displayName);
  const slugResult = workshopPackageSlugSchema.safeParse(slug);
  // 公开 ID 的形态与服务端创建语义一致:DLC 固定在官方命名空间，
  // MOD 的发布者段由服务端在创建时生成，这里只预览形态。
  const publicIdPreview = slugResult.success
    ? type === 'dlc'
      ? `dlc:daoyuan.${slugResult.data}`
      : `mod:….${slugResult.data}`
    : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setFailure(null);
    setSlugConflict(null);
    if (!displayNameResult.success || !slugResult.success) {
      setMessage('请先修正表单中的问题。');
      return;
    }
    setPending(true);
    try {
      const identity = JSON.stringify({
        kind: 'initial-package',
        type,
        displayName: displayNameResult.data,
        slug: slugResult.data,
      });
      await openReplayableCreatedDraft(
        identity,
        (clientRequestId) => createWorkshopPackage({
          type,
          clientRequestId,
          displayName: displayNameResult.data,
          slug: slugResult.data,
        }),
      );
    } catch (error) {
      setFailure(getWorkshopAuthoringFailureDetails(error));
      if (
        error instanceof WorkshopAuthoringApiError
        && error.code === 'PACKAGE_SLUG_CONFLICT'
      ) {
        setSlugConflict('这个作品 ID 已被占用，请换一个后重试。');
        slugInput.current?.focus();
      } else {
        setMessage(presentWorkshopAuthoringFailure(
          error,
          '暂时无法创建，请稍后重试。',
        ));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="c-package-create-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="c-package-create-form__identity">
        <span className="c-package-create-form__identity-mark">
          {type === 'dlc' ? 'DLC' : 'MOD'}
        </span>
        <p>{type === 'dlc' ? '官方内容，由道渊团队发布。' : '社区作品，以你的发布者身份发布。'}</p>
      </div>
      <FieldGroup>
        <Field data-invalid={displayName.length > 0 && !displayNameResult.success}>
          <FieldLabel htmlFor="package-display-name">作品名称</FieldLabel>
          <Input
            id="package-display-name"
            name="displayName"
            autoComplete="off"
            autoFocus
            value={displayName}
            onChange={(event) => setDisplayName(event.currentTarget.value)}
            aria-invalid={displayName.length > 0 && !displayNameResult.success}
            placeholder={type === 'dlc' ? '例如：凛冬篇' : '例如：雪景增强'}
            maxLength={WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}
            required
          />
          <FieldDescription>
            读者看到的标题，之后可以修改（最多 {WORKSHOP_PACKAGE_TITLE_MAX_LENGTH} 字符）。
          </FieldDescription>
          {displayName.length > 0 && !displayNameResult.success ? (
            <FieldError>显示名称不能为空、首尾不能包含空格，且最多 {WORKSHOP_PACKAGE_TITLE_MAX_LENGTH} 个字符。</FieldError>
          ) : null}
        </Field>
        <Field data-invalid={slugConflict !== null || (slug.length > 0 && !slugResult.success)}>
          <FieldLabel htmlFor="package-slug">作品ID</FieldLabel>
          <Input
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
              setSlugConflict(null);
              if (slugConflict) setFailure(null);
            }}
            aria-describedby={slugConflict ? 'package-slug-conflict' : undefined}
            aria-invalid={slugConflict !== null || (slug.length > 0 && !slugResult.success)}
            placeholder="snowpack"
            maxLength={WORKSHOP_PACKAGE_SLUG_MAX_LENGTH}
            required
          />
          <FieldDescription>
            只用小写字母、数字和下划线，必须以字母开头。创建后不可修改。
          </FieldDescription>
          {publicIdPreview ? (
            <FieldDescription>
              作品编号：<code className="c-mono">{publicIdPreview}</code>
            </FieldDescription>
          ) : null}
          {slugConflict ? (
            <FieldError id="package-slug-conflict">{slugConflict}</FieldError>
          ) : slug.length > 0 && !slugResult.success ? (
            <FieldError>只用小写字母、数字和下划线，必须以字母开头。</FieldError>
          ) : null}
        </Field>
      </FieldGroup>
      <div className="c-package-create-form__footer">
        <p>创建后会建立草稿并直接进入编辑器。</p>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? '正在创建…' : `创建${type === 'dlc' ? '官方 DLC' : ' MOD'}`}
        </Button>
      </div>
      {message ? (
        <p className="c-inline-message c-inline-message--error" role="alert">{message}</p>
      ) : null}
      {failure ? <WorkshopFailureDetails {...failure} operation="authoring_create_package" /> : null}
    </form>
  );
}
