import 'server-only';

import {
  characterAffiliations,
  characterCardSummary,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
} from '@daoyuan/content/character/domain';
import {
  GENDERS,
  REALM_TIERS,
  type CharacterRecord,
} from '@daoyuan/content/character/domain/contracts';
import type { WikiWorkshopCharacterSummary } from '@daoyuan/content/wiki-dataset';
import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { ApplauseFeaturedTop } from '@daoyuan/applause/domain';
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
import { withholdFromResponseCache } from '@/platform/catalog/response-cache';
import { getApplauseRankingServices } from '@/platform/applause/runtime';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** Whether a record's factions differ from the ones its affiliation text names. */
function listsOtherAffiliations(character: CharacterRecord): boolean {
  const listed = character.affiliations;
  if (!listed?.length) return false;
  const named = characterAffiliations({ affiliation: character.affiliation });
  return listed.length !== named.length || listed.some((faction, index) => faction !== named[index]);
}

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
    // Filters read the affiliation text's own factions when it lists none other.
    ...(listsOtherAffiliations(character) ? { affiliations: character.affiliations } : {}),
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
 * A Workshop character for the shared cards and filters. Preserve the
 * package's world, realm text and affiliations; use game values for gender
 * and the realm tier.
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
    world: facets.world ?? WIKI_CHARACTER_FACET_UNKNOWN,
    realm: facets.realm ?? '',
    realmTier: gameFacetValue(REALM_TIERS, facets.realmTier),
    ...(portrait ? { portrait } : {}),
    cardSummary: summary,
  };
}

const resolveFeaturedTop = Effect.fn('wiki.gallery.resolve-featured-top')(function* (
  characters: readonly BuiltinGalleryCharacter[],
): Effect.fn.Return<ApplauseFeaturedTop, unknown> {
  return yield* Effect.gen(function* () {
    const { rankingSnapshots } = getApplauseRankingServices();
    return yield* portStep(() => resolveGalleryFeaturedTop(characters, rankingSnapshots));
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.catch(() => Effect.sync(() => {
      // The featured row is optional; ranking failures never block the Gallery.
      withholdFromResponseCache();
      return unavailableFeaturedTop();
    })),
  );
});

/** Gallery projection over Wiki content and the configured Applause runtime. */
export function loadVersionGalleryData(versionValue: unknown): Promise<BuiltinGalleryData> {
  return runPromise(Effect.gen(function* () {
    const version = requireWikiCatalogVersion(versionValue);
    const dataset = yield* portStep(() => wikiCatalog.getVersionDataset(version));
    const characters = dataset.characters.map(projectGalleryCharacter);

    return {
      source: { kind: 'builtin', version },
      generatedAt: dataset.generatedAt,
      characters,
      featuredTop: yield* resolveFeaturedTop(characters),
    };
  }));
}

/**
 * The Workshop gallery over the catalog's character index; empty when the
 * catalog publishes no Workshop character, a 404 never stored on deployment
 * assets.
 */
export function loadWorkshopGalleryData(): Promise<WorkshopGalleryData> {
  return runPromise(Effect.gen(function* () {
    const index = yield* portStep(() => wikiWorkshopDatasets.requireIndex('character'));
    return {
      source: WORKSHOP_GALLERY_SOURCE,
      packages: index?.packages ?? [],
      characters: (index?.characters ?? []).map(projectWorkshopGalleryCharacter),
    };
  }));
}
