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

import {
  packageTitleSchema,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain';
import { workshopPackageSlugSchema } from '@/modules/authoring/domain';

import { createWorkshopPackage } from '../api';
import { draftEditorPath } from '../routes';

export interface PackageCreateFormProps {
  type: 'mod' | 'dlc';
}

export function PackageCreateForm({ type }: PackageCreateFormProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const displayNameResult = packageTitleSchema.safeParse(displayName);
  const slugResult = workshopPackageSlugSchema.safeParse(slug);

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
      router.push(draftEditorPath(created.draftId, 'basic'));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时无法创建 package');
      setPending(false);
    }
  }

  return (
    <form className="c-package-create-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="c-package-create-form__identity">
        <span aria-hidden="true">{type === 'dlc' ? 'DLC' : 'MOD'}</span>
        <div>
          <strong>{type === 'dlc' ? 'DaoYuan 官方内容' : '社区独立创作'}</strong>
          <p>类型由入口固定，创建后不可切换。</p>
        </div>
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
          <FieldDescription>这是作者和读者看到的标题，最多 {WORKSHOP_PACKAGE_TITLE_MAX_LENGTH} 个字符，可以在以后版本中调整。</FieldDescription>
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
            maxLength={64}
            required
          />
          <FieldDescription>
            只用小写字母、数字和下划线；必须以字母开头，创建后不能修改。
          </FieldDescription>
          {slug.length > 0 && !slugResult.success ? (
            <FieldError>请输入类似 snowpack 或 winter_story 的技术名称。</FieldError>
          ) : null}
        </Field>
      </FieldGroup>
      <div className="c-package-create-form__footer">
        <p aria-live="polite" className={message ? 'c-inline-message c-inline-message--error' : 'c-inline-message'}>
          {message ?? '确认后会先建立服务端草稿，并直接进入六区编辑器。'}
        </p>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? '正在创建…' : `创建${type === 'dlc' ? '官方 DLC' : ' MOD'}`}
        </Button>
      </div>
    </form>
  );
}
