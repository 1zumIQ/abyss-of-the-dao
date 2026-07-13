'use client';

import { useCallback, useState } from 'react';
import type { ApplauseFeedbackPresentation } from '../applause/feedback-presentation';
import type { CharacterRecord } from '../domain/character';
import {
  ApplauseControl,
  type ApplauseControlState,
  type ApplauseTriggerRenderState,
} from './ApplauseButton';
import { useApplauseCharacterConsumer } from './ApplauseProvider';

type ApplauseEmbedTriggerProps = {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  onAction: (count: number, continuous: boolean) => void;
  onFeedbackPresentationChange: (presentation: ApplauseFeedbackPresentation | null) => void;
  onStateChange: (state: ApplauseControlState) => void;
};

/** Native, visually empty interaction target retained inside the iframe. */
export function ApplauseEmbedTrigger({
  character,
  onAction,
  onFeedbackPresentationChange,
  onStateChange,
}: ApplauseEmbedTriggerProps) {
  const [rankingRequested, setRankingRequested] = useState(false);
  useApplauseCharacterConsumer(character.id, rankingRequested);
  const handleAction = useCallback((count: number, continuous: boolean) => {
    setRankingRequested(true);
    onAction(count, continuous);
  }, [onAction]);
  const renderTrigger = useCallback(({
    authBusy,
    disabled,
    handlers,
    holdState,
    label,
    ownerId,
    triggerRef,
  }: ApplauseTriggerRenderState) => (
    <button
      ref={triggerRef}
      type="button"
      className="c-applause-embed__trigger"
      aria-label={label}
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
      announceFeedback={false}
      onAction={handleAction}
      onFeedbackPresentationChange={onFeedbackPresentationChange}
      onStateChange={onStateChange}
      renderFeedback={false}
      renderTrigger={renderTrigger}
    />
  );
}
