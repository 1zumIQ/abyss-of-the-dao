'use client';

import { Button } from '@daoyuan/ui/button';
import type { ComponentProps } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import {
  WORKSHOP_EDITOR_README_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringReadmeReadModelV1,
} from '@/modules/authoring/domain';

import {
  getReadmeSection,
  draftAssetPreviewPath,
  saveReadmeSection,
} from '../../api';
import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '../../components/text-code-editor';
import { useAutosave, useDraftSection } from '../../state';
import { useAuthoringFieldIssues } from '../AuthoringIssues';

import './readme.css';

function normalizedAssetPath(source: string | undefined): string | null {
  if (!source) return null;
  const normalized = source.startsWith('./') ? source.slice(2) : source;
  if (
    normalized.startsWith('/')
    || normalized.includes('://')
    || normalized.includes('?')
    || normalized.includes('#')
    || normalized.split('/').includes('..')
  ) return null;
  return normalized;
}

function previewPath(asset: WorkshopAuthoringAssetDescriptorV1): string {
  return draftAssetPreviewPath(asset.previewTarget.draftId, asset.previewTarget.assetId);
}

function SafeLink({ href, children, ...props }: ComponentProps<'a'>) {
  const external = href?.startsWith('https://') || href?.startsWith('http://');
  return (
    <a {...props} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {children}
    </a>
  );
}

export interface ReadmeEditorProps {
  initial: WorkshopAuthoringReadmeReadModelV1;
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  editable: boolean;
  textPosition?: EditorTextPosition | null;
}

type ReadmeView = 'source' | 'preview' | 'split';

