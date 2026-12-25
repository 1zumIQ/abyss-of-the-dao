'use client';

import * as Effect from 'effect/Effect';
import { lazy, Suspense, useEffect, useState, type ComponentType, type LazyExoticComponent } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
import { useToast } from '@daoyuan/ui/toast';

type LazyPartProps = Readonly<{
  open: boolean;
  onOpenChange(open: boolean): void;
}>;

/** Long enough to read the sentence and reach its action. */
const UNAVAILABLE_TOAST_DURATION_MS = 6_000;

/**
 * Stands in for a part that did not load. Left open, the part's owner would
 * wait on something that is not on screen, so opening it ends at once with the
 * reason. The toast offers a reload because browsers may remember a failed
 * module for as long as the document lives.
 */
function UnavailablePart({ open, onOpenChange }: LazyPartProps) {
  const t = useTranslations(uiMessages);
  const { showToast } = useToast();
  useEffect(() => {
    if (!open) return;
    showToast({
      message: t('partUnavailable'),
      tone: 'error',
      duration: UNAVAILABLE_TOAST_DURATION_MS,
      action: { label: t('reload'), onClick: () => window.location.reload() },
    });
    onOpenChange(false);
  }, [open, onOpenChange, showToast, t]);
  return null;
}

/**
 * `React.lazy` for a part that opens over the page, which the page can go on
 * without. React rethrows a failed import where the part renders, which
 * replaces the whole page, and a chunk is gone after a deployment. Here the
 * failure is reported like an uncaught error, a person who opens the part is
 * told, and the next open loads it again.
 */
export function lazyPart<Props extends LazyPartProps>(
  load: () => Promise<{ default: ComponentType<Props> }>,
): ComponentType<Props> {
  const createPart = (): LazyExoticComponent<ComponentType<Props>> => lazy(() => runPromise(portStep(load).pipe(
    Effect.catch((error) => Effect.sync(() => {
      globalThis.reportError(error);
      // React keeps the first result of a lazy component, so another attempt needs another component.
      latestPart = createPart();
      return { default: UnavailablePart };
    })),
  )));
  let latestPart = createPart();

  return function LazyPart(props: Props) {
    // Only an open takes the latest attempt: a failed one must settle, not load again by itself.
    const [{ open, Part }, setAttempt] = useState({ open: props.open, Part: latestPart });
    if (open !== props.open) setAttempt({ open: props.open, Part: props.open ? latestPart : Part });
    // The boundary sits below the attempt, because React drops the state of a component that suspends on mount.
    return <Suspense fallback={null}><Part {...props} /></Suspense>;
  };
}
