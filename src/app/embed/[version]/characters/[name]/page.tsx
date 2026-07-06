import { notFound, redirect } from 'next/navigation';
import { CharacterModalShell, MissingCharacterModalShell } from '../../../../../components/CharacterModalShell';
import { EmbedModalBridge } from '../../../../../components/EmbedModalBridge';
import { normalizeVersionKey } from '../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { resolveEmbedModalPath } from '../../../../../navigation/embedModalRoutes';
import { getAllModalCharacterRouteParams, getModalCharacterRouteData } from '../../../../../server/character-data';

type CharacterEmbedPageParams = {
  version: string;
  name: string;
};

type CharacterEmbedPageProps = {
  params: Promise<CharacterEmbedPageParams>;
};

export async function generateStaticParams() {
  return getAllModalCharacterRouteParams();
}

export default async function CharacterEmbedPage({ params }: CharacterEmbedPageProps) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getModalCharacterRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(resolveEmbedModalPath(characterPath(version, routeData.canonicalName)));
  }

  const canonicalPath = characterPath(version, routeData.canonicalName);

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      {routeData.kind === 'missing-in-version' ? (
        <MissingCharacterModalShell
          name={routeData.canonicalName}
          version={version}
          availableVersions={routeData.versionsWithCharacter}
          routeAdapter="embed"
        />
      ) : (
        <CharacterModalShell
          character={routeData.character}
          version={version}
          linkableCharacters={routeData.charactersForNavigation}
          loreEntriesForLinks={routeData.loreEntriesForLinks}
          availableVersions={routeData.versionsWithCharacter}
          initialImageSize={routeData.character.imageSize}
          routeAdapter="embed"
        />
      )}
    </EmbedModalBridge>
  );
}
