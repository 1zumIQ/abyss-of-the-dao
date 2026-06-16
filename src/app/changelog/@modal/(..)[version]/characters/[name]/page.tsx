import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell, MissingCharacterModalShell } from '../../../../../../components/CharacterModalShell';
import { normalizeVersionKey } from '../../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../../domain/characterRoute';
import { getChangelogCharacterNavigationEntries } from '../../../../../../server/changelog-navigation';
import { getAllCharacterRouteParams, getModalCharacterRouteData, getVersionDataset } from '../../../../../../server/character-data';

type ChangelogModalCharacterPageParams = {
  version: string;
  name: string;
};

type ChangelogModalCharacterPageProps = {
  params: Promise<ChangelogModalCharacterPageParams>;
};

export async function generateStaticParams() {
  return getAllCharacterRouteParams();
}

export default async function ChangelogModalCharacterPage({ params }: ChangelogModalCharacterPageProps) {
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
        closeToPath="/changelog"
        modalRouteScope="changelog"
      />
    );
  }

  const dataset = await getVersionDataset(version);
  const routeNavigationEntries = await getChangelogCharacterNavigationEntries();

  return (
    <CharacterModalShell
      character={routeData.character}
      version={version}
      navigationVersion={version}
      navigationCharacters={dataset.characters}
      routeNavigationEntries={routeNavigationEntries}
      availableVersions={routeData.versionsWithCharacter}
      closeToPath="/changelog"
      initialImageSize={routeData.character.imageSize}
      modalRouteScope="changelog"
    />
  );
}
