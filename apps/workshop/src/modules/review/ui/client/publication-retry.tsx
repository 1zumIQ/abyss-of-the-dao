'use client';

import { Button } from '@daoyuan/ui/button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { releasePublicationStatusSchema } from '@/modules/publication/domain';

import { retryPublicationUiCommandSchema } from './commands';
import { sendWorkshopMutation, WorkshopMutationError } from '@/modules/shell/ui';
import styles from './client.module.css';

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
  const router = useRouter();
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
      router.refresh();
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
    <div className={styles.cReviewStack}>
      <Button
        disabled={pending}
        onClick={() => { void retry(); }}
        type="button"
        variant="outline"
      >
        {pending ? '正在登记重试…' : '幂等重试发布'}
      </Button>
      {message ? <p aria-live="polite" className={styles.cReviewMuted}>{message}</p> : null}
    </div>
  );
}
