'use client';

import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';
import { useSWRConfig } from 'swr';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { releasePublicationStatusSchema } from '@/modules/publication/domain';
import { workshopDataInvalidations } from '@/modules/client-data';

import { retryPublicationUiCommandSchema } from './commands';
import { sendWorkshopMutation, WorkshopMutationError } from '@/modules/shell/ui';

const retryResponseSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    releasePublicationId: retryPublicationUiCommandSchema.shape.data
      .shape.releasePublicationId,
    status: releasePublicationStatusSchema,
  }),
});

type PublicationRetryProps = Readonly<{
  releasePublicationId: string;
  canRetry: boolean;
}>;

export function PublicationRetry({
  releasePublicationId,
  canRetry,
}: PublicationRetryProps) {
  const { mutate } = useSWRConfig();
  const [clientRequestId, setClientRequestId] = useState(() => uuidV7());
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function retry(): Promise<void> {
    setPending(true);
    setMessage(null);
    try {
      const command = retryPublicationUiCommandSchema.parse({
        schemaVersion: 1,
        data: { releasePublicationId, clientRequestId },
      });
      await sendWorkshopMutation({
        pathname: `/workshop/api/review/publications/${releasePublicationId}/attempts`,
        body: command,
        responseSchema: retryResponseSchema,
      });
      setClientRequestId(uuidV7());
      setMessage('重试已登记；发布任务将在持久化状态上继续执行。');
      await Promise.all(
        workshopDataInvalidations.reviewPublicationRetried(releasePublicationId)
          .map((key) => mutate(key)),
      );
    } catch (error) {
      setMessage(
        error instanceof WorkshopMutationError
          ? error.message
          : '发布重试未登记，请重新读取状态',
      );
    } finally {
      setPending(false);
    }
  }

  if (!canRetry) return null;

  return (
    <div className="c-review-actions">
      <Button
        disabled={pending}
        onClick={() => { void retry(); }}
        type="button"
        variant="outline"
      >
        {pending ? '正在登记重试…' : '重试发布'}
      </Button>
      {message ? <p aria-live="polite" className="c-review-message">{message}</p> : null}
    </div>
  );
}
