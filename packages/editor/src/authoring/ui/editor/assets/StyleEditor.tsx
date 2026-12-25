'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { HelpHint } from '@daoyuan/ui/help-hint';
import type { TextCodeEditorHandle } from '@daoyuan/ui/text-code-editor';
import { CssCodeEditor } from '@daoyuan/ui/text-code-editor/css';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { FileIcon, ImagePlus, Trash } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';

import { deleteStyle, getStyle, updateStyle } from '../../api/assets';
import {
  settleBackgroundSave,
  useAutosave,
  useDraftCoordinator,
  useDraftSection,
} from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { FieldIssueList } from '../FieldIssueList';
import { formatBytes } from './asset-files';
import { messages } from './messages';

interface StyleEditorProps {
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  draftId: string;
  editable: boolean;
  initial: WorkshopAuthoringStyleReadModelV1;
  onDeleted: () => void;
  textPosition: EditorTextPosition | null;
}

/** One CSS file of the Draft: its source, its reference helpers and its deletion. */
export function StyleEditor({ assets, draftId, editable, initial, onDeleted, textPosition }: StyleEditorProps) {
  const translateCopy = useTranslations(messages);
  const coordinator = useDraftCoordinator();
  const runner = useEffectRunner();
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getStyle(draftId, initial.path));
      return { revision: loaded.revision, value: loaded.content };
    })),
    save: (content: string, expectedRevision: number) => (
      updateStyle({ draftId, expectedRevision, path: initial.path, content })
    ),
  }), [draftId, initial.path]);
  const controller = useDraftSection<string>(`style:${initial.path}`, {
    revision: initial.revision,
    value: initial.content,
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: `style:${initial.path}`,
    target: { kind: 'style', identity: initial.path, label: initial.path },
    valueSchema: workshopDraftWebMcpValueSchemas.style,
    editable,
    onTargetRemoved: onDeleted,
  });
  const editorRef = useRef<TextCodeEditorHandle>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const styleContent = controller.snapshot.value;
  const bytes = useMemo(() => new TextEncoder().encode(styleContent).byteLength, [styleContent]);
  const styleIssues = useAuthoringFieldIssues({
    area: 'styles',
    stylePath: initial.path,
  });
  const domId = initial.path.replaceAll('/', '-');

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (textPosition) editorRef.current?.focusAt(textPosition);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [textPosition]);

  function insertAssetUrl(asset: WorkshopAuthoringAssetDescriptorV1) {
    const relativePath = `./${asset.path.slice('assets/'.length)}`;
    editorRef.current?.replaceSelection(`url("${relativePath}")`);
  }

  function removeStyle() {
    return runPromise(Effect.gen(function* () {
      if (deleting) return;
      setDeleting(true);
      yield* Effect.gen(function* () {
        yield* awaitPort(coordinator.flush('style-list'));
        yield* awaitPort(controller.structural(
          'delete_draft_style',
          (expectedRevision) => deleteStyle({ draftId, expectedRevision, path: initial.path }),
          ['style-list'],
        ));
        setDeleteConfirmOpen(false);
        onDeleted();
      }).pipe(
        Effect.ensuring(Effect.sync(() => {
          setDeleting(false);
        })),
      );
    }));
  }

  return (
    <div className="c-css__main">
      <div className="c-lib__crumb">
        <FileIcon aria-hidden="true" />
        <span id="style-editor-title" className="c-assets-crumb__name">{initial.path}</span>
        <HelpHint label={translateCopy("styleeditor.cssReferenceRules")} size="compact">
          {translateCopy("styleeditor.cssCanOnlyReferenceImagesInThisDraftImport")}</HelpHint>
        <span className="c-lib__count" data-over={bytes > WORKSHOP_EDITOR_STYLE_MAX_BYTES || undefined}>
          {formatBytes(bytes)} / {formatBytes(WORKSHOP_EDITOR_STYLE_MAX_BYTES)}
        </span>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="c-assets-crumb__action"
                  aria-label={translateCopy("styleeditor.insertUrl")}
                  disabled={!editable || assets.length === 0}
                >
                  <ImagePlus />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">{translateCopy("styleeditor.insertUrl")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="c-assets-insert-menu">
            {assets.map((asset) => (
              <DropdownMenuItem key={asset.assetId} onSelect={() => insertAssetUrl(asset)}>
                <span className="c-assets-insert-menu__item">
                  <b>{asset.label}</b>
                  <code>{asset.path}</code>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="c-lib__fold c-ed-danger"
              aria-label={deleting ? translateCopy("styleeditor.deleting") : translateCopy("styleeditor.deleteStyle")}
              disabled={!editable || deleting}
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{translateCopy("styleeditor.delete", { value1: String(initial.path) })}</TooltipContent>
        </Tooltip>
      </div>
      <div className="c-assets-css-source">
        <CssCodeEditor
          ref={editorRef}
          id={`style-source-${domId}`}
          className="c-css__editor"
          value={controller.snapshot.value}
          disabled={!editable}
          lineWrapping
          aria-label={translateCopy("styleeditor.cssSource", { value1: String(initial.path) })}
          aria-describedby={styleIssues.length > 0 ? `style-issues-${domId}` : undefined}
          aria-invalid={styleIssues.some((issue) => issue.severity === 'error')}
          onChange={controller.update}
        />
        {styleIssues.length > 0 ? (
          <FieldIssueList id={`style-issues-${domId}`} issues={styleIssues} />
        ) : null}
      </div>
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteConfirmOpen(open);
        }}
        title={translateCopy("styleeditor.delete", { value1: String(initial.path) })}
        description={translateCopy("styleeditor.thisCssFileWillBeDeletedFromTheDraft")}
        confirmLabel={translateCopy("assetcardcontent.delete")}
        destructive
        busy={deleting}
        // A failed deletion stays in the open dialog and the save status shows it with its recovery.
        onConfirm={() => settleBackgroundSave(removeStyle(), runner)}
      />
    </div>
  );
}
