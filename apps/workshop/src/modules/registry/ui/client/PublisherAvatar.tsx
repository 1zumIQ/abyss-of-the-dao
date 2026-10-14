'use client';

import { useState } from 'react';

import { publisherInitial } from '@/modules/registry/domain/presentation';

export interface PublisherAvatarProps {
  avatarUrl: string | null;
  displayName: string;
  variant?: 'profile' | 'byline';
}

/**
 * Prefer the publisher avatar; fall back to a decorative serif initial on failure or absence. Track failures by
 * URL so changing publishers retries the new image.
 */
export function PublisherAvatar({
  avatarUrl,
  displayName,
  variant = 'profile',
}: PublisherAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = avatarUrl !== null && failedUrl !== avatarUrl;
  return (
    <span className={variant === 'profile' ? 'c-pub-profile__avatar' : 'c-pub-byline__avatar'} aria-hidden="true">
      {showImage ? (
        // Public avatars load directly from Discord; no image optimizer or referrer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          src={avatarUrl}
          onError={() => setFailedUrl(avatarUrl)}
        />
      ) : (
        publisherInitial(displayName)
      )}
    </span>
  );
}
