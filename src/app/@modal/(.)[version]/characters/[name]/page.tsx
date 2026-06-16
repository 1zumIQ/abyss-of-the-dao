import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell, MissingCharacterModalShell } from '../../../../../components/CharacterModalShell';
import { normalizeVersionKey } from '../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getModalCharacterRouteData, getVersionDataset } from '../../../../../server/character-data';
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
  const resolvedSearchParams = await searchParams ?? {};
  const queryVersion = normalizeVersionKey(firstSearchParamValue(resolvedSearchParams[MODAL_VERSION_PARAM]));
  const routeVersion = normalizeVersionKey(rawVersion) ?? queryVersion;
  
  if (!routeVersion) notFound();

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

  const dataset = await getVersionDataset(navigationVersion);

  return (
    <CharacterModalShell
      character={routeData.character}
      version={version}
      navigationVersion={navigationVersion}
      navigationCharacters={dataset.characters}
      shareLanding={shareLanding}
      availableVersions={routeData.versionsWithCharacter}
    />
  );
}