export function ReadmeEditor({ assets, editable, initial, textPosition = null }: ReadmeEditorProps) {
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getReadmeSection(initial.draftId);
      return { revision: loaded.revision, value: loaded.readme ?? '' };
    },
    save: (value: string, expectedRevision: number) => (
      saveReadmeSection(initial.draftId, expectedRevision, value.length === 0 ? null : value)
    ),
  }), [initial.draftId]);
  const controller = useDraftSection<string>('readme', {
    revision: initial.revision,
    value: initial.readme ?? '',
  }, adapter);
  useAutosave(controller, 1_100);
  const editorRef = useRef<TextCodeEditorHandle>(null);
  const insertMenuRef = useRef<HTMLDetailsElement>(null);
  const [view, setView] = useState<ReadmeView>('source');
  const [appliedTextPosition, setAppliedTextPosition] = useState<string | null>(null);
  const bytes = new TextEncoder().encode(controller.snapshot.value).byteLength;
  const assetByPath = useMemo(() => new Map(assets.map((asset) => [asset.path, asset])), [assets]);
  const readmeIssues = useAuthoringFieldIssues({ area: 'readme' });
  const readmeIssueDescription = readmeIssues.length > 0 ? 'readme-field-issues' : undefined;
  const textPositionKey = textPosition ? `${textPosition.line}:${textPosition.column}` : null;
  const activeView: ReadmeView = textPositionKey && appliedTextPosition !== textPositionKey ? 'source' : view;
  const markdownComponents = useMemo<Components>(() => ({
    a: SafeLink,
    img: ({ src, alt }) => {
      const path = normalizedAssetPath(typeof src === 'string' ? src : undefined);
      const asset = path ? assetByPath.get(path) : undefined;
      if (!asset) {
        return <span className="c-readme__blocked" role="note">{alt ? `未授权图片：${alt}` : '未授权图片已隐藏'}</span>;

      }
      return (
        // The authenticated Workshop endpoint must receive the browser session directly.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewPath(asset)}
          alt={alt ?? ''}
          width={asset.width}
          height={asset.height}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      );
    },
  }), [assetByPath]);

  useEffect(() => {
    if (!textPosition || !textPositionKey) return undefined;
    const frame = window.requestAnimationFrame(() => {
      setView('source');
      editorRef.current?.focusAt(textPosition);
      setAppliedTextPosition(textPositionKey);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [textPosition, textPositionKey]);

  function insertAsset(asset: WorkshopAuthoringAssetDescriptorV1) {
    if (!editable) return;
    insertMenuRef.current?.removeAttribute('open');
    const snippet = `![${asset.label}](${asset.path})`;
    if (editorRef.current?.replaceSelection(snippet)) return;

    const nextValue = controller.snapshot.value + snippet;
    controller.update(nextValue);
    setView('source');
    requestAnimationFrame(() => {
      const lines = nextValue.split('\n');
      editorRef.current?.focusAt({
        line: lines.length,
        column: (lines.at(-1)?.length ?? 0) + 1,
      });
    });
  }

  const sourceEditor = (
    <TextCodeEditor
      ref={editorRef}
      id="readme-source"
      className="c-readme__source"
      value={controller.snapshot.value}
      disabled={!editable}
      language="markdown"
      aria-label="README Markdown 源文"
      aria-describedby={readmeIssueDescription}
      aria-invalid={readmeIssues.some((issue) => issue.severity === 'error')}
      onChange={controller.update}
    />
  );
  const previewPane = (
    <div className="c-readme__preview" aria-label="README 安全预览">
      {controller.snapshot.value.length === 0 ? <p className="c-readme__empty">README 尚为空。</p> : (
        <ReactMarkdown components={markdownComponents} remarkPlugins={[remarkGfm]} skipHtml>
          {controller.snapshot.value}
        </ReactMarkdown>
      )}
    </div>
  );

  return (
    <section className="c-readme" aria-labelledby="readme-title">
      <header className="c-readme__head">
        <h2 className="c-readme__title" id="readme-title">README</h2>
        <p className="c-readme__description">展示在公开页的作品说明，支持 Markdown。</p>
      </header>
      <div className="c-readme__toolbar">
        <div className="c-segmented" role="group" aria-label="README 视图">
          <button type="button" className="c-segmented__item" aria-pressed={activeView === 'source'} onClick={() => setView('source')}>源文</button>
          <button type="button" className="c-segmented__item" aria-pressed={activeView === 'preview'} onClick={() => setView('preview')}>预览</button>
          <button type="button" className="c-segmented__item c-readme__view-split" aria-pressed={activeView === 'split'} onClick={() => setView('split')}>并排</button>
        </div>
        {editable && assets.length > 0 ? (
          <details className="c-menu c-readme__insert" ref={insertMenuRef}>
            <summary>插入图片</summary>
            <div className="c-menu__panel">
              {assets.map((asset) => (
                <button
                  key={asset.assetId}
                  type="button"
                  className="c-menu__item c-readme__insert-item"
                  onClick={() => insertAsset(asset)}
                >
                  {/* Authenticated media should bypass Next's server-side image optimizer. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="c-readme__insert-thumb"
                    src={previewPath(asset)}
                    alt=""
                    width={asset.width}
                    height={asset.height}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <span className="c-readme__insert-copy">
                    <span>{asset.label}</span>
                    <small>{asset.path}</small>
                  </span>
                </button>
              ))}
            </div>
          </details>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled title={assets.length === 0 ? '先在「图片与样式」分区上传图片' : undefined}>插入图片</Button>
        )}
        <span className="c-readme__spacer" aria-hidden="true" />
        <span className="c-readme__bytes" data-over={bytes > WORKSHOP_EDITOR_README_MAX_BYTES || undefined}>
          {bytes.toLocaleString('zh-CN')} / {WORKSHOP_EDITOR_README_MAX_BYTES.toLocaleString('zh-CN')} 字节
        </span>
      </div>
      {activeView === 'split' ? (
        <div className="c-readme__split">
          {sourceEditor}
          {previewPane}
        </div>
      ) : activeView === 'preview' ? previewPane : sourceEditor}
      {readmeIssues.length > 0 ? (
        <ul id="readme-field-issues" className="c-readme__issues">
          {readmeIssues.map((issue) => <li key={issue.id}>{issue.message}</li>)}
        </ul>
      ) : null}
      {controller.snapshot.message ? <p className="c-readme__message" role="alert">{controller.snapshot.message}</p> : null}
    </section>
  );
}
