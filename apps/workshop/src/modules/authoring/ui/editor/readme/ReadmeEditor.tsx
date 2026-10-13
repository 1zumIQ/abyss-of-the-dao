'use client';

import { FeedbackHint } from '@daoyuan/ui/feedback';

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
import {
  MarkdownViewTabs,
  type MarkdownView,
} from '../../components/markdown-view/MarkdownViewTabs';
import type {
  TextCodeEditorHandle,
} from '../../components/text-code-editor/TextCodeEditor';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';


const AuthoringMarkdownPreview = dynamic(
  () => import('../../components/markdown-view/AuthoringMarkdownPreview')
    .then((module) => module.AuthoringMarkdownPreview),
  {
    ssr: false,
    loading: () => (
      <div className="c-readme__preview" aria-label="README 预览">
        <p className="c-readme__empty">正在加载预览…</p>
      </div>
    ),
  },
);

const README_VIEWS = ['source', 'preview', 'split'] as const;

function previewPath(asset: WorkshopAuthoringAssetDescriptorV1): string {
  return draftAssetPreviewPath(asset.previewTarget);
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
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'readme',
    target: { kind: 'readme', label: 'README' },
    valueSchema: workshopDraftWebMcpValueSchemas.readme,
    editable,
  });
  const editorRef = useRef<TextCodeEditorHandle>(null);
  const insertMenuRef = useRef<HTMLDetailsElement>(null);
  const [view, setView] = useState<MarkdownView>('source');
  const [appliedTextPosition, setAppliedTextPosition] = useState<string | null>(null);
  const readme = controller.snapshot.value;
  const bytes = useMemo(() => new TextEncoder().encode(readme).byteLength, [readme]);
  const readmeIssues = useAuthoringFieldIssues({ area: 'readme' });
  const readmeIssueDescription = readmeIssues.length > 0 ? 'readme-field-issues' : undefined;
  const textPositionKey = textPosition ? `${textPosition.line}:${textPosition.column}` : null;
  const activeView: MarkdownView = textPositionKey && appliedTextPosition !== textPositionKey ? 'source' : view;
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
    <AuthoringMarkdownPreview
      assets={assets}
      className="c-readme__preview"
      emptyClassName="c-readme__empty"
      emptyMessage="README 尚为空。"
      label="README 预览"
      value={controller.snapshot.value}
    />
  );

  return (
    <section className="c-readme" aria-labelledby="readme-title">
      <header className="c-readme__head">
        <div className="c-readme__title-row">
          <h2 className="c-readme__title" id="readme-title">README</h2>
          <WorkshopHelpHint label="README">
            在这里填写作品介绍和使用说明，支持 Markdown。发布后会展示在作品详情页。
          </WorkshopHelpHint>
        </div>
        <FeedbackHint label="README 保存" message={controller.snapshot.message} />
      </header>
      <div className="c-readme__toolbar">
        <MarkdownViewTabs
          label="README 视图"
          value={activeView}
          views={README_VIEWS}
          onChange={setView}
        />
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
    </section>
  );
}
