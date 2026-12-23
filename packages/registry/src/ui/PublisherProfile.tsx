'use client';

import type { ReactNode } from 'react';
import type { PublicPublisherDetailV1 } from '@daoyuan/registry/domain/contracts';

export function PublisherProfile({ publisher, avatar }: Readonly<{
  publisher: PublicPublisherDetailV1;
  avatar: ReactNode;
}>) {
  return <header className="c-directory__banner c-directory__banner--publisher c-app-entrance__lead">
    {avatar}
    <div className="c-pub-profile__text">
      <h1>{publisher.currentDisplayName}</h1>
    </div>
  </header>;
}
