'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import {
  EntryInfoButton,
  EntryInfoRelease,
  EntryInfoSection,
  EntryInfoWork,
  type EntryInfoCover,
} from '@daoyuan/modal/entry-info';
import { ModalLoreLayout, MODAL_LORE_CONTROL_CLASS_NAME, type ModalLoreLayoutProps } from '@daoyuan/modal/lore';
import type { ReleasePreviewKind } from '@daoyuan/release-presentation/domain/entry-kinds';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { CodeBlockCopyButton } from '@daoyuan/ui/code-block';
import type { ReactNode } from 'react';

import { KindBadge } from './entry-parts';
import styles from './entry-preview.module.css';

/** The release a preview belongs to, as the page around it knows it. */
export type PreviewWork = Readonly<{
  packageId: string;
  name: string;
  version: string;
  cover: EntryInfoCover | null;
}>;

/** Which entry a preview shows, of which work. */
type EntrySource = Readonly<{
  work: PreviewWork;
  entryId: string;
  /** The existing entry a change is made to. */
  targetEntryId?: string;
}>;

function EntryIdSection({ label, id }: Readonly<{ label: string; id: string }>) {
  const t = useTranslations(releasePresentationMessages);
  return (
    <EntryInfoSection
      label={label}
      action={<CodeBlockCopyButton className={styles.copy} aria-label={t('copy_value', { value1: label })} labelled size="sm" value={id} />}
    >
      <code>{id}</code>
    </EntryInfoSection>
  );
}

/** The info action of a preview: the work, its release and the IDs of the entry. */
export function EntrySourceButton({ className, source }: Readonly<{ className: string; source: EntrySource }>) {
  const t = useTranslations(releasePresentationMessages);
  const { work, entryId, targetEntryId } = source;
  return (
    <EntryInfoButton className={className}>
      <EntryInfoWork packageId={work.packageId} title={work.name} cover={work.cover} name={work.name} />
      <EntryInfoRelease version={work.version} />
      <EntryIdSection label={t('entry_id')} id={entryId} />
      {targetEntryId === undefined ? null : <EntryIdSection label={t('target_entry_id')} id={targetEntryId} />}
    </EntryInfoButton>
  );
}

/** What a page passes to the preview of any kind. */
export type PreviewFrameProps = Readonly<{
  resetKey: string;
  onClose(): void;
  source?: EntrySource;
  /** Further content after the preview's own, such as a page's link to the raw source. */
  footer?: ReactNode;
}>;

/** The one frame of every preview: title bar, badge row, then the content of its kind. */
export function EntryModalFrame({
  kind,
  title,
  badges,
  size,
  source,
  actions,
  footer,
  onClose,
  children,
  ...layout
}: PreviewFrameProps & Pick<ModalLoreLayoutProps, 'keywords' | 'media' | 'resetKey' | 'size'> & Readonly<{
  actions?: ReactNode;
  /** None while the page does not know it. */
  kind?: ReleasePreviewKind;
  title: string;
  badges?: ReactNode;
  children: ReactNode;
}>) {
  return (
    <ModalLoreLayout
      {...layout}
      ariaLabel={title}
      title={title}
      size={size}
      badges={<>{kind ? <KindBadge kind={kind} /> : null}{badges}</>}
      actions={() => <>{actions}{source ? <EntrySourceButton className={MODAL_LORE_CONTROL_CLASS_NAME} source={source} /> : null}</>}
      onRequestClose={onClose}
    >
      <div className={layout.keywords ? styles.sections : `${styles.sections} ${styles.plain}`}>{children}{footer}</div>
    </ModalLoreLayout>
  );
}
