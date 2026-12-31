'use client';

import { EntryInfoButton } from '@daoyuan/modal/entry-info';
import { cn } from '@daoyuan/ui/cn';

import { WorkshopProvenance } from './WorkshopProvenance';
import type { WorkshopEntryView } from './workshop-entry';

/**
 * The info action of a Workshop entry: a button among the entry's other
 * actions that opens its details as a card. The facts grid of a Workshop
 * entry holds what a builtin entry's does, so where the entry comes from is
 * asked for here, not shown beside its facts.
 */
export function WorkshopInfoButton({
  entry,
  showsDescription = true,
  openLinksInNewTab,
  className,
}: {
  entry: WorkshopEntryView;
  /** False on a page that already shows the description itself. */
  showsDescription?: boolean;
  openLinksInNewTab?: boolean;
  className?: string;
}) {
  return (
    <EntryInfoButton className={cn('c-icon-button', className)}>
      <WorkshopProvenance
        entry={entry}
        showsDescription={showsDescription}
        openInNewTab={openLinksInNewTab}
      />
    </EntryInfoButton>
  );
}
