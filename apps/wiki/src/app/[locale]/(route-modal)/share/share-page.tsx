import type { Metadata } from 'next';
import { defineMessages, selectMessage, translate, type Locale } from '@daoyuan/i18n/core';
import { localeAlternates, openGraphLocale } from '@daoyuan/i18n/routing';
import { shareOgImagePathForLocale } from '@daoyuan/sharing/server/landing';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { formatWikiTitle, WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import type { ShareLandingResult } from '@/platform/sharing/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const messages = defineMessages({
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
  const title = result.kind === 'expired'
    ? formatWikiTitle(translate(messages, locale, 'expiredTitle'))
    : result.shareLanding.rev === 2 || result.shareLanding.fragment
      ? formatWikiTitle(translate(messages, locale, 'characterLoreExcerpt', { name: result.character.name }))
      : result.title;
  const description = result.kind === 'expired'
    ? translate(messages, locale, 'expiredDescription', { siteName: WIKI_SITE_NAME })
    : result.description;
  const alternates = localeAlternates(sharePath, locale);
  const ogImagePath = shareOgImagePathForLocale(result.ogImagePath, locale);

  return {
    title,
    description,
    alternates,
    openGraph: {
      ...openGraphLocale(locale),
      type: 'website',
      url: alternates.canonical,
      siteName: WIKI_SITE_NAME,
      title,
      description,
      images: [
        {
          url: ogImagePath,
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
      images: [ogImagePath],
    },
  };
}

export function ShareLandingBackground({ result }: {
  result: Exclude<ShareLandingResult, { kind: 'invalid' }>;
}) {
  return runPromise(Effect.gen(function* () {
    const initialShareToastMessage = result.kind === 'expired'
      ? selectMessage(messages, 'expiredToast')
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
