'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';

import { workshopConfigurationPagePath } from '@/modules/configuration/domain';
import { cardDataNameSchemaV1 } from '@/modules/resolution/domain';

import {
  bootstrapWorkshopConfiguration,
  createWorkshopConfiguration,
  shouldRefreshAfterConfigurationMutation,
  WorkshopConfigurationApiError,
  WorkshopConfigurationRequestError,
} from '../api';

type Preview = Readonly<{
  cardDataName: string;
  coreVersion: string;
  cardManifestHash: string;
  enabledNodes: number;
  entryCount: number;
}>;

function userFacingError(error: unknown): string {
  if (error instanceof WorkshopConfigurationApiError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') return '请先登录 Discord 再创建配置。';
    if (error.code === 'CONFIGURATION_QUOTA_EXCEEDED') {
      return '配置配额已用尽，请先删除不再需要的配置。';
    }
    if (error.code === 'CONFIGURATION_RESPONSE_TOO_LARGE') {
      return '该配置超过可安全展示的大小上限。';
    }
    if (error.code === 'CONFIGURATION_RESOLUTION_FAILED') {
      return error.issues[0]?.message ?? '无法识别该角色卡版本。';
    }
    return error.message;
  }
  if (error instanceof WorkshopConfigurationRequestError) return error.message;
  return '暂时无法创建配置。';
}

export function ConfigurationCreateForm({ disabled = false }: Readonly<{
  disabled?: boolean;
}>) {
  const router = useRouter();
  const inputId = useId();
  const descriptionId = `${inputId}-description`;
  const errorId = `${inputId}-error`;
  const [cardDataName, setCardDataName] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<'preview' | 'create' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const parsedName = cardDataNameSchemaV1.safeParse(cardDataName);

  function changeName(value: string) {
    setCardDataName(value);
    setPreview(null);
    setMessage(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    if (disabled) {
      setMessage('配置配额已用尽，请先删除不再需要的配置。');
      return;
    }
    if (!parsedName.success) {
      setMessage('请输入角色卡 JSON 中完整的 data.name。');
      return;
    }

    if (!preview || preview.cardDataName !== parsedName.data) {
      setPending('preview');
      try {
        const baseline = await bootstrapWorkshopConfiguration(parsedName.data);
        setPreview({
          cardDataName: parsedName.data,
          coreVersion: baseline.coreVersion,
          cardManifestHash: baseline.cardManifestHash,
          enabledNodes: baseline.presentation.nodes.filter(({ enabled }) => enabled).length,
          entryCount: baseline.presentation.nodes.reduce(
            (total, node) => total + node.entries.length,
            0,
          ),
        });
      } catch (error) {
        setMessage(userFacingError(error));
      } finally {
        setPending(null);
      }
      return;
    }

    setPending('create');
    try {
      const created = await createWorkshopConfiguration(parsedName.data);
      window.location.assign(workshopConfigurationPagePath(
        created.configuration.configurationId,
      ));
    } catch (error) {
      setMessage(userFacingError(error));
      if (shouldRefreshAfterConfigurationMutation(error)) router.refresh();
      setPending(null);
    }
  }

  return (
    <form
      className="c-panel"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <div className="c-panel__head">
        <h2 className="c-panel__title">新建配置</h2>
      </div>
      <div className="c-panel__body c-config-create__body">
        <Field data-invalid={cardDataName.length > 0 && !parsedName.success}>
          <FieldLabel htmlFor={inputId}>角色卡 data.name</FieldLabel>
          <Input
            id={inputId}
            name="cardDataName"
            value={cardDataName}
            onChange={(event) => changeName(event.currentTarget.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="例如：《道渊》 v5.2"
            maxLength={256}
            aria-invalid={cardDataName.length > 0 && !parsedName.success}
            aria-describedby={descriptionId}
            aria-errormessage={
              cardDataName.length > 0 && !parsedName.success ? errorId : undefined
            }
            required
          />
          <FieldDescription id={descriptionId}>
            从角色卡 JSON 里复制完整的 data.name，例如：《道渊》 v5.2。
            服务端用它识别对应的游戏版本与内容清单。
          </FieldDescription>
          {cardDataName.length > 0 && !parsedName.success ? (
            <FieldError id={errorId}>data.name 不能为空，且必须是规范化文本。</FieldError>
          ) : null}
        </Field>

        {preview ? (
          <section className="c-config-preview" aria-label="默认配置预览">
            <dl className="c-facts">
              <div className="c-facts__row">
                <dt>识别 Core</dt>
                <dd>v{preview.coreVersion}</dd>
              </div>
              <div className="c-facts__row">
                <dt>默认启用节点</dt>
                <dd>{preview.enabledNodes}</dd>
              </div>
              <div className="c-facts__row">
                <dt>受管条目</dt>
                <dd>{preview.entryCount}</dd>
              </div>
              <div className="c-facts__row">
                <dt>清单校验值</dt>
                <dd>
                  <code className="c-mono" title={preview.cardManifestHash}>
                    {preview.cardManifestHash.slice(0, 15)}…
                  </code>
                </dd>
              </div>
            </dl>
          </section>
        ) : null}

        <div className="c-config-create__footer">
          <p className="c-config-message" aria-live="polite">
            {message ?? (disabled
              ? '配置配额已用尽；删除旧配置后可继续创建。'
              : (
              preview
                ? '确认后将保存一份独立的服务端配置；Core 版本变化需要新建配置。'
                : '先校验角色卡版本，预览服务端推导出的默认配置。'
              ))}
          </p>
          <Button type="submit" size="lg" disabled={pending !== null || disabled}>
            {pending === 'preview'
              ? '正在校验…'
              : pending === 'create'
                ? '正在创建…'
                : preview
                  ? '确认创建配置'
                  : disabled
                    ? '配额已用尽'
                    : '校验并预览'}
          </Button>
        </div>
      </div>
    </form>
  );
}
