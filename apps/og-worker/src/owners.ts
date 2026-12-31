import * as Effect from 'effect/Effect';

import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import type { VersionKey } from '@daoyuan/content/versioning';
import { datasetCharacterCodec } from '@daoyuan/data/artifacts';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import type { Locale } from '@daoyuan/i18n/core';
import { exactReleaseDetailResponseCodec, packageDetailResponseCodec } from '@daoyuan/registry/domain/contracts';
import { registryExactReleaseApiPath, registryPackageApiPath } from '@daoyuan/registry/domain/routes';
import type { WikiEntryShare, WorkshopPackageSubject, WorkshopShare } from '@daoyuan/sharing/domain';
import { wikiEntryCardCodec, type WikiSubjectReads } from '@daoyuan/sharing/og';

import { wikiEntryCard, workshopCard } from './cards';

/** The apps that own the subjects, over their service bindings. */
export type SubjectOwners = Readonly<{
  WORKSHOP: Readonly<{ fetch(request: Request): Promise<Response> }>;
  WIKI: WikiSubjectReads;
}>;

/** An owner that did not answer its subject, or answered another one. */
const unreadable = (owner: 'workshop' | 'wiki', detail: string) => new Error(`The ${owner} subject read failed: ${detail}`);

export function createSubjectReads(owners: SubjectOwners, siteOrigin: string) {
  /** One fresh anonymous read of the Workshop's public API: no cookie, query or validator of the image request. */
  const readWorkshop = Effect.fn('og.owner.read-workshop')(function* (path: string) {
    const response = yield* portStep((signal) => owners.WORKSHOP.fetch(new Request(new URL(path, siteOrigin), {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal,
    })));
    if (response.ok) return yield* portStep((): Promise<unknown> => response.json());
    // Only the status matters, and a body that refuses to cancel changes nothing.
    yield* portStep(() => response.body?.cancel()).pipe(Effect.ignore);
    return response.status === 404 ? null : yield* Effect.fail(unreadable('workshop', `status ${response.status}`));
  });

  const readWorkshopSubject = Effect.fn('og.owner.read-work')(function* (subject: WorkshopPackageSubject) {
    const { packageId } = subject;
    if (subject.kind === 'package') {
      const envelope = yield* readWorkshop(registryPackageApiPath(packageId));
      if (envelope === null) return null;
      const { data } = packageDetailResponseCodec.decode(envelope);
      if (data.packageId !== packageId) return yield* Effect.fail(unreadable('workshop', 'another package'));
      return { packageId, type: data.type, publisher: data.publisher?.currentDisplayName ?? null, release: data.latestRelease };
    }
    const envelope = yield* readWorkshop(registryExactReleaseApiPath(packageId, subject.version));
    if (envelope === null) return null;
    const { data } = exactReleaseDetailResponseCodec.decode(envelope);
    if (data.packageId !== packageId || data.version !== subject.version) {
      return yield* Effect.fail(unreadable('workshop', 'another release'));
    }
    return { packageId, type: data.type, publisher: null, release: data };
  });

  return {
    findCharacter: promiseFunction(Effect.fn('og.owner.read-character')(function* (version: VersionKey, name: string) {
      const envelope = yield* portStep(() => owners.WIKI.readCharacter(version, name));
      return envelope === null ? null : datasetCharacterCodec.decode(envelope).data.character;
    })),
    readCard: Effect.fn('og.owner.read-card')(function* (share: WikiEntryShare | WorkshopShare, locale: Locale) {
      if (share.kind === 'wiki-entry') {
        const projection = share.fragment ? undefined : 'card';
        const envelope = yield* portStep(() => owners.WIKI.readEntry(share.entryKind, share.entryId, projection));
        if (envelope === null) return null;
        const { data } = (projection === 'card' ? wikiEntryCardCodec : wikiEntryDocumentCodec).decode(envelope);
        if (data.id !== share.entryId || data.kind !== share.entryKind) return yield* Effect.fail(unreadable('wiki', 'another entry'));
        return wikiEntryCard(data, share);
      }
      const work = yield* readWorkshopSubject(share);
      return work && workshopCard(work, share, locale);
    }),
  };
}
