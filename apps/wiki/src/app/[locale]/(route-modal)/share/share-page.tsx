import type { Metadata } from 'next';
import { defineMessages, selectMessage, translate, type Locale } from '@daoyuan/i18n/core';
import { SHARE_OG_IMAGE_SIZE } from '@daoyuan/sharing/domain';
import { shareOgImagePathForLocale } from '@daoyuan/sharing/server/landing';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { formatWikiTitle, WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import type { ShareLandingResult } from '@/platform/sharing/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const sharePageMessages = defineMessages({
  en: {
    characterLoreExcerpt: '{name} lore excerpt',
    expiredTitle: 'Share expired',
    expiredDescription: 'This link has expired. Visit the {siteName} home page.',
    expiredToast: 'Share link expired',
  },
  zh: {
    characterLoreExcerpt: '{name} 设定片段',
    expiredTitle: '分享已过期',
    expiredDescription: '链接已过期，请访问 {siteName} 首页。',
    expiredToast: '分享链接已过期',
  },
});

/**
 * Link-preview metadata in the page's language: a `/zh/share/<id>` address
 * renders Chinese, names itself canonical, lists every language's address and
 * draws its preview image in that language.
 */
export function metadataFromShareLanding(
  result: Exclude<ShareLandingResult, { kind: 'invalid' }>,
  sharePath: string,
  locale: Locale,
): Metadata {
  const title = formatWikiTitle(result.kind === 'expired'
    ? translate(sharePageMessages, locale, 'expiredTitle')
    : result.shareLanding.rev === 2
      ? translate(sharePageMessages, locale, 'characterLoreExcerpt', { name: result.shareLanding.name })
      : result.shareLanding.name);
  const description = result.kind === 'expired'
    ? translate(sharePageMessages, locale, 'expiredDescription', { siteName: WIKI_SITE_NAME })
    : result.description;
  const page = localizedPageMetadata(sharePath, locale);
  const ogImagePath = shareOgImagePathForLocale(result.ogImagePath, locale);

  return {
    title,
    description,
    alternates: page.alternates,
    openGraph: {
      ...page.openGraph,
      type: 'website',
      title,
      description,
      images: [
        {
          url: ogImagePath,
          ...SHARE_OG_IMAGE_SIZE,
          alt: title,
          type: 'image/png',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImagePath],
    },
  };
}

export function ShareLandingBackground({ result }: {
  result: Exclude<ShareLandingResult, { kind: 'invalid' }>;
}) {
  return runPromise(Effect.gen(function* () {
    const initialShareToastMessage = result.kind === 'expired'
      ? selectMessage(sharePageMessages, 'expiredToast')
      : undefined;

    return (
      <>
        {(yield* portStep(() => VersionGallery({
          version: result.backgroundVersion,
          initialShareToastMessage,
        })))}
      </>
    );
  }));
}
