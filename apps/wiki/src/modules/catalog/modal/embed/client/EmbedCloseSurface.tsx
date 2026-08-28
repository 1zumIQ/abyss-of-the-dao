'use client';

import { postEmbedClose } from '@daoyuan/catalog/embed/ui/modal-bridge';

type EmbedCloseSurfaceProps = {
  title: string;
  description: string;
};

export function EmbedCloseSurface({
  title,
  description,
}: EmbedCloseSurfaceProps) {
  return (
    <button
      type="button"
      className="c-embed-close-surface"
      aria-label="关闭嵌入窗口"
      onClick={postEmbedClose}
    >
      <span className="c-embed-close-surface__panel">
        <span className="c-embed-close-surface__title">{title}</span>
        <span className="c-embed-close-surface__description">{description}</span>
      </span>
    </button>
  );
}
