'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { PublisherAvatar } from './PublisherAvatar';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';

import {
  publisherPageRoute,
} from '@daoyuan/registry/domain/presentation';
import type { PublicPublisherSummaryV1 } from '@daoyuan/registry/domain/contracts';

interface PublisherIdentityProps {
  publisher: PublicPublisherSummaryV1 | null;
  linked?: boolean;
  /** Compact identity shows avatar and name for dense card metadata; the full variant also shows publisherId. */
  variant?: 'full' | 'compact';
}

export function PublisherIdentity({
  publisher,
  linked = true,
  variant = 'full',
}: PublisherIdentityProps) {
  const t = useTranslations(registryMessages);
  const compact = variant === 'compact';
  const compactClass = compact ? ' c-pub-byline--compact' : '';
  if (!publisher) {
    return (
      <span className={`c-pub-byline c-pub-byline--official${compactClass}`}>
        <span className="c-pub-byline__avatar" aria-hidden="true">{t("d")}</span>
        <span className="c-pub-byline__text">
          <strong>{t("daoyuan_official")}</strong>
          {compact ? null : <small>{t("official_release")}</small>}
        </span>
      </span>
    );
  }

  const content = (
    <>
      <PublisherAvatar variant="byline" avatarUrl={publisher.currentAvatarUrl} displayName={publisher.currentDisplayName} />
      <span className="c-pub-byline__text">
        <strong title={publisher.currentDisplayName}>{publisher.currentDisplayName}</strong>
        {compact ? null : <small>{t("community_mod_long")}</small>}
      </span>
    </>
  );

  return linked ? (
    <IntentPrefetchLink
      className={`c-pub-byline${compactClass}`}
      href={publisherPageRoute(publisher.publisherId)}
      prefetchMode="full"
    >
      {content}
    </IntentPrefetchLink>
  ) : (
    <span className={`c-pub-byline${compactClass}`}>{content}</span>
  );
}
