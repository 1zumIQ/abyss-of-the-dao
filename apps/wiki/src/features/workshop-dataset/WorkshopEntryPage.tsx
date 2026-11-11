'use client';

import { useState, type CSSProperties } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { useImageComponents } from '@daoyuan/ui/image/components';
import type { ManagedImage } from '@daoyuan/content/images';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';

import { messages } from './messages';
import type { WorkshopEntryView } from './projection';
import { WorkshopEntryFacts, WorkshopProvenance, WorkshopSourceBadge } from './WorkshopEntryParts';

const NO_TERMS: readonly string[] = [];

/**
 * The authored Markdown body. Workshop entries link no builtin character or
 * Lore terms: those belong to other Datasets.
 */
export function WorkshopEntryBody({ body }: { body: string }) {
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

/** Every image of the entry, each named by its theme exactly as authored. */
function WorkshopEntryImages({ title, images }: { title: string; images: readonly ManagedImage[] }) {
  const { ProgressiveImage } = useImageComponents();
  const t = useTranslations(messages);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = images[activeIndex] ?? images[0];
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
              {image.theme}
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
            <Badge variant="outline">
              {document.kind === 'lore' ? document.category : t('workshopCharacter')}
            </Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="workshop-entry-title">{document.title}</h1>
          </div>
          <p>{document.summary || (document.kind === 'lore' ? t('workshopLoreEntry') : t('workshopCharacter'))}</p>
        </div>
      </div>

      <WorkshopEntryFacts document={document} />
      <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
        <div className="c-character-detail__separator-line" />
        <span className="c-character-detail__separator-icon">✦</span>
        <div className="c-character-detail__separator-line" />
      </div>
      <WorkshopEntryBody body={document.body} />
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
