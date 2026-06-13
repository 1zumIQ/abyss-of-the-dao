import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { VERSION_LABELS, normalizeVersionKey } from '../../../../config/versions';
import { CharacterDetailView } from '../../../../components/CharacterDetailView';
import { characterPath, isCanonicalRouteName } from '../../../../domain/characterRoute';
import { getAllCharacterRouteParams, resolveCharacterRouteName } from '../../../../server/character-data';

type CharacterPageParams = {
  version: string;
  name: string;
};

export const dynamicParams = false;

export async function generateStaticParams() {
  return getAllCharacterRouteParams({ includeAliases: true });
}

export async function generateMetadata({ params }: { params: Promise<CharacterPageParams> }): Promise<Metadata> {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const resolution = await resolveCharacterRouteName(version, rawName);
  if (!resolution) return {};

  const url = characterPath(version, resolution.canonicalName);
  const ogUrl = `/api/og?name=${encodeURIComponent(resolution.canonicalName)}&version=${version}`;

  return {
    title: `${resolution.canonicalName} - ${VERSION_LABELS[version]} - 《道渊》人物小全`,
    description: resolution.character.identity || resolution.character.description || resolution.character.rawText.slice(0, 120),
    alternates: {
      canonical: url,
    },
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

  const resolution = await resolveCharacterRouteName(version, rawName);
  if (!resolution) notFound();

  if (!isCanonicalRouteName(rawName, resolution.canonicalName)) {
    redirect(characterPath(version, resolution.canonicalName));
  }

  return <CharacterDetailView character={resolution.character} version={version} />;
}
