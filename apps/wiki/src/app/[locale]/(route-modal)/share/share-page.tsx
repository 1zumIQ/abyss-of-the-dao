import type { Metadata } from 'next';
import { defineMessages, selectMessage, translate, type Locale } from '@daoyuan/i18n/core';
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

type ShownShareLanding = Exclude<ShareLandingResult, { kind: 'invalid' }>;

/** A landing's own title and description, which quote none of the sharer's words. */
function landingText(result: ShownShareLanding, locale: Locale): { title: string; description: string } {
  if (result.kind === 'expired') {
    return {
      title: formatWikiTitle(translate(sharePageMessages, locale, 'expiredTitle')),
      description: translate(sharePageMessages, locale, 'expiredDescription', { siteName: WIKI_SITE_NAME }),
    };
  }
  const { name, description, isExcerpt } = result.kind === 'ready'
    ? { name: result.shareLanding.name, description: result.description, isExcerpt: result.shareLanding.rev === 2 }
    : {
        name: result.entry.document.title,
        description: result.entry.document.summary,
        isExcerpt: result.shareLanding.fragment !== undefined,
      };
  return {
    title: formatWikiTitle(isExcerpt ? translate(sharePageMessages, locale, 'characterLoreExcerpt', { name }) : name),
    description,
  };
}

/**
 * Link-preview metadata in the page's language: a `/zh/share/<id>` address
 * renders Chinese, names itself canonical, lists every language's address and
 * draws its preview image in that language.
 */
export function metadataFromShareLanding(
  result: ShownShareLanding,
  sharePath: string,
  locale: Locale,
): Metadata {
  const { title, description } = landingText(result, locale);
  const page = localizedPageMetadata(sharePath, locale, { path: result.ogImagePath, alt: title });

  return {
    ...page,
    title,
    description,
    // A share holds one person's words until it expires; the page it opens is the one to index.
    robots: { index: false },
    openGraph: { ...page.openGraph, type: 'website', title, description },
    twitter: { ...page.twitter, title, description },
  };
}

export function ShareLandingBackground({ result }: {
  result: ShownShareLanding;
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
