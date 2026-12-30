'use client';

import { worldbookRecursionDisabled, type WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorldbookEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { TAVERN_WORLDBOOK_POSITIONS } from '@daoyuan/domain/tavern/worldbook';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';
import { MODAL_LORE_CONTROL_CLASS_NAME } from '@daoyuan/modal/lore';
import { ModalMedia, type ModalMediaControls, type ModalMediaImage } from '@daoyuan/modal/media';
import {
  ModalPortraitControls,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
  type CharacterThemeModalImage,
} from '@daoyuan/modal/portrait-controls';
import { entryFieldLabel, entryFieldValue, listPhrase } from '@daoyuan/release-presentation/domain/entry-fields';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { truncateCodePoints } from '@daoyuan/schema/text';
import { ArrowRight } from 'lucide-react';
import { useMemo, type ComponentProps, type ReactNode } from 'react';

import { EntryModalFrame, EntrySourceButton, type PreviewFrameProps } from './EntryModalFrame';
import { EntryText } from './EntryText';
import { EntryBadge, Fact, FactsPanel, Fold, KeywordPanel, KindBadge } from './entry-parts';
import styles from './entry-preview.module.css';
import { renderWorkshopModalImage, renderWorkshopModalPreviewImage } from './workshop-modal-images';

/** An entity's image, as the media stage takes it. */
type EntityImage = CharacterThemeModalImage & Readonly<{ theme: string }>;

/** How Tavern brings the entry into a prompt, stated on the closed fold. `children` are a page's further facts. */
export function InjectionSettings({ name, worldbook, children }: Readonly<{
  /** The entry's title, which its comment usually repeats. */
  name: string;
  worldbook: WorldbookEntryV1;
  children?: ReactNode;
}>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const { comment, extensions, insertion_order: order, secondary_keys: secondaryKeys } = worldbook;
  const label = (path: string) => entryFieldLabel(`/worldbook/${path}`, locale);
  const phrase = (path: string, value: number | boolean) => entryFieldValue(`/worldbook/${path}`, value, locale).phrase;
  const place = TAVERN_WORLDBOOK_POSITIONS[extensions.position];
  // Two of the positions name a place only together with a second value.
  const position = [
    phrase('extensions/position', extensions.position),
    place === 'at_depth' ? extensions.depth : place === 'outlet' ? extensions.outlet_name : '',
  ].join(' ').trim();
  const probability = extensions.useProbability ? extensions.probability : 100;
  return (
    <Fold
      name={t('injection_settings')}
      hint={[
        position,
        t('injection_order', { value1: String(order) }),
        t('injection_probability', { value1: String(probability) }),
        t(worldbookRecursionDisabled(extensions) ? 'injection_not_recursive' : 'injection_recursive'),
      ].join(' · ')}
    >
      <FactsPanel columns={3}>
        <Fact label={label('extensions/position')}>{position}</Fact>
        <Fact label={label('insertion_order')}>{order}</Fact>
        <Fact label={label('extensions/probability')}>{phrase('extensions/probability', probability)}</Fact>
        {(['exclude_recursion', 'prevent_recursion'] as const).map((flag) => (
          <Fact key={flag} label={label(`extensions/${flag}`)}>{phrase(`extensions/${flag}`, extensions[flag])}</Fact>
        ))}
        <Fact label={label('secondary_keys')}>{listPhrase(secondaryKeys, locale)}</Fact>
        {children}
        {comment === '' || comment === name ? null : <Fact label={label('comment')} span={3}>{comment}</Fact>}
      </FactsPanel>
    </Fold>
  );
}

export function EntityBadges({ worldbook }: Readonly<{ worldbook: WorldbookEntryV1 }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  return (
    <>
      <EntryBadge on={worldbook.enabled}>{t(worldbook.enabled ? 'enable' : 'deactivate')}</EntryBadge>
      {worldbook.constant ? <EntryBadge>{entryFieldLabel('/worldbook/constant', locale)}</EntryBadge> : null}
      {worldbook.selective ? <EntryBadge>{entryFieldLabel('/worldbook/selective', locale)}</EntryBadge> : null}
    </>
  );
}

/** What the badge row, keywords and injection settings leave to a page. */
type EntityEntryModalProps = PreviewFrameProps & Readonly<{
  kind: WorkshopEntityEntryKind;
  name: string;
  worldbook: WorldbookEntryV1;
  images: readonly EntityImage[];
  /** The images the entry's text may show. */
  textImages: ComponentProps<typeof EntryText>['allowedImageUrls'];
  fragmentIdPrefix: string;
  /** Further injection facts. */
  injectionFacts?: ReactNode;
  /** A page's own link in the title bar, drawn with the class of the frame's controls. */
  renderAction?(className: string): ReactNode;
}>;

/** A Worldbook or Character entry. A character with portraits keeps them beside its text; every other entry is Lore. */
export function EntityEntryModal({
  kind,
  name,
  worldbook,
  images,
  textImages,
  fragmentIdPrefix,
  injectionFacts,
  renderAction,
  ...frame
}: EntityEntryModalProps) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const groups = useMemo(() => (
    kind === 'character' ? projectCharacterModalImageGroups : projectDefaultModalImageGroups
  )(images, locale), [images, kind, locale]);
  const injection = <InjectionSettings name={name} worldbook={worldbook}>{injectionFacts}</InjectionSettings>;
  const text = <EntryText allowedImageUrls={textImages} fragmentIdPrefix={fragmentIdPrefix} source={worldbook.content} />;
  const renderControls = (
    controls: ModalMediaControls<ModalMediaImage>,
    { isMobileViewport }: { isMobileViewport: boolean },
  ) => (
    <ModalPortraitControls
      controls={controls}
      isMobileViewport={isMobileViewport}
      renderPreviewImage={renderWorkshopModalPreviewImage}
    />
  );
  const unavailable = t('value_image_unavailable', { value1: name });

  if (kind === 'worldbook' || images.length === 0) {
    return (
      <EntryModalFrame
        {...frame}
        kind={kind}
        title={name}
        badges={<EntityBadges worldbook={worldbook} />}
        actions={renderAction?.(MODAL_LORE_CONTROL_CLASS_NAME)}
        media={images.length === 0 ? undefined : (context) => (
          <ModalMedia
            label={name}
            groups={groups}
            renderImage={renderWorkshopModalImage}
            renderControls={images.length > 1 ? (controls) => renderControls(controls, context) : undefined}
            fallback={<div className="c-lore__media-fallback" role="img" aria-label={unavailable}>{name}</div>}
          />
        )}
        keywords={<div className={`${styles.sections} ${styles.lead}`}><KeywordPanel keywords={worldbook.keys} />{injection}</div>}
      >
        {text}
      </EntryModalFrame>
    );
  }

  const { footer, onClose, resetKey, source } = frame;
  const sourceButton = source ? <EntrySourceButton className={MODAL_FRAME_ACTION_CLASS_NAME} source={source} /> : null;
  return (
    <ModalEntryLayout
      ariaLabel={name}
      resetKey={resetKey}
      onRequestClose={onClose}
      dialogClassName="c-workshop-modal"
      mobileRevealInSummary
      controls={({ isMobileViewport }) => <>{isMobileViewport ? null : renderAction?.(MODAL_FRAME_ACTION_CLASS_NAME)}{sourceButton}</>}
      media={{
        label: name,
        placement: 'side',
        groups,
        renderImage: renderWorkshopModalImage,
        renderControls,
        fallback: <span className="c-workshop-modal__image-fallback" role="img" aria-label={unavailable}>{truncateCodePoints(name, 2)}</span>,
      }}
      summary={({ canRevealContent, isMobileViewport, revealContent }) => (
        <>
          <header className={`${styles.head} c-modal-portrait__heading`}>
            <h1 className="c-lore__title">{name}</h1>
            <div className="c-lore__badges">
              <KindBadge kind={kind} />
              <EntityBadges worldbook={worldbook} />
              {(renderAction && isMobileViewport) || canRevealContent ? (
                <span className="c-modal-entry__summary-actions">
                  {isMobileViewport ? renderAction?.(MODAL_FRAME_ACTION_CLASS_NAME) : null}
                  {canRevealContent ? (
                    <button
                      type="button"
                      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-modal-entry__expand-action`}
                      aria-label={t('expand_entry_content')}
                      title={t('expand_entry_content')}
                      onClick={revealContent}
                    >
                      <ArrowRight aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              ) : null}
            </div>
          </header>
          <KeywordPanel keywords={worldbook.keys} />
        </>
      )}
    >
      <div className={styles.sections}>
        {injection}
        <div className={styles.ruled}>{text}</div>
        {footer}
      </div>
    </ModalEntryLayout>
  );
}
