import { notFound, redirect } from 'next/navigation';
import {
  CharacterModalShell,
  MissingCharacterModalShell,
} from '@/modules/catalog/modal/character/CharacterModalShell';
import { EMBED_MODAL_ROUTE_ADAPTER, EmbedModalBridge } from '@/modules/catalog/modal/embed/client';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';
import { characterPath, isCanonicalRouteName } from '@daoyuan/catalog/character/routes';
import { resolveEmbedModalPath } from '@/modules/catalog/modal/embed/routes';
import {
  getAllModalCharacterRouteParams,
  getModalCharacterRouteData,
} from '@/modules/catalog/modal/server';

type CharacterEmbedPageParams = {
  version: string;
  name: string;
};

type CharacterEmbedPageProps = {
  params: Promise<CharacterEmbedPageParams>;
};

export const dynamic = 'force-static';
export const revalidate = false;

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
          surface="embed"
          routeAdapter={EMBED_MODAL_ROUTE_ADAPTER}
        />
      ) : (
        <CharacterModalShell
          character={routeData.character}
          version={version}
          linkableCharacters={routeData.charactersForNavigation}
          loreEntriesForLinks={routeData.loreEntriesForLinks}
          availableVersions={routeData.versionsWithCharacter}
          surface="embed"
          routeAdapter={EMBED_MODAL_ROUTE_ADAPTER}
        />
      )}
    </EmbedModalBridge>
  );
}
