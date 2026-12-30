'use client';

import * as Effect from 'effect/Effect';
import type { Fiber } from 'effect/Fiber';

import { portStep, withExchangeSignal } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryEditionPath } from '@daoyuan/content/wiki-dataset/routes';
import { useTranslations } from '@daoyuan/i18n/react';
import { preloadMarkdownRenderer } from '@daoyuan/term-popover/markdown/preload';
import { useToast } from '@daoyuan/ui/toast';

import {
  identifyResponse,
  reportWikiCatalogReadFailure,
  WikiCatalogDataError,
  type WikiCatalogDataErrorReason,
} from '@/shared/catalog/http';
import { messages } from './messages';
import { workshopEntryRelease, type WorkshopEntryEdition, type WorkshopEntryView } from './workshop-entry';

/** The package releases an entry can be read as, and the one it is shown as. */
export type WorkshopReleaseChoice = Readonly<{
  /** Every release the Wiki has a document of the entry from, newest first. */
  versions: readonly string[];
  /** The release the shown document was written from. */
  selected: string;
  /** The release whose document is being fetched, if any. */
  pending: string | null;
  select(version: string): void;
}>;

/**
 * Whether the entry is shown as its own page opens it. An earlier release has
 * no address of its own, so a link made from it would show the newest one.
 */
export function showsNewestRelease(release: WorkshopReleaseChoice | null | undefined): boolean {
  return !release || release.selected === release.versions[0];
}

type Shown<Kind extends WikiEntryKind> = Readonly<{
  entryId: string;
  version: string;
  edition: WorkshopEntryEdition<Kind>;
}>;

function fetchEdition<Kind extends WikiEntryKind>(
  view: WorkshopEntryView<Kind>,
  version: string,
): Effect.Effect<WorkshopEntryEdition<Kind>, WikiCatalogDataError> {
  return withExchangeSignal((signal) => Effect.gen(function* () {
    const response = yield* Effect.mapError(
      portStep(() => fetch(workshopEntryEditionPath(view.document.kind, view.document.id, version), { signal })),
      (cause) => new WikiCatalogDataError('request-failed', 'Workshop entry edition request failed', null, { cause }),
    );
    const refuse = (reason: WikiCatalogDataErrorReason, options?: ErrorOptions) => {
      const error = new WikiCatalogDataError(reason, 'Workshop entry edition is unavailable', response.status, options);
      identifyResponse(error, response);
      return error;
    };
    if (!response.ok) return yield* Effect.fail(refuse('http-status'));
    const edition = yield* Effect.mapError(
      portStep(() => response.json() as Promise<WorkshopEntryEdition<Kind>>),
      (cause) => refuse(cause instanceof SyntaxError ? 'response-not-json' : 'response-interrupted', { cause }),
    );
    if (edition.document?.id !== view.document.id || edition.document.kind !== view.document.kind) {
      return yield* Effect.fail(refuse('identity-mismatch'));
    }
    return edition;
  }));
}

/**
 * A Workshop entry page's release switch. The entry opens as its route gives
 * it, from the newest release it has a document of; choosing an earlier
 * release fetches the entry's edition of it and shows that in place. The
 * choice is the page's own state: the route and its links stay the entry's.
 * Null without a release to name.
 */
export function useWorkshopEntryRelease<Kind extends WikiEntryKind>(
  view: WorkshopEntryView<Kind>,
): Readonly<{ view: WorkshopEntryView<Kind>; release: WorkshopReleaseChoice | null }> {
  const t = useTranslations(messages);
  const { showToast } = useToast();
  const entryId = view.document.id;
  const own = workshopEntryRelease(view);
  const [shown, setShown] = useState<Shown<Kind> | null>(null);
  const [pending, setPending] = useState<Readonly<{ entryId: string; version: string }> | null>(null);
  const editions = useRef(new Map<string, WorkshopEntryEdition<Kind> | Fiber<void>>());
  /** The latest choice within this entry. Reselecting a pending version joins its existing read. */
  const choice = useRef<string | null>(null);
  if (pending && pending.entryId !== entryId) setPending(null);
  useEffect(() => {
    const reads = editions.current;
    return () => {
      for (const edition of reads.values()) {
        if (!('document' in edition)) edition.interruptUnsafe();
      }
      reads.clear();
    };
  }, [entryId]);

  const select = useCallback((version: string) => {
    choice.current = version;
    if (version === own) {
      setShown(null);
      setPending(null);
      return;
    }
    const known = editions.current.get(version);
    if (known && 'document' in known) {
      setShown({ entryId, version, edition: known });
      setPending(null);
      return;
    }
    setPending({ entryId, version });
    if (known) return;
    // The browser draws an edition's body, so its renderer arrives before the edition shows.
    const read = fork(Effect.all([
      fetchEdition(view, version),
      portStep(preloadMarkdownRenderer),
    ], { concurrency: 'unbounded' }).pipe(Effect.match({
      onSuccess: ([edition]) => {
        editions.current.set(version, edition);
        if (choice.current !== version) return;
        setShown({ entryId, version, edition });
        setPending(null);
      },
      onFailure: (error) => {
        editions.current.delete(version);
        reportWikiCatalogReadFailure(error, { resource: 'workshop-entry-edition', kind: view.document.kind, entryId, version });
        if (choice.current !== version) return;
        setPending(null);
        showToast({ message: t('releaseLoadFailed', { p0: version }), tone: 'error' });
      },
    })));
    editions.current.set(version, read);
  }, [entryId, own, showToast, t, view]);

  // State of another entry is not this entry's: a Modal steps between entries in place.
  const edition = shown?.entryId === entryId && view.releases.includes(shown.version) ? shown : null;
  const shownView = useMemo<WorkshopEntryView<Kind>>(() => {
    if (edition === null) return view;
    // The edition's citations stand for the view's, also when it cites nothing.
    return { ...view, citations: undefined, ...edition.edition };
  }, [edition, view]);
  const release = useMemo<WorkshopReleaseChoice | null>(() => (own === undefined ? null : {
    versions: view.releases,
    selected: edition?.version ?? own,
    pending: pending?.entryId === entryId ? pending.version : null,
    select,
  }), [edition, entryId, own, pending, select, view.releases]);

  return { view: shownView, release };
}
