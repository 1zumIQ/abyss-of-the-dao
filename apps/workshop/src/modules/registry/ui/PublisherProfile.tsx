import type { ReactNode } from 'react';
import type { PublicPublisherDetailV1 } from '@/modules/registry/domain/contracts';

export function PublisherProfile({ publisher, avatar }: Readonly<{
  publisher: PublicPublisherDetailV1;
  avatar: ReactNode;
}>) {
  return <header className="c-directory__banner c-directory__banner--publisher">
    {avatar}
    <div className="c-pub-profile__text">
      <h1>{publisher.currentDisplayName}</h1>
      <p>浏览该作者的官方 DLC 与社区 MOD</p>
    </div>
  </header>;
}
