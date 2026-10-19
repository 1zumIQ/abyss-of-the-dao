'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { MessageSquarePlus } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { MAX_REVIEW_FEEDBACK_ITEMS } from '@/modules/review/domain';
import { messages } from '@/modules/review/ui/client/messages';

import {
  createEmptyFeedbackDraft,
  type FeedbackDraft,
  type ReviewLocatorOptions,
} from './commands';
import { FeedbackLocatorEditor } from './feedback-locator-editor';

type ReviewFeedbackListProps = Readonly<{
  disabled: boolean;
  feedback: readonly FeedbackDraft[];
  onChange: (feedback: readonly FeedbackDraft[]) => void;
  options: ReviewLocatorOptions;
}>;

/** Edits precise rejection feedback and keeps focus on a live control. */
export function ReviewFeedbackList({
  disabled,
  feedback,
  onChange,
  options,
}: ReviewFeedbackListProps) {
  const translateCopy = useTranslations(messages);
  const draftCounter = useRef(0);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const removeTriggers = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<string | 'add' | null>(null);

  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === null) return;
    pendingFocus.current = null;
    const target = pending === 'add'
      ? addTrigger.current
      : removeTriggers.current.get(pending);
    target?.focus({ preventScroll: true });
  }, [feedback]);

  function add(): void {
    if (feedback.length >= MAX_REVIEW_FEEDBACK_ITEMS) return;
    draftCounter.current += 1;
    onChange([...feedback, createEmptyFeedbackDraft(String(draftCounter.current))]);
  }

  function remove(key: string): void {
    const removedIndex = feedback.findIndex((item) => item.key === key);
    if (removedIndex < 0) return;
    const focusTarget = feedback[removedIndex + 1] ?? feedback[removedIndex - 1];
    pendingFocus.current = focusTarget?.key ?? 'add';
    onChange(feedback.filter((item) => item.key !== key));
  }

  return (
    <div className="c-review-form">
      <div className="c-review-feedback-group__head">
        <div>
          <h4 className="c-review-feedback-group__title">{translateCopy("reviewdecisionform.preciseFeedbackOptional")}</h4>
          <p className="c-review-message">
            {translateCopy("reviewdecisionform.locationFeedbackIsSentToTheAuthorWithThe")}</p>
        </div>
        <Button
          aria-label={translateCopy("reviewdecisionform.addLocationIssue")}
          disabled={disabled || feedback.length >= MAX_REVIEW_FEEDBACK_ITEMS}
          onClick={add}
          ref={addTrigger}
          type="button"
          variant="outline"
        >
          <MessageSquarePlus aria-hidden="true" data-icon="inline-start" />
          {translateCopy("reviewdecisionform.addIssue")}</Button>
      </div>
      {feedback.length > 0 ? (
        <ul className="c-review-feedback-list">
          {feedback.map((item, index) => (
            <FeedbackLocatorEditor
              feedback={item}
              key={item.key}
              onChange={(next) => onChange(feedback.map((current) => (
                current.key === next.key ? next : current
              )))}
              onRemove={() => remove(item.key)}
              options={options}
              removeButtonLabel={translateCopy("reviewdecisionform.removeLocationIssue", { value1: String(index + 1) })}
              removeButtonRef={(node) => {
                if (node) removeTriggers.current.set(item.key, node);
                else removeTriggers.current.delete(item.key);
              }}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
