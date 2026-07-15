import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '../../../../config/agent-friendly.cjs';
import { VERSION_LABELS, normalizeVersionKey } from '@/modules/catalog/versioning';
import { StandaloneCharacterPage } from '../../../../components/StandaloneCharacterPage';
import { characterPath, isCanonicalRouteName } from '@/modules/catalog/character/routes';
import { getAllCharacterRouteParams, resolveCharacterRouteName } from '@/modules/catalog/character/query';
import { absoluteAgentUrl, characterMarkdownPath } from '../../../../server/agent-markdown-paths';
import { getCharacterDetailRouteData } from '../../../../server/character-data';

type CharacterPageParams = {
  version: string;
  name: string;
};

export async function generateStaticParams() {
  return getAllCharacterRouteParams();
}

export async function generateMetadata({ params }: { params: Promise<CharacterPageParams> }): Promise<Metadata> {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const resolution = await resolveCharacterRouteName(version, rawName);
  if (!resolution) return {};

  const url = characterPath(version, resolution.canonicalName);
  const alternates = isAgentFriendlyEnabled()
    ? {
      canonical: url,
      types: {
        'text/markdown': absoluteAgentUrl(characterMarkdownPath(version, resolution.canonicalName)),
      },
    }
    : { canonical: url };
  const ogUrl = `/api/og?name=${encodeURIComponent(resolution.canonicalName)}&version=${version}`;

  return {
    title: `${resolution.canonicalName} - ${VERSION_LABELS[version]} - 《道渊》人物小全`,
    description: resolution.character.identity || resolution.character.description || resolution.character.rawText.slice(0, 120),
    alternates,
    openGraph: {
      title: `${resolution.canonicalName} - 《道渊》人物小全`,
      description: resolution.character.identity || resolution.character.description || undefined,
      url,
      images: [
        {
          url: ogUrl,
          width: 1200,
          height: 630,
          alt: `${resolution.canonicalName} - 《道渊》人物小全`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${resolution.canonicalName} - 《道渊》人物小全`,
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
        navigationCharacters={routeData.charactersForNavigation.map((entry) => ({
          id: entry.id,
          name: entry.name,
          aliases: entry.aliases,
          enabled: true,
          sourceComment: '',
          affiliation: '',
          identity: '',
          position: '',
          gender: '未知',
          world: '未知',
          realm: '未知',
          realmTier: '未知',
          appearance: '',
          personality: '',
          ability: '',
          deeds: '',
          rawText: '',
          image: '',
        }))}
        loreEntriesForLinks={routeData.loreEntriesForLinks}
      />
    </>
  );
}
