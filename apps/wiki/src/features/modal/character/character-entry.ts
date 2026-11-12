import type { Route } from 'next';
import type { Locale } from '@daoyuan/i18n/core';
import {
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  type CharacterRecord,
  type PortraitAsset,
  type PortraitVariant,
} from '@daoyuan/content/character/domain';
import { characterPathWithPortrait } from '@daoyuan/content/character/routes';
import type { ManagedImage } from '@daoyuan/content/images';
import {
  buildVersionTermLinks,
  type CatalogTermLinks,
  type CharacterTermLinkSource,
  type LoreTermLinkSource,
} from '@daoyuan/content/terms/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import { builtinWikiEntryId, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { wikiEntryBodyWithoutTitleHeadings } from '@daoyuan/content/wiki-dataset/presentation';
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import {
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/modal/portrait-controls';
import { workshopEntryTermLinks, type WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import type { UseModalRouteSessionInput } from '@/features/modal/navigation/useModalRouteSession';

/**
 * The character the character Modal and page show: a game version's record,
 * or a Workshop character with the package that publishes it. What belongs
 * to a version is the builtin entry's alone: applause, share links, the
 * version select and portrait variants. A Workshop entry adds its summary,
 * extras and provenance. What else differs by source, from term links to the
 * Modal's character sequence, is answered here.
 */
export type CharacterEntry =
  | Readonly<{ kind: 'builtin'; version: VersionKey; character: CharacterRecord }>
  | Readonly<{ kind: 'workshop'; workshop: WorkshopEntryView<'character'> }>;

/** What every character shows, in the builtin record's terms. */
export type CharacterEntryView = Readonly<{
  /** Favorites name the character by it. */
  entryId: WikiEntryId;
  /** Per-character state of the Modal and its media starts over when it changes. */
  stateKey: string;
  name: string;
  aliases: readonly string[];
  gender: string;
  /** The hero's line below the name, before its unknown fallback. */
  tagline: string;
  /** The hero's world badge, before its unknown fallback. */
  world: string;
  images: readonly ManagedImage[];
  /** The Markdown body, which never repeats the title the page and Modal head it with. */
  body: string;
}>;

export function characterEntryView(entry: CharacterEntry): CharacterEntryView {
  if (entry.kind === 'builtin') {
    const { version, character } = entry;
    return {
      entryId: builtinWikiEntryId(character.id),
      stateKey: `${version}:${character.id}`,
      name: character.name,
      aliases: character.aliases,
      gender: character.gender,
      tagline: character.identity || character.position || character.affiliation,
      world: character.world,
      images: character.images,
      body: character.rawText,
    };
  }
  const { document } = entry.workshop;
  return {
    entryId: document.id,
    stateKey: document.id,
    name: document.title,
    aliases: document.aliases,
    gender: document.facets.gender ?? WIKI_CHARACTER_FACET_UNKNOWN,
    tagline: document.summary || (document.facets.affiliation ?? ''),
    world: document.facets.world ?? '',
    images: document.images,
    body: wikiEntryBodyWithoutTitleHeadings(document.body, document.title),
  };
}

/** The entry's own page, with the portrait variant a builtin page names in its URL. */
export function characterEntryPath(entry: CharacterEntry, portrait?: PortraitVariant): Route {
  return entry.kind === 'builtin'
    ? characterPathWithPortrait(entry.version, entry.character.name, portrait)
    : workshopEntryPath('character', entry.workshop.document.id) as Route;
}

/** Where the Modal closes to without history: its version's gallery, or the Workshop gallery. */
export function characterEntryCloseTarget(
  entry: CharacterEntry,
): Pick<UseModalRouteSessionInput, 'version' | 'closeFallbackPath'> {
  return entry.kind === 'builtin'
    ? { version: entry.version }
    : { closeFallbackPath: workshopListPath('character') as Route };
}

/** The portrait variants a builtin character's image themes offer; a Workshop character offers none. */
export function characterEntryPortraitVariants(entry: CharacterEntry): Readonly<{ female: boolean; special: boolean }> {
  return entry.kind === 'builtin'
    ? { female: hasFemalePortraitVariant(entry.character), special: hasSpecialPortraitVariant(entry.character) }
    : { female: false, special: false };
}

/**
 * The image the entry opens on: a builtin character's portrait of a variant,
 * or a Workshop character's first image the reader's image preferences show.
 */
export function characterEntryPortrait(
  entry: CharacterEntry,
  variant: PortraitVariant,
  excludedThemes?: ReadonlySet<string>,
): PortraitAsset | undefined {
  return entry.kind === 'builtin'
    ? characterPrimaryPortraitFor(entry.character, variant, 0, { excludedThemes })
    : entry.workshop.document.images.find((image) => !excludedThemes?.has(image.theme));
}

/**
 * The Modal's image groups: a builtin character's by portrait variant, or a
 * Workshop character's images in their authored order, whose themes name no
 * variant.
 */
export function characterEntryImageGroups<Image extends ManagedImage>(
  kind: CharacterEntry['kind'],
  images: readonly Image[],
  locale: Locale,
) {
  return kind === 'builtin'
    ? projectCharacterModalImageGroups(images, locale)
    : projectDefaultModalImageGroups(images, locale);
}

/**
 * What a body links: a builtin character's version's characters and Lore,
 * or the other characters and Lore entries of a Workshop character's package.
 */
export function characterEntryTermLinks(
  entry: CharacterEntry,
  version: Readonly<{ characters: readonly CharacterTermLinkSource[]; lore: readonly LoreTermLinkSource[] }>,
): CatalogTermLinks {
  return entry.kind === 'builtin'
    ? buildVersionTermLinks(entry.version, version)
    : workshopEntryTermLinks(entry.workshop);
}

/** The entry as the Modal's sequence lists it. */
export function characterEntrySequenceEntry(entry: CharacterEntry): ModalCharacterSequenceEntry {
  return entry.kind === 'builtin'
    ? { version: entry.version, name: entry.character.name }
    : { workshopEntryId: entry.workshop.document.id };
}

/** A character beside the entry in its list, which the page's bottom bar links. */
export type CharacterNeighbour = Readonly<{ name: string; path: string }>;
