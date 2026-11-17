'use client';

import type { ReactNode } from 'react';

import { StatePanel } from '@daoyuan/ui/state-panel';

import {
  EmbedModalBridge,
  postEmbedClose,
} from '@daoyuan/modal/embed/ui/modal-bridge';
import { ModalFrame } from '@daoyuan/modal/frame';

export type EmbedStatusProps = Readonly<{
  canonicalPath: string;
  title: string;
  description: string;
  busy?: boolean;
  action?: ReactNode;
  icon?: ReactNode;
  /** `error` for failures; see StatePanel. */
  tone?: 'neutral' | 'error';
  details?: ReactNode;
  presentation?: 'modal' | 'page';
}>;

/** Embedded loading, access and error states: the shared state panel inside the embed modal or page. */
export function EmbedStatus({
  action,
  icon,
  tone,
  busy = false,
  canonicalPath,
  description,
  details,
  title,
  presentation = 'modal',
}: EmbedStatusProps) {
  const content = (
    <StatePanel
      className="c-embed-status__panel"
      icon={icon}
      tone={tone}
      title={title}
      description={description}
      action={action}
      details={details}
    />
  );
  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      {presentation === 'page' ? (
        <main className="c-embed-status c-embed-status--page" aria-label={title} aria-busy={busy || undefined}>
          {content}
        </main>
      ) : (
        <ModalFrame
          ariaLabel={title}
          ariaBusy={busy || undefined}
          dialogClassName="c-embed-status"
          onRequestClose={postEmbedClose}
        >
          {content}
        </ModalFrame>
      )}
    </EmbedModalBridge>
  );
}
