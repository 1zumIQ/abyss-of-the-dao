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
import { ConfigConfirmDialog } from './ConfigConfirmDialog';

function errorMessage(error: unknown): string {
  if (error instanceof WorkshopConfigurationApiError) {
    if (error.code === 'CONFIGURATION_REVISION_CONFLICT') {
      return '配置已被其他修改更新，正在读取最新状态。';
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
  const [open, setOpen] = useState(false);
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

  return (
    <>
      <Button
        type="button"
        variant="destructive"
        onClick={() => {
          setMessage(null);
          setOpen(true);
        }}
      >
        删除配置
      </Button>
      <ConfigConfirmDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!pending) setOpen(nextOpen);
        }}
        title="删除这份配置？"
        description="删除后无法恢复，并会立即释放这份配置占用的配额空间。"
        confirmLabel={pending ? '正在删除…' : '确认删除'}
        busy={pending}
        message={message}
        onConfirm={() => void remove()}
      />
    </>
  );
}
