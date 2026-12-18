'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';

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
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { FieldIssueList } from '../FieldIssueList';
import { ReadmeAside } from './ReadmeAside';
import {
  appendReadmeImage,
  readmeFacts,
} from './readme-model';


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

const INSERT_NOTICE_DURATION = '2400 millis';

const README_VIEWS = ['source', 'split', 'preview'] as const;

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
  const contentRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MarkdownView>('split');
  const [appliedTextPosition, setAppliedTextPosition] = useState<string | null>(null);
  const readme = controller.snapshot.value;
  const bytes = useMemo(() => new TextEncoder().encode(readme).byteLength, [readme]);
  const facts = useMemo(() => readmeFacts(readme), [readme]);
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

  const [notice, setNotice] = useState<string | null>(null);
  /** Insertions; each one shows its notice for the full duration. */
  const [insertions, setInsertions] = useState(0);
  useScopedEffect(() => notice
    ? Effect.sleep(INSERT_NOTICE_DURATION).pipe(Effect.andThen(Effect.sync(() => setNotice(null))))
    : Effect.void, [notice, insertions]);

  function insertAsset(asset: WorkshopAuthoringAssetDescriptorV1) {
    if (!editable) return;
    controller.update(appendReadmeImage(controller.snapshot.value, asset));
    setNotice(translateCopy('readmeeditor.inserted', { name: asset.label }));
    setInsertions((count) => count + 1);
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

  const formatNumber = (value: number) => value.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US');
  const lines = facts.lineCount;
  const images = facts.imageCount;
  const stats = [
    translateCopy('readmeeditor.statsBytes', {
      bytes: formatNumber(bytes),
      max: formatNumber(WORKSHOP_EDITOR_README_MAX_BYTES),
    }),
    translateCopy(lines === 1 ? 'readmeeditor.statsLine' : 'readmeeditor.statsLines', { count: formatNumber(lines) }),
    translateCopy(images === 1 ? 'readmeeditor.statsImage' : 'readmeeditor.statsImages', { count: formatNumber(images) }),
  ].join(' · ');

  return (
    <section className="c-ed-section c-readme" aria-labelledby="readme-title">
      <SectionHead
        headingId="readme-title"
        title="README"
        titleExtras={(
          <HelpHint label="README">
            {translateCopy("readmeeditor.writeTheWorkIntroductionAndInstructionsHereInMarkdown")}</HelpHint>
        )}
        actions={(
          <>
            <span className="c-readme__feedback" role="status" aria-live="polite" title={notice ?? undefined}>{notice}</span>
            <FeedbackHint label={translateCopy("readmeeditor.readmeSave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
          </>
        )}
      />
      <div className="c-readme__page">
        <div className="c-readme__main">
          <div className="c-readme__panel c-panel">
            <div className="c-readme__bar">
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
              <span
                className="c-readme__stats"
                data-over={bytes > WORKSHOP_EDITOR_README_MAX_BYTES || undefined}
                title={stats}
              >
                {stats}
              </span>
            </div>
            <div className={`c-readme__doc c-readme__doc--${activeView}`} ref={contentRef}>
              {activeView === 'preview' ? null : <div className="c-readme__pane">{sourceEditor}</div>}
              {activeView === 'source' ? null : previewPane}
            </div>
          </div>
          {readmeIssues.length > 0 ? (
            <FieldIssueList id="readme-field-issues" issues={readmeIssues} />
          ) : null}
        </div>
        <ReadmeAside assets={assets} editable={editable} facts={facts} onInsert={insertAsset} />
      </div>
    </section>
  );
}
