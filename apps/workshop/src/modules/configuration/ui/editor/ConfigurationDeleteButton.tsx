'use client';

import { Button } from '@daoyuan/ui/button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { workshopConfigurationsPagePath } from '@/modules/configuration/domain';

import {
  deleteWorkshopConfiguration,
  shouldRefreshAfterConfigurationMutation,
  WorkshopConfigurationApiError,
  WorkshopConfigurationRequestError,
} from '../api';

function errorMessage(error: unknown): string {
  if (error instanceof WorkshopConfigurationApiError) {
    if (error.code === 'CONFIGURATION_REVISION_CONFLICT') {
      return '配置 revision 已变化，正在读取最新状态。';
    }
    if (error.code === 'CONFIGURATION_NOT_FOUND') return '该配置已不存在。';
    return error.message;
  }
  if (error instanceof WorkshopConfigurationRequestError) return error.message;
  return '暂时无法删除该配置。';
}

export function ConfigurationDeleteButton({
  configurationId,
  revision,
}: Readonly<{
  configurationId: string;
  revision: number;
}>) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function remove() {
    setPending(true);
    setMessage(null);
    try {
      await deleteWorkshopConfiguration({ configurationId, expectedRevision: revision });
      window.location.assign(workshopConfigurationsPagePath());
    } catch (error) {
      setMessage(errorMessage(error));
      if (shouldRefreshAfterConfigurationMutation(error)) router.refresh();
      setPending(false);
    }
  }

  if (!confirming) {
    return (
      <Button
        type="button"
        variant="destructive"
        onClick={() => setConfirming(true)}
      >
        删除配置
      </Button>
    );
  }

  return (
    <div className="c-configuration-delete">
      <p>
        删除后无法恢复，并会立即释放这份配置占用的持久化配额。
      </p>
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            setConfirming(false);
            setMessage(null);
          }}
        >
          取消
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={pending}
          onClick={() => void remove()}
        >
          {pending ? '正在删除…' : '确认永久删除'}
        </Button>
      </div>
      <span aria-live="polite">{message}</span>
    </div>
  );
}
