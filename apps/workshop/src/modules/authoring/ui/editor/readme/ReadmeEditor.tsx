'use client';

import { Button } from '@daoyuan/ui/button';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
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
  const [view, setView] = useState<'source' | 'preview'>('source');
  const [appliedTextPosition, setAppliedTextPosition] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState('');
  const bytes = new TextEncoder().encode(controller.snapshot.value).byteLength;
  const assetByPath = useMemo(() => new Map(assets.map((asset) => [asset.path, asset])), [assets]);
  const readmeIssues = useAuthoringFieldIssues({ area: 'readme' });
  const readmeIssueDescription = readmeIssues.length > 0 ? 'readme-field-issues' : undefined;
  const textPositionKey = textPosition ? `${textPosition.line}:${textPosition.column}` : null;
  const activeView = textPositionKey && appliedTextPosition !== textPositionKey ? 'source' : view;
  const markdownComponents = useMemo<Components>(() => ({
    a: SafeLink,
    img: ({ src, alt }) => {
      const path = normalizedAssetPath(typeof src === 'string' ? src : undefined);
      const asset = path ? assetByPath.get(path) : undefined;
      if (!asset) {
        return <span className="c-readme-preview__blocked-image" role="note">{alt ? `未授权图片：${alt}` : '未授权图片已隐藏'}</span>;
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

  function insertAsset() {
    const asset = assets.find(({ assetId }) => assetId === selectedAsset);
    if (!asset || !editable) return;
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

  return (
    <section className="c-editor-panel c-long-text-editor" aria-labelledby="readme-title">
      <div className="c-editor-panel__heading">
        <div>
          <p>区域 5 / 6</p>
          <h2 id="readme-title">README</h2>
          <span>Markdown 源文是唯一写入事实；预览不会执行原始 HTML 或外部图片。</span>
        </div>
        <span className={bytes > WORKSHOP_EDITOR_README_MAX_BYTES ? 'is-error' : undefined}>
          {bytes.toLocaleString('zh-CN')} / {WORKSHOP_EDITOR_README_MAX_BYTES.toLocaleString('zh-CN')} 字节
        </span>
      </div>
      <div className="c-long-text-editor__toolbar">
        <div role="group" aria-label="README 视图">
          <Button type="button" size="sm" aria-pressed={activeView === 'source'} variant={activeView === 'source' ? 'secondary' : 'ghost'} onClick={() => setView('source')}>源文</Button>
          <Button type="button" size="sm" aria-pressed={activeView === 'preview'} variant={activeView === 'preview' ? 'secondary' : 'ghost'} onClick={() => setView('preview')}>安全预览</Button>
        </div>
        <div className="c-asset-inserter">
          <NativeSelect aria-label="插入 README 的图片资源" value={selectedAsset} disabled={!editable || assets.length === 0} onChange={(event) => setSelectedAsset(event.currentTarget.value)}>
            <NativeSelectOption value="">选择图片资源…</NativeSelectOption>
            {assets.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
          </NativeSelect>
          <Button type="button" size="sm" variant="outline" disabled={!editable || !selectedAsset} onClick={insertAsset}>插入图片</Button>
        </div>
      </div>
      {activeView === 'source' ? (
        <TextCodeEditor
          ref={editorRef}
          id="readme-source"
          className="c-long-text-editor__source"
          value={controller.snapshot.value}
          disabled={!editable}
          language="markdown"
          aria-label="README Markdown 源文"
          aria-describedby={readmeIssueDescription}
          aria-invalid={readmeIssues.some((issue) => issue.severity === 'error')}
          onChange={controller.update}
        />
      ) : (
        <div className="c-readme-preview" aria-label="README 安全预览">
          {controller.snapshot.value.length === 0 ? <p>README 尚为空。</p> : (
            <ReactMarkdown components={markdownComponents} remarkPlugins={[remarkGfm]} skipHtml>
              {controller.snapshot.value}
            </ReactMarkdown>
          )}
        </div>
      )}
      {readmeIssues.length > 0 ? (
        <ul id="readme-field-issues" className="c-editor-field-issues">
          {readmeIssues.map((issue) => <li key={issue.id}>{issue.message}</li>)}
        </ul>
      ) : null}
      {controller.snapshot.message ? <p className="c-inline-message c-inline-message--error">{controller.snapshot.message}</p> : null}
    </section>
  );
}
