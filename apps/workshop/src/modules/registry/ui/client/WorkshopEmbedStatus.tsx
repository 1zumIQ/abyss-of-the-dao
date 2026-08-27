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
}>;

export function WorkshopEmbedStatus({
  action,
  busy = false,
  canonicalPath,
  description,
  title,
}: WorkshopEmbedStatusProps) {
  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <ModalFrame
        ariaLabel={title}
        ariaBusy={busy || undefined}
        dialogClassName="c-workshop-embed-status"
        onRequestClose={postEmbedClose}
      >
        <div className="c-workshop-embed-status__content">
          <h1 className="c-workshop-embed-status__title">{title}</h1>
          <p className="c-workshop-embed-status__description">{description}</p>
          {action}
        </div>
      </ModalFrame>
    </EmbedModalBridge>
  );
}
