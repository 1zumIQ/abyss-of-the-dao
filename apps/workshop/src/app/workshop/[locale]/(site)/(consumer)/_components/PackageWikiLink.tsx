'use client';

import { workshopListPathOfPackage } from '@daoyuan/content/wiki-dataset/routes';
import { useTranslations } from '@daoyuan/i18n/react';
import { requestWorkshopData } from '@daoyuan/workshop-client/data';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';
import { ArrowUpRight, BookOpen } from 'lucide-react';
import useSWR from 'swr';

import { messages } from '@/app/workshop/_lib/application-messages';
import {
  wikiPackagePublicationApiPath,
  wikiPackagePublicationCodec,
  wikiPackagePublicationEnvelopeSchemaV1,
} from '@/app/workshop/_lib/wiki-package-publication';

async function readWikiPackagePublished(packageId: string): Promise<boolean> {
  const envelope = await requestWorkshopData(
    wikiPackagePublicationApiPath(packageId),
    wikiPackagePublicationEnvelopeSchemaV1,
    { cache: 'default', credentials: 'omit' },
  );
  const { data } = wikiPackagePublicationCodec.decode(envelope);
  return data.packageId === packageId && data.published;
}

/**
 * Whether the Wiki serves the package's pages now; null while unknown or
 * unreadable. Read after load so the stored package page never carries it.
 */
function useWikiPackagePublished(packageId: string, enabled = true): boolean | null {
  const state = useSWR(
    enabled ? ['workshop-data', 'wiki', 'package-publication', packageId] as const : null,
    () => readWikiPackagePublished(packageId),
  );
  return state.error === undefined ? state.data ?? null : null;
}

/** The package page's link to the Wiki's Workshop gallery narrowed to the package, shown only while the Wiki lists it. */
export function PackageWikiLink({ packageId }: Readonly<{ packageId: string }>) {
  const translateCopy = useTranslations(messages);
  // Like the shell's Wiki link, the Tavern iframe offers no way out to the Wiki.
  const independent = useEmbedMode() === 'independent';
  const published = useWikiPackagePublished(packageId, independent);
  if (!independent || published !== true) return null;
  // The Wiki owns every path outside `/workshop` on this host, so this is a document link.
  return (
    <a className="c-pub-hero__site-link" href={workshopListPathOfPackage('character', packageId)}>
      <BookOpen aria-hidden="true" />
      <span>{translateCopy('packagewikilink.viewInWiki')}</span>
      <ArrowUpRight aria-hidden="true" />
    </a>
  );
}
