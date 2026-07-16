'use client';

import { useEffect, type ReactNode } from 'react';
import {
  createEmbedCloseMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  isParentToIframeEmbedMessage,
  type IframeToParentEmbedMessage,
} from '@/modules/catalog/modal/embed/protocol';

type EmbedModalBridgeProps = {
  canonicalPath: string;
  children: ReactNode;
};

export function EmbedModalBridge({
  canonicalPath,
  children,
}: EmbedModalBridgeProps) {
  useEffect(() => {
    document.documentElement.dataset.embed = 'true';
    return () => {
      delete document.documentElement.dataset.embed;
    };
  }, []);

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

  return <div className="c-embed-modal-root">{children}</div>;
}

export function postEmbedClose(): void {
  if (typeof window === 'undefined') {
    return;
  }

  postToParent(createEmbedCloseMessage());
}

function postToParent(message: IframeToParentEmbedMessage): void {
  window.parent.postMessage(message, '*');
}
