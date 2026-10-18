'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import type { ReactNode } from 'react';
import type { PublicPublisherDetailV1 } from '@/modules/registry/domain/contracts';

export function PublisherProfile({ publisher, avatar }: Readonly<{
  publisher: PublicPublisherDetailV1;
  avatar: ReactNode;
}>) {
  const t = useTranslations(registryMessages);
  return <header className="c-directory__banner c-directory__banner--publisher c-app-entrance__lead">
    {avatar}
    <div className="c-pub-profile__text">
      <h1>{publisher.currentDisplayName}</h1>
      <p>{t("browse_this_publisher_s_official_dlc_and_community_mod")}</p>
    </div>
  </header>;
}
