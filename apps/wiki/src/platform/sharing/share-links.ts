import 'server-only';

import { localizedPathname } from '@daoyuan/i18n/routing';
import {
  WORKSHOP_SHARES_FLAG_KEY,
  type CreateShareResult,
  type ShareRequest,
} from '@daoyuan/sharing/domain';
import {
  getRequestHeadersOrigin,
  type HttpHeaderReader,
} from '@/platform/http/server';
import { createShareLink, sharerLocale, type ShareSubjectResolver } from '@daoyuan/sharing/server';
import { requestWikiFlag } from '#wiki/provider/wiki-flags';
import { defaultShareStore } from './share-store';
import { findShownWorkshopSubject } from './workshop-entry';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The Wiki shares what its pages show: catalog characters of a published version, and Workshop entries. */
export const resolveWikiShareSubject: ShareSubjectResolver = (share) => runPromise(Effect.gen(function* () {
  if (share.kind === 'character') {
    const character = yield* portStep(() => wikiCatalog.findDatasetCharacterByName(share.version, share.name));
    return character && { ...share, name: character.name };
  }
  if (share.kind !== 'wiki-entry') return null;
  const entry = yield* portStep(() => findShownWorkshopSubject(share.entryKind, share.entryId));
  return entry && share;
}));

export function createShareLinkForRequest(
  request: ShareRequest,
  headers: HttpHeaderReader,
): Promise<CreateShareResult> {
  const locale = sharerLocale(headers);
  return createShareLink(request, {
    origin: getRequestHeadersOrigin(headers, {
      fallbackUrl: 'https://localhost:3000',
    }),
    locale,
    store: defaultShareStore,
    workshopSharesEnabled: () => runPromise(requestWikiFlag(WORKSHOP_SHARES_FLAG_KEY)),
    resolveSubject: resolveWikiShareSubject,
    landingPath: (id) => localizedPathname(`/share/${id}`, locale),
  });
}
