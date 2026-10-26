import 'server-only';

import type {
  CreateSharePayload,
  CreateShareResult,
} from '@daoyuan/sharing/domain';
import { requireWikiCatalogVersion } from '@daoyuan/catalog-data/server/version';
import {
  getRequestHeadersOrigin,
  type HttpHeaderReader,
} from '@/platform/http/server';
import { createShareLink, type ShareSubjectResolver } from '@daoyuan/sharing/server';
import { defaultShareStore } from './share-store';
import { wikiCatalog } from '@/platform/catalog';

/** Wiki shares catalog characters of a published Wiki version. */
export const resolveWikiShareSubject: ShareSubjectResolver = async ({ name, version }) => {
  const catalogVersion = requireWikiCatalogVersion(version);
  const character = await wikiCatalog.findDatasetCharacterByName(catalogVersion, name);
  return character ? { name: character.name, version: catalogVersion } : null;
};

export async function createShareLinkForRequest(
  payload: CreateSharePayload,
  headers: HttpHeaderReader,
): Promise<CreateShareResult> {
  return createShareLink(payload, {
    origin: getRequestHeadersOrigin(headers, {
      fallbackUrl: 'https://localhost:3000',
    }),
    store: defaultShareStore,
    resolveSubject: resolveWikiShareSubject,
  });
}
