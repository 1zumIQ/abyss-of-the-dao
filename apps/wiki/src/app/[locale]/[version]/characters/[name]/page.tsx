import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { VERSION_LABELS, normalizeVersionKey } from '@daoyuan/content/versioning';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import {
  absoluteAgentUrl,
} from '@/platform/publishing/server/agent-markdown-paths';
import {
  characterMarkdownPath,
} from '@daoyuan/publishing/paths';
import { formatWikiTitle, localizedPageMetadata } from '@/platform/publishing/metadata';
import { parseLocale } from '@daoyuan/i18n/core';
import { getCharacterPageRouteData } from '@/shared/catalog/character-detail-projection';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type CharacterPageParams = {
  version: string;
  name: string;
};

// Keep the canonical document/RSC pair cacheable while intercepted modal
// variants remain contextual and no-store. Characters render on demand; the
// characters layout rejects unknown versions, and an unknown name is a stored 404.
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export function generateMetadata({ params }: { params: Promise<CharacterPageParams & { locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, version: rawVersion, name: rawName } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    const version = normalizeVersionKey(rawVersion);
    if (!locale || !version) return {};

    const resolution = yield* portStep(() => wikiCatalog.resolveCharacterRouteName(version, rawName));
    if (!resolution) return {};

    const description = yield* portStep(() => wikiCatalog.getCharacterTermSummary(version, resolution.character));
    const page = localizedPageMetadata(
      characterPath(version, resolution.canonicalName),
      locale,
      isAgentFriendlyEnabled(process.env)
        ? { 'text/markdown': absoluteAgentUrl(characterMarkdownPath(version, resolution.canonicalName)) }
        : undefined,
    );
    const ogUrl = `/api/og?name=${encodeURIComponent(resolution.canonicalName)}&version=${version}&lang=${locale}`;
    const socialTitle = formatWikiTitle(resolution.canonicalName);

    return {
      title: formatWikiTitle(resolution.canonicalName, VERSION_LABELS[version]),
      description,
      alternates: page.alternates,
      openGraph: {
        ...page.openGraph,
        title: socialTitle,
        description,
        images: [
          {
            url: ogUrl,
            width: 1200,
            height: 630,
            alt: socialTitle,
          },
        ],
      },
      twitter: {
        card: 'summary_large_image',
        title: socialTitle,
        description,
        images: [ogUrl],
      },
    };
  }));
}

export default function CharacterPage({ params }: { params: Promise<CharacterPageParams> }) {
  return runPromise(Effect.gen(function* () {
    const { version: rawVersion, name: rawName } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();

    const routeData = yield* portStep(() => getCharacterPageRouteData(wikiCatalog, version, rawName));
    if (!routeData) notFound();

    if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
      redirect(characterPath(version, routeData.canonicalName));
    }

    return (
      <>
        <StandaloneCharacterPage
          entry={{ kind: 'builtin', version, character: routeData.character }}
          neighbours={routeData.neighbours}
          characterLinks={routeData.characterLinks}
          loreEntriesForLinks={routeData.loreEntriesForLinks}
        />
      </>
    );
  }));
}
