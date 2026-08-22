import type { ReactNode } from 'react';

import type {
  PublicPublisherDetailV1,
} from '@/modules/registry/domain/contracts';

export interface PublisherProfileProps {
  publisher: PublicPublisherDetailV1;
  packageDirectory: ReactNode;
  /** 页头头像(含加载失败回退),由 client 页面组合传入。 */
  avatar: ReactNode;
  /** 页顶导航(返回目录链接),由 client 页面组合传入。 */
  backLink?: ReactNode;
}

export function PublisherProfile({
  publisher,
  packageDirectory,
  avatar,
  backLink,
}: PublisherProfileProps) {
  return (
    <div className="l-container l-stack">
      {backLink}
      <header className="c-pub-profile">
        {avatar}
        <div className="c-pub-profile__text">
          <h1 className="c-pub-profile__name">{publisher.currentDisplayName}</h1>
          <code className="c-pub-profile__id">@{publisher.publisherId}</code>
        </div>
      </header>
      {packageDirectory}
    </div>
  );
}
