import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell } from '../../../../../components/CharacterModalShell';
import { normalizeVersionKey } from '../../../../../config/versions';
import type { CharacterRecord } from '../../../../../domain/character';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getCharacterDetailRouteData } from '../../../../../server/character-data';
import { resolveShareLandingFromSearchParams } from '../../../../../server/share-resolution';

type ModalCharacterPageParams = {
  version: string;
  name: string;
};

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function navigationEntryToCharacter(entry: { id: number; name: string; aliases: string[] }): CharacterRecord {
  return {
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
  };
}

export default async function ModalCharacterPage({ params, searchParams }: ModalCharacterPageProps) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(characterPath(version, routeData.canonicalName));
  }

  const shareLanding = await resolveShareLandingFromSearchParams({
    routeName: routeData.character.name,
    routeVersion: version,
    searchParams: await searchParams ?? {},
  });

  return (
    <CharacterModalShell
      character={routeData.character}
      version={version}
      navigationCharacters={routeData.charactersForNavigation.map(navigationEntryToCharacter)}
      shareLanding={shareLanding}
    />
  );
}
