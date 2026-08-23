import { Badge } from '@daoyuan/ui/badge';
import type { CharacterLinkEntry } from '@daoyuan/catalog/character/domain';
import type { LoreIndexEntry, LoreRecord } from '@daoyuan/catalog/lore/domain';
import { buildCharacterTermLinks, buildLoreTermLinks } from '@daoyuan/catalog/terms/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { VERSION_LABELS } from '@daoyuan/catalog/versioning';
import { LoreEntryBottomNavigation } from '@/modules/catalog/lore/ui/LoreSearchNavigation';
import { MarkdownSection } from '@/modules/catalog/terms/ui';
import { LorePageSeparator } from './LorePageSeparator';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';

type LoreEntryPageProps = {
  version: VersionKey;
  entries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
  entry: LoreRecord;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
};

export function LoreEntryPage({
  version,
  entries,
  characterLinks,
  entry,
  previousEntry,
  nextEntry,
}: LoreEntryPageProps) {
  const loreLinks = buildLoreTermLinks(version, entries);
  const characterMarkdownLinks = buildCharacterTermLinks(version, characterLinks);

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label="词条属性">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">
              <SearchHighlightedText text={entry.category} />
            </Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="lore-entry-title"><SearchHighlightedText text={entry.title} /></h1>
          </div>
          <p>《道渊》设定词条</p>
        </div>
      </div>

      <dl className="c-info-grid c-lore-info-grid">
        <div>
          <dt>词条编号</dt>
          <dd>#{entry.id}</dd>
        </div>
        <div className="c-info-grid__alias">
          <dt>关键词</dt>
          <dd>
            <SearchHighlightedText text={entry.keys.length ? entry.keys.join('、') : '暂无资料'} />
          </dd>
        </div>
      </dl>

      <LorePageSeparator />

      <MarkdownSection
        value={entry.rawText}
        characterNames={[]}
        excludeNames={[]}
        characterLinks={characterMarkdownLinks}
        loreLinks={loreLinks}
        excludeLoreTerms={[entry.title, ...entry.keys]}
        termLinkNavigation="document"
      />

      <LoreEntryBottomNavigation
        version={version}
        entry={entry}
        previousEntry={previousEntry}
        nextEntry={nextEntry}
      />
    </>
  );
}
