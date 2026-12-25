import type { Route } from 'next';
import type { Locale } from '@daoyuan/i18n/core';
import {
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  type PortraitVariant,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord, PortraitAsset } from '@daoyuan/content/character/domain/contracts';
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
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import {
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/modal/portrait-controls';
import type { WikiShare } from '@daoyuan/sharing/domain';
import type { ShareButtonProps } from '@daoyuan/sharing/ui';
import { workshopEntryShare, workshopEntryTermLinks, type WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import type { UseModalRouteSessionInput } from '@/features/modal/navigation/useModalRouteSession';

/**
 * The character the character Modal and page show: a game version's record,
 * or a Workshop character with the package that publishes it. What belongs
 * to a version is the builtin entry's alone: applause, the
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
  /** The authored Markdown body. */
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
    body: document.body,
  };
}

/** The entry's own page, with the portrait variant a builtin page names in its URL. */
export function characterEntryPath(entry: CharacterEntry, portrait?: PortraitVariant): Route {
  return entry.kind === 'builtin'
    ? characterPathWithPortrait(entry.version, entry.character.name, portrait)
    : workshopEntryPath('character', entry.workshop.document.id) as Route;
}

/** What the entry's share control shares, with the portrait variant or passage chosen on its page. */
export function characterEntryShare(
  entry: CharacterEntry,
  { portrait, fragment }: Readonly<{ portrait?: PortraitVariant; fragment?: string }>,
): Pick<ShareButtonProps, 'target' | 'title' | 'path'> {
  if (entry.kind === 'workshop') return workshopEntryShare(entry.workshop, fragment);
  const { version, character: { name } } = entry;
  return { target: { kind: 'character', name, version, portrait, fragment }, title: name, path: characterEntryPath(entry) };
}

/** Whether a landed share is of this entry, whose Modal then shows what its sharer added. */
export function isCharacterEntryShare(share: WikiShare, entry: CharacterEntry): boolean {
  return entry.kind === 'builtin'
    ? share.kind === 'character' && share.version === entry.version && share.name === entry.character.name
    : share.kind === 'wiki-entry' && share.entryId === entry.workshop.document.id;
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
