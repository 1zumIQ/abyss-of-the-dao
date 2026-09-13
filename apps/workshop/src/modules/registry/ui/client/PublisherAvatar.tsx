'use client';

import { useState } from 'react';

import { publisherInitial } from '@/modules/registry/domain/presentation';

export interface PublisherAvatarProps {
  avatarUrl: string | null;
  displayName: string;
  variant?: 'profile' | 'byline';
}

/**
 * 发布者页头头像:优先展示作者头像图像,加载失败(或没有头像)
 * 时回退为衬线首字 monogram。纯装饰,对辅助技术隐藏。
 * 失败状态按 URL 记录,跨发布者导航切换头像地址后自动重试图像。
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
