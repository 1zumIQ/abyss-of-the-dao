'use client';

import type { ReactNode } from 'react';

import {
  EmbedModalBridge,
  postEmbedClose,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import { ModalFrame } from '@daoyuan/catalog/modal/frame';

export type WorkshopEmbedStatusProps = Readonly<{
  canonicalPath: string;
  title: string;
  description: string;
  busy?: boolean;
  action?: ReactNode;
  icon?: ReactNode;
  presentation?: 'modal' | 'page';
}>;

export function WorkshopEmbedStatus({
  action,
  icon,
  busy = false,
  canonicalPath,
  description,
  title,
  presentation = 'modal',
}: WorkshopEmbedStatusProps) {
  const content = (
    <div className={`c-workshop-embed-status__content${icon ? ' c-workshop-embed-status__content--illustrated' : ''}`}>
      {icon ? <div className="c-empty__illustration" aria-hidden="true">{icon}</div> : null}
      <h1 className="c-workshop-embed-status__title">{title}</h1>
      <p className="c-workshop-embed-status__description">{description}</p>
      {action}
    </div>
  );
  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      {presentation === 'page' ? (
        <main className="c-workshop-embed-status c-workshop-embed-status--page" aria-label={title} aria-busy={busy || undefined}>
          {content}
        </main>
      ) : (
        <ModalFrame
          ariaLabel={title}
          ariaBusy={busy || undefined}
          dialogClassName="c-workshop-embed-status"
          onRequestClose={postEmbedClose}
        >
          {content}
        </ModalFrame>
      )}
    </EmbedModalBridge>
  );
}
