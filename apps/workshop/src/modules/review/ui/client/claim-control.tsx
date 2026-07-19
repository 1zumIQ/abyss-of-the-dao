'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  acquireReviewClaimTransportCommandSchemaV1,
  releaseReviewClaimCommandSchemaV1,
  reviewClaimTransportResponseSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
  type ReviewClaimTransportV1,
} from '@/modules/review/domain';

import { sendWorkshopMutation, WorkshopMutationError } from '@/modules/shell/ui';
import styles from './client.module.css';

type ReviewClaimControlProps = Readonly<{
  submissionId: string;
  mutationToken: string;
  initialClaim: ReviewClaimTransportV1;
}>;

function formatExpiry(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function ReviewClaimControl({
  submissionId,
  mutationToken,
  initialClaim,
}: ReviewClaimControlProps) {
  const router = useRouter();
  const [claim, setClaim] = useState(initialClaim);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function acquire(): Promise<void> {
    setPending(true);
    setMessage(null);
    try {
      const command = acquireReviewClaimTransportCommandSchemaV1.parse({
        schemaVersion: WorkshopReviewProtocolSchemaVersion,
        data: { submissionId, mutationToken },
      });
      const response = await sendWorkshopMutation({
        pathname: `/workshop/api/review/submissions/${submissionId}/claim`,
        body: command,
        responseSchema: reviewClaimTransportResponseSchemaV1,
      });
      setClaim(response.data.advisoryClaim);
      setMessage('领取状态已更新。最终操作仍会重新校验权限。');
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof WorkshopMutationError
          ? error.message
          : '领取状态未更新，请重试',
      );
    } finally {
      setPending(false);
    }
  }

  async function release(): Promise<void> {
    if (!claim.ownedByViewer || claim.releaseToken === null) return;
    setPending(true);
    setMessage(null);
    try {
      const command = releaseReviewClaimCommandSchemaV1.parse({
        schemaVersion: WorkshopReviewProtocolSchemaVersion,
        data: {
          submissionId,
          claimId: claim.releaseToken.claimId,
          claimGeneration: claim.releaseToken.claimGeneration,
        },
      });
      const response = await sendWorkshopMutation({
        pathname: `/workshop/api/review/submissions/${submissionId}/claim`,
        method: 'DELETE',
        body: command,
        responseSchema: reviewClaimTransportResponseSchemaV1,
      });
      setClaim(response.data.advisoryClaim);
      setMessage('已释放领取。');
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof WorkshopMutationError
          ? error.message
          : '领取状态未更新，请重试',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="review-claim-title"
      className={`${styles.cReviewPanel} ${styles.cReviewStack}`}
    >
      <div className={styles.cReviewHeader}>
        <div>
          <h2 className={styles.cReviewPanelTitle} id="review-claim-title">协作领取</h2>
          <p className={styles.cReviewMuted}>领取是十分钟协作提示，不授予或阻止审核权限。</p>
        </div>
        <Badge variant={claim.expiresAt !== null ? 'secondary' : 'outline'}>
          {claim.expiresAt !== null
            ? `已领取至 ${formatExpiry(claim.expiresAt)}`
            : '尚未领取'}
        </Badge>
      </div>
      <div className={styles.cReviewFormActions}>
        <Button
          disabled={pending}
          onClick={() => { void acquire(); }}
          type="button"
          variant="outline"
        >
          {pending ? '正在更新…' : claim.claimed ? '续期或接管' : '领取审核'}
        </Button>
        {claim.ownedByViewer && claim.releaseToken !== null ? (
          <Button
            disabled={pending}
            onClick={() => { void release(); }}
            type="button"
            variant="ghost"
          >
            释放领取
          </Button>
        ) : null}
      </div>
      {message ? <p aria-live="polite" className={styles.cReviewMuted}>{message}</p> : null}
    </section>
  );
}
