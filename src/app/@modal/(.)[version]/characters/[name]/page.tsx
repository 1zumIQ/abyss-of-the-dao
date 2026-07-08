import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell, MissingCharacterModalShell } from '../../../../../components/CharacterModalShell';
import { normalizeVersionKey } from '../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getAllModalCharacterRouteParams, getModalCharacterRouteData } from '../../../../../server/character-data';

type ModalCharacterPageParams = {
  version: string;
  name: string;
};

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
};

export async function generateStaticParams() {
  return getAllModalCharacterRouteParams();
}

export default async function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getModalCharacterRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(characterPath(version, routeData.canonicalName));
  }

  if (routeData.kind === 'missing-in-version') {
    return (
      <MissingCharacterModalShell
        name={routeData.canonicalName}
        version={version}
        availableVersions={routeData.versionsWithCharacter}
        surface="default"
      />
    );
  }

  return (
    <CharacterModalShell
      character={routeData.character}
      version={version}
      linkableCharacters={routeData.charactersForNavigation}
      loreEntriesForLinks={routeData.loreEntriesForLinks}
      availableVersions={routeData.versionsWithCharacter}
      initialImageSize={routeData.character.imageSize}
      surface="default"
    />
  );
}
