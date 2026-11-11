import 'server-only';

import {
  characterCardSummary,
  characterPrimaryPortraitFor,
  GENDERS,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  REALM_TIERS,
  WORLDS,
  type CharacterRecord,
} from '@daoyuan/content/character/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { WikiWorkshopCharacterSummary } from '@daoyuan/content/wiki-dataset';
import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { ApplauseFeaturedTop } from '@daoyuan/applause/protocol';
import { resolveGalleryFeaturedTop, unavailableFeaturedTop } from '@daoyuan/applause/server/featured-top';
import type {
  BuiltinGalleryCharacter,
  BuiltinGalleryData,
  WorkshopGalleryCharacter,
  WorkshopGalleryData,
} from '@/features/gallery/gallery';
import { WORKSHOP_GALLERY_SOURCE } from '@/features/gallery/gallery-source';
import { toWikiPortraitSource } from '@/shared/character/portrait';
import { wikiCatalog, wikiWorkshopDatasets } from '@/platform/catalog';
import { applauseCatalogRuntime } from '@/platform/applause/catalog-runtime';
import { getApplauseRuntimeServices } from '@/platform/applause/runtime';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';

export function projectGalleryCharacter(character: CharacterRecord): BuiltinGalleryCharacter {
  const portrait = toWikiPortraitSource(characterPrimaryPortraitFor(character));
  const femalePortrait = hasFemalePortraitVariant(character)
    ? toWikiPortraitSource(characterPrimaryPortraitFor(character, 'female'))
    : undefined;
  const specialPortrait = hasSpecialPortraitVariant(character)
    ? toWikiPortraitSource(characterPrimaryPortraitFor(character, 'special'))
    : undefined;

  return {
    id: character.id,
    entryId: builtinWikiEntryId(character.id),
    name: character.name,
    aliases: character.aliases,
    affiliation: character.affiliation,
    ...(character.affiliations ? { affiliations: character.affiliations } : {}),
    gender: character.gender,
    world: character.world,
    realm: character.realm,
    realmTier: character.realmTier,
    ...(portrait ? { portrait } : {}),
    ...(femalePortrait ? { femalePortrait } : {}),
    ...(specialPortrait ? { specialPortrait } : {}),
    cardSummary: characterCardSummary(character),
  };
}

/** A facet as the game's own value, or the game's unknown value when it names none of them. */
function gameFacetValue<Value extends string>(values: readonly Value[], facet: string | undefined) {
  return values.find((value) => value === facet) ?? WIKI_CHARACTER_FACET_UNKNOWN;
}

/**
 * A Workshop character in the builtin record's terms, so the builtin filters
 * and cards apply to it: facets the game defines are its values or unknown,
 * the realm and affiliation are their text, as builtin records spell an
 * unknown one. Affiliation text names several factions as builtin text does.
 */
export function projectWorkshopGalleryCharacter(
  { id, packageId, title, summary, image, facets = {} }: WikiWorkshopCharacterSummary,
): WorkshopGalleryCharacter {
  const portrait = toWikiPortraitSource(image);
  return {
    entryId: id,
    packageId,
    name: title,
    aliases: [],
    affiliation: facets.affiliation ?? '',
    gender: gameFacetValue(GENDERS, facets.gender),
    world: gameFacetValue(WORLDS, facets.world),
    realm: facets.realm ?? '',
    realmTier: gameFacetValue(REALM_TIERS, facets.realmTier),
    ...(portrait ? { portrait } : {}),
    cardSummary: summary,
  };
}

async function resolveFeaturedTop(version: VersionKey): Promise<ApplauseFeaturedTop> {
  try {
    const services = getApplauseRuntimeServices(applauseCatalogRuntime);
    return await resolveGalleryFeaturedTop({
      version,
      repository: services.repository,
      publishedVersionKeys: applauseCatalogRuntime.publishedVersionKeys,
      loadDataset: applauseCatalogRuntime.loadFeaturedTopDataset,
    });
  } catch {
    // The featured row is optional: runtime/Redis failures never block the
    // gallery characters themselves. Its dataset index is the one the
    // Gallery has just read through the same pinned catalog, so unusable
    // published bytes have already failed the render before this point.
    return unavailableFeaturedTop();
  }
}

/** Gallery projection over Wiki content and the configured Applause runtime. */
export async function loadVersionGalleryData(versionValue: unknown): Promise<BuiltinGalleryData> {
  const version = requireWikiCatalogVersion(versionValue);
  const dataset = await wikiCatalog.getVersionDataset(version);

  return {
    source: { kind: 'builtin', version },
    generatedAt: dataset.generatedAt,
    characters: dataset.characters.map(projectGalleryCharacter),
    featuredTop: await resolveFeaturedTop(version),
  };
}

/**
 * The Workshop gallery over the catalog's character index; empty when the
 * catalog publishes no Workshop character, a 404 never stored on deployment
 * assets.
 */
export async function loadWorkshopGalleryData(): Promise<WorkshopGalleryData> {
  const index = await wikiWorkshopDatasets.requireIndex('character');
  return {
    source: WORKSHOP_GALLERY_SOURCE,
    packages: index?.packages ?? [],
    characters: (index?.characters ?? []).map(projectWorkshopGalleryCharacter),
  };
}
