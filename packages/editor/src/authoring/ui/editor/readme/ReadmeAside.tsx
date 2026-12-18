'use client';
import type { MessageParameters } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@daoyuan/ui/tooltip';
import { Check, Search } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { messages } from './messages';
import {
  filterInsertableImages,
  README_INSERT_PAGE_SIZE,
  readmeImagePaths,
  readmeImageScopes,
  readmeOutline,
  type ReadmeImageScope,
  type ReadmeImageScopeOption,
} from './readme-model';

type Translate = (key: keyof typeof messages.en, parameters?: MessageParameters) => string;

function Card({ aside, children, className, title }: Readonly<{
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  title: string;
}>) {
  return (
    <section className={`c-readme__card c-panel${className ? ` ${className}` : ''}`}>
      <div className="c-readme__card-head">
        <h4>{title}</h4>
        {aside ? <span className="c-readme__card-aside">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

function ReadmeOutline({ readme }: Readonly<{ readme: string }>) {
  const translateCopy = useTranslations(messages);
  const outline = useMemo(() => readmeOutline(readme), [readme]);
  return (
    <Card title={translateCopy('readmeeditor.outline')}>
      {outline.length > 0 ? (
        <ol className="c-readme__outline">
          {outline.map((item) => (
            <li key={item.line} className={`c-readme__outline-item c-readme__outline-item--${item.level}`}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>{item.text}</span>
                </TooltipTrigger>
                <TooltipContent side="left">{item.text}</TooltipContent>
              </Tooltip>
              <small>{translateCopy('readmeeditor.outlineLine', { line: item.line })}</small>
            </li>
          ))}
        </ol>
      ) : (
        <p className="c-readme__hint">{translateCopy('readmeeditor.outlineEmpty')}</p>
      )}
    </Card>
  );
}

function scopeLabel(option: ReadmeImageScopeOption, translateCopy: Translate, format: (value: number) => string) {
  const name = option.folder === null
    ? translateCopy(`readmeeditor.scope.${option.value as 'all' | 'readme' | 'new'}`)
    : option.folder === '' || option.folder === 'assets'
      ? translateCopy('readmeeditor.scope.topLevel', { folder: option.folder || '.' })
      : option.folder.replace(/^assets\//u, 'assets / ');
  return `${name} · ${format(option.count)}`;
}

function ReadmeInsertImage({ assets, editable, onInsert, readme }: Readonly<{
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  editable: boolean;
  onInsert: (asset: WorkshopAuthoringAssetDescriptorV1) => void;
  readme: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const format = (value: number) => value.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US');
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ReadmeImageScope>('all');
  const [limit, setLimit] = useState(README_INSERT_PAGE_SIZE);
  const inReadme = useMemo(() => readmeImagePaths(readme), [readme]);
  const scopes = useMemo(() => readmeImageScopes(assets, inReadme), [assets, inReadme]);
  const insertable = useMemo(
    () => filterInsertableImages(assets, query, scope, inReadme),
    [assets, inReadme, query, scope],
  );
  const currentScope = scopes.find((option) => option.value === scope) ?? scopes[0]!;
  const remaining = insertable.length - limit;
  const count = insertable.length === assets.length
    ? format(assets.length)
    : `${format(insertable.length)} / ${format(assets.length)}`;

  return (
    <Card title={translateCopy('readmeeditor.insertImage')} aside={count} className="c-readme__card--fill c-readme__insert">
      <div className="c-readme__insert-bar">
        <label className="c-readme__search">
          <Search aria-hidden="true" />
          <input
            type="search"
            placeholder={translateCopy('readmeeditor.searchPlaceholder')}
            aria-label={translateCopy('readmeeditor.searchImages')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(README_INSERT_PAGE_SIZE);
            }}
          />
        </label>
        <NativeSelect
          className="c-readme__insert-scope"
          aria-label={translateCopy('readmeeditor.showImages')}
          title={scopeLabel(currentScope, translateCopy, format)}
          value={scope}
          onChange={(event) => {
            setScope(event.target.value as ReadmeImageScope);
            setLimit(README_INSERT_PAGE_SIZE);
          }}
        >
          {scopes.map((option) => (
            <NativeSelectOption key={option.value} value={option.value}>
              {scopeLabel(option, translateCopy, format)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <div className="c-readme__insert-grid">
        {insertable.slice(0, limit).map((asset) => {
          const used = inReadme.has(asset.path);
          return (
            <Tooltip key={asset.assetId}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="c-readme__insert-item"
                  data-used={used || undefined}
                  disabled={!editable}
                  aria-label={translateCopy('readmeeditor.insertNamed', { name: asset.label })}
                  onClick={() => onInsert(asset)}
                >
                  <span className="c-readme__insert-thumb">
                    {/* Authenticated media should bypass Next's server-side image optimizer. */}
                    <img
                      src={draftAssetPreviewPath(asset.previewTarget)}
                      alt=""
                      width={asset.width}
                      height={asset.height}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    {used ? (
                      <span className="c-readme__insert-mark" role="img" aria-label={translateCopy('readmeeditor.inReadme')}>
                        <Check aria-hidden="true" />
                      </span>
                    ) : null}
                  </span>
                  <span className="c-readme__insert-name">{asset.label}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">
                <span className="c-readme__insert-tip">
                  <b>{asset.label}</b>
                  <code>{asset.path}</code>
                  {used ? <span>{translateCopy('readmeeditor.alreadyInReadme')}</span> : null}
                </span>
              </TooltipContent>
            </Tooltip>
          );
        })}
        {remaining > 0 ? (
          <button
            type="button"
            className="c-readme__insert-more"
            onClick={() => setLimit((value) => value + README_INSERT_PAGE_SIZE)}
          >
            {translateCopy('readmeeditor.showMore', {
              count: format(Math.min(README_INSERT_PAGE_SIZE, remaining)),
              left: format(remaining),
            })}
          </button>
        ) : null}
      </div>
      {insertable.length === 0 && assets.length > 0 ? (
        <div className="c-readme__insert-empty">
          <p className="c-readme__hint">{translateCopy('readmeeditor.noImagesMatch')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setQuery('');
              setScope('all');
              setLimit(README_INSERT_PAGE_SIZE);
            }}
          >
            {translateCopy('readmeeditor.clearFilters')}
          </Button>
        </div>
      ) : null}
      <p className="c-readme__hint c-readme__insert-foot">{translateCopy('readmeeditor.insertFoot')}</p>
    </Card>
  );
}

export function ReadmeAside(props: Readonly<{
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  editable: boolean;
  onInsert: (asset: WorkshopAuthoringAssetDescriptorV1) => void;
  readme: string;
}>) {
  return (
    <TooltipProvider delayDuration={250}>
      <aside className="c-readme__aside">
        <ReadmeOutline readme={props.readme} />
        <ReadmeInsertImage {...props} />
      </aside>
    </TooltipProvider>
  );
}
