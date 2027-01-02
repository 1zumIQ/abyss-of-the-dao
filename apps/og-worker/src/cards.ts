import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { displayRealmLabel } from '@daoyuan/content/character/domain';
import { translate, type Locale } from '@daoyuan/i18n/core';
import type { PublicExactReleaseDetail, PublicPackageDetail } from '@daoyuan/registry/domain/contracts';
import type { WikiEntryShare, WorkshopShare } from '@daoyuan/sharing/domain';
import { excerptOf, knownFacts, managedOgPicture, ogMessages, ogWords, type OgCard } from '@daoyuan/sharing/og';
import type { WikiEntryCard } from '@daoyuan/sharing/og/wiki-subjects';

/**
 * The card of a package, which follows its latest available release, or of one
 * exact release, which says when it was withdrawn.
 */
export function workshopCard(
  { publisher, ...subject }: Readonly<{
    packageId: string;
    type: PublicPackageDetail['type'];
    publisher: string | null;
    release: PublicExactReleaseDetail | null;
  }>,
  { message }: Pick<WorkshopShare, 'message'>,
  locale: Locale,
): OgCard {
  const { release } = subject;
  return {
    kind: 'work',
    brand: 'workshop',
    badge: subject.type,
    facts: release === null
      ? []
      : [`v${release.version}`, ...(release.availability === 'yanked' ? [translate(ogMessages, locale, 'yanked')] : [])],
    title: release?.displayName ?? workshopPackageLocalNameOf(subject.packageId),
    words: ogWords(message, release === null ? translate(ogMessages, locale, 'noSelectableVersion') : release.summary),
    publisher,
    picture: release?.thumbnail ? { src: release.thumbnail.url, width: release.thumbnail.width, height: release.thumbnail.height } : null,
  };
}

/** The card of a Workshop entry in the Wiki, or of a passage its document still has. */
export function wikiEntryCard(
  document: WikiEntryCard | WikiEntryDocument,
  { message, fragment }: Pick<WikiEntryShare, 'message' | 'fragment'>,
): OgCard {
  const picture = managedOgPicture(document.images[0]);
  const words = ogWords(message, document.summary);
  const excerpt = fragment && 'body' in document ? excerptOf(document.body, fragment) : null;
  if (document.kind === 'lore') {
    const facts = knownFacts(document.category);
    return excerpt
      ? { kind: 'excerpt', name: document.title, facts, excerpt, message: message ?? null, picture }
      : { kind: 'work', brand: 'wiki', badge: null, facts, title: document.title, words, publisher: null, picture };
  }
  const { affiliation, realm, realmTier, world } = document.facets;
  const [shownRealm] = knownFacts(displayRealmLabel(realm, realmTier ?? ''));
  const places = knownFacts(affiliation, world);
  return excerpt
    ? { kind: 'excerpt', name: document.title, facts: knownFacts(shownRealm, ...places), excerpt, message: message ?? null, picture }
    : { kind: 'character', name: document.title, realm: shownRealm ?? null, places, words, picture };
}
