import type { Metadata } from 'next';
import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { formatWikiTitle, WIKI_SITE_NAME } from '@/modules/catalog/publishing/metadata';
import type { ShareLandingResult } from '@/modules/catalog/sharing/server';

const messages = defineMessages({
  en: {
    characterLoreExcerpt: '{name} character lore excerpt',
    expiredTitle: 'Share expired',
    expiredDescription: 'This share link has expired. Visit the {siteName} home page.',
    expiredToast: 'This share link has expired',
  },
  zh: {
    characterLoreExcerpt: '{name} 的角色设定片段',
    expiredTitle: '分享已过期',
    expiredDescription: '这个分享链接已过期，请访问 {siteName} 首页。',
    expiredToast: '这个分享链接已过期',
  },
});

export function metadataFromShareLanding(
  result: Exclude<ShareLandingResult, { kind: 'invalid' }>,
  canonicalPath: string,
  locale: Locale,
): Metadata {
  const title = result.kind === 'expired'
    ? formatWikiTitle(translate(messages, locale, 'expiredTitle'))
    : result.shareLanding.rev === 2 || result.shareLanding.fragment
      ? formatWikiTitle(translate(messages, locale, 'characterLoreExcerpt', { name: result.character.name }))
      : result.title;
  const description = result.kind === 'expired'
    ? translate(messages, locale, 'expiredDescription', { siteName: WIKI_SITE_NAME })
    : result.description;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      type: 'website',
      url: canonicalPath,
      siteName: WIKI_SITE_NAME,
      title,
      description,
      images: [
        {
          url: result.ogImagePath,
          width: 1200,
          height: 630,
          alt: title,
          type: 'image/png',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [result.ogImagePath],
    },
  };
}

export async function ShareLandingBackground({ result, locale }: {
  result: Exclude<ShareLandingResult, { kind: 'invalid' }>;
  locale: Locale;
}) {
  const initialShareToastMessage = result.kind === 'expired'
    ? translate(messages, locale, 'expiredToast')
    : undefined;

  return (
    <>
      {await VersionGallery({
        version: result.backgroundVersion,
        initialShareToastMessage,
      })}
    </>
  );
}
