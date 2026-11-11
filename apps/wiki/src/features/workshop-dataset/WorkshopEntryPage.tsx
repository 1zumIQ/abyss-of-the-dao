'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { useImageComponents } from '@daoyuan/ui/image/components';
import type { ManagedImage } from '@daoyuan/content/images';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import {
  wikiEntryBodyWithoutTitleHeadings,
  wikiEntryImageLabels,
} from '@daoyuan/content/wiki-dataset/presentation';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';

import { messages } from './messages';
import type { WorkshopEntryView } from './projection';
import {
  WorkshopEntryFacts,
  WorkshopEntryKindBadge,
  WorkshopFavoriteButton,
  WorkshopProvenance,
  WorkshopSourceBadge,
} from './WorkshopEntryParts';

const NO_TERMS: readonly string[] = [];

/**
 * The authored Markdown body. Workshop entries link no builtin character or
 * Lore terms: those belong to other Datasets.
 */
export function WorkshopEntryBody({ document }: { document: Pick<WikiEntryDocument, 'body' | 'title'> }) {
  // The page and the Modal already head the entry with its title.
  const body = useMemo(
    () => wikiEntryBodyWithoutTitleHeadings(document.body, document.title),
    [document.body, document.title],
  );
  return (
    <MarkdownSection
      value={body}
      characterNames={[]}
      excludeNames={NO_TERMS}
      linkCharacters={false}
      characterLinks={[]}
      loreLinks={[]}
      termLinkNavigation="document"
    />
  );
}

/**
 * Every image of the entry. A theme is shown exactly as authored; images that
 * share one are told apart by number, with the theme in the tooltip.
 */
function WorkshopEntryImages({ title, images }: { title: string; images: readonly ManagedImage[] }) {
  const { ProgressiveImage } = useImageComponents();
  const t = useTranslations(messages);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = images[activeIndex] ?? images[0];
  const labels = wikiEntryImageLabels(images);
  const frameStyle = {
    '--character-image-aspect': active ? (active.width / active.height).toString() : (2 / 3).toString(),
  } as CSSProperties;

  return (
    <aside className="c-character-detail__portrait-panel" aria-label={t('images', { p0: title })}>
      <div className="c-character-detail__portrait-frame" style={frameStyle}>
        {active?.blurDataURL ? (
          <div className="c-character-detail__portrait-glow" style={{ backgroundImage: `url(${active.blurDataURL})` }} />
        ) : null}
        <ProgressiveImage
          key={active?.url ?? 'missing'}
          source={active}
          alt={active?.comment ?? title}
          fallback={<TextAvatar alt={title} text={title.slice(0, 2)} />}
        />
      </div>
      {images.length > 1 ? (
        <div className="c-workshop-dataset__image-themes" role="group" aria-label={t('images', { p0: title })}>
          {images.map((image, index) => (
            <button
              key={image.url}
              type="button"
              className="c-workshop-dataset__image-theme"
              aria-pressed={index === activeIndex}
              title={t('imageTheme', { p0: image.theme })}
              onClick={() => setActiveIndex(index)}
            >
              {labels[index]}
            </button>
          ))}
        </div>
      ) : active ? (
        <p className="c-workshop-dataset__image-caption">{t('imageTheme', { p0: active.theme })}</p>
      ) : null}
    </aside>
  );
}

/** The standalone page of a Workshop character or Lore entry. */
export function WorkshopEntryPage({ view }: { view: WorkshopEntryView }) {
  const t = useTranslations(messages);
  const { document } = view;
  const hasImages = document.images.length > 0;
  const reader = (
    <section className="c-character-detail__reader-panel" aria-labelledby="workshop-entry-title">
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label={t('entryProperties')}>
            <WorkshopSourceBadge />
            <WorkshopEntryKindBadge document={document} />
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="workshop-entry-title">{document.title}</h1>
            <WorkshopFavoriteButton document={document} className="c-character-modal__control-btn" />
          </div>
          {document.summary ? <p>{document.summary}</p> : null}
        </div>
      </div>

      <WorkshopEntryFacts document={document} />
      <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
        <div className="c-character-detail__separator-line" />
        <span className="c-character-detail__separator-icon">✦</span>
        <div className="c-character-detail__separator-line" />
      </div>
      <WorkshopEntryBody document={document} />
      <WorkshopProvenance packageId={view.packageId} packageTitle={view.packageTitle} document={document} />
    </section>
  );

  return (
    <main className="l-app-shell c-character-detail" aria-label={document.title}>
      <div className="c-character-detail__stage">
        {hasImages ? (
          <article className="c-character-detail__shell">
            <WorkshopEntryImages title={document.title} images={document.images} />
            {reader}
          </article>
        ) : (
          <article className="c-workshop-dataset__entry">{reader}</article>
        )}
      </div>
    </main>
  );
}
