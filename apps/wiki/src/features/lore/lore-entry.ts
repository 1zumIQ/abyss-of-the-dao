import type { ManagedImage } from '@daoyuan/content/images';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { buildVersionTermLinks, loreTerms } from '@daoyuan/content/terms/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { distinctWikiEntryKeywords } from '@daoyuan/content/wiki-dataset/presentation';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import type { WikiEntryShare, WikiShare } from '@daoyuan/sharing/domain';
import type { MarkdownBodySource } from '@daoyuan/term-popover/body';
import type { BodyLinkSources } from '@/shared/catalog/body-link-sources';
import { workshopEntryTermLinks, type WorkshopEntryView } from '@/shared/workshop/workshop-entry';

/**
 * The entry a Lore entry page and Modal show: a builtin version's record,
 * whose body links the version's entries and characters, or a Workshop Lore
 * document with the package that publishes it, whose body links the
 * package's other entries.
 */
export type LoreEntrySource =
  | Readonly<{ kind: 'builtin'; version: VersionKey; entry: LoreRecord }>
  | Readonly<{ kind: 'workshop'; workshop: WorkshopEntryView<'lore'> }>;

/** An entry in the builtin record's terms. */
type LoreEntryView = Readonly<{
  /** The entry's ID in its list, which the directory and the list's neighbours match. */
  id: LoreRecord['id'] | WorkshopEntryView<'lore'>['document']['id'];
  /** Per-entry state of the Modal starts over when it changes. */
  stateKey: string;
  title: string;
  category: string;
  keys: readonly string[];
  /** The authored Markdown body. */
  body: string;
  images: readonly ManagedImage[];
}>;

/**
 * An entry as its page and Modal show it. A Workshop entry's keys are its
 * aliases, as on its list, then the keywords that say more than its title
 * and aliases.
 */
export function loreEntryView(source: LoreEntrySource): LoreEntryView {
  if (source.kind === 'builtin') {
    const { version, entry } = source;
    return {
      id: entry.id,
      stateKey: `${version}:${entry.id}`,
      title: entry.title,
      category: entry.category,
      keys: entry.keys,
      body: entry.rawText,
      images: entry.images,
    };
  }
  const { document } = source.workshop;
  return {
    id: document.id,
    stateKey: document.id,
    title: document.title,
    category: document.category,
    keys: [...document.aliases, ...distinctWikiEntryKeywords(document)],
    body: document.body,
    images: document.images,
  };
}

/** An entry's own page: a builtin entry's under its version, a Workshop entry's by its ID. */
export function loreEntrySourcePath(source: LoreEntrySource): string {
  return source.kind === 'builtin'
    ? loreEntryPath(source.version, source.entry)
    : workshopEntryPath('lore', source.workshop.document.id);
}

/**
 * The entry's body and what it links: a builtin entry's version's Lore and
 * characters, or the other Lore entries and characters of a Workshop entry's
 * package. The entry's own terms stay unlinked.
 */
export function loreEntryBodySource(source: LoreEntrySource, bodyLinks?: BodyLinkSources): MarkdownBodySource {
  const view = loreEntryView(source);
  const links = source.kind === 'builtin'
    ? bodyLinks && buildVersionTermLinks(source.version, bodyLinks)
    : workshopEntryTermLinks(source.workshop);
  return {
    sourceKind: source.kind,
    value: view.body,
    characterLinks: links?.characters,
    loreLinks: links?.lore,
    excludeLoreTerms: loreTerms(view),
  };
}

/** Whether a landed share is of this entry; the Wiki shares Workshop Lore only. */
export function isLoreEntryShare(share: WikiShare, source: LoreEntrySource): share is WikiEntryShare {
  return source.kind === 'workshop' && share.kind === 'wiki-entry' && share.entryId === source.workshop.document.id;
}
