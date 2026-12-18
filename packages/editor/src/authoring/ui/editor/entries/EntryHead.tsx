'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Copy,
  Ellipsis,
  FileCode,
  FilePenLine,
  Regex,
  Trash2,
  User,
} from 'lucide-react';
import { useState, type ReactNode, type RefObject } from 'react';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';

import { entryTypeLabel } from './kinds';
import { Tip } from './kinds/field-ui';
import { messages } from './messages';

/** The short form of an entry ID shown in the header chip: `entry_019f…0002`. */
function shortEntryId(entryId: string): string {
  return entryId.length > 16 ? `${entryId.slice(0, 10)}…${entryId.slice(-4)}` : entryId;
}

function TypeIcon({ type }: Readonly<{ type: WorkshopEntryKind }>) {
  if (type === 'worldbook') return <BookOpen aria-hidden="true" />;
  if (type === 'character') return <User aria-hidden="true" />;
  if (type === 'regex') return <Regex aria-hidden="true" />;
  return <FileCode aria-hidden="true" />;
}

/** What a replacement shows of its original in the header meta row. */
type EntryHeadReplacement = Readonly<{
  sourceLabel: string;
  sourceId: string;
  targetId: string;
  versions: readonly string[];
  version: string | null;
  versionDisabled: boolean;
  onVersionChange: (version: string) => void;
}>;

export interface EntryHeadProps {
  entryId: string;
  type: WorkshopEntryKind;
  title: string;
  listNumber?: number;
  replacement?: EntryHeadReplacement;
  onPrevious?: () => void;
  onNext?: () => void;
  /** The conversion offered in the menu; a note instead when the kind has none. */
  conversion?: Readonly<{ label: string; disabled: boolean; onSelect: () => void }>;
  conversionNote?: string;
  deleteDisabled: boolean;
  onDelete: () => void;
  /** The menu button, which takes focus back when the delete dialog closes. */
  menuRef: RefObject<HTMLButtonElement | null>;
  /** Save feedback of the entry section, shown before the actions while there is any. */
  feedback?: ReactNode;
}

/**
 * The entry header: type icon, the name with its full text in a tooltip, the
 * type and replacement badges, the ID chips and, for a replacement, the source
 * package and the original version; then previous / next and the more menu.
 */
export function EntryHead({
  entryId,
  type,
  title,
  listNumber,
  replacement,
  onPrevious,
  onNext,
  conversion,
  conversionNote,
  deleteDisabled,
  onDelete,
  menuRef,
  feedback,
}: EntryHeadProps) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);

  const copyId = () => runPromise(Effect.gen(function* () {
    const result = yield* awaitPort(writeClipboardText(entryId, { operation: 'copy-entry-id' }));
    setCopied(result.ok ? 'copied' : 'failed');
  }));
  const idTip = copied === 'copied'
    ? t('head.copied')
    : copied === 'failed' ? t('head.copyFailed') : t('head.entryIdTip', { value1: entryId });

  return (
    <header className="v2-head">
      <span className="v2-head__icon"><TypeIcon type={type} /></span>
      <div className="v2-head__text">
        <div className="v2-head__title">
          <Tip side="bottom" align="start" content={title} pointerOrKeyboard>
            <h3 id="entry-editor-title" tabIndex={-1}>{title}</h3>
          </Tip>
          <Badge variant="outline">{entryTypeLabel(type, locale)}</Badge>
          {replacement ? (
            <Badge variant="secondary"><FilePenLine aria-hidden="true" />{t('head.changesExisting')}</Badge>
          ) : null}
          {listNumber === undefined ? null : (
            <Badge variant="outline">{t('head.number', { value1: String(listNumber) })}</Badge>
          )}
        </div>
        <div className="v2-head__meta">
          {replacement ? (
            <>
              <Tip content={t('head.sourceTip', { value1: replacement.sourceLabel, value2: replacement.sourceId })}>
                <span className="v2-chip" tabIndex={0}><span>{replacement.sourceLabel}</span></span>
              </Tip>
              <NativeSelect
                size="sm"
                className="v2-version"
                aria-label={t('head.originalVersion')}
                value={replacement.version ?? ''}
                disabled={replacement.versionDisabled}
                onChange={(event) => replacement.onVersionChange(event.currentTarget.value)}
              >
                {replacement.versions.map((version) => (
                  <NativeSelectOption key={version} value={version}>{t('head.version', { value1: version })}</NativeSelectOption>
                ))}
              </NativeSelect>
              <Tip content={replacement.targetId}>
                <span className="v2-chip" tabIndex={0}><code>{replacement.targetId}</code></span>
              </Tip>
            </>
          ) : null}
          <Tip content={idTip}>
            <button
              type="button"
              className="v2-chip v2-chip--button"
              aria-label={t('head.copyEntryId')}
              onClick={() => void copyId()}
              onPointerLeave={() => setCopied(null)}
              onBlur={() => setCopied(null)}
            >
              <code>{shortEntryId(entryId)}</code>
              <Copy aria-hidden="true" />
            </button>
          </Tip>
        </div>
      </div>
      <div className="v2-head__actions">
        {feedback}
        <Tip content={t('head.previousTip')}>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="v2-head__step"
            aria-label={t('head.previous')}
            disabled={!onPrevious}
            onClick={onPrevious}
          >
            <ChevronUp aria-hidden="true" />
          </Button>
        </Tip>
        <Tip content={t('head.nextTip')}>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="v2-head__step"
            aria-label={t('head.next')}
            disabled={!onNext}
            onClick={onNext}
          >
            <ChevronDown aria-hidden="true" />
          </Button>
        </Tip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuRef}
              type="button"
              variant="outline"
              size="icon"
              aria-label={t('head.moreActions', { value1: title })}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="v2-menu">
            {conversion ? (
              <DropdownMenuItem disabled={conversion.disabled} onSelect={conversion.onSelect}>
                {conversion.label}
              </DropdownMenuItem>
            ) : null}
            {conversionNote ? <DropdownMenuItem disabled>{conversionNote}</DropdownMenuItem> : null}
            <DropdownMenuItem onSelect={() => void copyId()}>
              <Copy aria-hidden="true" />
              {t('head.copyEntryId')}
            </DropdownMenuItem>
            <div role="separator" className="v2-menu__separator" />
            <DropdownMenuItem className="v2-menu__danger" disabled={deleteDisabled} onSelect={onDelete}>
              <Trash2 aria-hidden="true" />
              {t('head.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
