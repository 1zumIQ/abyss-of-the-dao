'use client';

import { useEffect, type ReactNode } from 'react';
import {
  createEmbedCloseMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  isParentToIframeEmbedMessage,
  type IframeToParentEmbedMessage,
} from '../widget/embed-messages';

type EmbedModalBridgeProps = {
  canonicalPath: string;
  children: ReactNode;
};

export function EmbedModalBridge({
  canonicalPath,
  children,
}: EmbedModalBridgeProps) {
  useEffect(() => {
    postToParent(createEmbedReadyMessage());
  }, []);

  useEffect(() => {
    postToParent(createEmbedRouteChangeMessage(canonicalPath));
  }, [canonicalPath]);

  useEffect(() => {
    function handleMessage(event: MessageEvent<unknown>): void {
      if (event.source !== window.parent) {
        return;
      }

      if (!isParentToIframeEmbedMessage(event.data)) {
        return;
      }

      if (event.data.type === 'close-request') {
        postEmbedClose();
        return;
      }

      document.querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: EMBED_BACKGROUND_OVERRIDE }} />
      {children}
    </>
  );
}

export function postEmbedClose(): void {
  if (typeof window === 'undefined') {
    return;
  }

  postToParent(createEmbedCloseMessage());
}

const EMBED_BACKGROUND_OVERRIDE = `
  html,
  body {
    background: transparent !important;
    background-image: none !important;
  }
  .l-modal-backdrop {
    background: rgba(5, 6, 4, 0.36) !important;
  }
`;

function postToParent(message: IframeToParentEmbedMessage): void {
  window.parent.postMessage(message, '*');
}
