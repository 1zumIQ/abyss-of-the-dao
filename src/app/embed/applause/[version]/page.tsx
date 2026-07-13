import { notFound } from 'next/navigation';
import { CONCRETE_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '../../../../config/versions';
import { ApplauseEmbedClient } from '../../../../components/ApplauseEmbedClient';
import { ApplauseCoreBoundary } from '../../../../components/ApplauseCoreBoundary';
import { getCharacterById } from '../../../../server/character-data';

type ApplauseEmbedPageParams = {
  version: string;
};

type ApplauseEmbedSearchParams = {
  characterId?: string | string[];
  instanceId?: string | string[];
  parentOrigin?: string | string[];
};

type ApplauseEmbedPageProps = {
  params: Promise<ApplauseEmbedPageParams>;
  searchParams: Promise<ApplauseEmbedSearchParams>;
};

export function generateStaticParams(): Array<{ version: VersionKey }> {
  return CONCRETE_VERSION_KEYS.map((version) => ({ version }));
}

export default async function ApplauseEmbedPage({
  params,
  searchParams,
}: ApplauseEmbedPageProps) {
  const [{ version: rawVersion }, rawSearchParams] = await Promise.all([params, searchParams]);
  const version = normalizeVersionKey(rawVersion);
  const characterId = firstValue(rawSearchParams.characterId);
  if (!version || !characterId) notFound();

  const character = await getCharacterById(version, characterId);
  if (!character) notFound();

  const instanceId = normalizeInstanceId(firstValue(rawSearchParams.instanceId));
  const parentOrigin = normalizeOrigin(firstValue(rawSearchParams.parentOrigin));

  return (
    <ApplauseCoreBoundary>
      <ApplauseEmbedClient
        character={character}
        instanceId={instanceId}
        parentOrigin={parentOrigin}
      />
    </ApplauseCoreBoundary>
  );
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeInstanceId(value: string | undefined): string | undefined {
  return value && /^[a-z0-9_-]{8,128}$/i.test(value) ? value : undefined;
}

function normalizeOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
