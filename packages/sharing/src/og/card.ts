import 'server-only';

import { characterPrimaryPortraitFor, characterSummary, displayRealmLabel } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { ManagedImageAsset } from '@daoyuan/content/images';
import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import type { ShareLandingPayload, SiteSubject } from '@daoyuan/sharing/domain';

import { excerptOf, standaloneExcerpt, type Excerpt } from './excerpt';

/**
 * A picture by its URL. The size its owner states only chooses a layout: the
 * card draws the file in the file's own proportions.
 */
export type OgPicture = Readonly<{ src: string; width: number; height: number }>;

/** What a sharer wrote beside the subject; without it a card says what the subject is. */
export type OgWords = Readonly<{ kind: 'message' | 'summary'; text: string }>;

/**
 * Everything one social image draws, resolved. Equal cards in one language
 * are equal pixels, so a card's digest names its image.
 */
export type OgCard =
  | SiteSubject
  | Readonly<{ kind: 'expired' }>
  | Readonly<{
      kind: 'character';
      name: string;
      realm: string | null;
      /** Where the character belongs, such as its faction and world. */
      places: readonly string[];
      words: OgWords | null;
      picture: OgPicture | null;
    }>
  | Readonly<{
      kind: 'excerpt';
      name: string;
      facts: readonly string[];
      excerpt: Excerpt;
      message: string | null;
      picture: OgPicture | null;
    }>
  | Readonly<{
      /** A titled work: a Workshop package or release, or a Lore entry. */
      kind: 'work';
      brand: SiteSubject['site'];
      badge: 'mod' | 'dlc' | null;
      facts: readonly string[];
      title: string;
      words: OgWords | null;
      publisher: string | null;
      picture: OgPicture | null;
    }>;

export function ogWords(message: string | undefined, summary: string | null): OgWords | null {
  if (message) return { kind: 'message', text: message };
  return summary ? { kind: 'summary', text: summary } : null;
}

/** The Open Graph derivative of a managed image; the originals are WebP, which the renderer cannot draw. */
export function managedOgPicture(image: Pick<ManagedImageAsset, 'og'> | undefined): OgPicture | null {
  return image ? { src: image.og.url, width: image.og.width, height: image.og.height } : null;
}

/** The facts of a card without the ones the content leaves unknown. */
export function knownFacts(...facts: readonly (string | undefined)[]): string[] {
  return facts.filter((fact): fact is string => Boolean(fact) && fact !== WIKI_CHARACTER_FACET_UNKNOWN);
}

/** The card of a builtin character, or of a passage of its text. */
export function characterCard(
  character: CharacterRecord,
  { message, fragment, portrait }: Pick<ShareLandingPayload, 'message' | 'fragment' | 'portrait'>,
): OgCard {
  const [realm] = knownFacts(displayRealmLabel(character.realm, character.realmTier));
  const places = knownFacts(character.affiliation, character.world);
  const picture = managedOgPicture(characterPrimaryPortraitFor(character, portrait));
  return fragment
    ? {
        kind: 'excerpt',
        name: character.name,
        facts: knownFacts(realm, ...places),
        excerpt: excerptOf(character.rawText, fragment) ?? standaloneExcerpt(fragment),
        message: message ?? null,
        picture,
      }
    : {
        kind: 'character',
        name: character.name,
        realm: realm ?? null,
        places,
        words: ogWords(message, characterSummary(character)),
        picture,
      };
}
