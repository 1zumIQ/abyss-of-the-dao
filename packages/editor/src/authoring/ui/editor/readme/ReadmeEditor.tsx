'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Button } from '@daoyuan/ui/button';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  WORKSHOP_EDITOR_README_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringReadmeReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';

import {
  getReadmeSection,
  saveReadmeSection,
} from '../../api/readme';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import { presentDraftSaveMessage } from '../../failures';
import {
  MarkdownCodeEditor,
} from '@daoyuan/ui/text-code-editor/markdown';
import {
  MarkdownViewTabs,
  type MarkdownView,
} from '@daoyuan/ui/markdown-view-tabs';
import type {
  TextCodeEditorHandle,
} from '@daoyuan/ui/text-code-editor';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { FieldIssueList } from '../FieldIssueList';


function ReadmePreviewLoading() {
  const translateCopy = useTranslations(messages);
  return (
      <div className="c-readme__preview" aria-label={translateCopy('loading.readmePreview')}>
        <p className="c-readme__empty">{translateCopy('loading.readPreview')}</p>
      </div>
    );
}

const AuthoringMarkdownPreview = dynamic(
  () => import('../../components/markdown-view/AuthoringMarkdownPreview')
    .then((module) => module.AuthoringMarkdownPreview),
  {
    ssr: false,
    loading: ReadmePreviewLoading,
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
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getReadmeSection(initial.draftId));
      return { revision: loaded.revision, value: loaded.readme ?? '' };
    })),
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
  const contentRef = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    const content = contentRef.current;
    const motionPreference = window.matchMedia('(prefers-reduced-motion: no-preference)');
    const cancelMotion = () => {
      for (const animation of content?.getAnimations() ?? []) animation.cancel();
    };
    motionPreference.addEventListener('change', cancelMotion);
    return () => {
      motionPreference.removeEventListener('change', cancelMotion);
      cancelMotion();
    };
  }, []);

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
      aria-label={translateCopy("readmeeditor.readmeMarkdownSource")}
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
      emptyMessage={translateCopy("readmeeditor.readmeIsEmpty")}
      label={translateCopy("readmeeditor.readmePreview")}
      value={controller.snapshot.value}
    />
  );

  return (
    <section className="c-ed-section c-readme" aria-labelledby="readme-title">
      <SectionHead
        headingId="readme-title"
        title="README"
        titleExtras={(
          <HelpHint label="README">
            {translateCopy("readmeeditor.writeTheWorkIntroductionAndInstructionsHereInMarkdown")}</HelpHint>
        )}
        actions={<FeedbackHint label={translateCopy("readmeeditor.readmeSave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />}
      />
      <div className="c-readme__toolbar">
        <MarkdownViewTabs
          label={translateCopy("readmeeditor.readmeView")}
          value={activeView}
          views={README_VIEWS}
          onChange={(nextView) => {
            setView(nextView);
            const content = contentRef.current;
            if (!content || nextView === activeView) return;
            for (const animation of content.getAnimations()) animation.cancel();
            if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
            // Animate live content so rapid tab clicks keep reaching the toolbar.
            content.animate({ opacity: [0, 1] }, {
              duration: 180,
              easing: getComputedStyle(content).getPropertyValue('--ease-standard').trim(),
            });
          }}
        />
        {editable && assets.length > 0 ? (
          <details className="c-menu c-readme__insert" ref={insertMenuRef}>
            <summary>{translateCopy("readmeeditor.insertImage")}</summary>
            <div className="c-menu__panel">
              {assets.map((asset) => (
                <button
                  key={asset.assetId}
                  type="button"
                  className="c-menu__item c-readme__insert-item"
                  onClick={() => insertAsset(asset)}
                >
                  {/* Authenticated media should bypass Next's server-side image optimizer. */}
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
          <Button type="button" size="sm" variant="outline" disabled title={assets.length === 0 ? translateCopy("readmeeditor.uploadAnImageInImagesAndStylesFirst") : undefined}>{translateCopy("readmeeditor.insertImage")}</Button>
        )}
        <span className="c-readme__spacer" aria-hidden="true" />
        <span className="c-readme__bytes" data-over={bytes > WORKSHOP_EDITOR_README_MAX_BYTES || undefined}>
          {bytes.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US')} / {WORKSHOP_EDITOR_README_MAX_BYTES.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US')} {translateCopy("basicinformationform.bytes")}</span>
      </div>
      <div className="c-readme__content" ref={contentRef}>
        {activeView === 'split' ? (
          <div className="c-readme__split">
            {sourceEditor}
            {previewPane}
          </div>
        ) : activeView === 'preview' ? previewPane : sourceEditor}
      </div>
      {readmeIssues.length > 0 ? (
        <FieldIssueList id="readme-field-issues" issues={readmeIssues} />
      ) : null}
    </section>
  );
}
