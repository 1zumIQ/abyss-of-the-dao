'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';
import { useSWRConfig } from 'swr';

import {
  acquireReviewClaimTransportCommandSchemaV1,
  releaseReviewClaimCommandSchemaV1,
  reviewClaimTransportResponseSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
  type ReviewClaimTransportV1,
} from '@/modules/review/domain';
import { workshopDataInvalidations } from '@/modules/client-data';

import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
} from '@/modules/shell/ui';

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
  const { mutate } = useSWRConfig();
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
      setMessage('领取状态已更新。提交决定时仍会校验权限。');
      for (const key of workshopDataInvalidations.reviewClaimChanged(submissionId)) {
        void mutate(key);
      }
    } catch (error) {
      setMessage(presentWorkshopMutationFailure(error, '领取状态未更新，请重试'));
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
      setMessage('已取消领取。');
      for (const key of workshopDataInvalidations.reviewClaimChanged(submissionId)) {
        void mutate(key);
      }
    } catch (error) {
      setMessage(presentWorkshopMutationFailure(error, '领取状态未更新，请重试'));
    } finally {
      setPending(false);
    }
  }

  return (
    <div aria-labelledby="review-claim-title" className="c-review-claim" role="group">
      <div className="c-review-claim__head">
        <div>
          <h3 className="c-review-claim__title" id="review-claim-title">协作领取</h3>
          <p className="c-review-message">领取用于告诉其他审核者你正在处理这条提交,十分钟后自动过期,不影响任何人的审核权限。</p>
        </div>
        <Badge variant={claim.expiresAt !== null ? 'secondary' : 'outline'}>
          {claim.expiresAt !== null
            ? `已领取至 ${formatExpiry(claim.expiresAt)}`
            : '尚未领取'}
        </Badge>
      </div>
      <div className="c-review-actions">
        <Button
          disabled={pending}
          onClick={() => { void acquire(); }}
          type="button"
          variant="outline"
        >
          {pending
            ? '正在更新…'
            : !claim.claimed
              ? '领取审核'
              : claim.ownedByViewer
                ? '延长领取'
                : '接管审核'}
        </Button>
        {claim.ownedByViewer && claim.releaseToken !== null ? (
          <Button
            disabled={pending}
            onClick={() => { void release(); }}
            type="button"
            variant="ghost"
          >
            取消领取
          </Button>
        ) : null}
      </div>
      {message ? <p aria-live="polite" className="c-review-message">{message}</p> : null}
    </div>
  );
}
