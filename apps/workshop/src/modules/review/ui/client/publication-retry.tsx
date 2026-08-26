'use client';

import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  retryWorkshopPublicationCommandSchemaV1,
} from '@/modules/publication/domain/browser-transport';
import {
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
} from '@/modules/publication/domain/release-publication';
import { workshopDataInvalidations } from '@/modules/client-data';

import {
  executeReviewCommand,
  refreshReviewProjection,
} from './command-outcome';
import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui/client-http';
import {
  HighRiskConfirmDialog,
} from '@/modules/shell/ui/HighRiskConfirmDialog';
import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';
import { publicationRetryConfirmationPolicy } from './high-risk-policy';

const retryResponseSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    releasePublicationId: releasePublicationIdSchema,
    status: releasePublicationStatusSchema,
  }),
});

type PublicationRetryProps = Readonly<{
  disabled?: boolean;
  onProjectionRefresh?: () => void | Promise<unknown>;
  releasePublicationId: string;
  targetLabel: string;
}>;

export function PublicationRetry({
  disabled = false,
  onProjectionRefresh,
  releasePublicationId,
  targetLabel,
}: PublicationRetryProps) {
  const { mutate } = useSWRConfig();
  const submissionPending = useRef(false);
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const [clientRequestId, setClientRequestId] = useState(() => uuidV7());
  const [pending, setPending] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);

  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && confirmationOpen) setConfirmationOpen(false);
  }

  function refreshPublicationProjections(): Promise<unknown[]> {
    return Promise.all([
      ...workshopDataInvalidations.reviewPublicationRetried(releasePublicationId)
        .map((key) => mutate(key)),
      ...(onProjectionRefresh ? [onProjectionRefresh()] : []),
    ]);
  }

  async function retry(): Promise<void> {
    if (disabled || submissionPending.current || committed) return;
    submissionPending.current = true;
    setPending(true);
    setMessage(null);
    setRefreshFailed(false);
    const outcome = await executeReviewCommand(async () => {
      const command = retryWorkshopPublicationCommandSchemaV1.parse({
        schemaVersion: 1,
        data: { clientRequestId },
      });
      return sendWorkshopMutation({
        pathname: `/workshop/api/review/publications/${releasePublicationId}/attempts`,
        body: command,
        responseSchema: retryResponseSchema,
      });
    });
    setPending(false);

    if (outcome.status === 'failed') {
      submissionPending.current = false;
      if (!(
        outcome.error instanceof WorkshopMutationError
        && outcome.error.outcomeUnknown
      )) {
        setClientRequestId(uuidV7());
      }
      setMessage(
        outcome.error instanceof WorkshopMutationError
          && outcome.error.status === 409
          && outcome.error.code === 'PUBLICATION_STATE_CONFLICT'
          ? '当前状态不允许重试'
          : presentWorkshopMutationFailure(
              outcome.error,
              '发布重试未登记，请刷新状态后重试',
            ),
      );
      return;
    }

    const committedMessage = '重试已登记；发布任务将从当前进度继续执行。';
    setCommitted(true);
    setMessage(committedMessage);
    setRefreshing(true);
    const refresh = await refreshReviewProjection(refreshPublicationProjections);
    setRefreshing(false);
    submissionPending.current = false;
    if (refresh.status === 'failed') {
      setRefreshFailed(true);
      setMessage(
        `${committedMessage}页面未能读取最新状态；请只重新读取，不要再次登记重试。`,
      );
    }
  }

  async function refreshCommittedPublication(): Promise<void> {
    if (refreshing || !committed) return;
    setRefreshing(true);
    const refresh = await refreshReviewProjection(refreshPublicationProjections);
    setRefreshing(false);
    if (refresh.status === 'failed') {
      setRefreshFailed(true);
      return;
    }
    setRefreshFailed(false);
    setMessage('发布重试已登记，最新状态已重新读取。');
  }

  return (
    <>
      <div className="c-review-actions">
        <Button
          disabled={disabled || pending || committed}
          onClick={() => setConfirmationOpen(true)}
          ref={confirmationTrigger}
          type="button"
          variant="outline"
        >
          {pending ? (
            <LoadingIcon data-icon="inline-start" />
          ) : (
            <RotateCcw aria-hidden="true" data-icon="inline-start" />
          )}
          {pending ? '正在登记重试…' : committed ? '发布重试已登记' : '重试发布'}
        </Button>
        {message ? <p aria-live="polite" className="c-review-message">{message}</p> : null}
        {committed && refreshFailed ? (
          <RefreshActionButton
            label="重新读取发布状态"
            onClick={refreshCommittedPublication}
            pending={refreshing}
            pendingLabel="正在重新读取发布状态"
          />
        ) : null}
      </div>
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          confirmationTrigger.current?.focus();
        }}
        onConfirm={() => {
          if (disabled) return;
          setConfirmationOpen(false);
          void retry();
        }}
        onOpenChange={(open) => {
          if (disabled) {
            setConfirmationOpen(false);
            return;
          }
          if (!pending) setConfirmationOpen(open);
        }}
        open={!disabled && confirmationOpen}
        policy={publicationRetryConfirmationPolicy(targetLabel)}
      />
    </>
  );
}
