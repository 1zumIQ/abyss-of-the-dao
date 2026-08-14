'use client';

import { Button } from '@daoyuan/ui/button';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  WORKSHOP_EDITOR_README_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringReadmeReadModelV1,
} from '@/modules/authoring/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import {
  getReadmeSection,
  saveReadmeSection,
} from '../../api/readme';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import {
  MarkdownCodeEditor,
} from '../../components/text-code-editor/MarkdownCodeEditor';
import type {
  TextCodeEditorHandle,
} from '../../components/text-code-editor/TextCodeEditor';
import { useAutosave, useDraftSection } from '../../state';
import { useAuthoringFieldIssues } from '../AuthoringIssues';


const ReadmePreview = dynamic(
  () => import('./ReadmePreview').then((module) => module.ReadmePreview),
  {
    ssr: false,
    loading: () => (
      <div className="c-readme__preview" aria-label="README 安全预览">
        <p className="c-readme__empty">正在准备安全预览…</p>
      </div>
    ),
  },
);

function previewPath(asset: WorkshopAuthoringAssetDescriptorV1): string {
  return draftAssetPreviewPath(asset.previewTarget.draftId, asset.previewTarget.assetId);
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
  const readmeIssues = useAuthoringFieldIssues({ area: 'readme' });
  const readmeIssueDescription = readmeIssues.length > 0 ? 'readme-field-issues' : undefined;
  const textPositionKey = textPosition ? `${textPosition.line}:${textPosition.column}` : null;
  const activeView: ReadmeView = textPositionKey && appliedTextPosition !== textPositionKey ? 'source' : view;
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
    <MarkdownCodeEditor
      ref={editorRef}
      id="readme-source"
      className="c-readme__source"
      value={controller.snapshot.value}
      disabled={!editable}
      aria-label="README Markdown 源文"
      aria-describedby={readmeIssueDescription}
      aria-invalid={readmeIssues.some((issue) => issue.severity === 'error')}
      onChange={controller.update}
    />
  );
  const previewPane = (
    <ReadmePreview assets={assets} value={controller.snapshot.value} />
  );

  return (
    <section className="c-readme" aria-labelledby="readme-title">
      <header className="c-readme__head">
        <div className="c-readme__title-row">
          <h2 className="c-readme__title" id="readme-title">README</h2>
          <WorkshopHelpHint label="README">
            展示在公开页的作品说明，支持 Markdown。
          </WorkshopHelpHint>
        </div>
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
