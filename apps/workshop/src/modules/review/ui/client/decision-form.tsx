'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldDescription,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Separator } from '@daoyuan/ui/separator';
import { Textarea } from '@daoyuan/ui/textarea';
import { useRef, useState } from 'react';
import { useSWRConfig } from 'swr';

import {
  MAX_REVIEW_FEEDBACK_ITEMS,
  reviewDecisionTransportResponseSchemaV1,
} from '@/modules/review/domain';
import { workshopDataInvalidations } from '@/modules/client-data';

import {
  buildApproveCommand,
  buildRejectCommand,
  createEmptyFeedbackDraft,
  type FeedbackDraft,
  type ReviewLocatorOptions,
} from './commands';
import { sendWorkshopMutation, WorkshopMutationError } from '@/modules/shell/ui';
import { FeedbackLocatorEditor } from './feedback-locator-editor';

type ReviewDecisionFormProps = Readonly<{
  submissionId: string;
  mutationToken: string;
  locatorOptions: ReviewLocatorOptions;
}>;

export function ReviewDecisionForm({
  submissionId,
  mutationToken,
  locatorOptions,
}: ReviewDecisionFormProps) {
  const { mutate } = useSWRConfig();
  const feedbackCounter = useRef(0);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<readonly FeedbackDraft[]>([]);
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function addFeedback(): void {
    if (feedback.length >= MAX_REVIEW_FEEDBACK_ITEMS) return;
    feedbackCounter.current += 1;
    const draft = createEmptyFeedbackDraft(String(feedbackCounter.current));
    setFeedback((current) => [...current, draft]);
  }

  function updateFeedback(next: FeedbackDraft): void {
    setFeedback((current) => current.map((item) => (
      item.key === next.key ? next : item
    )));
  }

  function removeFeedback(key: string): void {
    setFeedback((current) => current.filter((item) => item.key !== key));
  }

  async function submitDecision(
    action: 'approve' | 'reject',
    command: unknown,
  ): Promise<void> {
    setPendingAction(action);
    setMessage(null);
    try {
      await sendWorkshopMutation({
        pathname: `/workshop/api/review/submissions/${submissionId}/decisions`,
        body: command,
        responseSchema: reviewDecisionTransportResponseSchemaV1,
      });
      setMessage(
        action === 'approve'
          ? '批准决定已持久化，发布任务将独立执行。'
          : '驳回决定与精确反馈已保存。',
      );
      await Promise.all(
        workshopDataInvalidations.reviewDecisionChanged(submissionId)
          .map((key) => mutate(key)),
      );
    } catch (error) {
      setMessage(
        error instanceof WorkshopMutationError
          ? error.message
          : '审核决定未完成，请重新读取后重试',
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function approve(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    try {
      await submitDecision('approve', buildApproveCommand({
        submissionId,
        mutationToken,
        note,
      }));
    } catch {
      setMessage('批准备注不符合要求，请检查后重试');
    }
  }

  async function reject(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    try {
      await submitDecision('reject', buildRejectCommand({
        submissionId,
        mutationToken,
        reason,
        feedback,
      }));
    } catch (error) {
      setMessage(
        error instanceof TypeError
          ? error.message
          : '请填写驳回原因，并检查每条反馈的目标与定位格式',
      );
    }
  }

  const pending = pendingAction !== null;

  return (
    <section
      aria-labelledby="review-decision-title"
      className="c-panel c-review-section"
      id="review-section-decision"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-decision-title">审核决定</h2>
        <p className="c-panel__meta">
          操作会再次校验当前角色、提交版本与依赖可发布性。
        </p>
      </div>

      <div className="c-panel__body c-review-section__body">
        <div className="c-review-decision-grid">
          <form
            className="c-review-decision-panel"
            onSubmit={(event) => { void approve(event); }}
          >
            <h3 className="c-review-decision-panel__title">批准并发布</h3>
            <Field>
              <FieldLabel htmlFor="review-approval-note">审核备注(可选)</FieldLabel>
              <Textarea
                id="review-approval-note"
                maxLength={2_000}
                onChange={(event) => setNote(event.currentTarget.value)}
                value={note}
              />
              <FieldDescription>
                批准会先保存不可变决定,再启动独立 ReleasePublication。
              </FieldDescription>
            </Field>
            <div className="c-review-actions">
              <Button disabled={pending} type="submit">
                {pendingAction === 'approve' ? '正在批准…' : '确认批准并启动发布'}
              </Button>
            </div>
          </form>

          <form
            className="c-review-decision-panel"
            onSubmit={(event) => { void reject(event); }}
          >
            <h3 className="c-review-decision-panel__title">驳回并要求修订</h3>
            <Field>
              <FieldLabel htmlFor="review-rejection-reason">整版驳回原因</FieldLabel>
              <Textarea
                id="review-rejection-reason"
                maxLength={4_000}
                onChange={(event) => setReason(event.currentTarget.value)}
                required
                value={reason}
              />
            </Field>

            <Separator />

            <div className="c-review-form">
              <div className="c-review-claim__head">
                <div>
                  <h4 className="c-review-claim__title">精确反馈(可选)</h4>
                  <p className="c-review-message">
                    定位会进入作者修订草稿;V1 不建立评论讨论串。
                  </p>
                </div>
                <Button
                  disabled={pending || feedback.length >= MAX_REVIEW_FEEDBACK_ITEMS}
                  onClick={addFeedback}
                  type="button"
                  variant="outline"
                >
                  添加定位问题
                </Button>
              </div>
              {feedback.length > 0 ? (
                <ul className="c-review-feedback-list">
                  {feedback.map((item) => (
                    <FeedbackLocatorEditor
                      feedback={item}
                      key={item.key}
                      onChange={updateFeedback}
                      onRemove={() => removeFeedback(item.key)}
                      options={locatorOptions}
                    />
                  ))}
                </ul>
              ) : (
                <p className="c-review-message">
                  未添加精确定位;仍可只填写整版驳回原因。
                </p>
              )}
            </div>

            <div className="c-review-actions">
              <Button disabled={pending} type="submit" variant="destructive">
                {pendingAction === 'reject' ? '正在驳回…' : '确认驳回'}
              </Button>
            </div>
          </form>
        </div>

        {message ? (
          <p aria-live="polite" className="c-review-message">{message}</p>
        ) : null}
      </div>
    </section>
  );
}
