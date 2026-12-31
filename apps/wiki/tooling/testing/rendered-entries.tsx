import type { ComponentProps } from 'react';
import type { MarkdownBodySource } from '@daoyuan/term-popover/body';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { WorkshopLoreEntryPage } from '@/features/lore/WorkshopLoreEntryPage';
import { LoreEntryPage } from '@/features/lore/LoreEntryPage';
import { loreEntryBodySource } from '@/features/lore/lore-entry';
import { CharacterDetailContent } from '@/features/modal/character/CharacterDetailContent';
import { characterEntryBodySource, isCharacterEntryShare } from '@/features/modal/character/character-entry';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { renderMarkdownBody } from '@/shared/terms/render-markdown-body';

/** Entry views over the body their routes render, for a test that starts below the route. */

type SectionProps = Omit<ComponentProps<typeof MarkdownSection>, 'source' | 'body'>;

export function RenderedMarkdownSection({
  sourceKind, value, characterLinks, loreLinks, excludeNames, excludeLoreTerms, ...section
}: MarkdownBodySource & SectionProps) {
  const source = { sourceKind, value, characterLinks, loreLinks, excludeNames, excludeLoreTerms };
  return <MarkdownSection {...section} source={source} body={renderMarkdownBody(source, section.sharedFragment)} />;
}

export function RenderedCharacterDetail(props: Omit<ComponentProps<typeof CharacterDetailContent>, 'body'>) {
  const { entry, bodyLinks, shareLanding } = props;
  const sharedFragment = shareLanding && isCharacterEntryShare(shareLanding, entry) ? shareLanding.fragment : undefined;
  return <CharacterDetailContent {...props} body={renderMarkdownBody(characterEntryBodySource(entry, bodyLinks), sharedFragment)} />;
}

export function RenderedCharacterPage(props: Omit<ComponentProps<typeof StandaloneCharacterPage>, 'body'>) {
  return <StandaloneCharacterPage {...props} body={renderMarkdownBody(characterEntryBodySource(props.entry, props.bodyLinks))} />;
}

export function RenderedLorePage(props: ComponentProps<typeof LoreEntryPage>) {
  return <LoreEntryPage {...props} body={renderMarkdownBody(loreEntryBodySource(props.source, props.bodyLinks))} />;
}

export function RenderedWorkshopLorePage(props: Omit<ComponentProps<typeof WorkshopLoreEntryPage>, 'body'>) {
  return <WorkshopLoreEntryPage {...props} body={renderMarkdownBody(loreEntryBodySource({ kind: 'workshop', workshop: props.workshop }))} />;
}
