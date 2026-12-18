'use client';
import type { Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { OPENING_PRESETS_PER_PACKAGE, type OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { Button } from '@daoyuan/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@daoyuan/ui/dropdown-menu';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { ChevronDown, ChevronUp, Plus, Search } from 'lucide-react';
import { useState } from 'react';

import { messages } from './messages';
import { Tip, type Translate } from './opening-ui';

/** How many settings a partial combination shares: each field, list and the opening count once. */
function sharedSettingCount(value: OpeningPresetContent): number {
  if (value.scope !== 'partial') return 0;
  const { protagonist = {}, companion = {}, companions, opening } = value.values;
  return Object.values(protagonist).filter((field) => field !== undefined).length
    + Object.values(companion).filter((field) => field !== undefined).length
    + (companions !== undefined ? 1 : 0) + (opening !== undefined ? 1 : 0);
}

function presetSummary(value: OpeningPresetContent, translateCopy: Translate, locale: Locale): string {
  if (value.scope === 'complete') {
    return [
      translateCopy('presetlist.complete'),
      openingModeLabel(value.values.mode, locale),
      value.values.protagonist.name || translateCopy('presetlist.noCharacterName'),
      value.values.opening?.kind === 'fixed' ? translateCopy('presetlist.fixedOpening') : translateCopy('presetlist.generatedOpening'),
    ].join(' · ');
  }
  const count = sharedSettingCount(value);
  const shares = count === 0 ? translateCopy('presetlist.sharesNothing')
    : count === 1 ? translateCopy('presetlist.sharesOne') : translateCopy('presetlist.sharesMany', { value1: String(count) });
  return `${translateCopy('presetlist.partial')} · ${shares}`;
}

export function OpeningPresetList({ presets, order, selectedId, editable, atLimit, onSelect, onMove, onCreate }: Readonly<{
  presets: Readonly<Record<string, OpeningPresetContent>>;
  order: readonly string[];
  selectedId: string | null;
  editable: boolean;
  atLimit: boolean;
  onSelect: (entryId: string) => void;
  onMove: (entryId: string, direction: -1 | 1) => void;
  onCreate: (scope: OpeningPresetContent['scope']) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const rows = order.map((entryId, index) => ({ entryId, index, content: presets[entryId]! }))
    .filter(({ content }) => !needle || content.displayName.toLowerCase().includes(needle));

  return (
    <div className="c-opening-list c-panel">
      <div className="c-opening-list__toolbar">
        <label className="c-opening-search">
          <Search aria-hidden="true" />
          <input type="search" placeholder={translateCopy('presetlist.search')} aria-label={translateCopy('presetlist.searchLabel')} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={!editable || atLimit}>
            <Button type="button" className="c-opening-list__new"><Plus aria-hidden="true" />{translateCopy('presetlist.new')}</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="c-opening-menu c-opening-menu--options">
            <DropdownMenuItem onSelect={() => onCreate('complete')}>
              <span className="c-opening-menu__option"><b>{translateCopy('presetlist.newComplete')}</b><small>{translateCopy('presetlist.newCompleteHint')}</small></span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onCreate('partial')}>
              <span className="c-opening-menu__option"><b>{translateCopy('presetlist.newPartial')}</b><small>{translateCopy('presetlist.newPartialHint')}</small></span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="c-opening-list__scroll">
        <h3 className="c-opening-list__head">
          <span className="c-opening-list__head-label">
            {translateCopy('openingpresetsworkspace.presetOrder')}
            <HelpHint label={translateCopy('openingpresetsworkspace.presetOrder')} size="compact">
              {translateCopy('presetlist.orderHelp', { value1: String(OPENING_PRESETS_PER_PACKAGE) })}
            </HelpHint>
          </span>
          <span>{rows.length}</span>
        </h3>
        <ol className="c-opening-list__rows" aria-label={translateCopy('openingpresetsworkspace.presetOrder')}>
          {rows.map(({ entryId, index, content }) => {
            const current = entryId === selectedId;
            const name = content.displayName || translateCopy('openingpresetsworkspace.untitledPreset');
            const summary = presetSummary(content, translateCopy, locale);
            return (
              <li key={entryId} className={current ? 'c-opening-row is-current' : 'c-opening-row'}>
                <span className="c-opening-row__lead"><span className="c-opening-row__num">{String(index + 1).padStart(2, '0')}</span></span>
                <Tip side="right" align="start" label={<span className="c-opening-tip"><b>{name}</b><span>{summary}</span></span>}>
                  <button type="button" className="c-opening-row__main" aria-current={current ? 'true' : undefined} onClick={() => onSelect(entryId)}>
                    <span className="c-opening-row__name">{name}</span>
                    <span className="c-opening-row__sub">{summary}</span>
                  </button>
                </Tip>
                <span className="c-opening-row__move">
                  <Tip label={translateCopy('presetlist.moveUp')}>
                    <Button type="button" variant="ghost" size="icon-xs" disabled={!editable || index === 0} aria-label={translateCopy('openingpresetsworkspace.movePresetUp', { value1: content.displayName })} onClick={() => onMove(entryId, -1)}><ChevronUp aria-hidden="true" /></Button>
                  </Tip>
                  <Tip label={translateCopy('presetlist.moveDown')}>
                    <Button type="button" variant="ghost" size="icon-xs" disabled={!editable || index === order.length - 1} aria-label={translateCopy('openingpresetsworkspace.movePresetDown', { value1: content.displayName })} onClick={() => onMove(entryId, 1)}><ChevronDown aria-hidden="true" /></Button>
                  </Tip>
                </span>
              </li>
            );
          })}
        </ol>
        {order.length > 0 && rows.length === 0 ? (
          <div className="c-opening-list__empty">
            <p>{translateCopy('presetlist.noMatch')}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setQuery('')}>{translateCopy('presetlist.clearSearch')}</Button>
          </div>
        ) : null}
      </div>
      <div className="c-opening-list__foot">
        <span className="c-opening-list__foot-left">{translateCopy('presetlist.count', { value1: String(order.length), value2: String(OPENING_PRESETS_PER_PACKAGE) })}</span>
        <span className="c-opening-list__foot-right">{translateCopy('presetlist.orderHint')}</span>
      </div>
    </div>
  );
}
