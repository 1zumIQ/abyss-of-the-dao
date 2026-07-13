'use client';

import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { getApplauseDisplayValue } from '../applause/display';
import type { CharacterRecord } from '../domain/character';
import type { ApplauseEmbedState } from '../widget/applause-embed-messages';
import {
  useApplauseCharacter,
  useApplauseCharacterConsumer,
  useApplauseStore,
} from './ApplauseProvider';
import { useApplauseAuthorization } from './useApplauseAuthorization';
import { useApplauseLongPress } from './useApplauseLongPress';

type ApplauseEmbedTriggerProps = {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  onAction: (count: number, continuous: boolean) => void;
  onStateChange: (state: ApplauseEmbedState) => void;
};

/** Native, visually empty interaction target retained inside the iframe. */
export function ApplauseEmbedTrigger({
  character,
  onAction,
  onStateChange,
}: ApplauseEmbedTriggerProps) {
  const store = useApplauseStore();
  const snapshot = useApplauseCharacter(character.id);
  const { authorize, busy } = useApplauseAuthorization(character.id);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const ownerId = `c-applause-embed-${useId()}`;

  useApplauseCharacterConsumer(character.id);

  const noop = useCallback(() => undefined, []);
  const { handlers, holdState } = useApplauseLongPress({
    authorize,
    characterId: character.id,
    disabled: snapshot.writeDisabled,
    onAccepted: onAction,
    onLongPressStart: noop,
    onLongPressStop: noop,
    ownerId,
    store,
    triggerRef,
  });
  const display = useMemo(() => getApplauseDisplayValue({
    displayWeek: snapshot.displayWeek,
    optimisticDelta: snapshot.optimisticDelta,
    readState: snapshot.readState,
  }), [snapshot.displayWeek, snapshot.optimisticDelta, snapshot.readState]);
  const state = useMemo<ApplauseEmbedState>(() => ({
    busy,
    ...(display.numericValue === undefined ? {} : { count: display.numericValue }),
    countText: display.text,
    disabled: snapshot.writeDisabled,
    displayState: display.kind,
    holdState,
  }), [busy, display.kind, display.numericValue, display.text, holdState, snapshot.writeDisabled]);

  useEffect(() => {
    onStateChange(state);
  }, [onStateChange, state]);

  const label = `为 ${character.name} 点赞`;
  return (
    <button
      ref={triggerRef}
      type="button"
      className="c-applause-embed__trigger"
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={snapshot.writeDisabled}
      data-hold-state={holdState}
      {...handlers}
    />
  );
}
