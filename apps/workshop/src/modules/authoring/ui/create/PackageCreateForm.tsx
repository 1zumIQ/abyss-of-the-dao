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
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useSWRConfig } from 'swr';

import {
  packageTitleSchema,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain';
import {
  WORKSHOP_PACKAGE_SLUG_MAX_LENGTH,
  workshopPackageSlugSchema,
} from '@/modules/authoring/domain';
import { workshopDataInvalidations } from '@/modules/client-data';

import { createWorkshopPackage } from '../api/packages';
import { presentWorkshopAuthoringFailure } from '../api/request';
import { draftEditorPath } from '../routes';

export interface PackageCreateFormProps {
  type: 'mod' | 'dlc';
}

export function PackageCreateForm({ type }: PackageCreateFormProps) {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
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
    if (!displayNameResult.success || !slugResult.success) {
      setMessage('请先修正表单中的问题。');
      return;
    }
    setPending(true);
    try {
      const created = await createWorkshopPackage({
        type,
        displayName: displayNameResult.data,
        slug: slugResult.data,
      });
      for (const key of workshopDataInvalidations.authoringPackageChanged()) {
        void mutate(key);
      }
      router.push(draftEditorPath(created.draftId, 'basic'));
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(
        error,
        '暂时无法创建，请稍后重试。',
      ));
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
          <FieldLabel htmlFor="package-display-name">显示名称</FieldLabel>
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
        <Field data-invalid={slug.length > 0 && !slugResult.success}>
          <FieldLabel htmlFor="package-slug">技术名称</FieldLabel>
          <Input
            id="package-slug"
            name="slug"
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={slug}
            onChange={(event) => setSlug(event.currentTarget.value.toLowerCase())}
            aria-invalid={slug.length > 0 && !slugResult.success}
            placeholder="snowpack"
            maxLength={WORKSHOP_PACKAGE_SLUG_MAX_LENGTH}
            required
          />
          <FieldDescription>
            只用小写字母、数字和下划线，必须以字母开头。创建后不可修改。
          </FieldDescription>
          {publicIdPreview ? (
            <FieldDescription>
              公开 ID：<code className="c-mono">{publicIdPreview}</code>
            </FieldDescription>
          ) : null}
          {slug.length > 0 && !slugResult.success ? (
            <FieldError>请输入类似 snowpack 或 winter_story 的技术名称。</FieldError>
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
    </form>
  );
}
