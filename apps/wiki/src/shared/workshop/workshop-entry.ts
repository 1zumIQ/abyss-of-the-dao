import type { WikiDatasetEntrySummary, WikiEntryDocument, WikiPackageCover } from '@daoyuan/content/wiki-dataset';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import { workshopEntryPath, type WikiCitedEntryLink } from '@daoyuan/content/wiki-dataset/routes';
import type { ShareTarget } from '@daoyuan/sharing/domain';
import { characterTermLink, loreTermLink, type CatalogTermLinks } from '@daoyuan/content/terms/domain';

/** Another entry of the package that publishes an entry, as the entry's body links it. */
type WorkshopPackageEntry = ReadonlyData<
  Pick<WikiDatasetEntrySummary, 'id' | 'kind' | 'title' | 'aliases' | 'category'>
>;

/** A Workshop entry as the entry Modals and pages show it: its document and the package that publishes it. */
export type WorkshopEntryView<Kind extends WikiEntryKind = WikiEntryKind> = Readonly<{
  packageId: string;
  packageTitle: string;
  /** Absent for a package whose latest release has no image. */
  packageCover?: WikiPackageCover;
  document: Extract<WikiEntryDocument, { kind: Kind }>;
  /** The package's other entries, whose titles and aliases the body links. */
  packageEntries: readonly WorkshopPackageEntry[];
  /** The entries the document cites as evidence, each linked as the Wiki shows it now; absent when it cites none. */
  citations?: readonly WikiCitedEntryLink[];
  /**
   * The versions of the package releases the Wiki has a document of this
   * entry from, newest first. The document's own source names the one shown.
   */
  releases: readonly string[];
}>;

/** What a release switch replaces of a view: the document of another release and the entries it cites. */
export type WorkshopEntryEdition<Kind extends WikiEntryKind = WikiEntryKind> = Pick<
  WorkshopEntryView<Kind>,
  'document' | 'citations'
>;

/** The version of the package release a view's document was written from. */
export function workshopEntryRelease({ document }: Pick<WorkshopEntryView, 'document'>): string | undefined {
  const [source] = document.sources;
  return source?.kind === 'workshop' ? source.version : undefined;
}

/** What an entry's share control shares: the entry its page shows, or a passage of it. */
export function workshopEntryShare({ document }: Pick<WorkshopEntryView, 'document'>, fragment?: string) {
  const { id: entryId, kind: entryKind, title } = document;
  return {
    target: { kind: 'wiki-entry', entryKind, entryId, fragment } satisfies ShareTarget,
    title,
    path: workshopEntryPath(entryKind, entryId),
  };
}

/** A Workshop body's links: the other characters and Lore entries of its package, each to its entry route. */
export function workshopEntryTermLinks({ packageEntries }: WorkshopEntryView): CatalogTermLinks {
  return {
    characters: packageEntries.flatMap((entry) => (entry.kind === 'character'
      ? [characterTermLink(workshopEntryPath('character', entry.id), { name: entry.title, aliases: [...entry.aliases] })]
      : [])),
    lore: packageEntries.flatMap((entry) => (entry.kind === 'lore'
      ? [loreTermLink(workshopEntryPath('lore', entry.id), { title: entry.title, category: entry.category, keys: entry.aliases })]
      : [])),
  };
}
