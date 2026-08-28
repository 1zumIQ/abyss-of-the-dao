'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import {
  createEmbedCloseMessage,
  createEmbedErrorMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  decodeParentToIframeEmbedMessage,
  encodeDaoyuanEmbedMessage,
  type IframeToParentEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';

export type EmbedModalBridgeProps = {
  canonicalPath: string;
  children: ReactNode;
};

/**
 * Shared iframe lifecycle bridge for every DaoYuan modal surface.
 *
 * Surface-specific rendering and close controls stay outside this component;
 * both Wiki and Workshop speak the same validated parent/iframe protocol.
 */
export function EmbedModalBridge({
  canonicalPath,
  children,
}: EmbedModalBridgeProps) {
  const readyPostedRef = useRef(false);
  const announcedPathRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    document.documentElement.dataset.embed = 'true';
    return () => {
      delete document.documentElement.dataset.embed;
    };
  }, []);

  useEffect(() => {
    if (readyPostedRef.current) return;
    readyPostedRef.current = true;
    postToParent(createEmbedReadyMessage());
  }, []);

  useEffect(() => {
    if (announcedPathRef.current === canonicalPath) return;
    announcedPathRef.current = canonicalPath;
    postToParent(createEmbedRouteChangeMessage(canonicalPath));
  }, [canonicalPath]);

  useEffect(() => {
    function handleMessage(event: MessageEvent<unknown>): void {
      if (event.source !== window.parent) {
        return;
      }

      const message = decodeParentToIframeEmbedMessage(event.data);
      if (!message) return;

      if (message.type === 'close-request') {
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
  postToParent(createEmbedCloseMessage());
}

export function postEmbedError(message: string, path?: string): void {
  postToParent(createEmbedErrorMessage(message, path));
}

function postToParent(message: IframeToParentEmbedMessage): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.parent.postMessage(encodeDaoyuanEmbedMessage(message), '*');
}
