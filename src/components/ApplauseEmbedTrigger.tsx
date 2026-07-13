'use client';

import { useCallback } from 'react';
import type { ApplauseFeedbackPresentation } from '../applause/feedback-presentation';
import type { CharacterRecord } from '../domain/character';
import type { ApplauseEmbedState } from '../widget/applause-embed-messages';
import {
  ApplauseControl,
  type ApplauseTriggerRenderState,
} from './ApplauseButton';
import { useApplauseCharacterConsumer } from './ApplauseProvider';

type ApplauseEmbedTriggerProps = {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  onAction: (count: number, continuous: boolean) => void;
  onFeedbackPresentationChange: (presentation: ApplauseFeedbackPresentation | null) => void;
  onStateChange: (state: ApplauseEmbedState) => void;
};

/** Native, visually empty interaction target retained inside the iframe. */
export function ApplauseEmbedTrigger({
  character,
  onAction,
  onFeedbackPresentationChange,
  onStateChange,
}: ApplauseEmbedTriggerProps) {
  useApplauseCharacterConsumer(character.id);
  const renderTrigger = useCallback(({
    authBusy,
    disabled,
    handlers,
    holdState,
    label,
    open,
    ownerId,
    triggerRef,
  }: ApplauseTriggerRenderState) => (
    <button
      ref={triggerRef}
      type="button"
      className="c-applause-embed__trigger"
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? `${ownerId}-count-popover` : undefined}
      disabled={disabled}
      aria-busy={authBusy || undefined}
      data-applause-feedback-trigger={ownerId}
      data-hold-state={holdState}
      {...handlers}
    />
  ), []);

  return (
    <ApplauseControl
      character={character}
      onAction={onAction}
      onFeedbackPresentationChange={onFeedbackPresentationChange}
      onStateChange={onStateChange}
      renderFeedback={false}
      renderTrigger={renderTrigger}
    />
  );
}
