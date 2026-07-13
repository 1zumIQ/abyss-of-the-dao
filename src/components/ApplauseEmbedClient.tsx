'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { ApplauseFeedbackPresentation } from '../applause/feedback-presentation';
import type { CharacterRecord } from '../domain/character';
import {
  createApplauseEmbedActionMessage,
  createApplauseEmbedFeedbackMessage,
  createApplauseEmbedOverlayMessage,
  createApplauseEmbedReadyMessage,
  createApplauseEmbedStateMessage,
  type ApplauseEmbedMessage,
  type ApplauseEmbedState,
} from '../widget/applause-embed-messages';
import { ApplauseEmbedTrigger } from './ApplauseEmbedTrigger';

type ApplauseEmbedClientProps = {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  instanceId?: string;
  parentOrigin?: string;
};

export function ApplauseEmbedClient({
  character,
  instanceId = 'direct',
  parentOrigin,
}: ApplauseEmbedClientProps) {
  const targetOrigin = resolveTargetOrigin(parentOrigin);
  const overlayOpenRef = useRef<boolean | undefined>(undefined);
  const post = useCallback((message: ApplauseEmbedMessage) => {
    if (window.parent !== window) window.parent.postMessage(message, targetOrigin);
  }, [targetOrigin]);
  const publishState = useCallback((state: ApplauseEmbedState) => {
    post(createApplauseEmbedStateMessage(instanceId, state));
  }, [instanceId, post]);
  const publishAction = useCallback((count: number, continuous: boolean) => {
    post(createApplauseEmbedActionMessage(instanceId, count, continuous));
  }, [instanceId, post]);
  const publishFeedbackPresentation = useCallback((
    presentation: ApplauseFeedbackPresentation | null,
  ) => {
    post(createApplauseEmbedFeedbackMessage(instanceId, presentation));
  }, [instanceId, post]);

  useEffect(() => {
    document.documentElement.dataset.embed = 'applause';
    post(createApplauseEmbedReadyMessage(instanceId));

    const publishOverlay = () => {
      const open = Boolean(
        document.querySelector('[data-daoyuan-auth-prompt][data-state="open"]'),
      );
      if (overlayOpenRef.current === open) return;
      overlayOpenRef.current = open;
      post(createApplauseEmbedOverlayMessage(instanceId, open));
    };
    const syncDocumentState = () => {
      if (process.env.NODE_ENV !== 'production') {
        document.querySelectorAll<HTMLElement>('nextjs-portal').forEach((portal) => {
          portal.style.display = 'none';
        });
      }
      publishOverlay();
    };
    syncDocumentState();

    const observer = new MutationObserver(syncDocumentState);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-state'],
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      overlayOpenRef.current = undefined;
      if (document.documentElement.dataset.embed === 'applause') {
        delete document.documentElement.dataset.embed;
      }
    };
  }, [instanceId, post]);

  return (
    <main className="c-applause-embed" aria-label={`${character.name} 点赞`}>
      <ApplauseEmbedTrigger
        character={character}
        onAction={publishAction}
        onFeedbackPresentationChange={publishFeedbackPresentation}
        onStateChange={publishState}
      />
    </main>
  );
}

function resolveTargetOrigin(value: string | undefined): string {
  if (!value) return '*';
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : '*';
  } catch {
    return '*';
  }
}
