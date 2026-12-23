import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { VERSION_LABELS, normalizeVersionKey } from '@daoyuan/content/versioning';
import { PageSources } from '@/app/composition/PageSources';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import { parseLocale } from '@daoyuan/i18n/core';
import { SHARE_OG_IMAGE_SIZE } from '@daoyuan/sharing/domain';
import { directShareOgImagePath, shareOgImagePathForLocale } from '@daoyuan/sharing/server/landing';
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

    const character = yield* portStep(() => wikiCatalog.findDatasetCharacterByName(version, rawName));
    if (!character) return {};

    const description = yield* portStep(() => wikiCatalog.getCharacterTermSummary(version, character));
    const page = localizedPageMetadata(characterPath(version, character.name), locale);
    const ogUrl = shareOgImagePathForLocale(
      directShareOgImagePath({ name: character.name, version }),
      locale,
    );
    const socialTitle = formatWikiTitle(character.name);

    return {
      title: formatWikiTitle(character.name, VERSION_LABELS[version]),
      description,
      alternates: page.alternates,
      openGraph: {
        ...page.openGraph,
        title: socialTitle,
        description,
        images: [
          {
            url: ogUrl,
            ...SHARE_OG_IMAGE_SIZE,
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

export default function CharacterPage({ params }: { params: Promise<CharacterPageParams & { locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, version: rawVersion, name: rawName } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();

    const routeData = yield* portStep(() => getCharacterPageRouteData(wikiCatalog, version, rawName));
    if (!routeData) notFound();

    if (!isCanonicalRouteName(rawName, routeData.character.name)) {
      redirect(characterPath(version, routeData.character.name));
    }

    return (
      <StandaloneCharacterPage
        entry={{ kind: 'builtin', version, character: routeData.character }}
        neighbours={routeData.neighbours}
        characterLinks={routeData.characterLinks}
        loreEntriesForLinks={routeData.loreEntriesForLinks}
      >
        <PageSources
          locale={locale}
          page={characterPath(version, routeData.character.name)}
          section="character"
          version={version}
        />
      </StandaloneCharacterPage>
    );
  }));
}
