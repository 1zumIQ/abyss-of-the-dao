'use client';

import { PublisherAvatar } from './PublisherAvatar';
import Link from 'next/link';

import {
  publisherPageRoute,
} from '@/modules/registry/domain/presentation';
import type { PublicPublisherSummaryV1 } from '@/modules/registry/domain/contracts';

export interface PublisherIdentityProps {
  publisher: PublicPublisherSummaryV1 | null;
  linked?: boolean;
  /**
   * compact:仅头像与名称,用于卡片元信息等高密度位置;
   * 默认完整形态附带 publisherId 副行。
   */
  variant?: 'full' | 'compact';
}

export function PublisherIdentity({
  publisher,
  linked = true,
  variant = 'full',
}: PublisherIdentityProps) {
  const compact = variant === 'compact';
  const compactClass = compact ? ' c-pub-byline--compact' : '';
  if (!publisher) {
    return (
      <span className={`c-pub-byline c-pub-byline--official${compactClass}`}>
        <span className="c-pub-byline__avatar" aria-hidden="true">道</span>
        <span className="c-pub-byline__text">
          <strong>道渊官方</strong>
          {compact ? null : <small>官方发布</small>}
        </span>
      </span>
    );
  }

  const content = (
    <>
      <PublisherAvatar variant="byline" avatarUrl={publisher.currentAvatarUrl} displayName={publisher.currentDisplayName} />
      <span className="c-pub-byline__text">
        <strong title={publisher.currentDisplayName}>{publisher.currentDisplayName}</strong>
        {compact ? null : <small>{publisher.publisherId}</small>}
      </span>
    </>
  );

  return linked ? (
    <Link
      className={`c-pub-byline${compactClass}`}
      href={publisherPageRoute(publisher.publisherId)}
    >
      {content}
    </Link>
  ) : (
    <span className={`c-pub-byline${compactClass}`}>{content}</span>
  );
}
