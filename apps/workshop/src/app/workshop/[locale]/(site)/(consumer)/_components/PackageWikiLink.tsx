'use client';

import { workshopListPathOfPackage } from '@daoyuan/content/wiki-dataset/routes';
import { useTranslations } from '@daoyuan/i18n/react';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';
import { ArrowUpRight, BookOpen } from 'lucide-react';

import { messages } from '@/app/workshop/_lib/application-messages';

import { useWikiPackagePublication } from './use-wiki-package-publication';

/** The package page's link to the Wiki's Workshop gallery narrowed to the package, shown only while the Wiki lists it. */
export function PackageWikiLink({ packageId }: Readonly<{ packageId: string }>) {
  const translateCopy = useTranslations(messages);
  // Like the shell's Wiki link, the Tavern iframe offers no way out to the Wiki.
  const independent = useEmbedMode() === 'independent';
  const publication = useWikiPackagePublication(packageId, independent);
  if (!independent || publication?.published !== true) return null;
  // The Wiki owns every path outside `/workshop` on this host, so this is a document link.
  return (
    <a className="c-pub-hero__site-link" href={workshopListPathOfPackage('character', packageId)}>
      <BookOpen aria-hidden="true" />
      <span>{translateCopy('packagewikilink.viewInWiki')}</span>
      <ArrowUpRight aria-hidden="true" />
    </a>
  );
}
