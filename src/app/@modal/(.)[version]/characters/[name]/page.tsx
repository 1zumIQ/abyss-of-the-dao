import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell, MissingCharacterModalShell } from '../../../../../components/CharacterModalShell';
import { normalizeVersionKey } from '../../../../../config/versions';
import type { CharacterRecord } from '../../../../../domain/character';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getCharacterNavigationEntries, getModalCharacterRouteData } from '../../../../../server/character-data';
import { resolveShareLandingFromSearchParams } from '../../../../../server/share-resolution';

type ModalCharacterPageParams = {
  version: string;
  name: string;
};

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

type ModalCharacterSearchParams = NonNullable<Awaited<ModalCharacterPageProps['searchParams']>>;
const MODAL_VERSION_PARAM = 'modalVersion';
const MODAL_SEQUENCE_VERSION_PARAM = 'modalSequenceVersion';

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

function appendSearchParams(path: string, searchParams: ModalCharacterSearchParams): import('next').Route {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
      continue;
    }
    params.append(key, value);
  }

  const query = params.toString();
  return (query ? `${path}?${query}` : path) as import('next').Route;
}

function firstSearchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function resolveModalSequenceVersion(searchParams: ModalCharacterSearchParams, fallbackVersion: NonNullable<ReturnType<typeof normalizeVersionKey>>): NonNullable<ReturnType<typeof normalizeVersionKey>> {
  return normalizeVersionKey(firstSearchParamValue(searchParams[MODAL_SEQUENCE_VERSION_PARAM])) ?? fallbackVersion;
}

function resolveCurrentModalVersion(searchParams: ModalCharacterSearchParams, fallbackVersion: NonNullable<ReturnType<typeof normalizeVersionKey>>): NonNullable<ReturnType<typeof normalizeVersionKey>> {
  return normalizeVersionKey(firstSearchParamValue(searchParams[MODAL_VERSION_PARAM])) ?? fallbackVersion;
}

export default async function ModalCharacterPage({ params, searchParams }: ModalCharacterPageProps) {
  const { version: rawVersion, name: rawName } = await params;
  const routeVersion = normalizeVersionKey(rawVersion);
  if (!routeVersion) notFound();

  const resolvedSearchParams = await searchParams ?? {};
  const version = resolveCurrentModalVersion(resolvedSearchParams, routeVersion);
  const navigationVersion = resolveModalSequenceVersion(resolvedSearchParams, version);

  const routeData = await getModalCharacterRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(appendSearchParams(characterPath(version, routeData.canonicalName), resolvedSearchParams));
  }

  if (routeData.kind === 'missing-in-version') {
    return (
      <MissingCharacterModalShell
        name={routeData.canonicalName}
        version={version}
        availableVersions={routeData.versionsWithCharacter}
      />
    );
  }

  const shareLanding = await resolveShareLandingFromSearchParams({
    routeName: routeData.character.name,
    routeVersion: version,
    searchParams: resolvedSearchParams,
  });

  return (
    <CharacterModalShell
      character={routeData.character}
      version={version}
      navigationVersion={navigationVersion}
      navigationCharacters={(navigationVersion === version
        ? routeData.charactersForNavigation
        : await getCharacterNavigationEntries(navigationVersion)
      ).map(navigationEntryToCharacter)}
      shareLanding={shareLanding}
      availableVersions={routeData.versionsWithCharacter}
    />
  );
}
