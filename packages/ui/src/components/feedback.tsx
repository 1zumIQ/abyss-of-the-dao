'use client';

import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon } from '@daoyuan/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import { cn } from '@daoyuan/ui/cn';

type FeedbackTone = 'error' | 'warning' | 'success' | 'info';

export interface FeedbackHintProps {
  label: string;
  message?: string | null;
  tone?: FeedbackTone;
  children?: ReactNode;
  descriptionId?: string;
  announce?: boolean;
}

const icons = { error: CircleAlert, warning: TriangleAlert, success: CircleCheck, info: Info };
const toneLabels = { error: '错误', warning: '警告', success: '反馈', info: '说明' };

/** A permanent trailing slot; details open outside the surrounding layout. */
export function FeedbackHint({
  label, message, tone = 'error', children, descriptionId, announce = true,
}: FeedbackHintProps) {
  const Icon = icons[tone];
  return (
    <>
      <span className="inline-flex size-8 shrink-0 items-center justify-center">
        {message ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`查看${label}${toneLabels[tone]}`}
                className={cn(tone === 'error' && 'text-destructive', tone === 'warning' && 'text-warning-foreground')}
              >
                <Icon aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label={`${label}${toneLabels[tone]}`}
              className="max-h-[min(60dvh,24rem)] overflow-y-auto break-words [overflow-wrap:anywhere]"
            >
              <p className="m-0 text-sm leading-relaxed">{message}</p>
              {children}
            </PopoverContent>
          </Popover>
        ) : null}
      </span>
      {announce || descriptionId ? (
        <span
          id={descriptionId}
          className="sr-only"
          aria-live={announce ? (tone === 'error' || tone === 'warning' ? 'assertive' : 'polite') : undefined}
          aria-atomic="true"
          role={announce && message ? (tone === 'error' || tone === 'warning' ? 'alert' : 'status') : undefined}
        >
          {message}
        </span>
      ) : null}
    </>
  );
}

/** Compose with InputGroupInput/InputGroupTextarea to retain native control APIs. */
export function InputFeedback({
  children, details, className, ...feedback
}: Omit<FeedbackHintProps, 'children'> & {
  children: ReactNode;
  details?: ReactNode;
  className?: string;
}) {
  return (
    <InputGroup className={className}>
      {children}
      <InputGroupAddon align="inline-end" className="self-start py-0">
        <FeedbackHint {...feedback}>{details}</FeedbackHint>
      </InputGroupAddon>
    </InputGroup>
  );
}

/** Stable one-line status; complete, wrapping details remain available on demand. */
export function FeedbackStatus({
  summary, className, children, ...feedback
}: FeedbackHintProps & { summary?: string; className?: string }) {
  const message = feedback.message;
  const tone = feedback.tone ?? 'error';
  return (
    <div className={cn('flex h-8 min-w-0 items-center justify-end gap-2', className)}>
      <span
        aria-label={feedback.label}
        aria-live={tone === 'error' || tone === 'warning' ? 'assertive' : 'polite'}
        aria-atomic="true"
        className={cn('min-w-0 truncate text-sm', tone === 'error' ? 'text-destructive' : 'text-muted-foreground')}
        role={message ? (tone === 'error' || tone === 'warning' ? 'alert' : 'status') : undefined}
      >
        {message ? (summary ?? message) : null}
      </span>
      <FeedbackHint {...feedback} announce={false}>{children}</FeedbackHint>
    </div>
  );
}
