import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { VERSION_LABELS, normalizeVersionKey } from '@daoyuan/content/versioning';
import { StandaloneCharacterPage } from '@/modules/catalog/character-detail/ui';
import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import {
  getAllCharacterRouteParams,
  getCharacterTermSummary,
  resolveCharacterRouteName,
} from '@/modules/catalog/character/query';
import {
  absoluteAgentUrl,
} from '@/modules/catalog/publishing/server/agent-markdown-paths';
import {
  characterMarkdownPath,
} from '@daoyuan/publishing/paths';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import { getCharacterDetailRouteData } from '@/modules/catalog/character-detail/server';

type CharacterPageParams = {
  version: string;
  name: string;
};

// Keep the canonical document/RSC pair cacheable while intercepted modal
// variants remain contextual and no-store.
export const dynamic = 'force-static';
export const revalidate = false;

export async function generateStaticParams() {
  return getAllCharacterRouteParams();
}

export async function generateMetadata({ params }: { params: Promise<CharacterPageParams> }): Promise<Metadata> {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const resolution = await resolveCharacterRouteName(version, rawName);
  if (!resolution) return {};

  const description = await getCharacterTermSummary(version, resolution.character);
  const url = characterPath(version, resolution.canonicalName);
  const alternates = isAgentFriendlyEnabled(process.env)
    ? {
      canonical: url,
      types: {
        'text/markdown': absoluteAgentUrl(characterMarkdownPath(version, resolution.canonicalName)),
      },
    }
    : { canonical: url };
  const ogUrl = `/api/og?name=${encodeURIComponent(resolution.canonicalName)}&version=${version}`;
  const socialTitle = formatWikiTitle(resolution.canonicalName);

  return {
    title: formatWikiTitle(resolution.canonicalName, VERSION_LABELS[version]),
    description,
    alternates,
    openGraph: {
      title: socialTitle,
      description,
      url,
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
}

export default async function CharacterPage({ params }: { params: Promise<CharacterPageParams> }) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(characterPath(version, routeData.canonicalName));
  }

  return (
    <>
      <StandaloneCharacterPage
        character={routeData.character}
        version={version}
        navigationCharacters={routeData.charactersForNavigation}
        loreEntriesForLinks={routeData.loreEntriesForLinks}
      />
    </>
  );
}
